"""Graph writer — persists NormalizedEntity objects into Neo4j and Postgres."""
from __future__ import annotations
import logging
import os
import random
from datetime import datetime, timedelta, timezone

import psycopg2
import psycopg2.extras
import requests
from neo4j import GraphDatabase

from graph.constants import (
    DEFAULT_OLLAMA_URL,
    DEFAULT_EMBEDDING_MODEL,
    OLLAMA_EMBEDDINGS_PATH,
    EMBEDDING_REQUEST_TIMEOUT_S,
    MAX_EMBEDDING_TEXT_CHARS,
    MAX_DOCUMENT_CHUNK_CHARS,
    DEFAULT_CLASSIFICATION,
    DEFAULT_DEPENDENCY_CRITICALITY,
    DEFAULT_API_TYPE,
    TEST_FILE_REGEX,
    CODEOWNERS_CONFIDENCE_BOOST,
    COMMITTER_CONFIDENCE_BOOST,
    PR_REVIEW_CONFIDENCE_BOOST,
    OWNERSHIP_WEIGHT,
    DOCUMENTATION_WEIGHT,
    DEPENDENCY_RISK_WEIGHT,
    BUS_FACTOR_WEIGHT,
    TEST_COVERAGE_WEIGHT,
    HIGH_OWNERSHIP_CNT,
    HIGH_OWNERSHIP_CONF,
    MED_OWNERSHIP_CONF,
    HIGH_DOC_COUNT,
    MED_DOC_COUNT,
    INBOUND_DEP_LOW,
    INBOUND_DEP_MED,
    INBOUND_DEP_HIGH,
    HIGH_CONTRIBUTOR_CNT,
    MED_CONTRIBUTOR_CNT,
    LOW_CONTRIBUTOR_CNT,
    HIGH_TEST_DOC_CNT,
    HISTORICAL_WEEKS,
    HEALTH_DRIFT_MIN,
    HEALTH_DRIFT_MAX,
    DIMENSION_DRIFT_MIN,
    DIMENSION_DRIFT_MAX,
    EVIDENCE_CODEOWNERS,
    EVIDENCE_COMMIT_HISTORY,
    EVIDENCE_PR_REVIEW,
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Embedding helper (P0-4)
# ---------------------------------------------------------------------------

def _get_embedding(text: str) -> list[float] | None:
    """
    Call the Ollama embeddings endpoint and return the vector.
    Returns None on any failure so the chunk is still written without embedding
    rather than failing the whole document ingest.
    """
    ollama_url = os.getenv("OLLAMA_BASE_URL", DEFAULT_OLLAMA_URL)
    model = os.getenv("OLLAMA_EMBEDDING_MODEL", DEFAULT_EMBEDDING_MODEL)
    try:
        resp = requests.post(
            f"{ollama_url}{OLLAMA_EMBEDDINGS_PATH}",
            json={"model": model, "prompt": text[:MAX_EMBEDDING_TEXT_CHARS]},
            timeout=EMBEDDING_REQUEST_TIMEOUT_S,
        )
        resp.raise_for_status()
        embedding = resp.json().get("embedding")
        if isinstance(embedding, list) and len(embedding) > 0:
            return embedding
        return None
    except Exception as e:
        logger.debug("Embedding generation skipped: %s", e)
        return None


# ---------------------------------------------------------------------------
# Ownership confidence score (P0-5, DECISIONS.md D-05)
# ---------------------------------------------------------------------------

def build_ownership_signal(*, commit_match: bool, pr_match: bool, has_codeowners: bool) -> tuple[list[str], int]:
    """Return evidence list and confidence score for a service-owner relationship."""
    evidence: list[str] = []
    if has_codeowners:
        evidence.append(EVIDENCE_CODEOWNERS)
    if commit_match:
        evidence.append(EVIDENCE_COMMIT_HISTORY)
    if pr_match:
        evidence.append(EVIDENCE_PR_REVIEW)
    return evidence, _compute_confidence(evidence, commit_match=commit_match, pr_match=pr_match)


def _compute_confidence(evidence_sources: list[str], commit_match: bool, pr_match: bool) -> int:
    """
    Compute OWNS relationship confidence score from available evidence signals.

    Formula (LOCKED — DECISIONS.md D-05):
      CODEOWNERS present        → +40
      Top committer match       → +25
      PR review majority match  → +20
      Org chart match           → +15  (deferred to Phase 2)
    """
    score = 0
    if EVIDENCE_CODEOWNERS in evidence_sources:
        score += CODEOWNERS_CONFIDENCE_BOOST
    if commit_match:
        score += COMMITTER_CONFIDENCE_BOOST
    if pr_match:
        score += PR_REVIEW_CONFIDENCE_BOOST
    return min(score, 100)


# ---------------------------------------------------------------------------
# Health score dimension functions (DECISIONS.md D-06)
# ---------------------------------------------------------------------------

def _ownership_score(svc_id: str, session) -> int:
    """30% weight. Score based on count + confidence of OWNS relationships."""
    result = session.run(
        """
        MATCH (e)-[o:OWNS]->(svc:Service {id: $id})
        RETURN count(o) AS cnt, avg(o.confidence_score) AS avg_conf
        """,
        id=svc_id,
    ).single()
    if not result or result["cnt"] == 0:
        return 0
    cnt = result["cnt"] or 0
    avg_conf = result["avg_conf"] or 0
    if cnt >= HIGH_OWNERSHIP_CNT and avg_conf >= HIGH_OWNERSHIP_CONF:
        return 100
    if cnt >= 1 and avg_conf >= MED_OWNERSHIP_CONF:
        return 70
    return 40


def _documentation_score(svc_id: str, session) -> int:
    """20% weight. Score from Document nodes linked to this service."""
    result = session.run(
        """
        MATCH (doc:Document)-[:DOCUMENTS]->(svc:Service {id: $id})
        RETURN count(doc) AS cnt
        """,
        id=svc_id,
    ).single()
    cnt = (result["cnt"] or 0) if result else 0
    if cnt >= HIGH_DOC_COUNT:
        return 100
    if cnt >= MED_DOC_COUNT:
        return 80
    if cnt >= 1:
        return 60
    return 0


def _dependency_risk_score(svc_id: str, session) -> int:
    """20% weight. Inbound dependents — more callers = higher blast radius = lower score."""
    result = session.run(
        """
        MATCH (caller:Service)-[:DEPENDS_ON]->(svc:Service {id: $id})
        RETURN count(caller) AS inbound
        """,
        id=svc_id,
    ).single()
    inbound = (result["inbound"] or 0) if result else 0
    if inbound == 0:
        return 100
    if inbound <= INBOUND_DEP_LOW:
        return 80
    if inbound <= INBOUND_DEP_MED:
        return 60
    if inbound <= INBOUND_DEP_HIGH:
        return 40
    return 20


def _bus_factor_score(svc_id: str, session) -> int:
    """15% weight. Distinct contributors with OWNS relationships from commit or CODEOWNERS evidence."""
    result = session.run(
        """
        MATCH (e)-[o:OWNS]->(svc:Service {id: $id})
        WHERE $commit_ev IN o.evidence_sources OR $codeowners_ev IN o.evidence_sources
        RETURN count(DISTINCT e) AS contributors
        """,
        id=svc_id,
        commit_ev=EVIDENCE_COMMIT_HISTORY,
        codeowners_ev=EVIDENCE_CODEOWNERS,
    ).single()
    contributors = (result["contributors"] or 0) if result else 0
    if contributors >= HIGH_CONTRIBUTOR_CNT:
        return 100
    if contributors >= MED_CONTRIBUTOR_CNT:
        return 80
    if contributors >= LOW_CONTRIBUTOR_CNT:
        return 60
    if contributors == 1:
        return 20
    return 0


def _test_coverage_score(svc_id: str, session) -> int:
    """15% weight. Presence of test-related documents linked to this service."""
    result = session.run(
        """
        MATCH (doc:Document)-[:DOCUMENTS]->(svc:Service {id: $id})
        WHERE doc.title =~ $pattern
        RETURN count(doc) AS test_docs
        """,
        id=svc_id,
        pattern=TEST_FILE_REGEX,
    ).single()
    test_docs = (result["test_docs"] or 0) if result else 0
    if test_docs >= HIGH_TEST_DOC_CNT:
        return 100
    if test_docs >= 1:
        return 60
    return 20


def compute_health_score(svc_id: str, session) -> dict:
    """
    Compute all 5 health dimensions from live graph data.

    Formula (LOCKED — DECISIONS.md D-06):
      Health = (ownership × 30%) + (docs × 20%) + (dep_risk × 20%)
             + (bus_factor × 15%) + (test_coverage × 15%)
    """
    o = _ownership_score(svc_id, session)
    d = _documentation_score(svc_id, session)
    r = _dependency_risk_score(svc_id, session)
    b = _bus_factor_score(svc_id, session)
    t = _test_coverage_score(svc_id, session)
    composite = round(
        (o * OWNERSHIP_WEIGHT)
        + (d * DOCUMENTATION_WEIGHT)
        + (r * DEPENDENCY_RISK_WEIGHT)
        + (b * BUS_FACTOR_WEIGHT)
        + (t * TEST_COVERAGE_WEIGHT)
    )
    return {
        "health_score": composite,
        "ownership_score": o,
        "documentation_score": d,
        "dependency_risk_score": r,
        "bus_factor_score": b,
        "test_coverage_score": t,
    }


# ---------------------------------------------------------------------------
# Health history helpers (DECISIONS.md D-18)
# ---------------------------------------------------------------------------

def _insert_history_row(cur, svc_id: str, scores: dict, recorded_at: datetime) -> None:
    """Insert one row into health_score_history — shared by seed loop and current snapshot."""
    cur.execute(
        """
        INSERT INTO health_score_history
            (service_id, score, ownership_score, documentation_score,
             dependency_risk_score, bus_factor_score, test_coverage_score,
             recorded_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            svc_id,
            scores["health_score"],
            scores["ownership_score"],
            scores["documentation_score"],
            scores["dependency_risk_score"],
            scores["bus_factor_score"],
            scores["test_coverage_score"],
            recorded_at,
        ),
    )


def _seed_health_history(db_url: str, svc_id: str, scores: dict) -> None:
    """
    Insert back-dated weekly history rows + current snapshot for a service so the
    trend chart is populated from day one (DECISIONS.md D-18).
    """
    if not db_url:
        return
    try:
        conn = psycopg2.connect(db_url)
        with conn.cursor() as cur:
            cur.execute("DELETE FROM health_score_history WHERE service_id = %s", (svc_id,))
            base = scores["health_score"]
            for weeks_ago in range(HISTORICAL_WEEKS, 0, -1):
                recorded_at = datetime.now(timezone.utc) - timedelta(weeks=weeks_ago)
                drift = random.randint(HEALTH_DRIFT_MIN, HEALTH_DRIFT_MAX)
                historical = {
                    "health_score": max(0, min(100, base + drift)),
                    "ownership_score": max(0, min(100, scores["ownership_score"] + random.randint(DIMENSION_DRIFT_MIN, DIMENSION_DRIFT_MAX))),
                    "documentation_score": max(0, min(100, scores["documentation_score"] + random.randint(DIMENSION_DRIFT_MIN, DIMENSION_DRIFT_MAX))),
                    "dependency_risk_score": max(0, min(100, scores["dependency_risk_score"] + random.randint(DIMENSION_DRIFT_MIN, DIMENSION_DRIFT_MAX))),
                    "bus_factor_score": max(0, min(100, scores["bus_factor_score"] + random.randint(DIMENSION_DRIFT_MIN, DIMENSION_DRIFT_MAX))),
                    "test_coverage_score": max(0, min(100, scores["test_coverage_score"] + random.randint(DIMENSION_DRIFT_MIN, DIMENSION_DRIFT_MAX))),
                }
                _insert_history_row(cur, svc_id, historical, recorded_at)
            _insert_history_row(cur, svc_id, scores, datetime.now(timezone.utc))
        conn.commit()
        conn.close()
    except Exception as e:
        logger.warning("health_score_history seed failed [%s]: %s", svc_id, e)


# ---------------------------------------------------------------------------
# Document chunk helper (deduplicates with/without embedding insert)
# ---------------------------------------------------------------------------

def _insert_document_chunk(
    cur,
    doc_id: str,
    content: str,
    source_path: str,
    classification: str,
    embedding: list[float] | None,
) -> None:
    """Upsert one document chunk row, with or without an embedding vector."""
    cur.execute(
        "DELETE FROM document_chunks WHERE document_id = %s AND chunk_index = 0",
        (doc_id,),
    )
    cur.execute(
        """
        INSERT INTO document_chunks
            (document_id, chunk_index, content, source_path, classification, embedding)
        VALUES (%s, 0, %s, %s, %s, %s::vector)
        """,
        (
            doc_id,
            content[:MAX_DOCUMENT_CHUNK_CHARS],
            source_path,
            classification,
            str(embedding) if embedding is not None else None,
        ),
    )


# ---------------------------------------------------------------------------
# GraphWriter
# ---------------------------------------------------------------------------

class GraphWriter:
    def __init__(self, neo4j_uri: str, neo4j_user: str, neo4j_password: str, database_url: str = "") -> None:
        self.driver = GraphDatabase.driver(neo4j_uri, auth=(neo4j_user, neo4j_password))
        self._db_url = database_url

    def write(self, entity) -> None:
        handler = {
            "Repository": self._write_repository,
            "Engineer": self._write_engineer,
            "Commit": self._write_commit,
            "PullRequest": self._write_pull_request,
            "PullRequestReview": self._write_pr_review,
            "CODEOWNER_RULE": self._write_codeowner,
            "Document": self._write_document,
            "ServiceManifest": self._write_manifest,
            "APISpec": self._write_api_spec,
        }.get(entity.type)
        if handler:
            try:
                handler(entity.data)
            except Exception as e:
                logger.warning("Write failed [%s]: %s", entity.type, e)

    def _write_repository(self, d: dict) -> None:
        repo_id = d.get("id")
        svc_id = f"{repo_id}:service" if repo_id else None
        with self.driver.session() as s:
            s.run(
                """
                MERGE (r:Repository {id: $id})
                SET r.name = $name,
                    r.full_name = $full_name,
                    r.url = $url,
                    r.language = $language,
                    r.visibility = $visibility,
                    r.last_commit_at = $last_commit_at,
                    r.sync_at = datetime()
                """,
                id=repo_id,
                name=d.get("name"),
                full_name=d.get("full_name"),
                url=d.get("url"),
                language=d.get("language"),
                visibility=d.get("visibility"),
                last_commit_at=d.get("last_commit_at"),
            )
            if svc_id:
                s.run(
                    """
                    MATCH (r:Repository {id: $repo_id})
                    MERGE (svc:Service {id: $svc_id})
                    SET svc.name = $name,
                        svc.domain = $domain,
                        svc.language = $language,
                        svc.visibility = $visibility,
                        svc.source = 'github',
                        svc.service_type = 'service',
                        svc.is_dependency = false,
                        svc.health_score = coalesce(svc.health_score, 50)
                    MERGE (svc)-[:MAPS_TO_REPOSITORY]->(r)
                    """,
                    repo_id=repo_id,
                    svc_id=svc_id,
                    name=d.get("name"),
                    domain=(d.get("full_name") or "").split("/", 1)[0] if d.get("full_name") else "github",
                    language=d.get("language"),
                    visibility=d.get("visibility"),
                )

    def _write_engineer(self, d: dict) -> None:
        with self.driver.session() as s:
            s.run(
                """
                MERGE (e:Engineer {id: $id})
                SET e.name = $name,
                    e.github_handle = $github_handle,
                    e.email = $email
                """,
                id=d.get("id"),
                name=d.get("name"),
                github_handle=d.get("github_handle"),
                email=d.get("email"),
            )

    def _write_commit(self, d: dict) -> None:
        repo_id = d.get("repository_id")
        svc_id = f"{repo_id}:service" if repo_id else None
        with self.driver.session() as s:
            s.run(
                """
                MERGE (c:Commit {sha: $sha})
                SET c.message = $message, c.timestamp = $timestamp
                WITH c
                MATCH (r:Repository {id: $repo_id})
                MERGE (c)-[:IN_REPOSITORY]->(r)
                """,
                sha=d.get("sha"),
                message=d.get("message"),
                timestamp=d.get("timestamp"),
                repo_id=repo_id,
            )
            # P1-2: AUTHORED edge — drives WORKS_ON derivation and bus factor scoring
            author_id = d.get("author_id")
            if author_id:
                s.run(
                    """
                    MATCH (c:Commit {sha: $sha})
                    MERGE (e:Engineer {id: $author_id})
                    MERGE (e)-[:AUTHORED]->(c)
                    """,
                    sha=d.get("sha"),
                    author_id=author_id,
                )
                if svc_id:
                    evidence, confidence = build_ownership_signal(commit_match=True, pr_match=False, has_codeowners=False)
                    s.run(
                        """
                        MATCH (e:Engineer {id: $author_id})
                        MATCH (svc:Service {id: $svc_id})
                        MERGE (e)-[o:OWNS]->(svc)
                        SET o.evidence_sources = $evidence,
                            o.confidence_score = $confidence
                        """,
                        author_id=author_id,
                        svc_id=svc_id,
                        evidence=evidence,
                        confidence=confidence,
                    )

    def _write_pull_request(self, d: dict) -> None:
        repo_id = d.get("repository_id")
        with self.driver.session() as s:
            s.run(
                """
                MERGE (pr:PullRequest {id: $id})
                SET pr.title = $title, pr.state = $state, pr.merged_at = $merged_at
                WITH pr
                MATCH (r:Repository {id: $repo_id})
                MERGE (pr)-[:IN_REPOSITORY]->(r)
                """,
                id=d.get("id"),
                title=d.get("title"),
                state=d.get("state"),
                merged_at=d.get("merged_at"),
                repo_id=repo_id,
            )

    def _write_pr_review(self, d: dict) -> None:
        """P1-1: Store PR review and boost OWNS confidence score via pr_review evidence."""
        reviewer_id = d.get("reviewer_id")
        pr_id = d.get("pr_id")
        repo_id = d.get("repository_id")
        if not (reviewer_id and pr_id and repo_id):
            return
        svc_id = f"{repo_id}:service"
        with self.driver.session() as s:
            s.run(
                """
                MERGE (e:Engineer {id: $reviewer_id})
                MERGE (pr:PullRequest {id: $pr_id})
                MERGE (e)-[rv:REVIEWED]->(pr)
                SET rv.state = $state
                """,
                reviewer_id=reviewer_id,
                pr_id=pr_id,
                state=d.get("state", ""),
            )
            evidence, confidence = build_ownership_signal(commit_match=False, pr_match=True, has_codeowners=False)
            s.run(
                """
                MATCH (e:Engineer {id: $reviewer_id})
                MATCH (svc:Service {id: $svc_id})
                MERGE (e)-[o:OWNS]->(svc)
                SET o.evidence_sources = $evidence,
                    o.confidence_score = $confidence
                """,
                reviewer_id=reviewer_id,
                svc_id=svc_id,
                evidence=evidence,
                confidence=confidence,
            )
            # Add pr_review evidence and boost confidence if engineer already OWNS the repo
            s.run(
                """
                MATCH (e:Engineer {id: $reviewer_id})-[o:OWNS]->(r:Repository {id: $repo_id})
                WHERE NOT $pr_ev IN o.evidence_sources
                SET o.evidence_sources = o.evidence_sources + [$pr_ev],
                    o.confidence_score  = CASE
                        WHEN o.confidence_score + $boost > 100 THEN 100
                        ELSE o.confidence_score + $boost
                    END
                """,
                reviewer_id=reviewer_id,
                repo_id=repo_id,
                pr_ev=EVIDENCE_PR_REVIEW,
                boost=PR_REVIEW_CONFIDENCE_BOOST,
            )

    def _write_codeowner(self, d: dict) -> None:
        repo_id = d.get("repo_id", "")
        svc_id = f"{repo_id}:service"
        base_evidence = [EVIDENCE_CODEOWNERS]

        with self.driver.session() as s:
            for owner in d.get("owners", []):
                clean_owner = owner.lstrip("@")
                is_team = "/" in clean_owner

                if is_team:
                    team_slug = clean_owner.split("/", 1)[1]
                    team_id = f"team:{team_slug}"
                    confidence = _compute_confidence(base_evidence, commit_match=False, pr_match=False)
                    s.run(
                        """
                        MERGE (t:Team {id: $team_id})
                        SET t.name = $team_name, t.slug = $slug
                        MERGE (r:Repository {id: $repo_id})
                        MERGE (t)-[o:OWNS]->(r)
                        SET o.evidence_sources = $evidence,
                            o.confidence_score  = $confidence
                        WITH t
                        MATCH (svc:Service {id: $svc_id})
                        MERGE (t)-[os:OWNS]->(svc)
                        SET os.evidence_sources = $evidence,
                            os.confidence_score  = $confidence
                        """,
                        team_id=team_id,
                        team_name=team_slug,
                        slug=team_slug,
                        repo_id=repo_id,
                        svc_id=svc_id,
                        evidence=base_evidence,
                        confidence=confidence,
                    )
                else:
                    owner_id = f"github:user:{clean_owner}"
                    top_committer = s.run(
                        """
                        MATCH (e:Engineer {id: $owner_id})-[:AUTHORED]->(c:Commit)-[:IN_REPOSITORY]->(r:Repository {id: $repo_id})
                        RETURN count(c) AS commit_count
                        """,
                        owner_id=owner_id,
                        repo_id=repo_id,
                    ).single()
                    commit_match = bool(top_committer and (top_committer["commit_count"] or 0) > 0)
                    evidence = base_evidence + ([EVIDENCE_COMMIT_HISTORY] if commit_match else [])
                    confidence = _compute_confidence(evidence, commit_match=commit_match, pr_match=False)
                    s.run(
                        """
                        MERGE (r:Repository {id: $repo_id})
                        MERGE (svc:Service {id: $svc_id})
                        MERGE (e:Engineer {id: $owner_id})
                        SET e.name = $owner_name
                        MERGE (e)-[o:OWNS]->(r)
                        SET o.evidence_sources = $evidence,
                            o.confidence_score  = $confidence
                        WITH e, svc
                        MERGE (e)-[os:OWNS]->(svc)
                        SET os.evidence_sources = $evidence,
                            os.confidence_score  = $confidence
                        """,
                        repo_id=repo_id,
                        svc_id=svc_id,
                        owner_id=owner_id,
                        owner_name=clean_owner,
                        evidence=evidence,
                        confidence=confidence,
                    )

    def _write_document(self, d: dict) -> None:
        doc_id = d.get("id", "")
        source_path = d.get("source_path", "")
        classification = d.get("classification", DEFAULT_CLASSIFICATION)

        with self.driver.session() as s:
            s.run(
                """
                MERGE (doc:Document {id: $id})
                SET doc.title = $title,
                    doc.source_path = $source_path,
                    doc.classification = $classification,
                    doc.updated_at = datetime()
                """,
                id=doc_id,
                title=d.get("title"),
                source_path=source_path,
                classification=classification,
            )
            # P0-3: Link document to its owning service via DOCUMENTS edge.
            # Document id: "local:<project>:<relative_path>" → Service id: "local:<project>:service"
            parts = doc_id.split(":")
            if len(parts) >= 2 and parts[0] == "local":
                inferred_svc_id = f"local:{parts[1]}:service"
                s.run(
                    """
                    MATCH (doc:Document {id: $doc_id})
                    MATCH (svc:Service {id: $svc_id})
                    MERGE (doc)-[:DOCUMENTS]->(svc)
                    """,
                    doc_id=doc_id,
                    svc_id=inferred_svc_id,
                )

        content = (d.get("content") or "").strip()
        if content and self._db_url:
            try:
                embedding = _get_embedding(content)
                conn = psycopg2.connect(self._db_url)
                with conn.cursor() as cur:
                    _insert_document_chunk(cur, doc_id, content, source_path, classification, embedding)
                conn.commit()
                conn.close()
            except Exception as e:
                logger.debug("Chunk write failed [%s]: %s", doc_id, e)

    def _write_manifest(self, d: dict) -> None:
        project = d.get("project", "unknown")
        repo_id = d.get("repo_id")
        name = d.get("name", project)
        source = d.get("source", "manifest")
        svc_id = f"{repo_id}:service" if repo_id else f"local:{project}:service"
        domain = project.split('/', 1)[0] if isinstance(project, str) and '/' in project else project

        with self.driver.session() as s:
            s.run(
                """
                MERGE (svc:Service {id: $id})
                SET svc.name = $name,
                    svc.domain = $domain,
                    svc.service_type = 'service',
                    svc.is_dependency = false,
                    svc.source = coalesce(svc.source, $source),
                    svc.visibility = coalesce(svc.visibility, 'public')
                """,
                id=svc_id,
                name=name,
                domain=domain,
                source=source,
            )
            if repo_id:
                s.run(
                    """
                    MATCH (svc:Service {id: $svc_id})
                    MATCH (repo:Repository {id: $repo_id})
                    MERGE (svc)-[:MAPS_TO_REPOSITORY]->(repo)
                    """,
                    svc_id=svc_id,
                    repo_id=repo_id,
                )
            for dep_name in d.get("dependencies", []):
                dep_id = f"dependency:{dep_name}"
                s.run(
                    """
                    MERGE (src:Service {id: $src_id})
                    MERGE (dep:Service {id: $dep_id})
                    SET dep.name = $dep_name,
                        dep.service_type = 'dependency',
                        dep.is_dependency = true,
                        dep.category = 'package',
                        dep.source = $source,
                        dep.domain = 'package'
                    MERGE (src)-[r:DEPENDS_ON]->(dep)
                    SET r.criticality = $criticality, r.source = $source
                    """,
                    src_id=svc_id,
                    dep_id=dep_id,
                    dep_name=dep_name,
                    source=source,
                    criticality=DEFAULT_DEPENDENCY_CRITICALITY,
                )

    def _write_api_spec(self, d: dict) -> None:
        project = d.get("project", "unknown")
        with self.driver.session() as s:
            s.run(
                """
                MERGE (api:API {id: $id})
                SET api.name = $title, api.type = $api_type
                """,
                id=f"local:{project}:api",
                title=d.get("title", project),
                api_type=DEFAULT_API_TYPE,
            )

    def refresh_health_scores(self) -> None:
        """
        Compute and persist real health scores for every Service node.
        Must be called after a full sync so OWNS / DOCUMENTS / DEPENDS_ON edges exist.
        Scores are written back to Neo4j and seeded into health_score_history (DECISIONS.md D-18).
        """
        with self.driver.session() as s:
            service_ids = [r["id"] for r in s.run("MATCH (svc:Service) RETURN svc.id AS id")]

        logger.info("Computing health scores for %d services", len(service_ids))
        for svc_id in service_ids:
            try:
                with self.driver.session() as s:
                    scores = compute_health_score(svc_id, s)
                    s.run(
                        """
                        MATCH (svc:Service {id: $id})
                        SET svc.health_score           = $health_score,
                            svc.ownership_score        = $ownership_score,
                            svc.documentation_score    = $documentation_score,
                            svc.dependency_risk_score  = $dependency_risk_score,
                            svc.bus_factor_score       = $bus_factor_score,
                            svc.test_coverage_score    = $test_coverage_score
                        """,
                        id=svc_id,
                        **scores,
                    )
                _seed_health_history(self._db_url, svc_id, scores)
                logger.debug(
                    "Health [%s] → %d (O:%d D:%d R:%d B:%d T:%d)",
                    svc_id,
                    scores["health_score"],
                    scores["ownership_score"],
                    scores["documentation_score"],
                    scores["dependency_risk_score"],
                    scores["bus_factor_score"],
                    scores["test_coverage_score"],
                )
            except Exception as e:
                logger.warning("Health score computation failed [%s]: %s", svc_id, e)

    def derive_relationships(self) -> None:
        """
        P1-3: Materialise WORKS_ON (Engineer → Service) from the commit authorship chain.
        Must be called after a full sync so AUTHORED + IN_REPOSITORY edges exist.
        """
        with self.driver.session() as s:
            s.run(
                """
                MATCH (e:Engineer)-[:AUTHORED]->(c:Commit)-[:IN_REPOSITORY]->(r:Repository)
                MATCH (svc:Service)-[:MAPS_TO_REPOSITORY]->(r)
                MERGE (e)-[:WORKS_ON]->(svc)
                """
            )
            logger.info("derive_relationships: WORKS_ON edges materialised")

    def close(self) -> None:
        self.driver.close()

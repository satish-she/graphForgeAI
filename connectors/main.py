"""GraphForge AI — Connector Worker entrypoint.

Source paths and GitHub orgs are runtime-configurable:
  - On first boot, bootstrap connectors are created from env vars (LOCAL_DOCS_PATH, GITHUB_ORG).
  - After that, the connector list is read from the Postgres `connectors` table every sync cycle.
  - Add, edit, or remove source paths via the Admin UI without restarting this process.
"""
import os
import time
import logging
import psycopg2
import psycopg2.extras
from dotenv import load_dotenv

load_dotenv()

from graph.constants import CONNECTOR_TYPE_LOCAL, CONNECTOR_TYPE_GITHUB, DEFAULT_SYNC_INTERVAL_MINUTES  # noqa: E402
from connectors.github_connector import parse_github_repo_url

LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s — %(message)s"

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format=LOG_FORMAT,
)
logger = logging.getLogger("graphforge.connectors")


def get_active_connectors(database_url: str) -> list[dict]:
    """Read active connector configurations from Postgres."""
    try:
        conn = psycopg2.connect(database_url)
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM connectors WHERE enabled = true ORDER BY created_at")
            rows = cur.fetchall()
        conn.close()
        return [dict(r) for r in rows]
    except Exception as e:
        logger.warning("Could not read connectors from DB: %s — falling back to env vars", e)
        return []


def bootstrap_connectors(database_url: str) -> None:
    """On first run, seed connector rows from env vars so the DB is the source of truth."""
    try:
        conn = psycopg2.connect(database_url)
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM connectors")
            count = cur.fetchone()[0]
            if count > 0:
                conn.close()
                return

            local_path = os.getenv("LOCAL_DOCS_PATH", "")
            if local_path:
                cur.execute(
                    """INSERT INTO connectors (name, type, config, sync_interval_minutes)
                       VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING""",
                    (
                        "Local Folder (demo)",
                        CONNECTOR_TYPE_LOCAL,
                        psycopg2.extras.Json({"path": local_path}),
                        int(os.getenv("LOCAL_SYNC_INTERVAL_MINUTES", str(DEFAULT_SYNC_INTERVAL_MINUTES))),
                    ),
                )
                logger.info("Bootstrapped local_folder connector: %s", local_path)

            github_token = os.getenv("GITHUB_TOKEN", "")
            github_org = os.getenv("GITHUB_ORG", "")
            if github_token and github_org:
                cur.execute(
                    """INSERT INTO connectors (name, type, config, sync_interval_minutes)
                       VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING""",
                    (
                        f"GitHub ({github_org})",
                        CONNECTOR_TYPE_GITHUB,
                        psycopg2.extras.Json({"token": github_token, "org": github_org}),
                        DEFAULT_SYNC_INTERVAL_MINUTES,
                    ),
                )
                logger.info("Bootstrapped github connector: %s", github_org)

        conn.commit()
        conn.close()
    except Exception as e:
        logger.warning("Bootstrap failed: %s", e)


def build_connector(row: dict):
    """Instantiate the right connector class from a connectors table row."""
    from github import GithubException

    from connectors.github_connector import GitHubConnector
    from connectors.local_folder_connector import LocalFolderConnector

    cfg = row.get("config") or {}
    connector_type = row.get("type")

    if connector_type == CONNECTOR_TYPE_LOCAL:
        path = cfg.get("path", "")
        if not os.path.isdir(path):
            logger.warning("local_folder path does not exist, skipping: %s", path)
            return None
        logger.info("Local folder connector → %s", path)
        return LocalFolderConnector(root_path=path)

    if connector_type == CONNECTOR_TYPE_GITHUB:
        token = cfg.get("token") or os.getenv("GITHUB_TOKEN", "")
        raw_target = cfg.get("repo_url") or cfg.get("org") or os.getenv("GITHUB_ORG", "")
        if not raw_target:
            logger.warning("GitHub connector missing org, skipping")
            return None

        try:
            owner_name, repo_name = parse_github_repo_url(raw_target)
        except ValueError:
            logger.warning("GitHub connector invalid target %s, skipping", raw_target)
            return None

        if cfg.get("scope") == "single" and not repo_name:
            logger.warning("Single-repo GitHub connector requires a full repo URL or repo name; skipping")
            return None

        logger.info("GitHub connector → owner: %s repo: %s", owner_name, repo_name or "all repos")
        try:
            return GitHubConnector(token=token or None, org_name=owner_name, repo_name=repo_name)
        except GithubException as e:
            logger.warning("GitHub connector invalid for target %s: %s", raw_target, e)
            return None
        except Exception as e:
            logger.warning("GitHub connector initialization failed for target %s: %s", raw_target, e)
            return None

    logger.warning("Unknown connector type: %s — skipping", connector_type)
    return None


def update_sync_job_status(database_url: str, job_id: str, status: str, *, entities_processed: int = 0, error_message: str | None = None) -> None:
    """Persist the connector job state so the Admin UI reflects whether a sync is queued, running, or completed."""
    try:
        conn = psycopg2.connect(database_url)
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE sync_jobs
                SET status = %s,
                    entities_processed = %s,
                    error_message = %s,
                    started_at = COALESCE(started_at, NOW()),
                    completed_at = CASE WHEN %s IN ('completed', 'failed') THEN NOW() ELSE NULL END
                WHERE id = %s
                """,
                (status, entities_processed, error_message, status, job_id),
            )
        conn.commit()
        conn.close()
    except Exception as e:
        logger.warning("Unable to update sync job %s: %s", job_id, e)


def disable_connector(database_url: str, connector_id: str | None, reason: str) -> None:
    """Mark a connector invalid so the worker stops retrying it in a loop and clear stale pending jobs."""
    if not connector_id:
        return
    try:
        conn = psycopg2.connect(database_url)
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE connectors SET enabled = false, last_sync_status = 'failed' WHERE id = %s",
                (connector_id,),
            )
            cur.execute(
                "UPDATE sync_jobs SET status = 'failed', error_message = %s WHERE connector_id = %s AND status IN ('pending', 'running')",
                (reason, connector_id),
            )
        conn.commit()
        conn.close()
    except Exception as e:
        logger.warning("Could not disable connector %s: %s", connector_id, e)


def get_pending_jobs(database_url: str) -> list[dict]:
    """Return one queued sync job per connector to avoid duplicate backlog from repeated Admin clicks."""
    try:
        conn = psycopg2.connect(database_url)
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                """
                WITH ranked AS (
                    SELECT *, ROW_NUMBER() OVER (
                        PARTITION BY connector_id
                        ORDER BY started_at NULLS FIRST, completed_at NULLS FIRST, id
                    ) AS rn
                    FROM sync_jobs
                    WHERE status = 'pending'
                )
                SELECT * FROM ranked WHERE rn = 1 ORDER BY started_at NULLS FIRST, id
                """
            )
            rows = cur.fetchall()
        conn.close()
        return [dict(r) for r in rows]
    except Exception as e:
        logger.warning("Could not read pending sync jobs: %s", e)
        return []


def process_sync_job(database_url: str, job: dict, writer) -> None:
    """Execute a single queued connector job and update the job row as it progresses."""
    connector_id = job.get("connector_id")
    if not connector_id:
        return

    try:
        conn = psycopg2.connect(database_url)
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM connectors WHERE id = %s LIMIT 1", (connector_id,))
            row = cur.fetchone()
        conn.close()
    except Exception as e:
        logger.warning("Could not fetch connector %s for sync: %s", connector_id, e)
        update_sync_job_status(database_url, job["id"], "failed", error_message=str(e))
        return

    if not row:
        update_sync_job_status(database_url, job["id"], "failed", error_message="Connector not found")
        return

    try:
        connector = build_connector(dict(row))
    except Exception as e:
        logger.warning("Failed to initialize connector %s: %s", row.get("name"), e)
        update_sync_job_status(database_url, job["id"], "failed", error_message=str(e))
        return

    if not connector:
        reason = "Connector configuration invalid"
        disable_connector(database_url, connector_id, reason)
        update_sync_job_status(database_url, job["id"], "failed", error_message=reason)
        return

    update_sync_job_status(database_url, job["id"], "running")
    logger.info("Running queued sync job %s for %s (%s)", job["id"], row.get("name"), job.get("mode"))
    count = 0
    try:
        for entity in connector.sync(mode=job.get("mode", "incremental")):
            writer.write(entity)
            count += 1
        writer.refresh_health_scores()
        writer.derive_relationships()
        update_sync_job_status(database_url, job["id"], "completed", entities_processed=count)
        conn2 = psycopg2.connect(database_url)
        with conn2.cursor() as cur:
            cur.execute(
                "UPDATE connectors SET last_sync_at = NOW(), last_sync_status = 'completed' WHERE id = %s",
                (connector_id,),
            )
        conn2.commit()
        conn2.close()
        logger.info("Queued sync complete: %s — %d entities", row.get("name"), count)
    except Exception as e:
        logger.exception("Queued sync failed for connector %s", row.get("name"))
        update_sync_job_status(database_url, job["id"], "failed", error_message=str(e))


def run_full_sync_once(database_url: str, writer) -> None:
    """Run the initial full sync once, without blocking queued jobs behind startup ingestion."""
    connector_rows = get_active_connectors(database_url)
    if not connector_rows:
        logger.warning("No active connectors found. Add source paths via Admin UI → Connectors.")
        return

    for row in connector_rows:
        connector = build_connector(row)
        if not connector:
            continue
        logger.info("Full sync: %s", row.get("name"))
        count = 0
        for entity in connector.sync(mode="full"):
            writer.write(entity)
            count += 1
        logger.info("Full sync complete: %s — %d entities", row.get("name"), count)

    logger.info("Computing health scores after full sync...")
    writer.refresh_health_scores()
    writer.derive_relationships()


def main() -> None:
    from graph.writer import GraphWriter

    database_url = os.environ["DATABASE_URL"]
    writer = GraphWriter(
        neo4j_uri=os.environ["NEO4J_URI"],
        neo4j_user=os.environ["NEO4J_USERNAME"],
        neo4j_password=os.environ["NEO4J_PASSWORD"],
        database_url=database_url,
    )

    bootstrap_connectors(database_url)

    interval = int(os.getenv("LOCAL_SYNC_INTERVAL_MINUTES", str(DEFAULT_SYNC_INTERVAL_MINUTES))) * 60
    initial_full_sync_done = False
    logger.info("Entering connector worker loop (scheduled interval: %ds, queued jobs: every 10s).", interval)

    while True:
        pending = get_pending_jobs(database_url)
        if pending:
            for job in pending:
                process_sync_job(database_url, job, writer)
            time.sleep(2)
            continue

        if not initial_full_sync_done:
            run_full_sync_once(database_url, writer)
            initial_full_sync_done = True
            time.sleep(5)
            continue

        connector_rows = get_active_connectors(database_url)
        if not connector_rows:
            time.sleep(10)
            continue

        for row in connector_rows:
            connector = build_connector(row)
            if not connector:
                disable_connector(database_url, row.get("id"), "Connector configuration invalid")
                logger.warning("Skipping invalid connector %s (%s)", row.get("name"), row.get("type"))
                continue
            logger.info("Scheduled incremental sync: %s", row.get("name"))
            count = 0
            for entity in connector.sync(mode="incremental"):
                writer.write(entity)
                count += 1
            if count:
                writer.refresh_health_scores()
                writer.derive_relationships()

        time.sleep(max(interval - 10, 10))


if __name__ == "__main__":
    main()

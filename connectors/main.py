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
        org = cfg.get("org") or os.getenv("GITHUB_ORG", "")
        if not token or not org:
            logger.warning("GitHub connector missing token or org, skipping")
            return None
        logger.info("GitHub connector → org: %s", org)
        return GitHubConnector(token=token, org_name=org)

    logger.warning("Unknown connector type: %s — skipping", connector_type)
    return None


def main() -> None:
    from graph.writer import GraphWriter

    database_url = os.environ["DATABASE_URL"]
    writer = GraphWriter(
        neo4j_uri=os.environ["NEO4J_URI"],
        neo4j_user=os.environ["NEO4J_USERNAME"],
        neo4j_password=os.environ["NEO4J_PASSWORD"],
        database_url=database_url,
    )

    # Seed the connectors table from env vars on first run
    bootstrap_connectors(database_url)

    # Initial full sync
    connector_rows = get_active_connectors(database_url)
    if not connector_rows:
        logger.warning("No active connectors found. Add source paths via Admin UI → Connectors.")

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

    # Compute real health scores once all relationships from the full sync are in place.
    # This must run after all connectors finish so OWNS / DOCUMENTS / DEPENDS_ON edges exist.
    logger.info("Computing health scores after full sync...")
    writer.refresh_health_scores()
    # Derive WORKS_ON edges from commit authorship chain (P1-3).
    writer.derive_relationships()

    # Incremental sync loop — re-reads connector list from DB each cycle
    # so paths added via Admin UI take effect on the next interval, no restart needed
    interval = int(os.getenv("LOCAL_SYNC_INTERVAL_MINUTES", str(DEFAULT_SYNC_INTERVAL_MINUTES))) * 60
    logger.info("Entering incremental sync loop (interval: %ds). Add paths via Admin UI anytime.", interval)
    while True:
        time.sleep(interval)
        connector_rows = get_active_connectors(database_url)
        for row in connector_rows:
            connector = build_connector(row)
            if not connector:
                continue
            logger.info("Incremental sync: %s", row.get("name"))
            for entity in connector.sync(mode="incremental"):
                writer.write(entity)
        # Refresh scores and derived edges after each incremental cycle too
        writer.refresh_health_scores()
        writer.derive_relationships()


if __name__ == "__main__":
    main()

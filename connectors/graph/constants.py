"""Shared constants for the GraphForge AI connector layer."""

# ---------------------------------------------------------------------------
# Ollama
# ---------------------------------------------------------------------------
DEFAULT_OLLAMA_URL = "http://ollama:11434"
DEFAULT_EMBEDDING_MODEL = "nomic-embed-text"
OLLAMA_EMBEDDINGS_PATH = "/api/embeddings"
EMBEDDING_REQUEST_TIMEOUT_S = 30
MAX_EMBEDDING_TEXT_CHARS = 2000

# ---------------------------------------------------------------------------
# Document ingestion
# ---------------------------------------------------------------------------
MAX_DOCUMENT_CHUNK_CHARS = 8000
MAX_PDF_PAGES = 20
MAX_SPREADSHEET_ROWS = 200
DEFAULT_CLASSIFICATION = "internal"

# ---------------------------------------------------------------------------
# Ownership confidence formula weights (DECISIONS.md D-05)
# ---------------------------------------------------------------------------
CODEOWNERS_CONFIDENCE_BOOST = 40
COMMITTER_CONFIDENCE_BOOST = 25
PR_REVIEW_CONFIDENCE_BOOST = 20
# Org chart match (+15) deferred to Phase 2

# ---------------------------------------------------------------------------
# Health score dimension weights (DECISIONS.md D-06)
# ---------------------------------------------------------------------------
OWNERSHIP_WEIGHT = 0.30
DOCUMENTATION_WEIGHT = 0.20
DEPENDENCY_RISK_WEIGHT = 0.20
BUS_FACTOR_WEIGHT = 0.15
TEST_COVERAGE_WEIGHT = 0.15

# Health score thresholds
HIGH_OWNERSHIP_CNT = 2
HIGH_OWNERSHIP_CONF = 70
MED_OWNERSHIP_CONF = 40

HIGH_DOC_COUNT = 3
MED_DOC_COUNT = 2

INBOUND_DEP_LOW = 2
INBOUND_DEP_MED = 5
INBOUND_DEP_HIGH = 10

HIGH_CONTRIBUTOR_CNT = 4
MED_CONTRIBUTOR_CNT = 3
LOW_CONTRIBUTOR_CNT = 2

HIGH_TEST_DOC_CNT = 3

# ---------------------------------------------------------------------------
# Health history seeding (DECISIONS.md D-18)
# ---------------------------------------------------------------------------
HISTORICAL_WEEKS = 4
HEALTH_DRIFT_MIN = -12
HEALTH_DRIFT_MAX = 4
DIMENSION_DRIFT_MIN = -8
DIMENSION_DRIFT_MAX = 4

# ---------------------------------------------------------------------------
# Graph entity defaults
# ---------------------------------------------------------------------------
DEFAULT_DEPENDENCY_CRITICALITY = "medium"
DEFAULT_API_TYPE = "REST"

# Test file detection pattern (Cypher regex)
TEST_FILE_REGEX = r"(?i).*(test|spec|__tests__|coverage).*"

# ---------------------------------------------------------------------------
# Connector types
# ---------------------------------------------------------------------------
CONNECTOR_TYPE_LOCAL = "local_folder"
CONNECTOR_TYPE_GITHUB = "github"
DEFAULT_SYNC_INTERVAL_MINUTES = 60

# ---------------------------------------------------------------------------
# Evidence source labels (used in OWNS relationship properties)
# ---------------------------------------------------------------------------
EVIDENCE_CODEOWNERS = "CODEOWNERS"
EVIDENCE_COMMIT_HISTORY = "commit_history"
EVIDENCE_PR_REVIEW = "pr_review"

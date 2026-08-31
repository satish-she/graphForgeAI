/** Shared constants for the GraphForge AI backend layer. */

export const LOW_CONFIDENCE_FALLBACK = 'not enough evidence: please ask about a specific service, or trigger a sync to refresh the graph.';

// ---------------------------------------------------------------------------
// AI request parameters
// ---------------------------------------------------------------------------
export const RESPONSE_TEMPERATURE = 0.2;
export const AZURE_MAX_RESPONSE_TOKENS = 600;
export const OLLAMA_MAX_TOKENS = 400;
export const CHAT_TIMEOUT_MS = 60_000;
export const EMBEDDING_TIMEOUT_MS = 30_000;
export const MAX_EMBEDDING_TEXT_CHARS = 8000;

// ---------------------------------------------------------------------------
// Azure OpenAI
// ---------------------------------------------------------------------------
export const AZURE_OPENAI_API_VERSION = '2024-02-01';

// ---------------------------------------------------------------------------
// Query / retrieval limits
// ---------------------------------------------------------------------------
export const MAX_QUERY_LENGTH = 2000;
export const MAX_KEYWORDS = 8;
export const NEO4J_DOC_SEARCH_LIMIT = 15;
export const VECTOR_SEARCH_LIMIT = 5;
export const KEYWORD_FALLBACK_LIMIT = 5;
export const FINAL_DOC_CHUNK_LIMIT = 6;
export const DEFAULT_SERVICE_LIMIT = 10;
export const CONTEXT_NODE_DISPLAY_LIMIT = 6;
export const DOC_CONTEXT_DISPLAY_LIMIT = 3;

// ---------------------------------------------------------------------------
// Confidence scores by response quality
// ---------------------------------------------------------------------------
export const CONFIDENCE = {
  NO_DATA: 0.05,
  LOW: 0.1,
  KEYWORD_MISS: 0.35,
  OWNERSHIP_MISSING: 0.45,
  GENERAL_ONE_NODE: 0.68,
  GENERAL_MULTI_NODE: 0.82,
  IMPACT_LOW_RISK: 0.78,
  IMPACT_MED_RISK: 0.85,
  IMPACT_HIGH_RISK: 0.91,
  HEALTH: 0.88,
  DEPENDENCY_HIT: 0.87,
  DEPENDENCY_MISS: 0.42,
  IMPACT_NO_DEPS: 0.72,
  MAX_OWNERSHIP: 0.95,
} as const;

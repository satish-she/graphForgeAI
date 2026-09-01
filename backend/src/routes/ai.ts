import { Router } from 'express';
import { z } from 'zod';
import { getAIProvider } from '../ai/provider-factory';
import { runQuery } from '../lib/neo4j';
import { query } from '../lib/postgres';
import { sanitizeQuery } from '../ai/safety';
import { logger } from '../lib/logger';
import { createHash } from 'node:crypto';
import { dedupeImpactResults } from '../lib/impact';
import {
  MAX_QUERY_LENGTH,
  MAX_KEYWORDS,
  NEO4J_DOC_SEARCH_LIMIT,
  VECTOR_SEARCH_LIMIT,
  KEYWORD_FALLBACK_LIMIT,
  FINAL_DOC_CHUNK_LIMIT,
  DEFAULT_SERVICE_LIMIT,
} from '../ai/constants';

export const aiRouter = Router();

export const SERVICE_ONLY_FILTER = `coalesce(s.service_type, 'service') <> 'dependency' AND coalesce(s.is_dependency, false) = false`;

const querySchema = z.object({
  query: z.string().min(1).max(MAX_QUERY_LENGTH),
  session_id: z.string().optional(),
});

const STOP_WORDS = new Set(['what', 'which', 'where', 'when', 'does', 'that', 'this', 'with', 'have', 'from', 'about', 'your', 'into', 'their', 'there', 'used', 'uses', 'will', 'would', 'could', 'should', 'breaks', 'break', 'change', 'changes', 'more', 'roles', 'role']);

function keywordsFrom(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9-_]/gi, ''))
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w.toLowerCase()))
    .slice(0, MAX_KEYWORDS);
}

type QueryIntent =
  | { type: 'impact'; serviceId: string; serviceName: string }
  | { type: 'ownership'; serviceId: string; serviceName: string }
  | { type: 'health'; serviceId: string; serviceName: string }
  | { type: 'dependencies'; serviceId: string; serviceName: string }
  | { type: 'general' };

function getUserRoleFromRequest(req: { user?: { role?: string } }): 'admin' | 'engineer' | 'readonly' {
  return (req.user?.role as 'admin' | 'engineer' | 'readonly') ?? 'readonly';
}

function filterGraphNodesForRole<T>(rows: T[], role: 'admin' | 'engineer' | 'readonly'): T[] {
  if (role === 'admin') return rows;
  return rows.filter((row: any) => {
    const node = row?.s ?? row?.node ?? row;
    const sourcePath = node?.source_path ?? node?.path ?? '';
    const classification = (node?.classification ?? 'internal').toString().toLowerCase();
    const blocked = /secret|token|credential|private|confidential/i.test(sourcePath) || classification === 'confidential';
    return !blocked;
  });
}

function filterDocumentChunksForRole<T extends { content: string; source_path?: string | null; classification?: string | null }>(rows: T[], role: 'admin' | 'engineer' | 'readonly'): T[] {
  if (role === 'admin') return rows;
  return rows.filter((row) => {
    const classification = (row.classification ?? 'internal').toString().toLowerCase();
    const sourcePath = (row.source_path ?? '').toString().toLowerCase();
    const blocked = classification === 'confidential' || /secret|token|credential|private/.test(sourcePath);
    return !blocked && ['internal', 'public'].includes(classification);
  });
}

async function detectIntent(userQuery: string): Promise<QueryIntent> {
  const lower = userQuery.toLowerCase();

  const isImpact = /\b(break|breaks|broken|impact|affect|affects|affected|depend|depends|downstream|change|changes|risk|fail|fails)\b/.test(lower);
  const isOwnership = /\b(own|owns|owner|who|team|responsible|maintain|maintains)\b/.test(lower);
  const isHealth = /\b(health|score|quality|status|coverage|bus factor|tech debt)\b/.test(lower);
  const isDeps = /\b(depend|depends|dependencies|dependency|upstream|downstream|uses|used by)\b/.test(lower) && !isImpact;

  // Find the service being asked about
  const allServices = await runQuery<{ id: string; name: string }>(
    `MATCH (s:Service)
     WHERE ${SERVICE_ONLY_FILTER}
     RETURN s.id AS id, s.name AS name`
  );

  let bestMatch: { id: string; name: string } | null = null;
  let bestScore = 0;

  for (const svc of allServices) {
    const svcNameLower = (svc.name ?? '').toLowerCase();
    const svcId = (svc.id ?? '').toLowerCase();
    // Score: exact name in query = 3, partial name = 2, id match = 1
    if (lower.includes(svcNameLower) && svcNameLower.length > bestScore) {
      bestMatch = svc;
      bestScore = svcNameLower.length;
    } else if (bestScore === 0 && lower.includes(svcId)) {
      bestMatch = svc;
      bestScore = 1;
    }
  }

  if (!bestMatch) return { type: 'general' };

  if (isImpact) return { type: 'impact', serviceId: bestMatch.id, serviceName: bestMatch.name };
  if (isOwnership) return { type: 'ownership', serviceId: bestMatch.id, serviceName: bestMatch.name };
  if (isHealth) return { type: 'health', serviceId: bestMatch.id, serviceName: bestMatch.name };
  if (isDeps) return { type: 'dependencies', serviceId: bestMatch.id, serviceName: bestMatch.name };

  return { type: 'general' };
}

async function fetchIntentContext(intent: QueryIntent, keywords: string[]) {
  const kws = keywords.length ? keywords : ['service'];

  if (intent.type === 'impact') {
    const impactRows = dedupeImpactResults((await runQuery(`
      MATCH path = (source:Service {id: $id})<-[:DEPENDS_ON*1..5]-(affected)
      WHERE ${SERVICE_ONLY_FILTER.replace('s.', 'affected.')}
        AND (affected:Service OR affected:API)
      WITH affected,
           length(path) AS hops,
           [r IN relationships(path) | r.criticality] AS criticality_chain
      OPTIONAL MATCH (affected)<-[:OWNS]-(owner)
      RETURN affected.id   AS serviceId,
             affected.name AS serviceName,
             hops          AS depth,
             CASE WHEN 'high' IN criticality_chain THEN 'HIGH'
                  WHEN hops = 1 THEN 'MEDIUM'
                  ELSE 'LOW' END AS riskLevel,
             collect(owner.name) AS owners
      ORDER BY hops ASC
    `, { id: intent.serviceId })) as any[]);

    const sourceRows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)<-[:OWNS]-(o)
      OPTIONAL MATCH (s)-[:DEPENDS_ON]->(dep)
      WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
      RETURN s, collect(DISTINCT o) AS owners, collect(DISTINCT dep) AS deps
    `, { id: intent.serviceId });

    return { graphNodes: sourceRows, impactRows, intent };
  }

  if (intent.type === 'ownership') {
    const ownerRows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)<-[o:OWNS]-(owner)
      RETURN s.name AS service,
             collect({ name: owner.name, email: owner.email, confidence: o.confidence_score, evidence: o.evidence_sources }) AS owners
    `, { id: intent.serviceId });

    const serviceRows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)<-[:OWNS]-(o)
      OPTIONAL MATCH (s)-[:DEPENDS_ON]->(dep)
      WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
      RETURN s, collect(DISTINCT o) AS owners, collect(DISTINCT dep) AS deps
    `, { id: intent.serviceId });

    return { graphNodes: serviceRows, ownerRows, intent };
  }

  if (intent.type === 'health') {
    const healthRows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      RETURN s.name AS name,
             s.health_score AS overall,
             s.ownership_score AS ownership,
             s.documentation_score AS documentation,
             s.dependency_risk_score AS dependency_risk,
             s.bus_factor_score AS bus_factor,
             s.test_coverage_score AS test_coverage
    `, { id: intent.serviceId });

    const serviceRows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)<-[:OWNS]-(o)
      RETURN s, collect(DISTINCT o) AS owners
    `, { id: intent.serviceId });

    return { graphNodes: serviceRows, healthRows, intent };
  }

  if (intent.type === 'dependencies') {
    const depRows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)-[d:DEPENDS_ON]->(dep)
      WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
      OPTIONAL MATCH (up:Service)-[u:DEPENDS_ON]->(s)
      WHERE coalesce(up.service_type, 'service') <> 'dependency' AND coalesce(up.is_dependency, false) = false
      RETURN s.name AS name,
             collect(DISTINCT { name: dep.name, criticality: d.criticality }) AS downstream,
             collect(DISTINCT { name: up.name, criticality: u.criticality }) AS upstream
    `, { id: intent.serviceId });

    const serviceRows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)<-[:OWNS]-(o)
      OPTIONAL MATCH (s)-[:DEPENDS_ON]->(dep)
      WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
      RETURN s, collect(DISTINCT o) AS owners, collect(DISTINCT dep) AS deps
    `, { id: intent.serviceId });

    return { graphNodes: serviceRows, depRows, intent };
  }

  // general: keyword-based service match
  const serviceContext = await runQuery(`
    MATCH (s:Service)
    WHERE ${SERVICE_ONLY_FILTER}
      AND ANY(kw IN $kws WHERE toLower(s.name) CONTAINS toLower(kw)
                             OR toLower(coalesce(s.domain,'')) CONTAINS toLower(kw))
    OPTIONAL MATCH (s)<-[:OWNS]-(o)
    OPTIONAL MATCH (s)-[:DEPENDS_ON]->(dep)
    WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
    RETURN s, collect(DISTINCT o) AS owners, collect(DISTINCT dep) AS deps
    LIMIT ${DEFAULT_SERVICE_LIMIT}
  `, { kws });

  const graphNodes = serviceContext.length > 0
    ? serviceContext
    : await runQuery(`MATCH (s:Service)
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)<-[:OWNS]-(o)
      OPTIONAL MATCH (s)-[:DEPENDS_ON]->(dep)
      WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
      RETURN s, collect(DISTINCT o) AS owners, collect(DISTINCT dep) AS deps LIMIT ${DEFAULT_SERVICE_LIMIT}`);

  return { graphNodes, intent };
}

aiRouter.post('/query', async (req, res, next) => {
  const start = Date.now();
  try {
    const role = getUserRoleFromRequest(req);
    const { query: rawQuery } = querySchema.parse(req.body);
    const userQuery = sanitizeQuery(rawQuery);
    const queryHash = createHash('sha256').update(userQuery).digest('hex');

    const cached = await query<{ response: object }>(
      `SELECT response FROM query_cache WHERE query_hash = $1 AND expires_at > NOW() LIMIT 1`,
      [queryHash]
    );
    if (cached.length > 0) {
      return res.json(cached[0].response);
    }

    const keywords = keywordsFrom(userQuery);
    const primaryKeyword = keywords[0] ?? userQuery;

    const provider = getAIProvider();

    // Detect question intent and fetch targeted graph data
    const intent = await detectIntent(userQuery);
    const intentContext = await fetchIntentContext(intent, keywords);
    const filteredGraphNodes = filterGraphNodesForRole(intentContext.graphNodes ?? [], role);
    const safeIntentContext = { ...intentContext, graphNodes: filteredGraphNodes };

    // Match Neo4j Document nodes by keyword
    const docNodes = await runQuery<{ d: Record<string, unknown> }>(`
      MATCH (d:Document)
      WHERE ANY(kw IN $kws WHERE toLower(d.title) CONTAINS toLower(kw)
                              OR toLower(coalesce(d.source_path,'')) CONTAINS toLower(kw))
      RETURN d
      LIMIT ${NEO4J_DOC_SEARCH_LIMIT}
    `, { kws: keywords.length ? keywords : [primaryKeyword] });

    // Vector search: embed the user query then find nearest document chunks.
    // Falls back to keyword search when embeddings are not yet populated.
    let pgDocChunks: Array<{ document_id: string; content: string }> = [];
    try {
      const queryEmbedding = await provider.createEmbedding(userQuery);
      if (queryEmbedding && queryEmbedding.length > 0) {
        const vectorLiteral = `[${queryEmbedding.join(',')}]`;
        pgDocChunks = await query<{ document_id: string; content: string }>(
          `SELECT document_id, content
           FROM document_chunks
           WHERE embedding IS NOT NULL
           ORDER BY embedding <=> $1::vector
           LIMIT ${VECTOR_SEARCH_LIMIT}`,
          [vectorLiteral]
        );
      }
    } catch {
      // Embedding call failed — fall through to keyword fallback below
    }

    // Keyword fallback: used when Ollama is unavailable or embeddings not yet populated
    if (pgDocChunks.length === 0) {
      pgDocChunks = await query<{ document_id: string; content: string }>(
        `SELECT document_id, content FROM document_chunks
         WHERE content ILIKE $1
         LIMIT ${KEYWORD_FALLBACK_LIMIT}`,
        [`%${primaryKeyword}%`]
      ).catch(() => []);
    }

    const rawDocChunks: Array<{ document_id: string; content: string; source_path?: string | null; classification?: string | null }> =
      pgDocChunks.length > 0
        ? pgDocChunks
        : docNodes.map((r) => ({
            document_id: String((r.d as any)?.id ?? ''),
            content: [
              (r.d as any)?.title ? `File: ${String((r.d as any).title)}` : '',
              (r.d as any)?.source_path ? `Path: ${String((r.d as any).source_path)}` : '',
              (r.d as any)?.classification ? `Classification: ${String((r.d as any).classification)}` : '',
            ].filter(Boolean).join('\n'),
            source_path: (r.d as any)?.source_path ? String((r.d as any).source_path) : null,
            classification: (r.d as any)?.classification ? String((r.d as any).classification) : 'internal',
          }));
    const documentChunks = filterDocumentChunksForRole(rawDocChunks, role).slice(0, FINAL_DOC_CHUNK_LIMIT);

    const aiResponse = await provider.generateResponse(userQuery, {
      graphNodes: filteredGraphNodes,
      documentChunks,
      intentContext: safeIntentContext,
    });

    const response = {
      ...aiResponse,
      duration_ms: Date.now() - start,
    };

    await query(
      `INSERT INTO query_cache (query_hash, query_text, response, provider, model)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (query_hash) DO NOTHING`,
      [queryHash, userQuery, JSON.stringify(response), provider.name, provider.model]
    ).catch((e) => logger.warn('Cache write failed', { e }));

    res.json(response);
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors });
    if (err instanceof Error && (err as any).status === 400) return res.status(400).json({ error: (err as Error).message });
    next(err);
  }
});

// Bust AI query cache — call after connector sync completes to avoid stale answers
aiRouter.post('/cache/clear', async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    const result = await query(`DELETE FROM query_cache WHERE expires_at < NOW() OR created_at < NOW() - INTERVAL '1 minute'`);
    logger.info('AI cache cleared', { rowCount: (result as any).rowCount ?? 0 });
    res.json({ cleared: true, rowCount: (result as any).rowCount ?? 0 });
  } catch (err) { next(err); }
});

import { Router, Request, Response, NextFunction } from 'express';
import { runQuery, neo4jInt } from '../lib/neo4j';
import { query as pgQuery } from '../lib/postgres';
import { calculateOwnershipConfidence } from '../lib/ownership';
import { dedupeImpactResults } from '../lib/impact';

export const servicesRouter = Router();

const MAX_LIMIT = 500;
export const SERVICE_ONLY_FILTER = `coalesce(s.service_type, 'service') <> 'dependency' AND coalesce(s.is_dependency, false) = false`;

export function buildServiceLookupCandidates(rawId: string): string[] {
  const id = String(rawId ?? '').trim();
  if (!id) return [];

  const normalized = new Set<string>();
  const variants = [id, decodeURIComponent(id).replace(/\+/g, ' ')];

  for (const value of variants) {
    if (!value) continue;

    const trimmed = value.trim();
    const directVariants = new Set<string>([
      trimmed,
      trimmed.replace(/:service$/i, ''),
      trimmed.replace(/^github:/i, 'github/'),
      trimmed.replace(/^local:/i, 'local/'),
      trimmed.replace(/^github\//i, ''),
      trimmed.replace(/^local\//i, ''),
      trimmed.replace(/^(github|local):/i, ''),
      trimmed.replace(/^(github|local):/i, '').replace(/:service$/i, ''),
      trimmed.replace(/^github:/i, '').replace(/:service$/i, ''),
      trimmed.replace(/^local:/i, '').replace(/:service$/i, ''),
      trimmed.replace(/^github\//i, 'github:').replace(/$/, ':service'),
      trimmed.replace(/^local\//i, 'local:').replace(/$/, ':service'),
    ]);

    for (const candidate of directVariants) {
      if (!candidate) continue;
      const clean = candidate.trim();
      normalized.add(clean);
      normalized.add(clean.toLowerCase());
      normalized.add(clean.replace(/:service$/i, ''));
      normalized.add(clean.replace(/:service$/i, '').toLowerCase());
    }

    const slashSegment = trimmed.split('/').filter(Boolean).at(-1) ?? trimmed;
    const colonSegment = trimmed.split(':').filter(Boolean).at(-1) ?? trimmed;
    [slashSegment, colonSegment].forEach((segment) => {
      const clean = segment.replace(/:service$/i, '').trim();
      if (!clean) return;
      normalized.add(clean);
      normalized.add(clean.toLowerCase());
      normalized.add(`local:${clean}:service`);
      normalized.add(`local:${clean.toLowerCase()}:service`);
      normalized.add(`github:${clean}:service`);
      normalized.add(`github:${clean.toLowerCase()}:service`);
    });

    if (trimmed.includes('/')) {
      const repoName = trimmed.split('/').filter(Boolean).at(-1) ?? trimmed;
      const clean = repoName.replace(/:service$/i, '').trim();
      if (clean) {
        normalized.add(clean);
        normalized.add(clean.toLowerCase());
        normalized.add(`local:${clean}:service`);
        normalized.add(`local:${clean.toLowerCase()}:service`);
      }
    }

    if (trimmed.includes(':')) {
      const serviceName = trimmed.split(':').filter(Boolean).at(-1) ?? trimmed;
      if (serviceName !== 'service') {
        const clean = serviceName.replace(/:service$/i, '').trim();
        if (clean) {
          normalized.add(clean);
          normalized.add(clean.toLowerCase());
        }
      }
    }
  }

  const unique = Array.from(normalized).filter((value) => value && value.trim() !== 'service');
  return unique;
}

export function buildServiceFilters(options: {
  q?: string;
  domain?: string;
  includeDependencies?: boolean;
} = {}) {
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};

  if (!options.includeDependencies) {
    clauses.push("coalesce(s.service_type, 'service') <> 'dependency' AND coalesce(s.is_dependency, false) = false");
  }

  const normalizedDomain = (options.domain ?? '').trim();
  if (normalizedDomain) {
    clauses.push('s.domain = $domain');
    params.domain = normalizedDomain;
  }

  const normalizedQuery = (options.q ?? '').trim();
  if (normalizedQuery) {
    clauses.push('toLower(coalesce(s.name, \"\")) CONTAINS toLower($search)');
    params.search = normalizedQuery;
  }

  return { clauses, params };
}

function parsePagination(limitStr: string, offsetStr: string): { limit: number; offset: number } | null {
  const limit = parseInt(limitStr, 10);
  const offset = parseInt(offsetStr, 10);
  if (!Number.isFinite(limit) || limit < 1) return null;
  if (!Number.isFinite(offset) || offset < 0) return null;
  return { limit: Math.min(limit, MAX_LIMIT), offset };
}

servicesRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      domain,
      q,
      limit: limitStr = '50',
      offset: offsetStr = '0',
      includeDependencies = 'false',
    } = req.query as Record<string, string>;
    const pagination = parsePagination(limitStr, offsetStr);
    if (!pagination) {
      res.status(400).json({ error: 'limit must be a positive integer (max 500) and offset must be >= 0' });
      return;
    }

    const params: Record<string, unknown> = {
      limit: neo4jInt(pagination.limit),
      offset: neo4jInt(pagination.offset),
    };
    const includeDeps = String(includeDependencies).toLowerCase() === 'true';
    const filters = buildServiceFilters({ q, domain, includeDependencies: includeDeps });
    Object.assign(params, filters.params);

    let cypher = `MATCH (s:Service)`;
    if (filters.clauses.length) {
      cypher += ` WHERE ${filters.clauses.join(' AND ')}`;
    }
    cypher += ` RETURN s ORDER BY coalesce(s.health_score, 50) ASC SKIP $offset LIMIT $limit`;
    const services = await runQuery<{ s: Record<string, unknown> }>(cypher, params);
    res.json({ data: services.map((r) => r.s), total: services.length });
  } catch (err) { next(err); }
});

// Aggregate daily avg health score across all services for the last 28 days
// Must be registered before /:id routes so "health" is not captured as a param
servicesRouter.get('/health/trend', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await pgQuery<{ day: string; avg_score: number; service_count: number }>(
      `SELECT
         DATE_TRUNC('day', recorded_at)::date::text AS day,
         ROUND(AVG(score))::int                     AS avg_score,
         COUNT(DISTINCT service_id)::int            AS service_count
       FROM health_score_history
       WHERE recorded_at >= NOW() - INTERVAL '28 days'
       GROUP BY DATE_TRUNC('day', recorded_at)
       ORDER BY day ASC`
    );
    res.json(rows);
  } catch (err) { next(err); }
});

servicesRouter.get('/*/ownership', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const servicePath = decodeURIComponent(String((req.params as any)[0] ?? '')).trim();
    const lookupId = servicePath || req.path.replace(/^\/api\/v1\/services\//, '').replace(/\/ownership$/, '');
    const lookupIds = buildServiceLookupCandidates(lookupId);
    const rows = await runQuery(`
      MATCH (s:Service)
      WHERE s.id IN $ids OR toLower(s.name) = toLower($name) OR toLower(s.name) = toLower($slug)
      OPTIONAL MATCH (s)<-[o:OWNS]-(owner)
      RETURN s.name AS service,
             owner,
             o.confidence_score AS confidence,
             o.evidence_sources AS evidence
    `, {
      ids: lookupIds,
      name: lookupIds[0] ?? '',
      slug: lookupIds[lookupIds.length - 1] ?? '',
    });
    res.json(rows);
  } catch (err) { next(err); }
});

servicesRouter.post('/*/ownership', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const servicePath = decodeURIComponent(String((req.params as any)[0] ?? '')).trim();
    const lookupId = servicePath || req.path.replace(/^\/api\/v1\/services\//, '').replace(/\/ownership$/, '');
    const lookupIds = buildServiceLookupCandidates(lookupId);
    const ownerName = String(req.body?.owner_name ?? req.body?.name ?? '').trim();
    const ownerEmail = String(req.body?.owner_email ?? req.body?.email ?? '').trim();
    const evidence = Array.isArray(req.body?.evidence) ? req.body.evidence.map(String) : ['Manual assignment'];
    const computedConfidence = calculateOwnershipConfidence({
      hasCodeowners: evidence.some((value: string) => /codeowners/i.test(value)),
      topCommitterMatch: evidence.some((value: string) => /commit|committer/i.test(value)),
      prReviewMajorityMatch: evidence.some((value: string) => /pr|review/i.test(value)),
      teamMetadataMatch: evidence.some((value: string) => /team|org|owner/i.test(value)),
    });
    const confidence = Number.isFinite(Number(req.body?.confidence))
      ? Math.max(0, Math.min(100, Number(req.body.confidence)))
      : computedConfidence;
    if (!ownerName) { res.status(400).json({ error: 'owner_name is required' }); return; }

    const ownerKey = `manual:${ownerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

    const rows = await runQuery(`
      MATCH (s:Service)
      WHERE s.id IN $ids OR toLower(s.name) = toLower($name) OR toLower(s.name) = toLower($slug)
      WITH s
      MERGE (e:Engineer {id: $ownerKey})
      SET e.name = $ownerName,
          e.email = coalesce($ownerEmail, e.email)
      MERGE (e)-[o:OWNS]->(s)
      SET o.confidence_score = $confidence,
          o.evidence_sources = $evidence
      RETURN s.name AS service, e.name AS owner, o.confidence_score AS confidence, o.evidence_sources AS evidence
    `, {
      ids: lookupIds,
      name: lookupIds[0] ?? '',
      slug: lookupIds[lookupIds.length - 1] ?? '',
      ownerKey,
      ownerName,
      ownerEmail: ownerEmail || null,
      confidence,
      evidence,
    });
    res.json(rows[0] ?? { service: lookupId, owner: ownerName, confidence, evidence });
  } catch (err) { next(err); }
});

servicesRouter.patch('/*/ownership/:ownerId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const servicePath = decodeURIComponent(String((req.params as any)[0] ?? '')).trim();
    const lookupId = servicePath || req.path.replace(/^\/api\/v1\/services\//, '').replace(/\/ownership\/.+$/, '');
    const lookupIds = buildServiceLookupCandidates(lookupId);
    const ownerId = String(req.params.ownerId ?? '').trim();
    const evidence = Array.isArray(req.body?.evidence) ? req.body.evidence.map(String) : ['Manual assignment'];
    const computedConfidence = calculateOwnershipConfidence({
      hasCodeowners: evidence.some((value: string) => /codeowners/i.test(value)),
      topCommitterMatch: evidence.some((value: string) => /commit|committer/i.test(value)),
      prReviewMajorityMatch: evidence.some((value: string) => /pr|review/i.test(value)),
      teamMetadataMatch: evidence.some((value: string) => /team|org|owner/i.test(value)),
    });
    const confidence = Number.isFinite(Number(req.body?.confidence))
      ? Math.max(0, Math.min(100, Number(req.body.confidence)))
      : computedConfidence;
    if (!ownerId) { res.status(400).json({ error: 'ownerId is required' }); return; }

    const rows = await runQuery(`
      MATCH (s:Service)
      WHERE s.id IN $ids OR toLower(s.name) = toLower($name) OR toLower(s.name) = toLower($slug)
      WITH s
      MATCH (e {id: $ownerId})-[o:OWNS]->(s)
      SET o.confidence_score = $confidence,
          o.evidence_sources = $evidence
      RETURN s.name AS service, e.name AS owner, o.confidence_score AS confidence, o.evidence_sources AS evidence
    `, {
      ids: lookupIds,
      name: lookupIds[0] ?? '',
      slug: lookupIds[lookupIds.length - 1] ?? '',
      ownerId,
      confidence,
      evidence,
    });
    if (!rows.length) { res.status(404).json({ error: 'Ownership mapping not found' }); return; }
    res.json(rows[0]);
  } catch (err) { next(err); }
});

servicesRouter.delete('/*/ownership/:ownerId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const servicePath = decodeURIComponent(String((req.params as any)[0] ?? '')).trim();
    const lookupId = servicePath || req.path.replace(/^\/api\/v1\/services\//, '').replace(/\/ownership\/.+$/, '');
    const lookupIds = buildServiceLookupCandidates(lookupId);
    const ownerId = String(req.params.ownerId ?? '').trim();
    if (!ownerId) { res.status(400).json({ error: 'ownerId is required' }); return; }

    const rows = await runQuery(`
      MATCH (s:Service)
      WHERE s.id IN $ids OR toLower(s.name) = toLower($name) OR toLower(s.name) = toLower($slug)
      WITH s
      MATCH (e)-[o:OWNS]->(s)
      WHERE e.id = $ownerId
      DELETE o
      RETURN count(o) AS deleted
    `, {
      ids: lookupIds,
      name: lookupIds[0] ?? '',
      slug: lookupIds[lookupIds.length - 1] ?? '',
      ownerId,
    });
    res.json({ deleted: Number(rows[0]?.deleted ?? 0) });
  } catch (err) { next(err); }
});

servicesRouter.get('/:id/impact', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await runQuery(`
      MATCH path = (source:Service {id: $id})<-[:DEPENDS_ON*1..5]-(affected)
      WHERE ${SERVICE_ONLY_FILTER.replaceAll('s.', 'affected.')}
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
    `, { id: req.params.id });
    res.json(dedupeImpactResults((rows ?? []) as any[]));
  } catch (err) { next(err); }
});

servicesRouter.get('/:id/dependencies', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await runQuery(`
      MATCH (s:Service {id: $id})
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)-[d:DEPENDS_ON]->(dep)
      WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
      OPTIONAL MATCH (up)-[u:DEPENDS_ON]->(s)
      WHERE coalesce(up.service_type, 'service') <> 'dependency' AND coalesce(up.is_dependency, false) = false
      RETURN collect(DISTINCT {node: dep, rel: d}) AS downstream,
             collect(DISTINCT {node: up,  rel: u}) AS upstream
    `, { id: req.params.id });
    const raw = rows[0] as { downstream: unknown[]; upstream: unknown[] } | undefined;
    // Filter out null-node entries produced by OPTIONAL MATCH with no results
    const filterNulls = (arr: unknown[]) =>
      (arr ?? []).filter((e: any) => e?.node != null);
    res.json({
      downstream: filterNulls(raw?.downstream ?? []),
      upstream: filterNulls(raw?.upstream ?? []),
    });
  } catch (err) { next(err); }
});

servicesRouter.get('/:id/health', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await runQuery(`
      MATCH (s:Service {id: $id})
      RETURN s.health_score AS overall, s.name AS name
    `, { id: req.params.id });
    if (!rows.length) { res.status(404).json({ error: 'Not found' }); return; }
    res.json(rows[0]);
  } catch (err) { next(err); }
});

servicesRouter.get('/:id(*)', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lookupId = decodeURIComponent(String(req.params.id ?? '')).trim();
    const lookupIds = buildServiceLookupCandidates(lookupId);
    const rows = await runQuery(`
      MATCH (s:Service)
      WHERE s.id IN $ids OR toLower(s.name) = toLower($name) OR toLower(s.name) = toLower($slug)
      WITH s
      WHERE ${SERVICE_ONLY_FILTER}
      OPTIONAL MATCH (s)<-[:OWNS]-(owner)
      OPTIONAL MATCH (s)-[:DEPENDS_ON]->(dep)
      WHERE coalesce(dep.service_type, 'service') <> 'dependency' AND coalesce(dep.is_dependency, false) = false
      OPTIONAL MATCH (upstream)-[:DEPENDS_ON]->(s)
      WHERE coalesce(upstream.service_type, 'service') <> 'dependency' AND coalesce(upstream.is_dependency, false) = false
      RETURN s,
             collect(DISTINCT owner) AS owners,
             collect(DISTINCT dep)   AS downstream,
             collect(DISTINCT upstream) AS upstream
    `, {
      ids: lookupIds,
      name: lookupIds[0] ?? '',
      slug: lookupIds[lookupIds.length - 1] ?? '',
    });
    if (!rows.length) { res.status(404).json({ error: 'Service not found' }); return; }
    res.json(rows[0]);
  } catch (err) { next(err); }
});

import { Router, Request, Response, NextFunction } from 'express';
import { runQuery, neo4jInt } from '../lib/neo4j';
import { query as pgQuery } from '../lib/postgres';

export const servicesRouter = Router();

const MAX_LIMIT = 500;

function parsePagination(limitStr: string, offsetStr: string): { limit: number; offset: number } | null {
  const limit = parseInt(limitStr, 10);
  const offset = parseInt(offsetStr, 10);
  if (!Number.isFinite(limit) || limit < 1) return null;
  if (!Number.isFinite(offset) || offset < 0) return null;
  return { limit: Math.min(limit, MAX_LIMIT), offset };
}

servicesRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { domain, limit: limitStr = '50', offset: offsetStr = '0' } = req.query as Record<string, string>;
    const pagination = parsePagination(limitStr, offsetStr);
    if (!pagination) {
      res.status(400).json({ error: 'limit must be a positive integer (max 500) and offset must be >= 0' });
      return;
    }
    const params: Record<string, unknown> = {
      limit: neo4jInt(pagination.limit),
      offset: neo4jInt(pagination.offset),
    };
    let cypher = `MATCH (s:Service)`;
    if (domain) {
      cypher += ` WHERE s.domain = $domain`;
      params.domain = domain;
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

servicesRouter.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await runQuery(`
      MATCH (s:Service {id: $id})
      OPTIONAL MATCH (s)<-[:OWNS]-(owner)
      OPTIONAL MATCH (s)-[:DEPENDS_ON]->(dep)
      OPTIONAL MATCH (upstream)-[:DEPENDS_ON]->(s)
      RETURN s,
             collect(DISTINCT owner) AS owners,
             collect(DISTINCT dep)   AS downstream,
             collect(DISTINCT upstream) AS upstream
    `, { id: req.params.id });
    if (!rows.length) { res.status(404).json({ error: 'Service not found' }); return; }
    res.json(rows[0]);
  } catch (err) { next(err); }
});

servicesRouter.get('/:id/ownership', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await runQuery(`
      MATCH (s:Service {id: $id})
      OPTIONAL MATCH (s)<-[o:OWNS]-(owner)
      RETURN s.name AS service,
             owner,
             o.confidence_score AS confidence,
             o.evidence_sources AS evidence
    `, { id: req.params.id });
    res.json(rows);
  } catch (err) { next(err); }
});

servicesRouter.get('/:id/impact', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await runQuery(`
      MATCH path = (source:Service {id: $id})<-[:DEPENDS_ON*1..5]-(affected)
      WHERE affected:Service OR affected:API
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
    res.json(rows);
  } catch (err) { next(err); }
});

servicesRouter.get('/:id/dependencies', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rows = await runQuery(`
      MATCH (s:Service {id: $id})
      OPTIONAL MATCH (s)-[d:DEPENDS_ON]->(dep)
      OPTIONAL MATCH (up)-[u:DEPENDS_ON]->(s)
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

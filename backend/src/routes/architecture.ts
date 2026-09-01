import { Router } from 'express';
import { runQuery } from '../lib/neo4j';

export const architectureRouter = Router();

const SERVICE_ONLY_FILTER = `coalesce(s.service_type, 'service') <> 'dependency' AND coalesce(s.is_dependency, false) = false`;

// A cycle A->B->C->A is found once per starting node (rotations of the same cycle).
// Collapse rotations so each distinct cycle is reported only once.
function dedupeCycleRotations<T extends { cycle: string[] }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const row of rows) {
    const key = [...new Set(row.cycle)].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(row);
  }
  return result;
}

architectureRouter.get('/risks', async (_req, res, next) => {
  try {
    const circularRaw = await runQuery<{ cycle: string[]; length: number }>(`
      MATCH path = (s:Service)-[:DEPENDS_ON*2..10]->(s)
      WHERE ${SERVICE_ONLY_FILTER}
        AND length(path) > 1
      WITH [n IN nodes(path) | n.name] AS cycle
      RETURN DISTINCT cycle, size(cycle) AS length
      ORDER BY length ASC LIMIT 20
    `);
    const circular = dedupeCycleRotations(circularRaw);
    const orphans = await runQuery(`
      MATCH (s:Service)
      WHERE ${SERVICE_ONLY_FILTER}
        AND NOT (s)<-[:DEPENDS_ON]-() AND NOT ()-[:OWNS]->(s)
      RETURN s.id AS id, s.name AS name, s.domain AS domain
    `);
    const unowned = await runQuery(`
      MATCH (s:Service)
      WHERE ${SERVICE_ONLY_FILTER}
        AND NOT ()-[:OWNS]->(s)
      RETURN s.id AS id, s.name AS name
    `);
    res.json({ circularDependencies: circular, orphanServices: orphans, unownedServices: unowned });
  } catch (err) { next(err); }
});

architectureRouter.get('/circular-deps', async (_req, res, next) => {
  try {
    const rows = await runQuery<{ cycle: string[]; cycleLength: number }>(`
      MATCH path = (s:Service)-[:DEPENDS_ON*2..10]->(s)
      WHERE ${SERVICE_ONLY_FILTER}
        AND length(path) > 1
      WITH [n IN nodes(path) | n.name] AS cycle, length(path) AS cycleLength
      RETURN DISTINCT cycle, cycleLength ORDER BY cycleLength ASC LIMIT 50
    `);
    res.json(dedupeCycleRotations(rows));
  } catch (err) { next(err); }
});

architectureRouter.get('/orphans', async (_req, res, next) => {
  try {
    const rows = await runQuery(`
      MATCH (s:Service)
      WHERE ${SERVICE_ONLY_FILTER}
        AND NOT (s)<-[:DEPENDS_ON]-() AND NOT ()-[:OWNS]->(s)
      RETURN s.id AS id, s.name AS name, s.domain AS domain, s.health_score AS healthScore
    `);
    res.json(rows);
  } catch (err) { next(err); }
});

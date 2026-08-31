import { Router } from 'express';
import { runQuery } from '../lib/neo4j';

export const repositoriesRouter = Router();

repositoriesRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await runQuery<{ r: Record<string, unknown> }>(`MATCH (r:Repository) RETURN r ORDER BY r.name LIMIT 100`);
    res.json({ data: rows.map((r) => r.r) });
  } catch (err) { next(err); }
});

repositoriesRouter.get('/:id/ownership', async (req, res, next) => {
  try {
    const rows = await runQuery(`
      MATCH (r:Repository {id: $id})
      OPTIONAL MATCH (r)<-[o:OWNS]-(owner)
      RETURN r.name AS repo, owner, o.confidence_score AS confidence, o.evidence_sources AS evidence
    `, { id: req.params.id });
    res.json(rows);
  } catch (err) { next(err); }
});

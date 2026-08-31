import { Router } from 'express';
import { query } from '../lib/postgres';

export const connectorsRouter = Router();

connectorsRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await query(`SELECT * FROM connectors ORDER BY created_at DESC`);
    res.json(rows);
  } catch (err) { next(err); }
});

connectorsRouter.post('/', async (req, res, next) => {
  try {
    const { name, type, config: cfg, sync_interval_minutes } = req.body;
    const rows = await query(
      `INSERT INTO connectors (name, type, config, sync_interval_minutes)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [name, type, JSON.stringify(cfg), sync_interval_minutes ?? 60]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

connectorsRouter.post('/:id/sync', async (req, res, next) => {
  try {
    const connectorId = req.params.id;
    const mode = req.body.mode ?? 'incremental';

    const activeJobs = await query(
      `SELECT * FROM sync_jobs
       WHERE connector_id = $1 AND status IN ('pending', 'running')
       ORDER BY started_at DESC NULLS LAST, completed_at DESC NULLS LAST
       LIMIT 1`,
      [connectorId]
    );

    if (activeJobs.length > 0) {
      return res.status(202).json(activeJobs[0]);
    }

    const rows = await query(
      `INSERT INTO sync_jobs (connector_id, status, mode) VALUES ($1, 'pending', $2) RETURNING *`,
      [connectorId, mode]
    );
    res.status(202).json(rows[0]);
  } catch (err) { next(err); }
});

connectorsRouter.get('/:id/jobs', async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT * FROM sync_jobs WHERE connector_id = $1 ORDER BY started_at DESC LIMIT 20`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

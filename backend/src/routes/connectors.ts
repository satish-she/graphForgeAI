import { Router } from 'express';
import { query } from '../lib/postgres';
import { logAuditEvent } from '../lib/audit';

export const connectorsRouter = Router();

connectorsRouter.get('/', async (req, res, next) => {
  try {
    const rows = await query(`SELECT * FROM connectors ORDER BY created_at DESC`);
    await logAuditEvent({
      action: 'read',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'connector',
      resource_id: 'list',
    });
    res.json(rows);
  } catch (err) { next(err); }
});

connectorsRouter.post('/', async (req, res, next) => {
  try {
    const { name, type, config: cfg, sync_interval_minutes } = req.body;
    if (!name || !type) {
      return res.status(400).json({ error: 'Connector name and type are required.' });
    }

    const existing = await query(
      `SELECT id FROM connectors WHERE lower(name) = lower($1) AND enabled = true LIMIT 1`,
      [String(name).trim()]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'A connector with this name already exists. Use a unique name or re-enable the existing connector.' });
    }

    const rows = await query(
      `INSERT INTO connectors (name, type, config, sync_interval_minutes)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [String(name).trim(), type, JSON.stringify(cfg ?? {}), sync_interval_minutes ?? 60]
    );
    await logAuditEvent({
      action: 'create',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'connector',
      resource_id: String(rows[0]?.id ?? String(name).trim()),
    });
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

connectorsRouter.patch('/:id', async (req, res, next) => {
  try {
    const connectorId = req.params.id;
    const { enabled, sync_interval_minutes, config, name, type } = req.body ?? {};

    const rows = await query(
      `UPDATE connectors
       SET name = COALESCE($1, name),
           type = COALESCE($2, type),
           config = COALESCE($3::jsonb, config),
           sync_interval_minutes = COALESCE($4, sync_interval_minutes),
           enabled = COALESCE($5, enabled),
           last_sync_status = CASE
             WHEN $5 = false THEN 'disabled'
             WHEN $5 = true THEN 'enabled'
             ELSE last_sync_status
           END
       WHERE id = $6
       RETURNING *`,
      [name ?? null, type ?? null, config ? JSON.stringify(config) : null, sync_interval_minutes ?? null, enabled ?? null, connectorId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Connector not found.' });
    }
    await logAuditEvent({
      action: 'update',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'connector',
      resource_id: connectorId,
    });
    res.json(rows[0]);
  } catch (err) { next(err); }
});

connectorsRouter.delete('/:id', async (req, res, next) => {
  try {
    const rows = await query(
      `UPDATE connectors
       SET enabled = false,
           last_sync_status = 'disabled'
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Connector not found.' });
    }
    await logAuditEvent({
      action: 'delete',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'connector',
      resource_id: req.params.id,
    });
    res.json({ message: 'Connector disabled and removed from active syncs.', connector: rows[0] });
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
      await logAuditEvent({
        action: 'sync',
        user: req.user,
        request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
        resource_type: 'connector',
        resource_id: connectorId,
      });
      return res.status(202).json(activeJobs[0]);
    }

    const rows = await query(
      `INSERT INTO sync_jobs (connector_id, status, mode) VALUES ($1, 'pending', $2) RETURNING *`,
      [connectorId, mode]
    );
    await logAuditEvent({
      action: 'sync',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'connector',
      resource_id: connectorId,
    });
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

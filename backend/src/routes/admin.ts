import { Router, Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { query } from '../lib/postgres';
import { config } from '../config';
import { signDemoToken } from '../auth';
import { logAuditEvent } from '../lib/audit';

export const adminRouter = Router();

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, config.auth.jwt.secret) as { role?: string };
    if (payload.role !== 'admin') {
      res.status(403).json({ error: 'Admin role required' });
      return;
    }
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Demo-mode only: vends a short-lived admin JWT so the UI can call authenticated endpoints
// without a login flow. Only available when AUTH_MODE=local_jwt.
adminRouter.get('/demo-token', (req, res) => {
  if (config.auth.mode !== 'local_jwt') {
    res.status(404).json({ error: 'Not available' });
    return;
  }
  void logAuditEvent({
    action: 'demo_token',
    user: req.user,
    request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
    resource_type: 'admin',
    resource_id: 'demo-token',
  });
  res.json({ token: signDemoToken() });
});

adminRouter.get('/users', requireAuth, async (req, res, next) => {
  try {
    const rows = await query(`SELECT id, email, display_name, role, created_at, last_login_at FROM users ORDER BY created_at DESC`);
    await logAuditEvent({
      action: 'read',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'admin',
      resource_id: 'users',
    });
    res.json(rows);
  } catch (err) { next(err); }
});

adminRouter.post('/users/:id/role', requireAuth, async (req, res, next) => {
  try {
    const { role } = req.body;
    const validRoles = ['admin', 'engineer', 'readonly'];
    if (!validRoles.includes(role)) {
      res.status(400).json({ error: `role must be one of: ${validRoles.join(', ')}` });
      return;
    }
    const rows = await query(
      `UPDATE users SET role = $1 WHERE id = $2 RETURNING id, email, role`,
      [role, req.params.id]
    );
    if (!rows.length) { res.status(404).json({ error: 'User not found' }); return; }
    await logAuditEvent({
      action: 'role_update',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'user',
      resource_id: req.params.id,
    });
    res.json(rows[0]);
  } catch (err) { next(err); }
});

adminRouter.get('/audit', requireAuth, async (req, res, next) => {
  try {
    const limitRaw = parseInt((req.query.limit as string) ?? '50', 10);
    const offsetRaw = parseInt((req.query.offset as string) ?? '0', 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 50;
    const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;
    const rows = await query(
      `SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    await logAuditEvent({
      action: 'audit_read',
      user: req.user,
      request: { method: req.method, path: req.path, originalUrl: req.originalUrl, ip: req.ip, session_id: req.headers['x-session-id'] as string | undefined },
      resource_type: 'admin',
      resource_id: 'audit',
    });
    res.json(rows);
  } catch (err) { next(err); }
});

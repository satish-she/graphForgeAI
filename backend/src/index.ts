import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { logger } from './lib/logger';
import { neo4jDriver } from './lib/neo4j';
import { pgPool, query } from './lib/postgres';
import { servicesRouter } from './routes/services';
import { repositoriesRouter } from './routes/repositories';
import { architectureRouter } from './routes/architecture';
import { traceabilityRouter } from './routes/traceability';
import { aiRouter } from './routes/ai';
import { connectorsRouter } from './routes/connectors';
import { adminRouter } from './routes/admin';
import { createAuthMiddleware } from './auth';
import { logAuditEvent } from './lib/audit';

const app = express();
const authMiddleware = createAuthMiddleware({ publicPaths: ['/api/v1/health', '/api/v1/admin/demo-token'] });

async function ensureDemoUsers() {
  try {
    const rows = await query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM users`);
    const count = Number(rows[0]?.count ?? 0);
    if (count > 0) {
      return;
    }

    const demoUsers = [
      { email: 'admin@graphforge.demo', display_name: 'Admin User', role: 'admin' },
      { email: 'engineer@graphforge.demo', display_name: 'Engineer User', role: 'engineer' },
    ];

    for (const user of demoUsers) {
      await query(
        `INSERT INTO users (email, display_name, role) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING`,
        [user.email, user.display_name, user.role]
      );
    }

    logger.info('Seeded demo users for local_jwt auth mode');
  } catch (error) {
    logger.warn('Unable to seed demo users', { error });
  }
}

app.use(helmet());
app.use(cors({ origin: config.corsOrigins }));
app.use(express.json({ limit: '10mb' }));
app.use(rateLimit({ windowMs: 60_000, max: 200 }));

app.get('/api/v1/health', async (_req, res) => {
  const neo4jOk = await neo4jDriver.verifyConnectivity().then(() => true).catch(() => false);
  const pgOk = await pgPool.query('SELECT 1').then(() => true).catch(() => false);
  res.json({
    status: neo4jOk && pgOk ? 'ok' : 'degraded',
    neo4j: neo4jOk,
    postgres: pgOk,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/v1/dashboard', async (_req, res) => {
  const session = neo4jDriver.session();
  try {
    const result = await session.run(`
      MATCH (s:Service) WITH count(s) AS totalServices
      OPTIONAL MATCH (s:Service)<-[:OWNS]-(o) WHERE o IS NOT NULL
      WITH totalServices, count(DISTINCT s) AS ownedServices
      RETURN totalServices, ownedServices
    `);
    const row = result.records[0];
    res.json({
      totalServices: row?.get('totalServices')?.toNumber() ?? 0,
      ownedServices: row?.get('ownedServices')?.toNumber() ?? 0,
    });
  } finally {
    await session.close();
  }
});

app.use((req, _res, next) => {
  const start = Date.now();
  const originalEnd = _res.end.bind(_res);
  _res.end = function (...args: any[]) {
    const duration_ms = Date.now() - start;
    if (req.user && req.originalUrl) {
      void logAuditEvent({
        action: req.method.toLowerCase(),
        user: req.user,
        request: {
          method: req.method,
          path: req.path,
          originalUrl: req.originalUrl,
          ip: req.ip,
          session_id: req.headers['x-session-id'] as string | undefined,
        },
        details: { duration_ms },
      });
    }
    return originalEnd(...args);
  };
  next();
});

app.use('/api/v1/services', authMiddleware, servicesRouter);
app.use('/api/v1/repositories', authMiddleware, repositoriesRouter);
app.use('/api/v1/architecture', authMiddleware, architectureRouter);
app.use('/api/v1/traceability', authMiddleware, traceabilityRouter);
app.use('/api/v1/ai', authMiddleware, aiRouter);
app.use('/api/v1/connectors', authMiddleware, connectorsRouter);
app.use('/api/v1/admin', authMiddleware, adminRouter);

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error('Unhandled error', { err });
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(config.port, async () => {
  await ensureDemoUsers();
  logger.info(`GraphForge AI API running on port ${config.port}`);
});

export default app;

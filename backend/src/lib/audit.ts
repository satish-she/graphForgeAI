import type { QueryResult } from 'pg';

export type AuditUser = {
  sub?: string;
  email?: string;
  role?: 'admin' | 'engineer' | 'readonly';
};

export type AuditInsertFn = (sql: string, params: any[]) => Promise<QueryResult | unknown[]>;

export function buildAuditResource(path: string): { resource_type: string; resource_id: string } {
  const sanitized = (path || '').split('?')[0];
  const normalized = sanitized.replace(/^\/+|\/+$/g, '');

  if (!normalized) {
    return { resource_type: 'unknown', resource_id: 'unknown' };
  }

  if (/^api\/v1\/services\//i.test(normalized)) {
    const serviceId = normalized.replace(/^api\/v1\/services\//i, '');
    return { resource_type: 'service', resource_id: serviceId || 'service' };
  }

  if (/^api\/v1\/repositories\//i.test(normalized)) {
    const repoId = normalized.replace(/^api\/v1\/repositories\//i, '');
    return { resource_type: 'repository', resource_id: repoId || 'repository' };
  }

  if (/^api\/v1\/connectors\//i.test(normalized)) {
    const connectorId = normalized.replace(/^api\/v1\/connectors\//i, '').split('/')[0] || 'connector';
    return { resource_type: 'connector', resource_id: connectorId };
  }

  if (/^api\/v1\/admin\//i.test(normalized)) {
    return { resource_type: 'admin', resource_id: normalized.replace(/^api\/v1\/admin\//i, '') || 'admin' };
  }

  if (/^api\/v1\/ai\//i.test(normalized)) {
    return { resource_type: 'ai', resource_id: normalized.replace(/^api\/v1\/ai\//i, '') || 'ai' };
  }

  return { resource_type: 'endpoint', resource_id: normalized };
}

export async function logAuditEvent(params: {
  action: string;
  resource_type?: string;
  resource_id?: string;
  user?: AuditUser;
  request?: { method?: string; path?: string; originalUrl?: string; ip?: string; session_id?: string };
  insert?: AuditInsertFn;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details?: Record<string, any>;
}): Promise<{ action: string; resource_type?: string; resource_id?: string }> {
  const resource = {
    resource_type: params.resource_type ?? buildAuditResource(params.request?.originalUrl ?? params.request?.path ?? '').resource_type,
    resource_id: params.resource_id ?? buildAuditResource(params.request?.originalUrl ?? params.request?.path ?? '').resource_id,
  };

  const query = `
    INSERT INTO audit_log (
      user_id,
      action,
      resource_type,
      resource_id,
      ip_address,
      session_id,
      duration_ms
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)
  `;

  const userId = params.user?.sub ?? null;
  const insertFn = params.insert ?? (async (sql: string, values: any[]) => {
    const { query: pgQuery } = await import('../lib/postgres');
    return pgQuery(sql, values);
  });

  try {
    await insertFn(query, [
      userId,
      params.action,
      resource.resource_type,
      resource.resource_id,
      params.request?.ip ?? null,
      params.request?.session_id ?? null,
      params.details?.duration_ms ?? null,
    ]);
  } catch (error) {
    // Do not fail request execution if audit logging is unavailable,
    // but keep the event in structured logs for diagnostics.
    console.warn('Audit logging failed', { error, action: params.action, resource: resource.resource_id });
  }

  return { action: params.action, resource_type: resource.resource_type, resource_id: resource.resource_id };
}

import { describe, it, expect, vi } from 'vitest';
import { logAuditEvent, buildAuditResource } from './lib/audit';

describe('audit logging', () => {
  it('builds a stable resource identity for services and connector routes', () => {
    expect(buildAuditResource('/api/v1/services/local/QCManage')).toEqual({
      resource_type: 'service',
      resource_id: 'local/QCManage',
    });

    expect(buildAuditResource('/api/v1/connectors/abc123/sync')).toEqual({
      resource_type: 'connector',
      resource_id: 'abc123',
    });
  });

  it('logs an action asynchronously with the request metadata', async () => {
    const insert = vi.fn().mockResolvedValue([{ ok: true }]);
    const result = await logAuditEvent({
      action: 'read',
      resource_type: 'service',
      resource_id: 'local/QCManage',
      user: { sub: 'demo-user', email: 'admin@graphforge.demo', role: 'admin' },
      request: { method: 'GET', path: '/api/v1/services/local/QCManage', originalUrl: '/api/v1/services/local/QCManage', ip: '127.0.0.1' },
      insert,
    });

    expect(insert).toHaveBeenCalledTimes(1);
    expect(result.action).toBe('read');
    expect(result.resource_id).toBe('local/QCManage');
  });
});

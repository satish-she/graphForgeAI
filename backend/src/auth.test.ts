import { describe, it, expect, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { createAuthMiddleware, createRoleGate, signDemoToken } from './auth';
import { config } from './config';

describe('auth middleware', () => {
  it('rejects unauthenticated requests', () => {
    const middleware = createAuthMiddleware({ publicPaths: ['/api/v1/health'] });
    const req: any = { path: '/api/v1/services', headers: {} };
    const res: any = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        this.payload = payload;
        return this;
      },
    };
    const next = vi.fn();

    middleware(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('accepts a valid JWT and attaches the user', () => {
    const token = jwt.sign({ sub: 'demo-user', role: 'engineer' }, config.auth.jwt.secret, { expiresIn: '1h' });
    const middleware = createAuthMiddleware({ publicPaths: ['/api/v1/health'] });
    const req: any = { path: '/api/v1/services', headers: { authorization: `Bearer ${token}` } };
    const res: any = {
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        this.payload = payload;
        return this;
      },
    };
    const next = vi.fn();

    middleware(req, res, next);

    expect(req.user).toMatchObject({ sub: 'demo-user', role: 'engineer' });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('allows a mounted public route when the full URL is in the public allowlist', () => {
    const middleware = createAuthMiddleware({ publicPaths: ['/api/v1/admin/demo-token'] });
    const req: any = {
      baseUrl: '/api/v1/admin',
      path: '/demo-token',
      originalUrl: '/api/v1/admin/demo-token',
      headers: {},
    };
    const res: any = {
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        this.payload = payload;
        return this;
      },
    };
    const next = vi.fn();

    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBeUndefined();
  });

  it('requires admin role for admin-only actions', () => {
    const middleware = createRoleGate(['admin']);
    const req: any = { user: { role: 'engineer' } };
    const res: any = {
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        this.payload = payload;
        return this;
      },
    };
    const next = vi.fn();

    middleware(req, res, next);

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('creates a demo token with admin role', () => {
    const token = signDemoToken();
    const decoded = jwt.verify(token, config.auth.jwt.secret) as { role: string; email: string };

    expect(decoded.role).toBe('admin');
    expect(decoded.email).toBe('demo@graphforge.local');
  });
});

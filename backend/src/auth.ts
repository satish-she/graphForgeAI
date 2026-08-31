import type { NextFunction, Request, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { config } from './config';

export type AuthenticatedUser = {
  sub: string;
  email?: string;
  role?: 'admin' | 'engineer' | 'readonly';
  iat?: number;
  exp?: number;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function signDemoToken(): string {
  const jwtOptions: SignOptions = {
    expiresIn: config.auth.jwt.expiresIn as SignOptions['expiresIn'],
  };

  return jwt.sign(
    { sub: 'demo-user', email: 'demo@graphforge.local', role: 'admin' as const },
    config.auth.jwt.secret,
    jwtOptions
  );
}

export function createAuthMiddleware(options: { publicPaths?: string[] } = {}) {
  const publicPaths = new Set(options.publicPaths ?? []);

  return (req: Request, res: Response, next: NextFunction) => {
    const requestPath = req.path || '';
    const fullPath = `${req.baseUrl ?? ''}${requestPath}`;
    const originalPath = (req.originalUrl ?? '').split('?')[0];

    if (
      publicPaths.has(requestPath) ||
      publicPaths.has(fullPath) ||
      publicPaths.has(originalPath)
    ) {
      return next();
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const token = authHeader.slice(7);
    try {
      const payload = jwt.verify(token, config.auth.jwt.secret) as AuthenticatedUser;
      if (!payload.sub) {
        res.status(401).json({ error: 'Invalid token payload' });
        return;
      }

      req.user = payload;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

export function createRoleGate(allowedRoles: Array<'admin' | 'engineer' | 'readonly'>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user || !user.role || !allowedRoles.includes(user.role)) {
      res.status(403).json({ error: `Role required: ${allowedRoles.join(', ')}` });
      return;
    }

    next();
  };
}

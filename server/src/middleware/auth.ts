import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../config/postgres.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'USER' | 'ORGANIZER' | 'ADMIN';
  twoFactorVerified?: boolean;
  adminSubRole?: string | null;
  permissions?: string[];
  tokenVersion?: number;
  sessionId?: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function signToken(payload: AuthUser, expiresIn: string = '7d') {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: expiresIn as jwt.SignOptions['expiresIn'] });
}

export function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const token = header.slice(7);
    const decoded = jwt.verify(token, env.jwtSecret) as AuthUser;
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      const token = header.slice(7);
      req.user = jwt.verify(token, env.jwtSecret) as AuthUser;
    } catch {
      // Ignore invalid token for guest-friendly routes
    }
  }
  next();
}

export function requireRole(...roles: Array<'USER' | 'ORGANIZER' | 'ADMIN'>) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient permissions' });
      return;
    }
    next();
  };
}

export function hasAdminPermission(user: AuthUser | undefined, permission: string): boolean {
  if (!user || user.role !== 'ADMIN') return false;
  if (user.adminSubRole === 'SUPER_ADMIN') return true;
  if (user.permissions?.includes('*')) return true;
  return Boolean(user.permissions?.includes(permission));
}

export function requirePermission(...perms: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.user.role !== 'ADMIN') {
      res.status(403).json({ error: 'Forbidden: admin access required' });
      return;
    }
    const allowed = perms.every((p) => hasAdminPermission(req.user, p));
    if (!allowed) {
      res.status(403).json({ error: `Forbidden: missing permission (${perms.join(', ')})` });
      return;
    }
    next();
  };
}

export async function checkUserBookingEligibility(user?: AuthUser): Promise<{
  allowed: boolean;
  statusCode?: number;
  error?: string;
}> {
  if (!user?.id) return { allowed: true };
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      status: true,
      suspendedUntil: true,
      suspensionReason: true,
      tokenVersion: true,
    },
  });
  if (!dbUser) {
    return { allowed: false, statusCode: 401, error: 'Account not found' };
  }
  if (user.tokenVersion !== undefined && dbUser.tokenVersion > user.tokenVersion) {
    return { allowed: false, statusCode: 401, error: 'Session revoked. Please sign in again.' };
  }
  if (dbUser.status === 'SUSPENDED') {
    if (dbUser.suspendedUntil && dbUser.suspendedUntil < new Date()) {
      await prisma.user.update({
        where: { id: user.id },
        data: { status: 'ACTIVE', suspendedUntil: null, suspensionReason: null },
      });
      return { allowed: true };
    }
    const untilText = dbUser.suspendedUntil
      ? ` until ${dbUser.suspendedUntil.toISOString()}`
      : '';
    return {
      allowed: false,
      statusCode: 403,
      error: `Account suspended${untilText}${dbUser.suspensionReason ? `: ${dbUser.suspensionReason}` : ''}. Existing paid tickets remain valid; new bookings are blocked.`,
    };
  }
  return { allowed: true };
}

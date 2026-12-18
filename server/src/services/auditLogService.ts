import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';
import type { AuthUser } from '../middleware/auth.js';

export interface WriteAuditLogInput {
  req?: Request;
  actor?: Partial<AuthUser> | { id?: string; email?: string; name?: string; role?: string };
  action: string;
  targetType: string;
  targetId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  tx?: Prisma.TransactionClient;
}

export function extractClientIp(req?: Request): string | null {
  if (!req) return null;
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

export async function writeAuditLog(input: WriteAuditLogInput) {
  const client = input.tx ?? prisma;
  const userAgent = input.req?.headers['user-agent']
    ? String(input.req.headers['user-agent']).slice(0, 512)
    : null;

  return client.adminAuditLog.create({
    data: {
      actorUserId: input.actor?.id ?? null,
      actorEmail: input.actor?.email || 'system@eventghuru.in',
      actorName: input.actor?.name || 'System',
      actorRole: input.actor?.role || 'SYSTEM',
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      beforeJson:
        input.before !== undefined
          ? (JSON.parse(JSON.stringify(input.before)) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      afterJson:
        input.after !== undefined
          ? (JSON.parse(JSON.stringify(input.after)) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      reason: input.reason ?? null,
      ipAddress: extractClientIp(input.req),
      userAgent,
    },
  });
}

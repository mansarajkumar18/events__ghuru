import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  lastPgError?: string | null;
};

export function sanitizePgError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Database connection error');
  return raw.replace(/(postgres(?:ql)?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');
}

export function getLastPgError(): string | null {
  return globalForPrisma.lastPgError ?? null;
}

export function setLastPgError(msg: string | null) {
  globalForPrisma.lastPgError = msg;
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

// Always reuse singleton client across warm serverless invocations in production too
globalForPrisma.prisma = prisma;

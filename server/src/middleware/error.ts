import type { Request, Response, NextFunction } from 'express';
import { sanitizePgError, setLastPgError } from '../config/postgres.js';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const safeRaw = sanitizePgError(err);
  console.error('[API Error]', safeRaw);
  const isDbInitError =
    (err as { name?: string })?.name === 'PrismaClientInitializationError' ||
    /Can't reach database server|P1001|P1002|P1017|ECONNREFUSED|DATABASE_URL|Environment variable not found/i.test(
      safeRaw
    );
  if (isDbInitError) {
    setLastPgError(safeRaw.split('\n')[0]);
  }
  const message = isDbInitError
    ? 'PostgreSQL database unavailable. Verify DATABASE_URL and Neon network connectivity.'
    : safeRaw;
  const status =
    (err as { status?: number })?.status ||
    (safeRaw.includes('CORS') ? 403 : isDbInitError ? 503 : 500);
  res.status(status).json({ error: message });
}

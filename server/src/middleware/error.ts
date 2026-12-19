import type { Request, Response, NextFunction } from 'express';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  console.error('[API Error]', err);
  const rawMessage = err instanceof Error ? err.message : 'Internal server error';
  const isDbInitError =
    (err as { name?: string })?.name === 'PrismaClientInitializationError' ||
    /Can't reach database server|MongooseServerSelectionError|buffering timed out|ECONNREFUSED/i.test(
      rawMessage
    );
  const message = isDbInitError
    ? 'Database service unavailable. Verify DATABASE_URL / MONGODB_URI and database network access.'
    : rawMessage;
  const status =
    (err as { status?: number })?.status ||
    (rawMessage.includes('CORS') ? 403 : isDbInitError ? 503 : 500);
  res.status(status).json({ error: message });
}

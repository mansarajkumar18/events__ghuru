import type { Request, Response, NextFunction } from 'express';
import { getLastMongoError, sanitizeMongoError } from '../config/mongo.js';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const safeRaw = sanitizeMongoError(err);
  console.error('[API Error]', safeRaw);
  const isDbInitError =
    (err as { name?: string })?.name === 'PrismaClientInitializationError' ||
    /Can't reach database server|MongooseServerSelectionError|Client must be connected|before initial connection is complete|bufferCommands|buffering timed out|ECONNREFUSED|MONGODB_URI/i.test(
      safeRaw
    );
  const lastMongo = getLastMongoError();
  const message = isDbInitError
    ? lastMongo && /Client must be connected|before initial connection|bufferCommands|Mongo|ECONNREFUSED|buffering/i.test(safeRaw)
      ? `MongoDB unavailable: ${lastMongo}`
      : 'Database service unavailable. Verify DATABASE_URL / MONGODB_URI and database network access.'
    : safeRaw;
  const status =
    (err as { status?: number })?.status ||
    (safeRaw.includes('CORS') ? 403 : isDbInitError ? 503 : 500);
  res.status(status).json({ error: message });
}

import type { Request, Response, NextFunction } from 'express';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  console.error('[API Error]', err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  const status = (err as { status?: number })?.status || (message.includes('CORS') ? 403 : 500);
  res.status(status).json({ error: message });
}

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { connectMongo } from './config/mongo.js';
import { prisma } from './config/postgres.js';
import { errorHandler } from './middleware/error.js';
import { checkSystemHealth } from './services/healthService.js';
import authRoutes from './routes/auth.js';
import eventRoutes from './routes/events.js';
import bookingRoutes from './routes/bookings.js';
import userRoutes from './routes/users.js';
import organizerRoutes from './routes/organizer.js';
import adminRoutes from './routes/admin.js';
import webhookRoutes from './routes/webhooks.js';
import { startScheduledReportsRunner } from './services/reportExportService.js';

export function createApp() {
  const app = express();
  const helmetMiddleware =
    (helmet as unknown as { default?: (opts?: { crossOriginResourcePolicy?: boolean }) => express.RequestHandler })
      .default ??
    (helmet as unknown as (opts?: { crossOriginResourcePolicy?: boolean }) => express.RequestHandler);
  app.use(helmetMiddleware({ crossOriginResourcePolicy: false }));
  const allowedOrigins = env.clientUrl.includes(',')
    ? env.clientUrl.split(',').map((s) => s.trim())
    : env.clientUrl;
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(morgan('dev'));

  if (process.env.VERCEL) {
    app.use(async (req, _res, next) => {
      if (req.path === '/' || req.path === '/api/health') {
        next();
        return;
      }
      try {
        await connectMongo();
      } catch {
        // Let individual route handlers / health checks return structured 503/500 JSON instead of crashing the lambda
      }
      next();
    });
  }

  app.get('/', (_req, res) => {
    res.json({
      service: 'event-ghuru-api',
      status: 'running',
      healthEndpoint: '/api/health',
    });
  });

  app.get('/api/health', async (_req, res) => {
    const report = await checkSystemHealth();
    const pg = report.services.find((s) => s.key === 'postgres');
    const mongo = report.services.find((s) => s.key === 'mongodb');
    res.status(report.overall === 'HEALTHY' ? 200 : 503).json({
      status: report.overall === 'HEALTHY' ? 'ok' : 'degraded',
      service: 'event-ghuru-api',
      postgres: pg?.status.toLowerCase() ?? 'disconnected',
      mongodb: mongo?.status.toLowerCase() ?? 'disconnected',
      checkedAt: report.checkedAt,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/events', eventRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/organizer', organizerRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/webhooks', webhookRoutes);

  app.use(errorHandler);
  return app;
}

const app = createApp();

export default app;

async function start() {
  await connectMongo();
  await prisma.$connect();
  startScheduledReportsRunner();
  app.listen(env.port, () => {
    console.log(`Event Ghuru API running on http://localhost:${env.port}`);
  });
}

if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
  start().catch((err) => {
    console.error('Failed to start Event Ghuru server:', err);
    process.exit(1);
  });
}

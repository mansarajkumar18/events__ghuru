import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { getLastPgError, prisma } from './config/postgres.js';
import { errorHandler } from './middleware/error.js';
import { checkSystemHealth } from './services/healthService.js';
import authRoutes from './routes/auth.js';
import eventRoutes, { buildSitemapXml } from './routes/events.js';
import bookingRoutes from './routes/bookings.js';
import userRoutes from './routes/users.js';
import organizerRoutes from './routes/organizer.js';
import adminRoutes from './routes/admin.js';
import webhookRoutes from './routes/webhooks.js';
import groupRoutes from './routes/groups.js';
import aiRoutes from './routes/ai.js';
import contentStudioRoutes from './routes/contentStudio.js';
import pricingAdvisorRoutes from './routes/pricingAdvisor.js';
import insightsRoutes from './routes/insights.js';
import revenuePredictorRoutes from './routes/revenuePredictor.js';
import marketingAssistantRoutes from './routes/marketingAssistant.js';
import performanceAnalyzerRoutes from './routes/performanceAnalyzer.js';
import copilotRoutes from './routes/copilot.js';
import { startScheduledReportsRunner } from './services/reportExportService.js';

function buildCorsOptions(): cors.CorsOptions {
  const configured = env.clientUrl
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const vercelOrigins = [
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '',
  ].filter(Boolean);

  const allowSet = new Set([...configured, ...vercelOrigins]);
  const clientUrlUnsetOrLocal =
    !process.env.CLIENT_URL || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(process.env.CLIENT_URL);

  return {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const cleanOrigin = origin.replace(/\/+$/, '');
      if (allowSet.has(cleanOrigin)) {
        callback(null, true);
        return;
      }
      if (
        process.env.VERCEL === '1' &&
        clientUrlUnsetOrLocal &&
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(cleanOrigin)
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  };
}

export function createApp() {
  const app = express();
  const helmetMiddleware =
    (helmet as unknown as { default?: (opts?: { crossOriginResourcePolicy?: boolean }) => express.RequestHandler })
      .default ??
    (helmet as unknown as (opts?: { crossOriginResourcePolicy?: boolean }) => express.RequestHandler);
  app.use(helmetMiddleware({ crossOriginResourcePolicy: false }));

  const corsOptions = buildCorsOptions();
  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));

  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(morgan('dev'));

  app.get(['/', '/api'], (_req, res) => {
    res.json({
      service: 'event-ghuru-api',
      database: 'neon-postgresql',
      status: 'running',
      healthEndpoint: '/api/health',
    });
  });

  app.get('/api/health', async (_req, res) => {
    const report = await checkSystemHealth();
    const pg = report.services.find((s) => s.key === 'postgres');
    res.status(report.overall === 'HEALTHY' ? 200 : 503).json({
      status: report.overall === 'HEALTHY' ? 'ok' : 'degraded',
      service: 'event-ghuru-api',
      database: 'neon-postgresql',
      postgres: pg?.status.toLowerCase() ?? 'disconnected',
      postgresDetail: pg?.status !== 'CONNECTED' ? getLastPgError() || pg?.detail : undefined,
      envConfigured: {
        databaseUrl: Boolean(process.env.DATABASE_URL),
        jwtSecret: Boolean(process.env.JWT_SECRET),
        clientUrl: Boolean(process.env.CLIENT_URL),
      },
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
  app.use('/api/groups', groupRoutes);
  app.use('/api/organizer/ai', aiRoutes);
  app.use('/api/organizer/content-studio', contentStudioRoutes);
  app.use('/api/organizer/pricing-advisor', pricingAdvisorRoutes);
  app.use('/api/organizer/insights', insightsRoutes);
  app.use('/api/organizer/revenue-predictor', revenuePredictorRoutes);
  app.use('/api/organizer/marketing-assistant', marketingAssistantRoutes);
  app.use('/api/organizer/performance-analyzer', performanceAnalyzerRoutes);
  app.use('/api/organizer/copilot', copilotRoutes);

  app.get('/sitemap.xml', async (req, res, next) => {
    try {
      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const host = req.get('x-forwarded-host') || req.get('host') || 'eventghuru.in';
      const xml = await buildSitemapXml(`${proto}://${host}`);
      res.set('Content-Type', 'application/xml; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=900');
      res.send(xml);
    } catch (err) {
      next(err);
    }
  });

  app.use(errorHandler);
  return app;
}

const app = createApp();

export default app;

async function start() {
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

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { connectMongo } from './config/mongo.js';
import { prisma } from './config/postgres.js';
import { errorHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import eventRoutes from './routes/events.js';
import bookingRoutes from './routes/bookings.js';
import userRoutes from './routes/users.js';
import organizerRoutes from './routes/organizer.js';
import adminRoutes from './routes/admin.js';

export function createApp() {
  const app = express();
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(cors({ origin: env.clientUrl, credentials: true }));
  app.use(express.json({ limit: '4mb' }));
  app.use(morgan('dev'));

  app.get('/api/health', async (_req, res) => {
    let pgOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      pgOk = true;
    } catch {
      pgOk = false;
    }
    res.json({
      status: 'ok',
      service: 'event-ghuru-api',
      postgres: pgOk ? 'connected' : 'disconnected',
      mongodb: 'ready',
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/events', eventRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/organizer', organizerRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(errorHandler);
  return app;
}

async function start() {
  await connectMongo();
  await prisma.$connect();
  const app = createApp();
  app.listen(env.port, () => {
    console.log(`Event Ghuru API running on http://localhost:${env.port}`);
  });
}

if (process.env.NODE_ENV !== 'test') {
  start().catch((err) => {
    console.error('Failed to start Event Ghuru server:', err);
    process.exit(1);
  });
}

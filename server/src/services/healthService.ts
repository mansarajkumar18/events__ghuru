import fs from 'node:fs';
import os from 'node:os';
import mongoose from 'mongoose';
import { getLastMongoError } from '../config/mongo.js';
import { prisma } from '../config/postgres.js';
import { HealthSnapshotModel } from '../models/mongo/HealthSnapshot.js';
import { PlatformConfigModel } from '../models/mongo/PlatformConfig.js';

export type HealthCheckStatus = 'CONNECTED' | 'DISCONNECTED' | 'CONFIGURED' | 'NOT_CONFIGURED';

export interface ServiceHealthItem {
  key: string;
  label: string;
  status: HealthCheckStatus;
  latencyMs: number | null;
  detail: string;
  lastCheckedAt: string;
}

export interface AnomalyAlert {
  id: string;
  severity: 'WARNING' | 'CRITICAL';
  title: string;
  detail: string;
  href: string;
}

export interface SystemHealthReport {
  overall: 'HEALTHY' | 'DEGRADED';
  environment: string;
  uptimeSec: number;
  checkedAt: string;
  services: ServiceHealthItem[];
  webhookSummary: {
    lastReceivedAt: string | null;
    failures24h: number;
  };
  anomalies: AnomalyAlert[];
}

export function evaluateAnomalies(params: {
  attempts24h: number;
  failedPayments24h: number;
  orders24h: number;
  refunds24h: number;
  razorpayConfigured: boolean;
  webhooks24h: number;
  bookingsTodayIst: number;
  avgDailyBookings7d: number;
  istHour: number;
  thresholds?: {
    paymentFailRateWarnPct?: number;
    paymentFailRateCritPct?: number;
    refundSpikeWarnPct?: number;
    webhookSilentHours?: number;
  };
}): AnomalyAlert[] {
  const alerts: AnomalyAlert[] = [];
  const warnFail = params.thresholds?.paymentFailRateWarnPct ?? 15;
  const critFail = params.thresholds?.paymentFailRateCritPct ?? 30;
  const warnRefund = params.thresholds?.refundSpikeWarnPct ?? 10;

  if (params.attempts24h >= 3) {
    const failRate = (params.failedPayments24h / params.attempts24h) * 100;
    if (failRate > warnFail) {
      alerts.push({
        id: 'payment-failure-spike',
        severity: failRate > critFail ? 'CRITICAL' : 'WARNING',
        title: `Payment failure rate ${failRate.toFixed(1)}% in last 24h`,
        detail: `${params.failedPayments24h} of ${params.attempts24h} payment attempts failed (threshold ${warnFail}%).`,
        href: '/admin/payments?status=FAILED',
      });
    }
  }

  if (params.orders24h > 0 && params.refunds24h >= 2) {
    const refRate = (params.refunds24h / params.orders24h) * 100;
    if (refRate > warnRefund) {
      alerts.push({
        id: 'refund-spike',
        severity: refRate > warnRefund * 2.5 ? 'CRITICAL' : 'WARNING',
        title: `Refund spike (${refRate.toFixed(1)}% in last 24h)`,
        detail: `${params.refunds24h} refunds processed against ${params.orders24h} orders (threshold ${warnRefund}%).`,
        href: '/admin/refunds?status=PROCESSED',
      });
    }
  }

  if (params.razorpayConfigured && params.orders24h > 0 && params.webhooks24h === 0) {
    alerts.push({
      id: 'webhook-silent',
      severity: 'CRITICAL',
      title: 'Razorpay webhook silent for >24h',
      detail: 'Payments occurred in the last 24h with zero webhook deliveries logged.',
      href: '/admin/payments',
    });
  }

  if (
    params.istHour >= 12 &&
    params.istHour <= 22 &&
    params.bookingsTodayIst === 0 &&
    params.avgDailyBookings7d >= 1
  ) {
    alerts.push({
      id: 'zero-peak-bookings',
      severity: 'WARNING',
      title: 'Zero bookings during peak IST hours today',
      detail: `0 bookings so far today (7-day daily average: ${params.avgDailyBookings7d.toFixed(1)}).`,
      href: '/admin/payments',
    });
  }

  return alerts;
}

export async function checkSystemHealth(): Promise<SystemHealthReport> {
  const checkedAt = new Date().toISOString();

  // 1. PostgreSQL check
  let pgStatus: HealthCheckStatus = 'DISCONNECTED';
  let pgLatency: number | null = null;
  let pgDetail = 'Connection failed';
  const pgStart = Date.now();
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('PostgreSQL connection probe timed out (3500ms)')), 3500)
      ),
    ]);
    pgLatency = Date.now() - pgStart;
    pgStatus = 'CONNECTED';
    pgDetail = `Prisma query OK (${pgLatency} ms)`;
  } catch (err) {
    pgDetail = err instanceof Error ? err.message.split('\n')[0] : 'Unreachable';
  }

  // 2. MongoDB check
  let mongoStatus: HealthCheckStatus = 'DISCONNECTED';
  let mongoLatency: number | null = null;
  let mongoDetail = 'Not connected';
  const mongoStart = Date.now();
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.admin().ping();
      mongoLatency = Date.now() - mongoStart;
      mongoStatus = 'CONNECTED';
      mongoDetail = `Mongoose ping OK (${mongoLatency} ms)`;
    } else {
      const lastErr = getLastMongoError();
      mongoDetail = lastErr
        ? `readyState=${mongoose.connection.readyState} (${lastErr})`
        : `readyState=${mongoose.connection.readyState}`;
    }
  } catch (err) {
    mongoDetail = err instanceof Error ? err.message : 'Ping failed';
  }

  // 3. Razorpay Gateway + Webhook check
  const hasRazorpay = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  let lastWebhookAt: string | null = null;
  let webhookFailures24h = 0;
  let webhooks24h = 0;

  if (pgStatus === 'CONNECTED') {
    const since24h = new Date(Date.now() - 86400000);
    const [latestWh, failWh, countWh] = await Promise.all([
      prisma.webhookEvent.findFirst({ orderBy: { receivedAt: 'desc' }, select: { receivedAt: true } }),
      prisma.webhookEvent.count({ where: { status: 'FAILED', receivedAt: { gte: since24h } } }),
      prisma.webhookEvent.count({ where: { receivedAt: { gte: since24h } } }),
    ]);
    lastWebhookAt = latestWh ? latestWh.receivedAt.toISOString() : null;
    webhookFailures24h = failWh;
    webhooks24h = countWh;
  }

  const razorpayStatus: HealthCheckStatus = hasRazorpay ? 'CONFIGURED' : 'NOT_CONFIGURED';
  const razorpayDetail = hasRazorpay
    ? `Credentials loaded • Last webhook: ${lastWebhookAt ?? 'None recorded'}`
    : 'Not configured (RAZORPAY_KEY_ID / SECRET missing)';

  // 4. Background jobs check
  const bgStatus: HealthCheckStatus = 'NOT_CONFIGURED';
  const bgDetail = 'Not configured (no dedicated worker queue)';

  // 5. Email / SMS / WhatsApp providers check
  const hasEmail = Boolean(process.env.SMTP_HOST || process.env.RESEND_API_KEY);
  const hasSms = Boolean(process.env.TWILIO_ACCOUNT_SID || process.env.MSG91_AUTH_KEY);
  const hasWhatsapp = Boolean(process.env.WHATSAPP_API_TOKEN);
  const notifStatus: HealthCheckStatus =
    hasEmail || hasSms || hasWhatsapp ? 'CONFIGURED' : 'NOT_CONFIGURED';
  const notifDetail =
    hasEmail || hasSms || hasWhatsapp
      ? [hasEmail ? 'Email' : null, hasSms ? 'SMS' : null, hasWhatsapp ? 'WhatsApp' : null]
          .filter(Boolean)
          .join(' + ') + ' configured'
      : 'In-app only (Email/SMS/WhatsApp keys not configured)';

  // 5b. Storage check (S3 / local temp writable)
  const hasS3 = Boolean(process.env.AWS_S3_BUCKET || process.env.S3_BUCKET);
  let storageStatus: HealthCheckStatus = hasS3 ? 'CONFIGURED' : 'CONNECTED';
  let storageDetail = hasS3
    ? `S3 bucket ${process.env.AWS_S3_BUCKET || process.env.S3_BUCKET} configured`
    : 'Local writable storage OK (Cloud S3 not configured)';
  if (!hasS3) {
    try {
      fs.accessSync(os.tmpdir(), fs.constants.W_OK);
    } catch {
      storageStatus = 'DISCONNECTED';
      storageDetail = 'Local temporary directory not writable';
    }
  }

  // 6. Anomaly evaluation when Postgres is connected
  let configuredThresholds:
    | {
        paymentFailRateWarnPct?: number;
        paymentFailRateCritPct?: number;
        refundSpikeWarnPct?: number;
        webhookSilentHours?: number;
      }
    | undefined;
  if (mongoStatus === 'CONNECTED') {
    const cfg = await PlatformConfigModel.findOne({ key: 'default' })
      .select('securityConfig.alertThresholds')
      .lean()
      .catch(() => null);
    configuredThresholds = (
      cfg as { securityConfig?: { alertThresholds?: typeof configuredThresholds } } | null
    )?.securityConfig?.alertThresholds;
  }

  let anomalies: AnomalyAlert[] = [];
  if (pgStatus === 'CONNECTED') {
    const now = new Date();
    const since24h = new Date(now.getTime() - 86400000);
    const since7d = new Date(now.getTime() - 7 * 86400000);
    const istNow = new Date(now.getTime() + 19800000);
    const istHour = istNow.getUTCHours();
    const todayStartIst = new Date(
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) - 19800000
    );

    const [attempts24h, failedPayments24h, orders24h, refunds24h, bookingsTodayIst, bookings7d] =
      await Promise.all([
        prisma.payment.count({ where: { paidAt: { gte: since24h } } }),
        prisma.payment.count({ where: { status: 'FAILED', paidAt: { gte: since24h } } }),
        prisma.booking.count({
          where: { status: { in: ['CONFIRMED', 'REFUNDED'] }, createdAt: { gte: since24h } },
        }),
        prisma.refund.count({ where: { status: 'PROCESSED', processedAt: { gte: since24h } } }),
        prisma.booking.count({
          where: { status: { in: ['CONFIRMED', 'REFUNDED'] }, createdAt: { gte: todayStartIst } },
        }),
        prisma.booking.count({
          where: { status: { in: ['CONFIRMED', 'REFUNDED'] }, createdAt: { gte: since7d } },
        }),
      ]);

    anomalies = evaluateAnomalies({
      attempts24h,
      failedPayments24h,
      orders24h,
      refunds24h,
      razorpayConfigured: hasRazorpay,
      webhooks24h,
      bookingsTodayIst,
      avgDailyBookings7d: bookings7d / 7,
      istHour,
      thresholds: configuredThresholds,
    });
  }

  const overall =
    pgStatus === 'CONNECTED' && mongoStatus === 'CONNECTED' ? 'HEALTHY' : 'DEGRADED';

  const services: ServiceHealthItem[] = [
    { key: 'postgres', label: 'PostgreSQL (Prisma)', status: pgStatus, latencyMs: pgLatency, detail: pgDetail, lastCheckedAt: checkedAt },
    { key: 'mongodb', label: 'MongoDB (Mongoose)', status: mongoStatus, latencyMs: mongoLatency, detail: mongoDetail, lastCheckedAt: checkedAt },
    { key: 'api', label: 'Express API', status: 'CONNECTED', latencyMs: 0, detail: `Uptime ${Math.round(process.uptime())}s`, lastCheckedAt: checkedAt },
    { key: 'storage', label: 'Object / File Storage', status: storageStatus, latencyMs: null, detail: storageDetail, lastCheckedAt: checkedAt },
    { key: 'jobs', label: 'Background Jobs', status: bgStatus, latencyMs: null, detail: bgDetail, lastCheckedAt: checkedAt },
    { key: 'razorpay', label: 'Razorpay & Webhooks', status: razorpayStatus, latencyMs: null, detail: razorpayDetail, lastCheckedAt: checkedAt },
    { key: 'notifications', label: 'Email / SMS / WhatsApp', status: notifStatus, latencyMs: null, detail: notifDetail, lastCheckedAt: checkedAt },
  ];

  if (mongoStatus === 'CONNECTED') {
    HealthSnapshotModel.create({
      overall,
      services,
      anomaliesCount: anomalies.length,
    }).catch(() => {});
  }

  return {
    overall,
    environment: process.env.NODE_ENV || 'development',
    uptimeSec: Math.round(process.uptime()),
    checkedAt,
    services,
    webhookSummary: {
      lastReceivedAt: lastWebhookAt,
      failures24h: webhookFailures24h,
    },
    anomalies,
  };
}

export async function getHealthHistoryAndIncidents() {
  const [snapshots, incidents] = await Promise.all([
    HealthSnapshotModel.find({}).sort({ createdAt: -1 }).limit(24).lean().catch(() => []),
    prisma.systemIncident.findMany({ orderBy: { startedAt: 'desc' }, take: 30 }).catch(() => []),
  ]);
  return { snapshots, incidents };
}

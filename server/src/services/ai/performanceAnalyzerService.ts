// AI 7 – Event Performance Analyzer Service
// Strict organizer isolation, zero-PII Prisma selects, demo filtering, shared AI gateway,
// and in-memory report history store (zero DB schema migrations required for MVP).

import crypto from 'node:crypto';
import { prisma } from '../../config/postgres.js';
import { asJsonObject } from '../../utils/prismaCompat.js';
import { callAiModel, getAiProviderConfig, type AiProviderName } from './provider.js';
import {
  checkOrganizerRateAndQuota,
  getOrganizerAiStatus,
  recordAiUsage,
} from './assistantService.js';
import { DEFAULT_FEE_RATES, type FeeRates } from './pricingCalculator.js';
import {
  computeEventPerformanceMetrics,
  type EventPerformanceMetrics,
} from './performanceMetricsCalculator.js';
import {
  buildPerformanceAnalyzerPrompts,
  validatePerformanceAnalyzerOutput,
} from './performanceAnalyzerTemplates.js';

export interface PerformanceReportRecord {
  id: string;
  organizerId: string;
  eventId: string;
  eventTitle: string;
  analysisStage: 'PRELIMINARY' | 'FINAL';
  provider: AiProviderName;
  model: string;
  metricsSnapshot: EventPerformanceMetrics;
  analysis: Record<string, unknown>;
  cacheHit: boolean;
  createdAt: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const reportStore = new Map<string, PerformanceReportRecord>();
const reportCache = new Map<string, { expiresAt: number; report: PerformanceReportRecord }>();

function parseTiers(raw: unknown): Array<{ name: string; priceInr: number; capacity: number }> {
  if (!Array.isArray(raw)) return [];
  return raw.map((t) => {
    const r = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    return {
      name: String(r.name || 'Tier'),
      priceInr: Math.max(0, Number(r.priceInr) || 0),
      capacity: Math.max(0, Number(r.capacity) || 0),
    };
  });
}

async function loadFeeRates(organizerId: string): Promise<FeeRates> {
  let commissionPercent = DEFAULT_FEE_RATES.commissionPercent;
  let gstOnCommissionPercent = DEFAULT_FEE_RATES.gstOnCommissionPercent;
  let tdsPercent = DEFAULT_FEE_RATES.tdsPercent;
  try {
    const [cfg, org] = await Promise.all([
      prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { commissionPercent: true, payoutPolicy: true, gstPercent: true },
      }),
      prisma.organizerProfile.findUnique({
        where: { userId: organizerId },
        select: { commissionRate: true, customCommissionOverride: true },
      }),
    ]);
    if (cfg && typeof cfg.commissionPercent === 'number') commissionPercent = cfg.commissionPercent;
    if (org?.customCommissionOverride && typeof org.commissionRate === 'number') {
      commissionPercent = org.commissionRate;
    }
    const pp = asJsonObject<{ tdsPercent?: number; gstOnCommissionPercent?: number }>(cfg?.payoutPolicy);
    if (typeof pp?.tdsPercent === 'number') tdsPercent = pp.tdsPercent;
    if (typeof pp?.gstOnCommissionPercent === 'number') gstOnCommissionPercent = pp.gstOnCommissionPercent;
    else if (cfg && typeof cfg.gstPercent === 'number') gstOnCommissionPercent = cfg.gstPercent;
  } catch {
    // keep default rates
  }
  return { commissionPercent, gstOnCommissionPercent, tdsPercent };
}

export async function fetchEventPerformanceMetrics(params: {
  eventId: string;
  organizerId: string;
  role: string;
  excludeDemo?: boolean;
}): Promise<
  | { ok: true; metrics: EventPerformanceMetrics }
  | { ok: false; statusCode: number; error: string }
> {
  const ev = await prisma.event.findUnique({
    where: { id: params.eventId },
    select: {
      id: true,
      organizerPgId: true,
      title: true,
      category: true,
      city: true,
      venueName: true,
      dateDisplay: true,
      status: true,
      isDemo: true,
      startAt: true,
      endAt: true,
      ticketTiers: true,
      ratingAvg: true,
      ratingCount: true,
    },
  });

  if (!ev) return { ok: false, statusCode: 404, error: 'Event not found' };
  if (params.role !== 'ADMIN' && ev.organizerPgId !== params.organizerId) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Forbidden: cannot access performance analytics for another organizer\'s event.',
    };
  }

  // Zero-PII selects: omit attendeeName, attendeeEmail, attendeePhone, attendeesJson, userPgId, userName
  const [rawBookings, rawReviews, viewCount, ownEvents, feeRates] = await Promise.all([
    prisma.booking.findMany({
      where: { eventMongoId: ev.id },
      select: {
        id: true,
        eventMongoId: true,
        status: true,
        subtotalInr: true,
        commissionInr: true,
        commissionRateApplied: true,
        isDemo: true,
        tickets: { select: { id: true, tierName: true, priceInr: true, status: true, checkedInAt: true } },
        payments: { select: { id: true, amountInr: true, status: true, method: true } },
        refunds: { select: { id: true, amountInr: true, organizerBearInr: true, status: true } },
      },
      take: 5000,
    }),
    prisma.review
      .findMany({
        where: { eventId: ev.id, moderationStatus: 'PUBLISHED' },
        select: {
          id: true,
          rating: true,
          title: true,
          comment: true,
          tags: true,
          verifiedBookingId: true,
          moderationStatus: true,
          isDemo: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      })
      .catch(() => []),
    prisma.analyticsEvent
      .count({
        where: { eventId: ev.id, stage: { in: ['VIEW', 'EVENT_VIEW', 'PAGE_VIEW'] } },
      })
      .catch(() => null),
    prisma.event
      .findMany({
        where: { organizerPgId: ev.organizerPgId },
        select: { id: true, category: true, ticketTiers: true, ratingAvg: true, ratingCount: true },
        take: 40,
      })
      .catch(() => []),
    loadFeeRates(ev.organizerPgId),
  ]);

  const hasRealRecords = rawBookings.some((b) => !b.isDemo);
  const hasDemoRecords = rawBookings.some((b) => b.isDemo);
  const excludeDemoApplied =
    params.excludeDemo === true || (params.excludeDemo !== false && hasRealRecords);

  const filteredBookings = excludeDemoApplied ? rawBookings.filter((b) => !b.isDemo) : rawBookings;
  const filteredReviews = excludeDemoApplied ? rawReviews.filter((r) => !r.isDemo) : rawReviews;
  const demoRecordsExcludedCount = rawBookings.length - filteredBookings.length;

  // Own-event comparative benchmark (zero cross-organizer data)
  const otherOwnEvents = ownEvents.filter((e) => e.id !== ev.id);
  const sameCategoryEvents = otherOwnEvents.filter(
    (e) => e.category.toLowerCase() === ev.category.toLowerCase()
  );
  const avg = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2)) : null;

  const ratedOwn = ownEvents.filter((e) => e.ratingCount > 0).map((e) => e.ratingAvg);
  const comparisons: EventPerformanceMetrics['comparisons'] = {
    hasComparableEvents: otherOwnEvents.length > 0,
    ownEventsCount: ownEvents.length,
    sameCategoryEventsCount: sameCategoryEvents.length,
    organizerAvgSellThroughPct: null,
    organizerAvgNetRevenueInr: null,
    organizerAvgRating: avg(ratedOwn),
    sameCategoryAvgSellThroughPct: null,
    sameCategoryAvgNetRevenueInr: null,
    note:
      otherOwnEvents.length > 0
        ? `Comparing within your own ${ownEvents.length} authorized event(s) (never exposes other organizers' data).`
        : 'At least 2 authorized events are required for historical self-comparison.',
  };

  const metrics = computeEventPerformanceMetrics({
    event: {
      id: ev.id,
      title: ev.title,
      category: ev.category,
      city: ev.city,
      venueName: ev.venueName,
      dateDisplay: ev.dateDisplay,
      status: ev.status,
      isDemo: ev.isDemo,
      startAt: ev.startAt,
      endAt: ev.endAt,
      ticketTiers: parseTiers(ev.ticketTiers),
    },
    bookings: filteredBookings,
    reviews: filteredReviews,
    viewCount: viewCount && viewCount > 0 ? viewCount : null,
    feeRates,
    comparisons,
    demoMeta: {
      excludeDemoApplied,
      hasRealRecords,
      hasDemoRecords,
      demoRecordsExcludedCount,
    },
  });

  return { ok: true, metrics };
}

export async function fetchOrganizerEventsPerformanceList(params: {
  organizerId: string;
  excludeDemo?: boolean;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, Math.floor(params.page || 1));
  const limit = Math.min(30, Math.max(1, Math.floor(params.limit || 10)));
  const [total, ownEvents] = await Promise.all([
    prisma.event.count({ where: { organizerPgId: params.organizerId } }),
    prisma.event.findMany({
      where: { organizerPgId: params.organizerId },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  const items: EventPerformanceMetrics[] = [];
  for (const ev of ownEvents) {
    const res = await fetchEventPerformanceMetrics({
      eventId: ev.id,
      organizerId: params.organizerId,
      role: 'ORGANIZER',
      excludeDemo: params.excludeDemo,
    });
    if (res.ok) items.push(res.metrics);
  }

  return {
    ok: true as const,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    items,
  };
}

export async function generateEventPerformanceReport(params: {
  eventId: string;
  organizerId: string;
  role: string;
  excludeDemo?: boolean;
  forceRefresh?: boolean;
}): Promise<
  | { ok: true; report: PerformanceReportRecord; quota: ReturnType<typeof getOrganizerAiStatus> }
  | { ok: false; statusCode: number; errorCode: string; error: string; quota: ReturnType<typeof getOrganizerAiStatus> }
> {
  const { organizerId } = params;
  const metricsRes = await fetchEventPerformanceMetrics(params);
  if (!metricsRes.ok) {
    return {
      ok: false,
      statusCode: metricsRes.statusCode,
      errorCode: 'METRICS_FETCH_FAILED',
      error: metricsRes.error,
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const analysisStage: 'PRELIMINARY' | 'FINAL' =
    metricsRes.metrics.overview.status === 'COMPLETED' ? 'FINAL' : 'PRELIMINARY';

  const cfg = getAiProviderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'AI_PROVIDER_UNCONFIGURED',
      error:
        'AI Event Performance Analyzer is not configured on this server yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) on the server. All deterministic metrics remain available.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(
      `${organizerId}:${cfg.provider}:${cfg.model}:${analysisStage}:${metricsRes.metrics.overview.eventId}:${JSON.stringify(metricsRes.metrics.tickets)}:${JSON.stringify(metricsRes.metrics.revenue)}:${JSON.stringify(metricsRes.metrics.feedback)}`
    )
    .digest('hex');

  if (!params.forceRefresh) {
    const cached = reportCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ok: true,
        report: { ...cached.report, cacheHit: true },
        quota: getOrganizerAiStatus(organizerId),
      };
    }
  }

  const limit = checkOrganizerRateAndQuota(organizerId);
  if (!limit.allowed) {
    return {
      ok: false,
      statusCode: limit.statusCode || 429,
      errorCode: limit.errorCode || 'AI_RATE_LIMIT',
      error: limit.error || 'Rate limit exceeded.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const { systemPrompt, userPrompt, maxOutputTokens } = buildPerformanceAnalyzerPrompts(
    metricsRes.metrics,
    analysisStage
  );
  const call = await callAiModel({ systemPrompt, userPrompt, maxOutputTokens });
  if (!call.ok) {
    const statusCode =
      call.errorCode === 'AI_PROVIDER_UNCONFIGURED'
        ? 503
        : call.errorCode === 'AI_RATE_LIMITED'
          ? 429
          : 502;
    return {
      ok: false,
      statusCode,
      errorCode: call.errorCode || 'AI_REQUEST_FAILED',
      error: call.errorMessage || 'AI performance analysis failed. Please retry.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validatePerformanceAnalyzerOutput(call.rawText);
  if (!validated.valid) {
    return {
      ok: false,
      statusCode: 502,
      errorCode: 'AI_INVALID_OUTPUT',
      error: validated.error,
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  recordAiUsage(organizerId, call.tokensIn, call.tokensOut, call.estimatedCostUsd);

  const report: PerformanceReportRecord = {
    id: `perf_${crypto.randomBytes(5).toString('hex')}`,
    organizerId,
    eventId: metricsRes.metrics.overview.eventId,
    eventTitle: metricsRes.metrics.overview.title,
    analysisStage,
    provider: call.provider,
    model: call.model,
    metricsSnapshot: metricsRes.metrics,
    analysis: validated.data,
    cacheHit: false,
    createdAt: new Date().toISOString(),
  };

  reportStore.set(report.id, report);
  reportCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, report });
  if (reportCache.size > 150) {
    const now = Date.now();
    for (const [k, v] of reportCache.entries()) {
      if (v.expiresAt <= now) reportCache.delete(k);
    }
  }
  return { ok: true, report, quota: getOrganizerAiStatus(organizerId) };
}

export function listPerformanceReports(organizerId: string, role: string, eventId?: string): PerformanceReportRecord[] {
  const out: PerformanceReportRecord[] = [];
  for (const r of reportStore.values()) {
    if (role !== 'ADMIN' && r.organizerId !== organizerId) continue;
    if (eventId && r.eventId !== eventId) continue;
    out.push(r);
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getPerformanceReportAuthorized(reportId: string, organizerId: string, role: string) {
  const found = reportStore.get(reportId);
  if (!found) return { ok: false as const, statusCode: 404, error: 'Performance report not found.' };
  if (role !== 'ADMIN' && found.organizerId !== organizerId) {
    return { ok: false as const, statusCode: 403, error: 'Forbidden: cannot access another organizer\'s report.' };
  }
  return { ok: true as const, report: found };
}

export function deletePerformanceReportAuthorized(reportId: string, organizerId: string, role: string) {
  const auth = getPerformanceReportAuthorized(reportId, organizerId, role);
  if (!auth.ok) return auth;
  reportStore.delete(reportId);
  return { ok: true as const, deletedId: reportId };
}

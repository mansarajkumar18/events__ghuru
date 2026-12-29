// AI 5 – Revenue Predictor Service
// Strict organizer isolation, zero-PII Prisma selects, demo-record separation, shared AI gateway.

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
  buildRevenueForecast,
  computeRevenueDataBreakdown,
  type AssumptionOverrides,
  type PredictorBookingInput,
  type PredictorEventInput,
  type PredictorTierInput,
  type RevenueDataBreakdownResult,
  type RevenueForecastResult,
} from './revenuePredictorCalculator.js';
import {
  buildRevenuePredictorPrompts,
  validateRevenuePredictorOutput,
} from './revenuePredictorTemplates.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const forecastExplanationCache = new Map<
  string,
  { expiresAt: number; payload: Record<string, unknown> }
>();

function parseTiers(raw: unknown): PredictorTierInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((t) => {
    const rec = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    return {
      name: String(rec.name || 'Tier'),
      priceInr: Math.max(0, Number(rec.priceInr) || 0),
      capacity: Math.max(0, Number(rec.capacity) || 0),
      sold: Math.max(0, Number(rec.sold) || 0),
    };
  });
}

async function loadActiveFeeRates(organizerId: string): Promise<FeeRates> {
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

    if (cfg && typeof cfg.commissionPercent === 'number') {
      commissionPercent = cfg.commissionPercent;
    }
    if (org && org.customCommissionOverride && typeof org.commissionRate === 'number') {
      commissionPercent = org.commissionRate;
    }
    const pp = asJsonObject<{ tdsPercent?: number; gstOnCommissionPercent?: number }>(
      cfg?.payoutPolicy
    );
    if (typeof pp?.tdsPercent === 'number') tdsPercent = pp.tdsPercent;
    if (typeof pp?.gstOnCommissionPercent === 'number') {
      gstOnCommissionPercent = pp.gstOnCommissionPercent;
    } else if (cfg && typeof cfg.gstPercent === 'number') {
      gstOnCommissionPercent = cfg.gstPercent;
    }
  } catch {
    // Gracefully fall back to default fee assumptions if DB config lookup fails
  }

  return { commissionPercent, gstOnCommissionPercent, tdsPercent };
}

function mapBookingsToInput(
  rows: Array<{
    id: string;
    eventMongoId: string;
    status: 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REFUNDED';
    subtotalInr: number;
    commissionInr: number;
    commissionRateApplied: number;
    isDemo: boolean;
    createdAt: Date;
    tickets: Array<{ id: string; tierName?: string; priceInr?: number; status: 'VALID' | 'USED' | 'CANCELLED' }>;
    payments: Array<{ id: string; amountInr: number; status: 'CAPTURED' | 'PENDING' | 'FAILED' | 'REFUNDED' }>;
    refunds: Array<{ id: string; amountInr: number; organizerBearInr: number; status: string }>;
  }>
): PredictorBookingInput[] {
  return rows.map((b) => {
    const seenPayments = new Set<string>();
    let capturedPaymentInr = 0;
    let pendingPaymentInr = 0;
    let failedPaymentInr = 0;
    let hasIncompletePayment = false;

    for (const p of b.payments) {
      if (seenPayments.has(p.id)) continue;
      seenPayments.add(p.id);
      const amt = Math.max(0, Number(p.amountInr) || 0);
      if (p.status === 'CAPTURED') capturedPaymentInr += amt;
      else if (p.status === 'PENDING') {
        pendingPaymentInr += amt;
        hasIncompletePayment = true;
      } else if (p.status === 'FAILED') {
        failedPaymentInr += amt;
        hasIncompletePayment = true;
      }
    }
    if (b.payments.length === 0 && b.status === 'CONFIRMED' && b.subtotalInr > 0) {
      hasIncompletePayment = true;
    }

    const seenRefunds = new Set<string>();
    let refundClawbackInr = 0;
    for (const r of b.refunds) {
      if (r.status !== 'PROCESSED' || seenRefunds.has(r.id)) continue;
      seenRefunds.add(r.id);
      refundClawbackInr += r.organizerBearInr > 0 ? r.organizerBearInr : r.amountInr;
    }

    const validTicketCount = b.tickets.filter((t) => t.status !== 'CANCELLED').length;

    return {
      id: b.id,
      eventMongoId: b.eventMongoId,
      status: b.status,
      subtotalInr: b.subtotalInr,
      commissionInr: b.commissionInr,
      commissionRateApplied: b.commissionRateApplied,
      isDemo: b.isDemo,
      ticketCount: validTicketCount,
      tickets: b.tickets.map((t) => ({
        id: t.id,
        tierName: String(t.tierName || 'General'),
        priceInr: Math.max(0, Number(t.priceInr) || 0),
        status: t.status,
      })),
      capturedPaymentInr,
      pendingPaymentInr,
      failedPaymentInr,
      hasIncompletePayment,
      refundClawbackInr,
      createdAt: b.createdAt,
    };
  });
}

export async function generateOrganizerRevenueForecast(params: {
  organizerId: string;
  role: string;
  eventId?: string;
  totalCostInr?: number | null;
  excludeDemo?: boolean;
  overrides?: AssumptionOverrides;
}): Promise<
  | { ok: true; forecast: RevenueForecastResult }
  | { ok: false; statusCode: number; error: string }
> {
  const eventId = params.eventId?.trim() || undefined;

  // Fetch organizer's events (or requested event for ownership verification)
  const targetLookup = eventId
    ? await prisma.event.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          organizerPgId: true,
          title: true,
          category: true,
          city: true,
          status: true,
          isDemo: true,
          startAt: true,
          createdAt: true,
          ticketTiers: true,
        },
      })
    : null;

  if (eventId) {
    if (!targetLookup) {
      return { ok: false, statusCode: 404, error: 'Event not found' };
    }
    if (params.role !== 'ADMIN' && targetLookup.organizerPgId !== params.organizerId) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Forbidden: cannot access revenue predictions for another organizer\'s event.',
      };
    }
  }

  const ownerId = targetLookup ? targetLookup.organizerPgId : params.organizerId;
  const allEventRows = await prisma.event.findMany({
    where: { organizerPgId: ownerId },
    select: {
      id: true,
      title: true,
      category: true,
      city: true,
      status: true,
      isDemo: true,
      startAt: true,
      createdAt: true,
      ticketTiers: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 60,
  });

  const allEvents: PredictorEventInput[] = allEventRows.map((e) => ({
    id: e.id,
    title: e.title,
    category: e.category,
    city: e.city,
    status: e.status,
    isDemo: e.isDemo,
    startAt: e.startAt,
    createdAt: e.createdAt,
    ticketTiers: parseTiers(e.ticketTiers),
  }));

  const targetEvent: PredictorEventInput | null = targetLookup
    ? {
        id: targetLookup.id,
        title: targetLookup.title,
        category: targetLookup.category,
        city: targetLookup.city,
        status: targetLookup.status,
        isDemo: targetLookup.isDemo,
        startAt: targetLookup.startAt,
        createdAt: targetLookup.createdAt,
        ticketTiers: parseTiers(targetLookup.ticketTiers),
      }
    : null;

  const scopeEventIds = targetEvent ? [targetEvent.id] : allEvents.map((e) => e.id);
  const sameCategoryEvents = targetEvent
    ? allEvents.filter(
        (e) =>
          e.id !== targetEvent.id &&
          e.category.toLowerCase() === targetEvent.category.toLowerCase()
      )
    : [];

  const queryEventIds = Array.from(
    new Set([...scopeEventIds, ...sameCategoryEvents.map((e) => e.id)])
  );

  // Zero-PII select: explicitly omit attendeeName, attendeeEmail, attendeePhone, attendeesJson
  const rawBookings =
    queryEventIds.length > 0
      ? await prisma.booking.findMany({
          where: { eventMongoId: { in: queryEventIds } },
          select: {
            id: true,
            eventMongoId: true,
            status: true,
            subtotalInr: true,
            commissionInr: true,
            commissionRateApplied: true,
            isDemo: true,
            createdAt: true,
            tickets: { select: { id: true, tierName: true, priceInr: true, status: true } },
            payments: { select: { id: true, amountInr: true, status: true } },
            refunds: { select: { id: true, amountInr: true, organizerBearInr: true, status: true } },
          },
          orderBy: { createdAt: 'asc' },
          take: 5000,
        })
      : [];

  const mappedAll = mapBookingsToInput(rawBookings);
  const scopeSet = new Set(scopeEventIds);
  const scopeBookingsRaw = mappedAll.filter((b) => scopeSet.has(b.eventMongoId));
  const hasRealRecords = scopeBookingsRaw.some((b) => !b.isDemo);
  const hasDemoRecords = scopeBookingsRaw.some((b) => b.isDemo);

  // Default behavior: exclude demo records whenever real records exist (or caller explicitly sets excludeDemo=true)
  const excludeDemoApplied =
    params.excludeDemo === true || (params.excludeDemo !== false && hasRealRecords);

  const filteredBookings = excludeDemoApplied
    ? scopeBookingsRaw.filter((b) => !b.isDemo)
    : scopeBookingsRaw;
  const demoRecordsExcludedCount = scopeBookingsRaw.length - filteredBookings.length;

  const histCatEventIds = new Set(sameCategoryEvents.map((e) => e.id));
  const histCatBookings = mappedAll.filter(
    (b) => histCatEventIds.has(b.eventMongoId) && (!excludeDemoApplied || !b.isDemo)
  );

  const feeRates = await loadActiveFeeRates(ownerId);

  const forecast = buildRevenueForecast({
    scope: targetEvent ? 'EVENT' : 'PORTFOLIO',
    targetEvent,
    allEvents: excludeDemoApplied && allEvents.some((e) => !e.isDemo)
      ? allEvents.filter((e) => !e.isDemo)
      : allEvents,
    bookings: filteredBookings,
    historicalCategoryEvents: excludeDemoApplied
      ? sameCategoryEvents.filter((e) => !e.isDemo)
      : sameCategoryEvents,
    historicalCategoryBookings: histCatBookings,
    feeRates,
    totalCostInr: params.totalCostInr ?? null,
    overrides: params.overrides,
    demoMeta: {
      excludeDemoApplied,
      hasRealRecords,
      hasDemoRecords,
      demoRecordsExcludedCount,
    },
  });

  return { ok: true, forecast };
}

export async function fetchOrganizerRevenueData(params: {
  organizerId: string;
  role: string;
  eventId?: string;
  excludeDemo?: boolean;
  page?: number;
  limit?: number;
}): Promise<
  | {
      ok: true;
      pagination: { page: number; limit: number; totalEvents: number; totalPages: number };
      data: RevenueDataBreakdownResult;
    }
  | { ok: false; statusCode: number; error: string }
> {
  const eventId = params.eventId?.trim() || undefined;
  const page = Math.max(1, Math.floor(params.page || 1));
  const limit = Math.min(50, Math.max(1, Math.floor(params.limit || 20)));

  let ownerId = params.organizerId;
  let totalEvents = 0;
  let eventRows: Array<{
    id: string;
    title: string;
    category: string;
    city: string;
    status: string;
    isDemo: boolean;
    startAt: Date | null;
    createdAt: Date;
    ticketTiers: unknown;
    organizerPgId: string;
  }> = [];

  if (eventId) {
    const single = await prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        category: true,
        city: true,
        status: true,
        isDemo: true,
        startAt: true,
        createdAt: true,
        ticketTiers: true,
        organizerPgId: true,
      },
    });
    if (!single) {
      return { ok: false, statusCode: 404, error: 'Event not found' };
    }
    if (params.role !== 'ADMIN' && single.organizerPgId !== params.organizerId) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Forbidden: cannot access revenue data for another organizer\'s event.',
      };
    }
    ownerId = single.organizerPgId;
    eventRows = [single];
    totalEvents = 1;
  } else {
    const [count, rows] = await Promise.all([
      prisma.event.count({ where: { organizerPgId: ownerId } }),
      prisma.event.findMany({
        where: { organizerPgId: ownerId },
        select: {
          id: true,
          title: true,
          category: true,
          city: true,
          status: true,
          isDemo: true,
          startAt: true,
          createdAt: true,
          ticketTiers: true,
          organizerPgId: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    totalEvents = count;
    eventRows = rows;
  }

  const eventIds = eventRows.map((e) => e.id);
  const [rawBookings, viewGroups, feeRates] = await Promise.all([
    eventIds.length > 0
      ? prisma.booking.findMany({
          where: { eventMongoId: { in: eventIds } },
          select: {
            id: true,
            eventMongoId: true,
            status: true,
            subtotalInr: true,
            commissionInr: true,
            commissionRateApplied: true,
            isDemo: true,
            createdAt: true,
            tickets: { select: { id: true, tierName: true, priceInr: true, status: true } },
            payments: { select: { id: true, amountInr: true, status: true } },
            refunds: { select: { id: true, amountInr: true, organizerBearInr: true, status: true } },
          },
          orderBy: { createdAt: 'asc' },
          take: 5000,
        })
      : Promise.resolve([]),
    eventIds.length > 0
      ? prisma.analyticsEvent
          .groupBy({
            by: ['eventId'],
            where: {
              eventId: { in: eventIds },
              stage: { in: ['VIEW', 'EVENT_VIEW', 'PAGE_VIEW'] },
            },
            _count: { id: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
    loadActiveFeeRates(ownerId),
  ]);

  const mappedAll = mapBookingsToInput(rawBookings);
  const hasRealRecords = mappedAll.some((b) => !b.isDemo);
  const hasDemoRecords = mappedAll.some((b) => b.isDemo);
  const excludeDemoApplied =
    params.excludeDemo === true || (params.excludeDemo !== false && hasRealRecords);

  const filteredBookings = excludeDemoApplied
    ? mappedAll.filter((b) => !b.isDemo)
    : mappedAll;
  const demoRecordsExcludedCount = mappedAll.length - filteredBookings.length;

  const viewCountsByEventId: Record<string, number> = {};
  for (const g of viewGroups) {
    if (g.eventId) viewCountsByEventId[g.eventId] = g._count.id;
  }

  const eventsInput: PredictorEventInput[] = eventRows.map((e) => ({
    id: e.id,
    title: e.title,
    category: e.category,
    city: e.city,
    status: e.status,
    isDemo: e.isDemo,
    startAt: e.startAt,
    createdAt: e.createdAt,
    ticketTiers: parseTiers(e.ticketTiers),
  }));

  const data = computeRevenueDataBreakdown({
    events: eventsInput,
    bookings: filteredBookings,
    viewCountsByEventId,
    feeRates,
    demoMeta: {
      excludeDemoApplied,
      hasRealRecords,
      hasDemoRecords,
      demoRecordsExcludedCount,
    },
  });

  return {
    ok: true,
    pagination: {
      page,
      limit,
      totalEvents,
      totalPages: Math.max(1, Math.ceil(totalEvents / limit)),
    },
    data,
  };
}

export async function runRevenuePredictorExplanation(params: {
  organizerId: string;
  forecast: RevenueForecastResult;
}): Promise<
  | {
      ok: true;
      provider: AiProviderName;
      model: string;
      data: Record<string, unknown>;
      cacheHit: boolean;
      latencyMs: number;
      quota: ReturnType<typeof getOrganizerAiStatus>;
    }
  | {
      ok: false;
      statusCode: number;
      errorCode: string;
      error: string;
      quota: ReturnType<typeof getOrganizerAiStatus>;
    }
> {
  const { organizerId, forecast } = params;
  const cfg = getAiProviderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'AI_PROVIDER_UNCONFIGURED',
      error:
        'AI Revenue Predictor narrative is not configured yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) on the server. All deterministic forecast scenarios remain available.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(
      `${organizerId}:${cfg.provider}:${cfg.model}:${forecast.eventId ?? 'portfolio'}:${JSON.stringify(forecast.actuals)}:${JSON.stringify(forecast.scenarios)}:${forecast.totalCostInr}`
    )
    .digest('hex');

  const cached = forecastExplanationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ok: true,
      provider: cfg.provider,
      model: cfg.model,
      data: cached.payload,
      cacheHit: true,
      latencyMs: 0,
      quota: getOrganizerAiStatus(organizerId),
    };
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

  const { systemPrompt, userPrompt, maxOutputTokens } = buildRevenuePredictorPrompts(forecast);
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
      error: call.errorMessage || 'AI revenue explanation failed. Please retry.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validateRevenuePredictorOutput(call.rawText);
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
  const payload = validated.data as unknown as Record<string, unknown>;
  forecastExplanationCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    payload,
  });
  if (forecastExplanationCache.size > 150) {
    const now = Date.now();
    for (const [k, v] of forecastExplanationCache.entries()) {
      if (v.expiresAt <= now) forecastExplanationCache.delete(k);
    }
  }

  return {
    ok: true,
    provider: call.provider,
    model: call.model,
    data: payload,
    cacheHit: false,
    latencyMs: call.latencyMs,
    quota: getOrganizerAiStatus(organizerId),
  };
}

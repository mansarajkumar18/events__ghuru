// AI 4 – Audience & Booking Insights Service
// Strict organizer isolation, zero PII Prisma select, k>=5 suppression, shared AI gateway.

import crypto from 'node:crypto';
import { prisma } from '../../config/postgres.js';
import { callAiModel, getAiProviderConfig, type AiProviderName } from './provider.js';
import {
  checkOrganizerRateAndQuota,
  getOrganizerAiStatus,
  recordAiUsage,
} from './assistantService.js';
import { computeAudienceAndBookingSummary } from './insightsCalculator.js';
import { buildInsightsPrompts, validateInsightsOutput } from './insightsTemplates.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const insightsCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

export type InsightsRange = '7d' | '30d' | '90d' | 'this_year' | 'custom' | 'all';

function resolveRangeDays(
  range?: string,
  from?: string,
  to?: string
): { range: InsightsRange; days: number | null; label: string; since: Date | null; until: Date | null } {
  const clean = String(range || '30d').toLowerCase();
  const now = Date.now();
  if (clean === '7d') return { range: '7d', days: 7, label: 'Last 7 days', since: new Date(now - 7 * 86400000), until: null };
  if (clean === '90d') return { range: '90d', days: 90, label: 'Last 90 days', since: new Date(now - 90 * 86400000), until: null };
  if (clean === 'this_year') {
    const yr = new Date().getUTCFullYear();
    const start = new Date(`${yr}-01-01T00:00:00+05:30`);
    const days = Math.max(1, Math.ceil((now - start.getTime()) / 86400000));
    return { range: 'this_year', days, label: `Year ${yr}`, since: start, until: null };
  }
  if (clean === 'custom' && from && to) {
    const s = new Date(`${from}T00:00:00+05:30`);
    const u = new Date(`${to}T23:59:59+05:30`);
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(u.getTime()) && u >= s) {
      const days = Math.max(1, Math.ceil((u.getTime() - s.getTime()) / 86400000));
      return { range: 'custom', days, label: `${from} → ${to}`, since: s, until: u };
    }
  }
  if (clean === 'all') return { range: 'all', days: null, label: 'All time', since: null, until: null };
  return { range: '30d', days: 30, label: 'Last 30 days', since: new Date(now - 30 * 86400000), until: null };
}

export async function fetchOrganizerInsightsSummary(params: {
  organizerId: string;
  role: string;
  range?: string;
  from?: string;
  to?: string;
  status?: string;
  tierName?: string;
  eventCategory?: string;
  eventId?: string;
}) {
  const { range, days, label, since, until } = resolveRangeDays(params.range, params.from, params.to);

  // Scoped strictly to organizer's own events (unless ADMIN explicitly views an event)
  const catFilter = params.eventCategory?.trim() || undefined;
  const eventWhere = params.eventId
    ? { id: String(params.eventId) }
    : {
        organizerPgId: params.organizerId,
        ...(catFilter ? { category: { equals: catFilter, mode: 'insensitive' as const } } : {}),
      };

  const events = await prisma.event.findMany({
    where: eventWhere,
    select: {
      id: true,
      title: true,
      category: true,
      city: true,
      startAt: true,
      status: true,
      organizerPgId: true,
      ticketTiers: true,
    },
    take: 50,
  });

  if (params.eventId) {
    if (events.length === 0) {
      return { ok: false as const, statusCode: 404, error: 'Event not found' };
    }
    if (params.role !== 'ADMIN' && events[0].organizerPgId !== params.organizerId) {
      return {
        ok: false as const,
        statusCode: 403,
        error: 'Forbidden: cannot access another organizer\'s booking insights.',
      };
    }
  }

  const eventIds = events.map((e) => e.id);
  if (eventIds.length === 0) {
    return {
      ok: true as const,
      range,
      summary: computeAudienceAndBookingSummary({
        events: [],
        bookings: [],
        rangeLabel: label,
        rangeDays: days,
      }),
    };
  }

  const statusFilter =
    params.status && ['CONFIRMED', 'PENDING', 'CANCELLED', 'REFUNDED'].includes(params.status.toUpperCase())
      ? (params.status.toUpperCase() as 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REFUNDED')
      : undefined;
  const tierFilter = params.tierName?.trim() || undefined;

  // Explicitly exclude ALL PII fields (attendeeName, attendeeEmail, attendeePhone, attendeesJson)
  const bookings = await prisma.booking.findMany({
    where: {
      eventMongoId: { in: eventIds },
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(since || until
        ? {
            createdAt: {
              ...(since ? { gte: since } : {}),
              ...(until ? { lte: until } : {}),
            },
          }
        : {}),
      ...(tierFilter
        ? { tickets: { some: { tierName: { equals: tierFilter, mode: 'insensitive' } } } }
        : {}),
    },
    select: {
      id: true,
      userId: true,
      eventMongoId: true,
      city: true,
      status: true,
      subtotalInr: true,
      promoCode: true,
      utmSource: true,
      utmCampaign: true,
      createdAt: true,
      tickets: { select: { id: true } },
      payments: { select: { id: true, amountInr: true, status: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 5000,
  });

  const summary = computeAudienceAndBookingSummary({
    events: events.map((e) => ({
      id: e.id,
      title: e.title,
      category: e.category,
      city: e.city,
      startAt: e.startAt,
      status: e.status,
      ticketTiers: Array.isArray(e.ticketTiers)
        ? (e.ticketTiers as Array<{ name?: string; priceInr?: number; capacity?: number; sold?: number }>)
        : [],
    })),
    bookings: bookings.map((b) => {
      // Deduplicate CAPTURED payments only — never count FAILED or PENDING as confirmed revenue
      const seenPay = new Set<string>();
      let capturedPaymentInr = 0;
      for (const p of b.payments) {
        if (p.status === 'CAPTURED' && !seenPay.has(p.id)) {
          seenPay.add(p.id);
          capturedPaymentInr += Math.max(0, Number(p.amountInr) || 0);
        }
      }
      return {
        id: b.id,
        userId: b.userId,
        eventMongoId: b.eventMongoId,
        city: b.city,
        status: b.status,
        subtotalInr: b.subtotalInr,
        promoCode: b.promoCode,
        utmSource: b.utmSource,
        utmCampaign: b.utmCampaign,
        ticketCount: b.tickets.length || 1,
        capturedPaymentInr,
        createdAt: b.createdAt,
      };
    }),
    rangeLabel: label,
    rangeDays: days,
  });

  return { ok: true as const, range, summary };
}

export async function runAiInsightsExplanation(params: {
  organizerId: string;
  summary: ReturnType<typeof computeAudienceAndBookingSummary>;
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
  const { organizerId, summary } = params;
  if (!summary.hasData) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_NO_BOOKING_DATA',
      error: 'No verified bookings found in the selected period. AI insights require real booking data.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const cfg = getAiProviderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'AI_PROVIDER_UNCONFIGURED',
      error:
        'AI Insights narrative is not configured yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) on the server. All booking & audience metrics above remain available.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  // Send strictly the anonymized aggregate object (zero PII)
  const anonymizedPayload = {
    rangeLabel: summary.rangeLabel,
    overview: summary.overview,
    peaks: summary.peaks,
    eventPerformance: summary.eventPerformance.slice(0, 12),
    categoryTierPerformance: summary.categoryTierPerformance.slice(0, 12),
    audience: summary.audience,
    limitations: summary.limitations,
  };

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${organizerId}:${cfg.provider}:${cfg.model}:${JSON.stringify(anonymizedPayload)}`)
    .digest('hex');

  const cached = insightsCache.get(cacheKey);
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

  const { systemPrompt, userPrompt, maxOutputTokens } = buildInsightsPrompts(anonymizedPayload);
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
      error: call.errorMessage || 'AI insights generation failed. Please retry.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validateInsightsOutput(call.rawText);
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
  insightsCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload: validated.data });
  if (insightsCache.size > 150) {
    const now = Date.now();
    for (const [k, v] of insightsCache.entries()) {
      if (v.expiresAt <= now) insightsCache.delete(k);
    }
  }

  return {
    ok: true,
    provider: call.provider,
    model: call.model,
    data: validated.data,
    cacheHit: false,
    latencyMs: call.latencyMs,
    quota: getOrganizerAiStatus(organizerId),
  };
}

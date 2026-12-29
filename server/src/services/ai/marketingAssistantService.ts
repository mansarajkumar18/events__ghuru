// AI 6 – AI Marketing Assistant Service
// Strict organizer isolation, zero-PII Prisma queries, demo filtering, shared AI gateway.

import crypto from 'node:crypto';
import { prisma } from '../../config/postgres.js';
import { callAiModel, getAiProviderConfig, type AiProviderName } from './provider.js';
import { detectPromptInjection, redactPii, sanitizeString } from './safety.js';
import {
  checkOrganizerRateAndQuota,
  getOrganizerAiStatus,
  recordAiUsage,
} from './assistantService.js';
import {
  computeMarketingPerformance,
  type MarketingPerformanceSummary,
} from './marketingPerformanceCalculator.js';
import {
  buildMarketingPrompts,
  validateMarketingOutput,
  type MarketingAction,
  type MarketingEventContext,
} from './marketingAssistantTemplates.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const marketingCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

export async function fetchOrganizerMarketingPerformance(params: {
  organizerId: string;
  role: string;
  eventId?: string;
  excludeDemo?: boolean;
}): Promise<
  | { ok: true; scope: 'EVENT' | 'PORTFOLIO'; eventId: string | null; eventTitle: string; performance: MarketingPerformanceSummary }
  | { ok: false; statusCode: number; error: string }
> {
  const eventId = params.eventId?.trim() || undefined;
  let ownerId = params.organizerId;
  let eventTitle = 'All Organizer Events (Portfolio)';
  let eventIds: string[] = [];

  if (eventId) {
    const ev = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, title: true, organizerPgId: true },
    });
    if (!ev) return { ok: false, statusCode: 404, error: 'Event not found' };
    if (params.role !== 'ADMIN' && ev.organizerPgId !== params.organizerId) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Forbidden: cannot access marketing performance for another organizer\'s event.',
      };
    }
    ownerId = ev.organizerPgId;
    eventTitle = ev.title;
    eventIds = [ev.id];
  } else {
    const evs = await prisma.event.findMany({
      where: { organizerPgId: ownerId },
      select: { id: true },
      take: 60,
    });
    eventIds = evs.map((e) => e.id);
  }

  const orgProfile = await prisma.organizerProfile
    .findUnique({ where: { userId: ownerId }, select: { id: true } })
    .catch(() => null);

  // Zero-PII selects: explicitly omit attendeeName, attendeeEmail, attendeePhone, attendeesJson
  const [rawBookings, rawAnalytics, rawPromos] = await Promise.all([
    eventIds.length > 0
      ? prisma.booking.findMany({
          where: { eventMongoId: { in: eventIds } },
          select: {
            id: true,
            eventMongoId: true,
            status: true,
            subtotalInr: true,
            discountInr: true,
            promoCode: true,
            utmSource: true,
            utmCampaign: true,
            bannerSlot: true,
            isDemo: true,
            createdAt: true,
            tickets: { select: { id: true, status: true } },
          },
          take: 5000,
        })
      : Promise.resolve([]),
    eventIds.length > 0
      ? prisma.analyticsEvent
          .findMany({
            where: { eventId: { in: eventIds } },
            select: {
              stage: true,
              eventId: true,
              utmSource: true,
              utmCampaign: true,
              bannerSlot: true,
              isDemo: true,
            },
            take: 10000,
          })
          .catch(() => [])
      : Promise.resolve([]),
    orgProfile
      ? prisma.promoCode
          .findMany({
            where: {
              organizerId: orgProfile.id,
              ...(eventId ? { OR: [{ eventMongoId: eventId }, { eventMongoId: null }] } : {}),
            },
            select: {
              code: true,
              eventMongoId: true,
              discountType: true,
              discountValue: true,
              usedCount: true,
              usageLimit: true,
              active: true,
              expiresAt: true,
            },
            take: 50,
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const hasRealRecords = rawBookings.some((b) => !b.isDemo);
  const hasDemoRecords = rawBookings.some((b) => b.isDemo);
  const excludeDemoApplied =
    params.excludeDemo === true || (params.excludeDemo !== false && hasRealRecords);

  const filteredBookings = excludeDemoApplied ? rawBookings.filter((b) => !b.isDemo) : rawBookings;
  const filteredAnalytics = excludeDemoApplied ? rawAnalytics.filter((a) => !a.isDemo) : rawAnalytics;
  const demoRecordsExcludedCount = rawBookings.length - filteredBookings.length;

  const performance = computeMarketingPerformance({
    bookings: filteredBookings.map((b) => ({
      id: b.id,
      eventMongoId: b.eventMongoId,
      status: b.status,
      subtotalInr: b.subtotalInr,
      discountInr: b.discountInr,
      promoCode: b.promoCode,
      utmSource: b.utmSource,
      utmCampaign: b.utmCampaign,
      bannerSlot: b.bannerSlot,
      isDemo: b.isDemo,
      ticketCount: b.tickets.filter((t) => t.status !== 'CANCELLED').length,
      createdAt: b.createdAt,
    })),
    analyticsEvents: filteredAnalytics,
    promos: rawPromos,
    demoMeta: {
      excludeDemoApplied,
      hasRealRecords,
      hasDemoRecords,
      demoRecordsExcludedCount,
    },
  });

  return {
    ok: true,
    scope: eventId ? 'EVENT' : 'PORTFOLIO',
    eventId: eventId ?? null,
    eventTitle,
    performance,
  };
}

export async function runMarketingAssistant(params: {
  organizerId: string;
  role: string;
  action: MarketingAction;
  eventId?: string;
  excludeDemo?: boolean;
  context?: MarketingEventContext;
}): Promise<
  | {
      ok: true;
      action: MarketingAction;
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
  const { organizerId, role, action } = params;
  let hydrated: MarketingEventContext = {
    ...(params.context || {}),
    title: redactPii(sanitizeString(params.context?.title, 180)),
    description: redactPii(sanitizeString(params.context?.description, 1500)),
    targetAudience: redactPii(sanitizeString(params.context?.targetAudience, 220)),
    objective: redactPii(sanitizeString(params.context?.objective, 200)),
    budgetNotes: redactPii(sanitizeString(params.context?.budgetNotes, 200)),
  };

  if (params.eventId) {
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
        startAt: true,
        minPriceInr: true,
        description: true,
        highlights: true,
        ticketTiers: true,
      },
    });
    if (!ev) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'EVENT_NOT_FOUND',
        error: 'Event not found',
        quota: getOrganizerAiStatus(organizerId),
      };
    }
    if (role !== 'ADMIN' && ev.organizerPgId !== organizerId) {
      return {
        ok: false,
        statusCode: 403,
        errorCode: 'FORBIDDEN',
        error: 'Forbidden: you can only generate marketing plans for your own events.',
        quota: getOrganizerAiStatus(organizerId),
      };
    }

    const tiers = Array.isArray(ev.ticketTiers)
      ? (ev.ticketTiers as Array<{ name?: string; priceInr?: number; capacity?: number }>).map((t) => ({
          name: String(t.name || 'Tier'),
          priceInr: Math.max(0, Number(t.priceInr) || 0),
          capacity: Math.max(0, Number(t.capacity) || 0),
        }))
      : [];
    const totalCapacity = tiers.reduce((s, t) => s + t.capacity, 0);
    const daysRemaining =
      ev.startAt && ev.startAt.getTime() > Date.now()
        ? Math.max(0, Math.ceil((ev.startAt.getTime() - Date.now()) / 86_400_000))
        : ev.startAt
          ? 0
          : null;

    // Fetch zero-PII booking count & ticket count for strategy grounding
    const confirmedBookings = await prisma.booking
      .findMany({
        where: { eventMongoId: ev.id, status: 'CONFIRMED', ...(params.excludeDemo === true ? { isDemo: false } : {}) },
        select: { id: true, tickets: { select: { id: true, status: true } } },
        take: 2000,
      })
      .catch(() => []);
    const confirmedTicketsSold = confirmedBookings.reduce(
      (sum, b) => sum + b.tickets.filter((t) => t.status !== 'CANCELLED').length,
      0
    );

    hydrated = {
      ...hydrated,
      title: ev.title,
      category: ev.category,
      city: ev.city,
      venueName: ev.venueName,
      dateDisplay: ev.dateDisplay,
      startAtIso: ev.startAt ? ev.startAt.toISOString() : null,
      daysRemaining,
      minPriceInr: ev.minPriceInr,
      totalCapacity: totalCapacity > 0 ? totalCapacity : null,
      confirmedBookingsCount: confirmedBookings.length,
      confirmedTicketsSold,
      hasBookingHistory: confirmedBookings.length > 0,
      ticketTiers: tiers,
      description: ev.description,
      highlights: ev.highlights,
    };
  }

  const combinedText = [
    hydrated.title,
    hydrated.description,
    hydrated.targetAudience,
    hydrated.objective,
    hydrated.budgetNotes,
  ]
    .filter(Boolean)
    .join('\n');

  if (detectPromptInjection(combinedText)) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INVALID_INPUT',
      error: 'Input contains disallowed instruction-like phrasing. Keep only event & marketing details.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  if (action !== 'PERFORMANCE_ADVICE' && (!hydrated.title || hydrated.title.trim().length < 3)) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INSUFFICIENT_CONTEXT',
      error: 'Select an event or enter an event title (3+ characters) before generating marketing plans.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  if (action === 'PERFORMANCE_ADVICE') {
    const perfRes = await fetchOrganizerMarketingPerformance({
      organizerId,
      role,
      eventId: params.eventId,
      excludeDemo: params.excludeDemo,
    });
    if (!perfRes.ok) {
      return {
        ok: false,
        statusCode: perfRes.statusCode,
        errorCode: 'PERFORMANCE_FETCH_FAILED',
        error: perfRes.error,
        quota: getOrganizerAiStatus(organizerId),
      };
    }
    if (!perfRes.performance.hasBookingData && !perfRes.performance.hasAttributionData) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'NO_MARKETING_DATA',
        error: 'No verified booking or campaign attribution data found yet for performance advice.',
        quota: getOrganizerAiStatus(organizerId),
      };
    }
    hydrated.performance = perfRes.performance;
  }

  const cfg = getAiProviderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'AI_PROVIDER_UNCONFIGURED',
      error:
        'AI Marketing Assistant is not configured on this server yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) on the server to enable AI generation.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${organizerId}:${cfg.provider}:${cfg.model}:${action}:${JSON.stringify(hydrated)}`)
    .digest('hex');
  const cached = marketingCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ok: true,
      action,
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

  const { systemPrompt, userPrompt, maxOutputTokens } = buildMarketingPrompts(action, hydrated);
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
      error: call.errorMessage || 'AI marketing generation failed. Please retry.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validateMarketingOutput(action, call.rawText);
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
  marketingCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    payload: validated.data,
  });
  if (marketingCache.size > 150) {
    const now = Date.now();
    for (const [k, v] of marketingCache.entries()) {
      if (v.expiresAt <= now) marketingCache.delete(k);
    }
  }

  return {
    ok: true,
    action,
    provider: call.provider,
    model: call.model,
    data: validated.data,
    cacheHit: false,
    latencyMs: call.latencyMs,
    quota: getOrganizerAiStatus(organizerId),
  };
}

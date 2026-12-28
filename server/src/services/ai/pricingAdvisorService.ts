// AI 3 – AI Ticket Pricing Advisor Service
// Reuses AI 1 provider, safety, rate-limiting, daily quota & cost telemetry.

import crypto from 'node:crypto';
import { prisma } from '../../config/postgres.js';
import { callAiModel, getAiProviderConfig, type AiProviderName } from './provider.js';
import {
  detectPromptInjection,
  extractVerifyMarkers,
  redactPii,
  sanitizeString,
} from './safety.js';
import {
  checkOrganizerRateAndQuota,
  getOrganizerAiStatus,
  recordAiUsage,
} from './assistantService.js';
import {
  buildPricingAdvisorPrompts,
  validatePricingAdvisorOutput,
  type PricingAdvisorAction,
  type PricingAdvisorContext,
  type PricingHistoricalSummary,
} from './pricingAdvisorTemplates.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const advisorCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

export async function getOrganizerHistoricalPricingSummary(
  organizerId: string
): Promise<PricingHistoricalSummary> {
  try {
    const events = await prisma.event.findMany({
      where: { organizerPgId: organizerId },
      select: { id: true, minPriceInr: true },
      take: 30,
    });
    if (events.length === 0) {
      return {
        dataBasis: 'INPUT_ONLY',
        pastEventsCount: 0,
        confirmedBookingsCount: 0,
        avgTicketSubtotalInr: null,
        avgEventMinPriceInr: null,
        refundRatePct: null,
      };
    }
    const eventIds = events.map((e) => e.id);
    const [confirmedAgg, refundedCount] = await Promise.all([
      prisma.booking.aggregate({
        where: { eventMongoId: { in: eventIds }, status: 'CONFIRMED' },
        _count: { id: true },
        _avg: { subtotalInr: true },
      }),
      prisma.booking.count({
        where: { eventMongoId: { in: eventIds }, status: 'REFUNDED' },
      }),
    ]);

    const confirmedCount = confirmedAgg._count.id || 0;
    const totalRelevant = confirmedCount + refundedCount;
    const avgMin = Math.round(
      events.reduce((s, e) => s + (Number(e.minPriceInr) || 0), 0) / events.length
    );

    return {
      dataBasis: confirmedCount > 0 ? 'HISTORICAL_PLUS_INPUT' : 'INPUT_ONLY',
      pastEventsCount: events.length,
      confirmedBookingsCount: confirmedCount,
      avgTicketSubtotalInr:
        confirmedAgg._avg.subtotalInr !== null ? Math.round(confirmedAgg._avg.subtotalInr) : null,
      avgEventMinPriceInr: avgMin,
      refundRatePct:
        totalRelevant > 0 ? Number(((refundedCount / totalRelevant) * 100).toFixed(1)) : null,
    };
  } catch {
    return {
      dataBasis: 'INPUT_ONLY',
      pastEventsCount: 0,
      confirmedBookingsCount: 0,
      avgTicketSubtotalInr: null,
      avgEventMinPriceInr: null,
      refundRatePct: null,
    };
  }
}

function sanitizePricingContext(ctx: PricingAdvisorContext): PricingAdvisorContext {
  return {
    title: redactPii(sanitizeString(ctx.title, 200)),
    category: sanitizeString(ctx.category, 60),
    city: sanitizeString(ctx.city, 60),
    venueName: redactPii(sanitizeString(ctx.venueName, 160)),
    eventDate: sanitizeString(ctx.eventDate, 80),
    eventType: sanitizeString(ctx.eventType, 40) || 'Offline',
    durationHours:
      typeof ctx.durationHours === 'number' && Number.isFinite(ctx.durationHours)
        ? Math.max(0.5, Math.min(240, ctx.durationHours))
        : undefined,
    targetAudience: redactPii(sanitizeString(ctx.targetAudience, 200)),
    expectedAudienceSize:
      typeof ctx.expectedAudienceSize === 'number' && Number.isFinite(ctx.expectedAudienceSize)
        ? Math.max(1, Math.min(1_000_000, Math.round(ctx.expectedAudienceSize)))
        : undefined,
    totalCapacity:
      typeof ctx.totalCapacity === 'number' && Number.isFinite(ctx.totalCapacity)
        ? Math.max(1, Math.min(1_000_000, Math.round(ctx.totalCapacity)))
        : undefined,
    totalCostInr:
      typeof ctx.totalCostInr === 'number' && Number.isFinite(ctx.totalCostInr) && ctx.totalCostInr >= 0
        ? Math.min(100_000_000, Math.round(ctx.totalCostInr))
        : undefined,
    pricingObjective:
      ctx.pricingObjective === 'affordable' ||
      ctx.pricingObjective === 'premium' ||
      ctx.pricingObjective === 'revenue_focused'
        ? ctx.pricingObjective
        : 'balanced',
    currentMinPriceInr:
      typeof ctx.currentMinPriceInr === 'number' &&
      Number.isFinite(ctx.currentMinPriceInr) &&
      ctx.currentMinPriceInr >= 0
        ? Math.round(ctx.currentMinPriceInr)
        : undefined,
    currentTiers: Array.isArray(ctx.currentTiers)
      ? ctx.currentTiers.slice(0, 12).map((t) => ({
          name: sanitizeString(t?.name, 60) || 'Tier',
          priceInr: Math.max(0, Math.round(Number(t?.priceInr) || 0)),
          capacity: Math.max(1, Math.round(Number(t?.capacity) || 1)),
          sold: Math.max(0, Math.round(Number(t?.sold) || 0)),
          minPriceInr: typeof t?.minPriceInr === 'number' && Number.isFinite(t.minPriceInr) && t.minPriceInr >= 0 ? Math.round(t.minPriceInr) : undefined,
          maxPriceInr: typeof t?.maxPriceInr === 'number' && Number.isFinite(t.maxPriceInr) && t.maxPriceInr >= 0 ? Math.round(t.maxPriceInr) : undefined,
          saleStartDate: sanitizeString(t?.saleStartDate, 40) || undefined,
          saleEndDate: sanitizeString(t?.saleEndDate, 40) || undefined,
          benefits: redactPii(sanitizeString(t?.benefits, 200)) || undefined,
        }))
      : [],
    targetCategoryName: sanitizeString(ctx.targetCategoryName, 60) || undefined,
    isLiveEvent: Boolean(ctx.isLiveEvent),
    extraNotes: redactPii(sanitizeString(ctx.extraNotes, 1000)),
    historical: ctx.historical,
  };
}

export async function runPricingAdvisor(params: {
  organizerId: string;
  action: PricingAdvisorAction;
  context: PricingAdvisorContext;
}): Promise<
  | {
      ok: true;
      action: PricingAdvisorAction;
      provider: AiProviderName;
      model: string;
      data: Record<string, unknown>;
      dataBasis: 'HISTORICAL_PLUS_INPUT' | 'INPUT_ONLY';
      historical: PricingHistoricalSummary;
      verifyMarkers: string[];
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
  const { organizerId, action } = params;
  const cleanCtx = sanitizePricingContext(params.context || {});

  const combined = [
    cleanCtx.title,
    cleanCtx.category,
    cleanCtx.city,
    cleanCtx.targetAudience,
    cleanCtx.extraNotes,
  ]
    .filter(Boolean)
    .join(' ');

  if (detectPromptInjection(combined)) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INVALID_INPUT',
      error: 'Input contains disallowed instruction-like phrasing. Please provide only event details.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  if (combined.trim().length < 3 && !cleanCtx.totalCapacity) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INSUFFICIENT_CONTEXT',
      error: 'Please select an event or provide category, city, and ticket capacity first.',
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
        'AI Pricing Advisor is not configured on this server yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) to enable AI recommendations. The deterministic revenue calculator still works.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const historical = cleanCtx.historical ?? {
    dataBasis: 'INPUT_ONLY' as const,
    pastEventsCount: 0,
    confirmedBookingsCount: 0,
    avgTicketSubtotalInr: null,
    avgEventMinPriceInr: null,
    refundRatePct: null,
  };
  cleanCtx.historical = historical;

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${organizerId}:${cfg.provider}:${cfg.model}:${action}:${JSON.stringify(cleanCtx)}`)
    .digest('hex');

  const cached = advisorCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ok: true,
      action,
      provider: cfg.provider,
      model: cfg.model,
      data: cached.payload,
      dataBasis: historical.dataBasis,
      historical,
      verifyMarkers: extractVerifyMarkers(JSON.stringify(cached.payload)),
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

  const { systemPrompt, userPrompt, maxOutputTokens } = buildPricingAdvisorPrompts(action, cleanCtx);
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
      error: call.errorMessage || 'AI pricing recommendation failed. Please retry.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validatePricingAdvisorOutput(action, call.rawText);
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
  advisorCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload: validated.data });
  if (advisorCache.size > 200) {
    const now = Date.now();
    for (const [k, v] of advisorCache.entries()) {
      if (v.expiresAt <= now) advisorCache.delete(k);
    }
  }

  return {
    ok: true,
    action,
    provider: call.provider,
    model: call.model,
    data: validated.data,
    dataBasis: historical.dataBasis,
    historical,
    verifyMarkers: extractVerifyMarkers(JSON.stringify(validated.data)),
    cacheHit: false,
    latencyMs: call.latencyMs,
    quota: getOrganizerAiStatus(organizerId),
  };
}

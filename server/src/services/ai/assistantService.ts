// Orchestration service: rate limiting, daily quota, input hash caching,
// PII redaction, moderation filtering, and usage/cost telemetry (in-memory, zero schema risk)

import crypto from 'node:crypto';
import { callAiModel, getAiProviderConfig, type AiProviderName } from './provider.js';
import {
  detectPromptInjection,
  extractVerifyMarkers,
  findModerationFlags,
  redactPii,
  sanitizeString,
} from './safety.js';
import { buildPrompts, validateAiOutput, type AiAction, type AiEventContext } from './templates.js';

const RATE_LIMIT_PER_MIN = Math.max(1, Number(process.env.AI_RATE_LIMIT_PER_MIN || 10));
const DAILY_QUOTA = Math.max(1, Number(process.env.AI_DAILY_QUOTA || 50));
const CACHE_TTL_MS = 10 * 60 * 1000;

const minuteBuckets = new Map<string, number[]>();
const dailyUsage = new Map<
  string,
  { day: string; count: number; tokensIn: number; tokensOut: number; costUsd: number }
>();
const responseCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getOrResetDaily(organizerId: string) {
  const today = getTodayKey();
  const cur = dailyUsage.get(organizerId);
  if (!cur || cur.day !== today) {
    const fresh = { day: today, count: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
    dailyUsage.set(organizerId, fresh);
    return fresh;
  }
  return cur;
}

export function recordAiUsage(organizerId: string, tokensIn: number, tokensOut: number, costUsd: number) {
  const usage = getOrResetDaily(organizerId);
  usage.count += 1;
  usage.tokensIn += tokensIn;
  usage.tokensOut += tokensOut;
  usage.costUsd += costUsd;
  return usage;
}

export function getOrganizerAiStatus(organizerId: string) {
  const cfg = getAiProviderConfig();
  const usage = getOrResetDaily(organizerId);
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    model: cfg.configured ? cfg.model : null,
    dailyLimit: DAILY_QUOTA,
    rateLimitPerMinute: RATE_LIMIT_PER_MIN,
    usedToday: usage.count,
    remainingToday: Math.max(0, DAILY_QUOTA - usage.count),
    tokensUsedToday: usage.tokensIn + usage.tokensOut,
    estimatedCostUsdToday: Number(usage.costUsd.toFixed(6)),
  };
}

export function checkOrganizerRateAndQuota(organizerId: string): {
  allowed: boolean;
  statusCode?: number;
  errorCode?: string;
  error?: string;
} {
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (minuteBuckets.get(organizerId) || []).filter((t) => t > windowStart);
  if (timestamps.length >= RATE_LIMIT_PER_MIN) {
    minuteBuckets.set(organizerId, timestamps);
    return {
      allowed: false,
      statusCode: 429,
      errorCode: 'AI_RATE_LIMIT',
      error: `Too many AI requests. Limit is ${RATE_LIMIT_PER_MIN} requests per minute.`,
    };
  }
  const usage = getOrResetDaily(organizerId);
  if (usage.count >= DAILY_QUOTA) {
    return {
      allowed: false,
      statusCode: 429,
      errorCode: 'AI_DAILY_QUOTA_EXCEEDED',
      error: `Daily AI assistant quota reached (${DAILY_QUOTA} requests/day). Try again tomorrow.`,
    };
  }
  timestamps.push(now);
  minuteBuckets.set(organizerId, timestamps);
  return { allowed: true };
}

function sanitizeContext(ctx: AiEventContext): AiEventContext {
  return {
    title: redactPii(sanitizeString(ctx.title, 200)),
    subtitle: redactPii(sanitizeString(ctx.subtitle, 240)),
    category: sanitizeString(ctx.category, 60),
    city: sanitizeString(ctx.city, 60),
    neighborhood: sanitizeString(ctx.neighborhood, 100),
    venueName: redactPii(sanitizeString(ctx.venueName, 160)),
    dateDisplay: sanitizeString(ctx.dateDisplay, 120),
    description: redactPii(sanitizeString(ctx.description, 4000)),
    highlightsText: redactPii(sanitizeString(ctx.highlightsText, 1200)),
    refundPolicy: redactPii(sanitizeString(ctx.refundPolicy, 600)),
    roughNotes: redactPii(sanitizeString(ctx.roughNotes, 2500)),
    eventType: sanitizeString(ctx.eventType, 40),
    targetAudience: redactPii(sanitizeString(ctx.targetAudience, 200)),
    eventPurpose: redactPii(sanitizeString(ctx.eventPurpose, 300)),
    replaceHighlight: redactPii(sanitizeString(ctx.replaceHighlight, 160)),
    existingHighlights: Array.isArray(ctx.existingHighlights)
      ? ctx.existingHighlights
          .slice(0, 12)
          .map((h) => redactPii(sanitizeString(h, 140)))
          .filter(Boolean)
      : [],
    tone:
      ctx.tone === 'energetic' || ctx.tone === 'warm' || ctx.tone === 'concise'
        ? ctx.tone
        : 'professional',
    titleStyle:
      ctx.titleStyle === 'creative' ||
      ctx.titleStyle === 'energetic' ||
      ctx.titleStyle === 'short' ||
      ctx.titleStyle === 'premium'
        ? ctx.titleStyle
        : 'professional',
    rewriteStyle:
      ctx.rewriteStyle === 'professional' ||
      ctx.rewriteStyle === 'simple' ||
      ctx.rewriteStyle === 'engaging' ||
      ctx.rewriteStyle === 'concise' ||
      ctx.rewriteStyle === 'formal'
        ? ctx.rewriteStyle
        : 'grammar_only',
    tierNames: Array.isArray(ctx.tierNames)
      ? ctx.tierNames.slice(0, 10).map((t) => sanitizeString(t, 60)).filter(Boolean)
      : [],
    minPriceInr: typeof ctx.minPriceInr === 'number' && Number.isFinite(ctx.minPriceInr)
      ? Math.max(0, ctx.minPriceInr)
      : undefined,
    hasCoverImage: Boolean(ctx.hasCoverImage),
    targetField: ctx.targetField,
    text: redactPii(sanitizeString(ctx.text, 4000)),
  };
}

export interface AssistantSuccessResult {
  ok: true;
  action: AiAction;
  provider: AiProviderName;
  model: string;
  data: Record<string, unknown>;
  verifyMarkers: string[];
  moderationFlags: string[];
  cacheHit: boolean;
  latencyMs: number;
  quota: ReturnType<typeof getOrganizerAiStatus>;
}

export interface AssistantErrorResult {
  ok: false;
  statusCode: number;
  errorCode: string;
  error: string;
  quota: ReturnType<typeof getOrganizerAiStatus>;
}

export async function runAiAssistant(params: {
  organizerId: string;
  action: AiAction;
  context: AiEventContext;
}): Promise<AssistantSuccessResult | AssistantErrorResult> {
  const { organizerId, action } = params;
  const cleanCtx = sanitizeContext(params.context || {});

  const combinedText = [
    cleanCtx.title,
    cleanCtx.subtitle,
    cleanCtx.description,
    cleanCtx.roughNotes,
    cleanCtx.text,
  ]
    .filter(Boolean)
    .join('\n');

  if (detectPromptInjection(combinedText)) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INVALID_INPUT',
      error: 'Input contains disallowed instruction-like phrasing. Please keep only event details.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  if ((action === 'GRAMMAR' || action === 'TAMIL_TO_ENGLISH') && !cleanCtx.text?.trim()) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_TEXT_REQUIRED',
      error: 'Please enter or select text to improve before running this assistant action.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  if (
    action === 'TITLE' ||
    action === 'CATEGORY' ||
    action === 'DESCRIPTION' ||
    action === 'HIGHLIGHTS' ||
    action === 'TAGS' ||
    action === 'SEO'
  ) {
    const infoLen = [
      cleanCtx.title,
      cleanCtx.subtitle,
      cleanCtx.description,
      cleanCtx.roughNotes,
      cleanCtx.venueName,
      cleanCtx.eventPurpose,
      cleanCtx.targetAudience,
      cleanCtx.highlightsText,
    ]
      .filter(Boolean)
      .join(' ')
      .trim().length;
    if (infoLen < 5) {
      const msgMap: Record<string, string> = {
        TITLE: 'Please enter at least a short event idea, venue, or description (5+ characters) before generating titles.',
        CATEGORY: 'Please enter at least an event title, description, or rough idea (5+ characters) before suggesting a category.',
        DESCRIPTION: 'Please enter at least an event title, purpose, or rough notes (5+ characters) before generating descriptions.',
        HIGHLIGHTS: 'Please enter at least an event title, description, or rough notes (5+ characters) before generating highlights.',
        TAGS: 'Please enter at least an event title, description, or highlights (5+ characters) before generating tags.',
        SEO: 'Please enter at least an event title, description, or highlights (5+ characters) before generating SEO keywords.',
      };
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'AI_INSUFFICIENT_CONTEXT',
        error: msgMap[action],
        quota: getOrganizerAiStatus(organizerId),
      };
    }
  }

  const cfg = getAiProviderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'AI_PROVIDER_UNCONFIGURED',
      error:
        'AI Event Assistant is not configured on this server yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) to enable AI generation.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${organizerId}:${cfg.provider}:${cfg.model}:${action}:${JSON.stringify(cleanCtx)}`)
    .digest('hex');

  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const outText = JSON.stringify(cached.payload);
    return {
      ok: true,
      action,
      provider: cfg.provider,
      model: cfg.model,
      data: cached.payload,
      verifyMarkers: extractVerifyMarkers(outText),
      moderationFlags: findModerationFlags(outText),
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

  const { systemPrompt, userPrompt, maxOutputTokens } = buildPrompts(action, cleanCtx);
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
      error: call.errorMessage || 'AI generation failed. Please try again.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validateAiOutput(action, call.rawText);
  if (!validated.valid) {
    return {
      ok: false,
      statusCode: 502,
      errorCode: 'AI_INVALID_OUTPUT',
      error: validated.error,
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  // Record usage & cache after successful validated generation
  const usage = getOrResetDaily(organizerId);
  usage.count += 1;
  usage.tokensIn += call.tokensIn;
  usage.tokensOut += call.tokensOut;
  usage.costUsd += call.estimatedCostUsd;

  responseCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    payload: validated.data,
  });

  // Compact bounded cache cleanup
  if (responseCache.size > 200) {
    const now = Date.now();
    for (const [k, v] of responseCache.entries()) {
      if (v.expiresAt <= now) responseCache.delete(k);
    }
  }

  const outText = JSON.stringify(validated.data);
  return {
    ok: true,
    action,
    provider: call.provider,
    model: call.model,
    data: validated.data,
    verifyMarkers: extractVerifyMarkers(outText),
    moderationFlags: findModerationFlags(outText),
    cacheHit: false,
    latencyMs: call.latencyMs,
    quota: getOrganizerAiStatus(organizerId),
  };
}

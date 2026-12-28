// AI 2 – AI Content Studio Service
// Reuses AI 1 provider, safety, rate-limiting, daily quota & cost telemetry.

import crypto from 'node:crypto';
import { callAiModel, getAiProviderConfig, type AiProviderName } from './provider.js';
import {
  detectPromptInjection,
  extractVerifyMarkers,
  findModerationFlags,
  redactPii,
  sanitizeString,
} from './safety.js';
import {
  checkOrganizerRateAndQuota,
  getOrganizerAiStatus,
  recordAiUsage,
} from './assistantService.js';
import {
  buildContentStudioPrompts,
  validateContentStudioOutput,
  type ContentStudioAction,
  type ContentStudioContext,
} from './contentStudioTemplates.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const studioCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

function sanitizeStudioContext(ctx: ContentStudioContext): ContentStudioContext {
  return {
    title: redactPii(sanitizeString(ctx.title, 200)),
    subtitle: redactPii(sanitizeString(ctx.subtitle, 240)),
    category: sanitizeString(ctx.category, 60),
    city: sanitizeString(ctx.city, 60),
    neighborhood: sanitizeString(ctx.neighborhood, 100),
    venueName: redactPii(sanitizeString(ctx.venueName, 160)),
    address: redactPii(sanitizeString(ctx.address, 240)),
    dateDisplay: sanitizeString(ctx.dateDisplay, 120),
    minPriceInr:
      typeof ctx.minPriceInr === 'number' && Number.isFinite(ctx.minPriceInr)
        ? Math.max(0, ctx.minPriceInr)
        : undefined,
    description: redactPii(sanitizeString(ctx.description, 3500)),
    highlights: Array.isArray(ctx.highlights)
      ? ctx.highlights.slice(0, 10).map((h) => redactPii(sanitizeString(h, 140))).filter(Boolean)
      : [],
    refundPolicy: redactPii(sanitizeString(ctx.refundPolicy, 400)),
    organizerName: redactPii(sanitizeString(ctx.organizerName, 120)),
    bookingUrl: sanitizeString(ctx.bookingUrl, 300),
    targetAudience: redactPii(sanitizeString(ctx.targetAudience, 200)),
    tone:
      ctx.tone === 'professional' ||
      ctx.tone === 'friendly' ||
      ctx.tone === 'promotional' ||
      ctx.tone === 'formal' ||
      ctx.tone === 'urgent_reminder' ||
      ctx.tone === 'energetic' ||
      ctx.tone === 'warm' ||
      ctx.tone === 'concise' ||
      ctx.tone === 'luxury'
        ? ctx.tone
        : 'professional',
    platform:
      ctx.platform === 'instagram' || ctx.platform === 'facebook' ? ctx.platform : 'all',
    captionLength:
      ctx.captionLength === 'short' || ctx.captionLength === 'long' ? ctx.captionLength : 'both',
    whatsappType:
      ctx.whatsappType === 'invitation' ||
      ctx.whatsappType === 'booking_promo' ||
      ctx.whatsappType === 'reminder' ||
      ctx.whatsappType === 'early_bird' ||
      ctx.whatsappType === 'last_date'
        ? ctx.whatsappType
        : 'announcement',
    whatsappLength:
      ctx.whatsappLength === 'short' || ctx.whatsappLength === 'detailed'
        ? ctx.whatsappLength
        : 'both',
    emailGoal:
      ctx.emailGoal === 'invitation' ||
      ctx.emailGoal === 'promotional' ||
      ctx.emailGoal === 'booking_announcement' ||
      ctx.emailGoal === 'reminder' ||
      ctx.emailGoal === 'early_bird' ||
      ctx.emailGoal === 'last_date' ||
      ctx.emailGoal === 'launch' ||
      ctx.emailGoal === 'last_call'
        ? ctx.emailGoal
        : 'announcement',
    instagramFormat:
      ctx.instagramFormat === 'reel' || ctx.instagramFormat === 'story'
        ? ctx.instagramFormat
        : 'feed',
    selectedConcept: redactPii(sanitizeString(ctx.selectedConcept, 160)),
    visualPreference: redactPii(sanitizeString(ctx.visualPreference, 240)),
    preferredColors: redactPii(sanitizeString(ctx.preferredColors, 160)),
    posterPlatform: sanitizeString(ctx.posterPlatform, 80),
    extraNotes: redactPii(sanitizeString(ctx.extraNotes, 1200)),
  };
}

export interface ContentStudioSuccess {
  ok: true;
  action: ContentStudioAction;
  provider: AiProviderName;
  model: string;
  data: Record<string, unknown>;
  verifyMarkers: string[];
  moderationFlags: string[];
  cacheHit: boolean;
  latencyMs: number;
  quota: ReturnType<typeof getOrganizerAiStatus>;
}

export interface ContentStudioError {
  ok: false;
  statusCode: number;
  errorCode: string;
  error: string;
  quota: ReturnType<typeof getOrganizerAiStatus>;
}

export async function runContentStudio(params: {
  organizerId: string;
  action: ContentStudioAction;
  context: ContentStudioContext;
}): Promise<ContentStudioSuccess | ContentStudioError> {
  const { organizerId, action } = params;
  const cleanCtx = sanitizeStudioContext(params.context || {});

  const combined = [
    cleanCtx.title,
    cleanCtx.subtitle,
    cleanCtx.description,
    cleanCtx.extraNotes,
    cleanCtx.targetAudience,
    cleanCtx.visualPreference,
  ]
    .filter(Boolean)
    .join(' ');

  if (detectPromptInjection(combined)) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INVALID_INPUT',
      error: 'Input contains disallowed instruction-like phrasing. Please keep only event details.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  if (combined.trim().length < 5) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INSUFFICIENT_CONTEXT',
      error: 'Please select an event or enter at least a short event title/description (5+ characters).',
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
        'AI Content Studio is not configured on this server yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) to enable content generation.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${organizerId}:${cfg.provider}:${cfg.model}:${action}:${JSON.stringify(cleanCtx)}`)
    .digest('hex');

  const cached = studioCache.get(cacheKey);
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

  const { systemPrompt, userPrompt, maxOutputTokens } = buildContentStudioPrompts(action, cleanCtx);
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
      error: call.errorMessage || 'AI content generation failed. Please try again.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validateContentStudioOutput(action, call.rawText);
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
  studioCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload: validated.data });
  if (studioCache.size > 200) {
    const now = Date.now();
    for (const [k, v] of studioCache.entries()) {
      if (v.expiresAt <= now) studioCache.delete(k);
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

// AI 6 – Phase 4: Promotional Content Generation & Saved Content Store
// Reuses shared AI gateway (provider.ts, safety.ts, assistantService.ts) without modifying AI 1–5.
// Zero-migration in-memory store for saved content (consistent with Phase 3 campaign calendar).

import crypto from 'node:crypto';
import { prisma } from '../../config/postgres.js';
import { callAiModel, getAiProviderConfig, type AiProviderName } from './provider.js';
import { detectPromptInjection, redactPii, sanitizeString } from './safety.js';
import {
  checkOrganizerRateAndQuota,
  getOrganizerAiStatus,
  recordAiUsage,
} from './assistantService.js';
import { getCampaignAuthorized } from './marketingCalendarStore.js';

export const PROMO_PLATFORMS = [
  'INSTAGRAM_POST',
  'INSTAGRAM_STORY',
  'FACEBOOK_POST',
  'WHATSAPP',
  'EMAIL',
] as const;
export type PromoPlatform = (typeof PROMO_PLATFORMS)[number];

export const PROMO_CONTENT_TYPES = [
  'EVENT_ANNOUNCEMENT',
  'EARLY_BIRD',
  'BOOKING_REMINDER',
  'LAST_MINUTE_REMINDER',
  'HIGHLIGHT_POST',
] as const;
export type PromoContentType = (typeof PROMO_CONTENT_TYPES)[number];

export const PROMO_TONES = ['PROFESSIONAL', 'FRIENDLY', 'EXCITING', 'URGENT'] as const;
export type PromoTone = (typeof PROMO_TONES)[number];

export const PROMO_LENGTHS = ['SHORT', 'MEDIUM', 'LONG'] as const;
export type PromoLength = (typeof PROMO_LENGTHS)[number];

export interface ContentVariation {
  id: string;
  headline: string;
  body: string;
  cta: string;
  hashtags: string[];
}

export interface SavedPromoContent {
  id: string;
  organizerId: string;
  eventId: string | null;
  campaignId: string | null;
  activityId: string | null;
  platform: PromoPlatform;
  contentType: PromoContentType;
  tone: PromoTone;
  language: string;
  length: PromoLength;
  headline: string;
  body: string;
  cta: string;
  hashtags: string[];
  createdAt: string;
  updatedAt: string;
}

const savedContentStore = new Map<string, SavedPromoContent>();

function parseAiJson(rawText: string): unknown {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

export function validatePromoContentOutput(
  rawText: string
): { valid: true; variations: ContentVariation[] } | { valid: false; error: string } {
  const parsed = parseAiJson(rawText);
  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'AI returned invalid JSON for promotional content.' };
  }
  const obj = parsed as Record<string, unknown>;
  const rawList = Array.isArray(obj.variations) ? obj.variations : [];
  const variations: ContentVariation[] = rawList
    .slice(0, 4)
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const r = item as Record<string, unknown>;
      const headline = sanitizeString(r.headline, 160);
      const body = sanitizeString(r.body, 2200);
      const cta = sanitizeString(r.cta, 140);
      if (!body) return null;
      const hashtags = Array.isArray(r.hashtags)
        ? Array.from(
            new Set(
              r.hashtags
                .map((h) => sanitizeString(h, 40).replace(/^#+/, '').toLowerCase())
                .filter(Boolean)
            )
          )
            .slice(0, 10)
            .map((h) => `#${h}`)
        : [];
      return {
        id: `var-${idx + 1}`,
        headline: headline || `Option ${idx + 1}`,
        body,
        cta: cta || 'Book your tickets now',
        hashtags,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (variations.length === 0) {
    return { valid: false, error: 'AI response did not contain any valid content variations.' };
  }
  return { valid: true, variations };
}

export async function generatePromoContent(params: {
  organizerId: string;
  role: string;
  eventId?: string;
  campaignId?: string;
  activityId?: string;
  platform: PromoPlatform;
  contentType: PromoContentType;
  tone?: PromoTone;
  language?: string;
  length?: PromoLength;
  targetAudience?: string;
  objective?: string;
  customNotes?: string;
  eventTitle?: string;
  eventDescription?: string;
}): Promise<
  | {
      ok: true;
      provider: AiProviderName;
      model: string;
      variations: ContentVariation[];
      disclaimer: string;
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
  const { organizerId, role } = params;
  const tone: PromoTone = params.tone && PROMO_TONES.includes(params.tone) ? params.tone : 'FRIENDLY';
  const length: PromoLength = params.length && PROMO_LENGTHS.includes(params.length) ? params.length : 'MEDIUM';
  const language = sanitizeString(params.language || 'English', 40) || 'English';

  let eventFacts: Record<string, unknown> = {
    title: redactPii(sanitizeString(params.eventTitle, 180)),
    description: redactPii(sanitizeString(params.eventDescription, 1400)),
  };

  if (params.eventId) {
    const ev = await prisma.event.findUnique({
      where: { id: params.eventId },
      select: {
        id: true,
        slug: true,
        organizerPgId: true,
        title: true,
        subtitle: true,
        category: true,
        city: true,
        venueName: true,
        dateDisplay: true,
        minPriceInr: true,
        description: true,
        highlights: true,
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
        error: 'Forbidden: cannot generate promotional content for another organizer\'s event.',
        quota: getOrganizerAiStatus(organizerId),
      };
    }
    eventFacts = {
      title: ev.title,
      subtitle: ev.subtitle,
      category: ev.category,
      city: ev.city,
      venueName: ev.venueName,
      dateDisplay: ev.dateDisplay,
      minPriceInr: ev.minPriceInr,
      description: ev.description,
      highlights: ev.highlights,
      bookingPath: `/events/${ev.slug || ev.id}`,
    };
  }

  let campaignContext: Record<string, unknown> | null = null;
  if (params.campaignId) {
    const auth = getCampaignAuthorized(params.campaignId, organizerId, role);
    if (!auth.ok) {
      return {
        ok: false,
        statusCode: auth.statusCode,
        errorCode: 'CAMPAIGN_FORBIDDEN_OR_MISSING',
        error: auth.error,
        quota: getOrganizerAiStatus(organizerId),
      };
    }
    const act = params.activityId
      ? auth.campaign.activities.find((a) => a.id === params.activityId)
      : undefined;
    campaignContext = {
      campaignTitle: auth.campaign.title,
      activityTopic: act?.topic ?? null,
      scheduledDate: act?.scheduledDate ?? null,
      objective: act?.objective ?? null,
    };
  }

  const combined = [
    String(eventFacts.title || ''),
    String(eventFacts.description || ''),
    params.targetAudience || '',
    params.objective || '',
    params.customNotes || '',
  ].join('\n');

  if (detectPromptInjection(combined)) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INVALID_INPUT',
      error: 'Input contains disallowed instruction-like phrasing. Keep only event & promo details.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  if (String(eventFacts.title || '').trim().length < 3) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'AI_INSUFFICIENT_CONTEXT',
      error: 'Select an event or enter an event title (3+ characters) before generating promotional content.',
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
        'AI Promotional Content Generator is not configured on this server yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) on the server to enable generation.',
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

  const systemPrompt = [
    'You are the Events Ghuru promotional copywriter for event organizers in India.',
    'STRICT RULES:',
    '- Use ONLY the verified event details provided below.',
    '- NEVER invent event dates, locations, prices, discounts, promo codes, speakers, or booking URLs.',
    '- Respect the requested platform, content type, tone, length, and language.',
    '- Never include personal customer data.',
    '- Return strictly valid JSON with 2 to 3 distinct variations.',
  ].join('\n');

  const userPrompt = [
    `Generate 3 distinct promotional content variations as JSON:`,
    `{ "variations": [ { "headline": "string", "body": "string", "cta": "string", "hashtags": ["tag1", "tag2"] } ] }`,
    '',
    `Preferences: platform=${params.platform}, contentType=${params.contentType}, tone=${tone}, length=${length}, language=${language}`,
    params.targetAudience ? `Target audience: ${redactPii(sanitizeString(params.targetAudience, 200))}` : '',
    params.objective ? `Objective: ${redactPii(sanitizeString(params.objective, 200))}` : '',
    params.customNotes ? `Notes: ${redactPii(sanitizeString(params.customNotes, 300))}` : '',
    campaignContext ? `CAMPAIGN_ACTIVITY_JSON: ${JSON.stringify(campaignContext)}` : '',
    `EVENT_FACTS_JSON: ${JSON.stringify(eventFacts)}`,
  ]
    .filter(Boolean)
    .join('\n');

  const call = await callAiModel({ systemPrompt, userPrompt, maxOutputTokens: 1200, temperature: 0.55 });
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
      error: call.errorMessage || 'AI content generation failed. Please retry.',
      quota: getOrganizerAiStatus(organizerId),
    };
  }

  const validated = validatePromoContentOutput(call.rawText);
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
  return {
    ok: true,
    provider: call.provider,
    model: call.model,
    variations: validated.variations,
    disclaimer: 'AI-generated drafts — review and edit before posting or sending. Nothing is published automatically.',
    quota: getOrganizerAiStatus(organizerId),
  };
}

// ===================== SAVED PROMOTIONAL CONTENT CRUD =====================

export function savePromoContent(params: {
  organizerId: string;
  role: string;
  eventId?: string | null;
  campaignId?: string | null;
  activityId?: string | null;
  platform: PromoPlatform;
  contentType: PromoContentType;
  tone?: PromoTone;
  language?: string;
  length?: PromoLength;
  headline: string;
  body: string;
  cta?: string;
  hashtags?: string[];
}): { ok: true; content: SavedPromoContent } | { ok: false; statusCode: number; error: string } {
  const headline = sanitizeString(params.headline, 160);
  const body = sanitizeString(params.body, 2500);
  if (!body) {
    return { ok: false, statusCode: 400, error: 'Content body is required.' };
  }

  // Verify campaign & optional activity ownership before associating
  if (params.campaignId) {
    const auth = getCampaignAuthorized(params.campaignId, params.organizerId, params.role);
    if (!auth.ok) return auth;
    if (params.activityId && !auth.campaign.activities.some((a) => a.id === params.activityId)) {
      return { ok: false, statusCode: 404, error: 'Referenced campaign activity not found.' };
    }
  }

  // Prevent exact duplicates for the same organizer / campaign / activity / body
  for (const existing of savedContentStore.values()) {
    if (
      existing.organizerId === params.organizerId &&
      existing.campaignId === (params.campaignId || null) &&
      existing.activityId === (params.activityId || null) &&
      existing.platform === params.platform &&
      existing.body.toLowerCase() === body.toLowerCase()
    ) {
      return { ok: false, statusCode: 409, error: 'Duplicate saved content for this platform and campaign slot.' };
    }
  }

  const nowIso = new Date().toISOString();
  const record: SavedPromoContent = {
    id: `cnt_${crypto.randomBytes(5).toString('hex')}`,
    organizerId: params.organizerId,
    eventId: params.eventId?.trim() || null,
    campaignId: params.campaignId?.trim() || null,
    activityId: params.activityId?.trim() || null,
    platform: params.platform,
    contentType: params.contentType,
    tone: params.tone && PROMO_TONES.includes(params.tone) ? params.tone : 'FRIENDLY',
    language: sanitizeString(params.language || 'English', 40) || 'English',
    length: params.length && PROMO_LENGTHS.includes(params.length) ? params.length : 'MEDIUM',
    headline: headline || 'Untitled Draft',
    body,
    cta: sanitizeString(params.cta, 140),
    hashtags: Array.isArray(params.hashtags)
      ? params.hashtags.map((h) => sanitizeString(h, 40)).filter(Boolean).slice(0, 12)
      : [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  savedContentStore.set(record.id, record);
  return { ok: true, content: record };
}

export function listSavedPromoContent(params: {
  organizerId: string;
  role: string;
  eventId?: string;
  campaignId?: string;
  activityId?: string;
}): SavedPromoContent[] {
  const out: SavedPromoContent[] = [];
  for (const item of savedContentStore.values()) {
    if (params.role !== 'ADMIN' && item.organizerId !== params.organizerId) continue;
    if (params.eventId && item.eventId !== params.eventId) continue;
    if (params.campaignId && item.campaignId !== params.campaignId) continue;
    if (params.activityId && item.activityId !== params.activityId) continue;
    out.push(item);
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function updateSavedPromoContent(params: {
  contentId: string;
  organizerId: string;
  role: string;
  patch: Partial<{ headline: string; body: string; cta: string; hashtags: string[] }>;
}): { ok: true; content: SavedPromoContent } | { ok: false; statusCode: number; error: string } {
  const found = savedContentStore.get(params.contentId);
  if (!found) return { ok: false, statusCode: 404, error: 'Saved content not found.' };
  if (params.role !== 'ADMIN' && found.organizerId !== params.organizerId) {
    return { ok: false, statusCode: 403, error: 'Forbidden: cannot modify another organizer\'s content.' };
  }
  if (params.patch.headline !== undefined) found.headline = sanitizeString(params.patch.headline, 160);
  if (params.patch.body !== undefined) {
    const clean = sanitizeString(params.patch.body, 2500);
    if (!clean) return { ok: false, statusCode: 400, error: 'Content body cannot be empty.' };
    found.body = clean;
  }
  if (params.patch.cta !== undefined) found.cta = sanitizeString(params.patch.cta, 140);
  if (Array.isArray(params.patch.hashtags)) {
    found.hashtags = params.patch.hashtags.map((h) => sanitizeString(h, 40)).filter(Boolean).slice(0, 12);
  }
  found.updatedAt = new Date().toISOString();
  return { ok: true, content: found };
}

export function deleteSavedPromoContent(contentId: string, organizerId: string, role: string) {
  const found = savedContentStore.get(contentId);
  if (!found) return { ok: false as const, statusCode: 404, error: 'Saved content not found.' };
  if (role !== 'ADMIN' && found.organizerId !== organizerId) {
    return { ok: false as const, statusCode: 403, error: 'Forbidden: cannot delete another organizer\'s content.' };
  }
  savedContentStore.delete(contentId);
  return { ok: true as const, deletedId: contentId };
}

// AI 6 – AI Marketing Assistant Prompt Templates & Strict Output Validators
// Focuses strictly on Strategy, Campaign Planning, Campaign Calendar, and Performance Advice.
// Delegates WhatsApp/Instagram/Facebook/Email/Tagline copy generation to existing AI 2 Content Studio.

import { sanitizeString } from './safety.js';
import type { MarketingPerformanceSummary } from './marketingPerformanceCalculator.js';

export const MARKETING_ACTIONS = [
  'STRATEGY',
  'CAMPAIGN_PLAN',
  'CALENDAR',
  'PERFORMANCE_ADVICE',
] as const;

export type MarketingAction = (typeof MARKETING_ACTIONS)[number];

export interface StrategyTierSummary {
  name: string;
  priceInr: number;
  capacity: number;
}

export interface StrategyEventSnapshot {
  eventId: string | null;
  title: string;
  category: string | null;
  city: string | null;
  venueName: string | null;
  dateDisplay: string | null;
  daysRemaining: number | null;
  minPriceInr: number | null;
  totalCapacity: number | null;
  confirmedBookingsCount: number | null;
  confirmedTicketsSold: number | null;
  hasBookingHistory: boolean;
  ticketTiers: StrategyTierSummary[];
}

export interface MarketingEventContext {
  title?: string;
  category?: string;
  city?: string;
  venueName?: string;
  dateDisplay?: string;
  startAtIso?: string | null;
  daysRemaining?: number | null;
  minPriceInr?: number;
  totalCapacity?: number | null;
  confirmedBookingsCount?: number | null;
  confirmedTicketsSold?: number | null;
  hasBookingHistory?: boolean;
  ticketTiers?: StrategyTierSummary[];
  description?: string;
  highlights?: string[];
  targetAudience?: string;
  objective?: string;
  budgetNotes?: string;
  preferredChannels?: string[];
  scheduleDays?: number;
  performance?: MarketingPerformanceSummary | null;
}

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

function cleanStringList(raw: unknown, maxItems: number, maxLen = 240): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => sanitizeString(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function buildMarketingPrompts(action: MarketingAction, ctx: MarketingEventContext) {
  const systemPrompt = [
    'You are the Events Ghuru AI Marketing Assistant for event organizers in India.',
    'RULES:',
    '- Ground every recommendation strictly in the provided event details and verified performance metrics.',
    '- NEVER invent booking numbers, ad spend, ROAS, competitor stats, discounts, speakers, or guarantees.',
    '- Do NOT write full social/WhatsApp/email copy — organizers use AI 2 Content Studio for copy drafting.',
    '- Never include personal customer data.',
    '- Return strictly valid JSON matching the requested schema.',
  ].join('\n');

  const safeCtx = {
    title: ctx.title || '',
    category: ctx.category || '',
    city: ctx.city || '',
    venueName: ctx.venueName || '',
    dateDisplay: ctx.dateDisplay || '',
    startAtIso: ctx.startAtIso || null,
    daysRemaining: ctx.daysRemaining ?? null,
    minPriceInr: ctx.minPriceInr ?? null,
    totalCapacity: ctx.totalCapacity ?? null,
    confirmedBookingsCount: ctx.confirmedBookingsCount ?? null,
    confirmedTicketsSold: ctx.confirmedTicketsSold ?? null,
    hasBookingHistory: Boolean(ctx.hasBookingHistory),
    ticketTiers: Array.isArray(ctx.ticketTiers) ? ctx.ticketTiers.slice(0, 10) : [],
    description: sanitizeString(ctx.description, 1200),
    highlights: Array.isArray(ctx.highlights) ? ctx.highlights.slice(0, 8) : [],
    targetAudience: sanitizeString(ctx.targetAudience, 220),
    objective: sanitizeString(ctx.objective, 200),
    budgetNotes: sanitizeString(ctx.budgetNotes, 200),
    preferredChannels: Array.isArray(ctx.preferredChannels) ? ctx.preferredChannels.slice(0, 8) : [],
    scheduleDays: ctx.scheduleDays ?? 14,
  };

  let schemaHint = '';
  let extra = '';

  if (action === 'STRATEGY') {
    schemaHint = `{
  "positioningSummary": "2-3 concise sentences",
  "marketingObjectives": ["string (up to 5)"],
  "targetAudiences": [
    { "segment": "string", "whyFit": "string", "bestChannel": "Instagram|WhatsApp|Facebook|Email|Offline" }
  ],
  "recommendedChannels": [
    { "channel": "string", "priority": "HIGH|MEDIUM|LOW", "approach": "string" }
  ],
  "promotionalStrategies": ["string (pre-event, early-bird, countdown, last-minute, engagement ideas — up to 6)"],
  "suggestedActivities": ["string (concrete organizer actions — up to 6)"],
  "expectedBenefits": ["string (realistic potential benefits, never guarantees — up to 4)"],
  "assumptions": ["string (up to 4)"],
  "limitations": ["string (missing data or external platform limits — up to 4)"],
  "promotionalAngles": ["string (up to 5)"],
  "risks": ["string (up to 4)"]
}`;
  } else if (action === 'CAMPAIGN_PLAN') {
    schemaHint = `{
  "campaignName": "string",
  "recommendedStartDate": "YYYY-MM-DD or relative label (e.g. T-21 days)",
  "recommendedEndDate": "YYYY-MM-DD or event day",
  "phases": [
    {
      "phaseName": "string",
      "timing": "string",
      "goal": "string",
      "milestones": ["string (up to 4)"],
      "actionSteps": ["string (up to 5)"]
    }
  ],
  "successChecks": ["string (up to 4)"]
}`;
  } else if (action === 'CALENDAR') {
    schemaHint = `{
  "calendarTitle": "string",
  "cadenceSummary": "string",
  "items": [
    {
      "stage": "PRE_EVENT|MID_CAMPAIGN|FINAL_COUNTDOWN|POST_EVENT",
      "scheduledDate": "YYYY-MM-DD (within valid event timeline)",
      "dayLabel": "e.g. Day 1 / Mon (T-14d)",
      "channel": "WhatsApp|Instagram|Facebook|Email|Offline",
      "activityType": "Announcement|Reminder|Highlight|Offer|Urgency|ThankYou|Feedback",
      "topic": "short headline for the scheduled activity",
      "description": "1-2 concise sentences describing the promotional action",
      "objective": "short objective for this post/activity",
      "ai2SuggestedAction": "WHATSAPP|INSTAGRAM|FACEBOOK|EMAIL_CAMPAIGN|SOCIAL_CAPTION|TAGLINE"
    }
  ]
}`;
    extra = `\nGenerate between 6 and 12 practical scheduled items covering the next ${safeCtx.scheduleDays} day(s) across the requested channels. Include appropriate PRE_EVENT, MID_CAMPAIGN, FINAL_COUNTDOWN, and POST_EVENT stages.`;
  } else {
    schemaHint = `{
  "summary": "2-3 sentences summarizing ONLY verified attribution metrics",
  "whatWorks": ["string (up to 4)"],
  "gapsOrUntracked": ["string (up to 4)"],
  "improvements": [
    { "title": "string", "channel": "string", "reason": "citing verified metrics only" }
  ],
  "dataLimitations": ["string (up to 4)"]
}`;
    extra = `\nVERIFIED_PERFORMANCE_JSON:\n${JSON.stringify(ctx.performance ?? {})}`;
  }

  const userPrompt = [
    `Action: ${action}`,
    'Return JSON matching this exact shape:',
    schemaHint,
    '',
    'EVENT_CONTEXT_JSON:',
    JSON.stringify(safeCtx),
    extra,
  ].join('\n');

  return { systemPrompt, userPrompt, maxOutputTokens: 1200 };
}

export function validateMarketingOutput(
  action: MarketingAction,
  rawText: string
): { valid: true; data: Record<string, unknown> } | { valid: false; error: string } {
  const parsed = parseAiJson(rawText);
  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'AI returned invalid JSON for marketing assistant.' };
  }
  const obj = parsed as Record<string, unknown>;

  if (action === 'STRATEGY') {
    const positioningSummary = sanitizeString(obj.positioningSummary, 600);
    if (!positioningSummary) {
      return { valid: false, error: 'AI strategy response missing positioningSummary.' };
    }
    const targetAudiences = Array.isArray(obj.targetAudiences)
      ? obj.targetAudiences
          .slice(0, 5)
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const r = item as Record<string, unknown>;
            const segment = sanitizeString(r.segment, 100);
            if (!segment) return null;
            return {
              segment,
              whyFit: sanitizeString(r.whyFit, 220),
              bestChannel: sanitizeString(r.bestChannel, 40) || 'Instagram',
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : [];
    const recommendedChannels = Array.isArray(obj.recommendedChannels)
      ? obj.recommendedChannels
          .slice(0, 6)
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const r = item as Record<string, unknown>;
            const channel = sanitizeString(r.channel, 60);
            if (!channel) return null;
            const rawP = String(r.priority || 'MEDIUM').toUpperCase();
            const priority = rawP === 'HIGH' || rawP === 'LOW' ? rawP : 'MEDIUM';
            return {
              channel,
              priority,
              approach: sanitizeString(r.approach, 240),
              // Never claim external social/ad platforms are connected automatically
              connected: false,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : [];
    return {
      valid: true,
      data: {
        positioningSummary,
        marketingObjectives: cleanStringList(obj.marketingObjectives, 5),
        targetAudiences,
        recommendedChannels,
        promotionalStrategies: cleanStringList(obj.promotionalStrategies, 6),
        suggestedActivities: cleanStringList(obj.suggestedActivities, 6),
        expectedBenefits: cleanStringList(obj.expectedBenefits, 4),
        assumptions: cleanStringList(obj.assumptions, 4),
        limitations: cleanStringList(obj.limitations, 4),
        promotionalAngles: cleanStringList(obj.promotionalAngles, 5),
        risks: cleanStringList(obj.risks, 4),
        disclaimer:
          'AI-generated suggestions only — review before applying. Not guaranteed ticket sales, reach, or revenue.',
      },
    };
  }

  if (action === 'CAMPAIGN_PLAN') {
    const campaignName = sanitizeString(obj.campaignName, 140);
    const phases = Array.isArray(obj.phases)
      ? obj.phases
          .slice(0, 6)
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const r = item as Record<string, unknown>;
            const phaseName = sanitizeString(r.phaseName, 100);
            if (!phaseName) return null;
            return {
              phaseName,
              timing: sanitizeString(r.timing, 80),
              goal: sanitizeString(r.goal, 220),
              milestones: cleanStringList(r.milestones, 4),
              actionSteps: cleanStringList(r.actionSteps, 5),
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : [];
    if (!campaignName && phases.length === 0) {
      return { valid: false, error: 'AI campaign plan missing campaignName and phases.' };
    }
    return {
      valid: true,
      data: {
        campaignName: campaignName || 'Event Promotion Plan',
        recommendedStartDate: sanitizeString(obj.recommendedStartDate, 60),
        recommendedEndDate: sanitizeString(obj.recommendedEndDate, 60),
        phases,
        successChecks: cleanStringList(obj.successChecks, 4),
      },
    };
  }

  if (action === 'CALENDAR') {
    const validAi2 = new Set([
      'WHATSAPP',
      'INSTAGRAM',
      'FACEBOOK',
      'EMAIL_CAMPAIGN',
      'SOCIAL_CAPTION',
      'TAGLINE',
    ]);
    const items = Array.isArray(obj.items)
      ? obj.items
          .slice(0, 16)
          .map((item, idx) => {
            if (!item || typeof item !== 'object') return null;
            const r = item as Record<string, unknown>;
            const topic = sanitizeString(r.topic, 160);
            if (!topic) return null;
            const rawAi2 = String(r.ai2SuggestedAction || 'SOCIAL_CAPTION').toUpperCase();
            const rawStage = String(r.stage || 'PRE_EVENT').toUpperCase();
            const stage =
              rawStage === 'MID_CAMPAIGN' || rawStage === 'FINAL_COUNTDOWN' || rawStage === 'POST_EVENT'
                ? rawStage
                : 'PRE_EVENT';
            const rawDate = typeof r.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.scheduledDate.trim())
              ? r.scheduledDate.trim()
              : null;
            return {
              id: `cal-${idx + 1}`,
              stage,
              scheduledDate: rawDate,
              dayLabel: sanitizeString(r.dayLabel, 60) || `Day ${idx + 1}`,
              channel: sanitizeString(r.channel, 40) || 'Instagram',
              activityType: sanitizeString(r.activityType, 40) || 'Announcement',
              topic,
              description: sanitizeString(r.description, 320),
              objective: sanitizeString(r.objective || r.goal, 200),
              goal: sanitizeString(r.goal || r.objective, 200),
              ai2SuggestedAction: validAi2.has(rawAi2) ? rawAi2 : 'SOCIAL_CAPTION',
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : [];
    if (items.length === 0) {
      return { valid: false, error: 'AI calendar response returned zero scheduled items.' };
    }
    return {
      valid: true,
      data: {
        calendarTitle: sanitizeString(obj.calendarTitle, 140) || 'Campaign Content Schedule',
        cadenceSummary: sanitizeString(obj.cadenceSummary, 280),
        items,
      },
    };
  }

  // PERFORMANCE_ADVICE
  const summary = sanitizeString(obj.summary, 600);
  if (!summary) {
    return { valid: false, error: 'AI performance advice missing summary.' };
  }
  const improvements = Array.isArray(obj.improvements)
    ? obj.improvements
        .slice(0, 5)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const r = item as Record<string, unknown>;
          const title = sanitizeString(r.title, 120);
          if (!title) return null;
          return {
            title,
            channel: sanitizeString(r.channel, 60) || 'General',
            reason: sanitizeString(r.reason, 260),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];
  return {
    valid: true,
    data: {
      summary,
      whatWorks: cleanStringList(obj.whatWorks, 4),
      gapsOrUntracked: cleanStringList(obj.gapsOrUntracked, 4),
      improvements,
      dataLimitations: cleanStringList(obj.dataLimitations, 4),
    },
  };
}

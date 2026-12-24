import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';

export const FUNNEL_STAGE_ORDER = [
  'EVENT_VIEW',
  'EVENT_DETAIL',
  'CHECKOUT_STARTED',
  'PAYMENT_ATTEMPTED',
  'PAYMENT_SUCCEEDED',
  'CHECKED_IN',
] as const;

export type CanonicalFunnelStage = (typeof FUNNEL_STAGE_ORDER)[number];

export const FUNNEL_STAGE_LABELS: Record<CanonicalFunnelStage, string> = {
  EVENT_VIEW: 'Event Views',
  EVENT_DETAIL: 'Event Detail',
  CHECKOUT_STARTED: 'Checkout Started',
  PAYMENT_ATTEMPTED: 'Payment Attempted',
  PAYMENT_SUCCEEDED: 'Payment Succeeded',
  CHECKED_IN: 'Checked In',
};

export interface FunnelStageMetric {
  key: CanonicalFunnelStage;
  stage: string;
  label: string;
  count: number;
  pct: number;
  pctLabel: string;
  pctFromFirst: number;
  pctFromFirstLabel: string;
  pctFromPrev: number | null;
  pctFromPrevLabel: string;
}

/**
 * Formats non-zero tiny conversion percentages (<1%) accurately as "<1%"
 * instead of rounding down to a misleading "0%".
 */
export function formatFunnelPct(num: number, den: number): { value: number; label: string } {
  if (den <= 0 || num <= 0) {
    return { value: 0, label: '0%' };
  }
  const raw = (num / den) * 100;
  if (raw > 0 && raw < 1) {
    return { value: Number(raw.toFixed(2)), label: '<1%' };
  }
  const rounded = raw >= 10 ? Math.round(raw) : Number(raw.toFixed(1));
  return { value: rounded, label: `${rounded}%` };
}

export function normalizeFunnelStage(raw: string): string {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'PAYMENT_SUCCESSFUL' || s === 'PAYMENT_SUCCESS') {
    return 'PAYMENT_SUCCEEDED';
  }
  return s;
}

/**
 * Computes ordered, strictly monotonic funnel stages with both
 * `% from first step` and `% from previous step` conversion rates.
 */
export function computeMonotonicFunnelStages(params: {
  rawStageCounts: Map<string, number> | Record<string, number>;
  fallbackPaymentAttempts?: number;
  fallbackPaymentSuccesses?: number;
  fallbackCheckedIn?: number;
}): FunnelStageMetric[] {
  const getCount = (key: string) => {
    if (params.rawStageCounts instanceof Map) {
      return params.rawStageCounts.get(key) || 0;
    }
    return params.rawStageCounts[key] || 0;
  };

  const successCombined =
    getCount('PAYMENT_SUCCEEDED') + getCount('PAYMENT_SUCCESSFUL');

  const rawCounts: Record<CanonicalFunnelStage, number> = {
    EVENT_VIEW: getCount('EVENT_VIEW'),
    EVENT_DETAIL: getCount('EVENT_DETAIL'),
    CHECKOUT_STARTED: getCount('CHECKOUT_STARTED'),
    PAYMENT_ATTEMPTED: Math.max(
      getCount('PAYMENT_ATTEMPTED'),
      params.fallbackPaymentAttempts ?? 0
    ),
    PAYMENT_SUCCEEDED: Math.max(
      successCombined,
      params.fallbackPaymentSuccesses ?? 0
    ),
    CHECKED_IN: Math.max(getCount('CHECKED_IN'), params.fallbackCheckedIn ?? 0),
  };

  // Enforce bottom-up monotonicity so downstream direct links never create >100% step conversion
  const monotonic: Record<CanonicalFunnelStage, number> = { ...rawCounts };
  for (let i = FUNNEL_STAGE_ORDER.length - 2; i >= 0; i--) {
    const curKey = FUNNEL_STAGE_ORDER[i];
    const nextKey = FUNNEL_STAGE_ORDER[i + 1];
    if (monotonic[curKey] < monotonic[nextKey]) {
      monotonic[curKey] = monotonic[nextKey];
    }
  }

  const firstCount = monotonic.EVENT_VIEW;

  return FUNNEL_STAGE_ORDER.map((key, idx) => {
    const count = monotonic[key];
    const fromFirst =
      idx === 0
        ? count > 0
          ? { value: 100, label: '100%' }
          : { value: 0, label: '0%' }
        : formatFunnelPct(count, firstCount);

    const prevCount = idx > 0 ? monotonic[FUNNEL_STAGE_ORDER[idx - 1]] : null;
    const fromPrev =
      idx === 0 || prevCount === null
        ? null
        : formatFunnelPct(count, prevCount);

    return {
      key,
      stage: FUNNEL_STAGE_LABELS[key],
      label: FUNNEL_STAGE_LABELS[key],
      count,
      pct: fromFirst.value,
      pctLabel: fromFirst.label,
      pctFromFirst: fromFirst.value,
      pctFromFirstLabel: fromFirst.label,
      pctFromPrev: fromPrev ? fromPrev.value : null,
      pctFromPrevLabel: fromPrev ? fromPrev.label : '—',
    };
  });
}

export function buildAnalyticsDedupeKey(params: {
  stage: string;
  sessionId?: string | null;
  userPgId?: string | null;
  eventId?: string | null;
  orderRef?: string | null;
  dayKey?: string;
}): string | null {
  const stage = normalizeFunnelStage(params.stage);
  if (params.orderRef) {
    return `${stage}:order:${params.orderRef}`;
  }
  const actor = params.userPgId || params.sessionId;
  if (!actor) return null;
  const bucket = params.dayKey || new Date().toISOString().slice(0, 10);
  return `${stage}:${actor}:${params.eventId || 'global'}:${bucket}`;
}

export function deriveAnonymousVisitorId(ip?: string | null, ua?: string | null): string {
  const raw = `${ip || 'unknown'}|${ua || 'ua'}`;
  return `anon_${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16)}`;
}

/**
 * Records a funnel analytics event with safe idempotent deduplication
 * (on unique `dedupeKey`), never inflating step counts on refreshes/retries.
 */
export async function recordFunnelEvent(params: {
  stage: string;
  eventId?: string | null;
  organizerPgId?: string | null;
  city?: string | null;
  category?: string | null;
  device?: string;
  utmSource?: string | null;
  utmCampaign?: string | null;
  bannerSlot?: string | null;
  searchQuery?: string | null;
  isReturning?: boolean;
  sessionId?: string | null;
  userPgId?: string | null;
  orderRef?: string | null;
  isDemo?: boolean;
}): Promise<{ recorded: boolean; deduplicated: boolean }> {
  const stage = normalizeFunnelStage(params.stage);
  const dedupeKey = buildAnalyticsDedupeKey({
    stage,
    sessionId: params.sessionId,
    userPgId: params.userPgId,
    eventId: params.eventId,
    orderRef: params.orderRef,
  });

  const data: Prisma.AnalyticsEventCreateInput = {
    stage,
    eventId: params.eventId || null,
    organizerPgId: params.organizerPgId || null,
    city: params.city || null,
    category: params.category || null,
    device: params.device || 'DESKTOP',
    utmSource: params.utmSource || 'direct',
    utmCampaign: params.utmCampaign || null,
    bannerSlot: params.bannerSlot || null,
    searchQuery: params.searchQuery || null,
    isReturning: Boolean(params.isReturning),
    sessionId: params.sessionId || null,
    userPgId: params.userPgId || null,
    dedupeKey,
    isDemo: Boolean(params.isDemo),
  };

  if (!dedupeKey) {
    await prisma.analyticsEvent.create({ data });
    return { recorded: true, deduplicated: false };
  }

  const existing = await prisma.analyticsEvent.findUnique({
    where: { dedupeKey },
    select: { id: true },
  });
  if (existing) {
    return { recorded: false, deduplicated: true };
  }

  await prisma.analyticsEvent.upsert({
    where: { dedupeKey },
    create: data,
    update: {},
  });
  return { recorded: true, deduplicated: false };
}

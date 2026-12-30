// AI 7 – Phase 4: Historical Event Comparison & Performance Trends Calculator
// Pure deterministic TypeScript — zero DB/LLM calls, zero fabricated metrics, division-by-zero safe.

import type { EventPerformanceMetrics } from './performanceMetricsCalculator.js';

export type TrendDirection = 'UP' | 'DOWN' | 'FLAT' | 'INSUFFICIENT_DATA';

export interface EventComparisonItem {
  eventId: string;
  title: string;
  category: string;
  city: string;
  status: string;
  dateDisplay: string;
  totalCapacity: number;
  confirmedSold: number;
  sellThroughPct: number;
  grossBookingValueInr: number;
  actualCollectedRevenueInr: number;
  completedRefundAmountInr: number;
  netCollectedRevenueAfterRefundsInr: number;
  netRevenueInr: number;
  refundRatePct: number | null;
  averageRating: number | null;
  totalPublishedReviews: number;
  attendanceRatePct: number | null;
  deltasVsBaseline: {
    ticketsSoldDiff: number;
    ticketsSoldPct: number | null;
    sellThroughPctDiff: number;
    grossRevenueDiffInr: number;
    grossRevenuePct: number | null;
    collectedRevenueDiffInr: number;
    netRevenueDiffInr: number;
    netRevenuePct: number | null;
    ratingDiff: number | null;
  } | null;
}

export interface EventComparisonResult {
  generatedAt: string;
  baselineEventId: string;
  eventsIncludedCount: number;
  sameCategory: boolean;
  comparabilityWarnings: string[];
  items: EventComparisonItem[];
  highlights: {
    strongestByNetRevenue: { eventId: string; title: string; valueInr: number } | null;
    strongestBySellThrough: { eventId: string; title: string; valuePct: number } | null;
    strongestByRating: { eventId: string; title: string; valueRating: number } | null;
    needsAttention: Array<{ eventId: string; title: string; reasons: string[] }>;
  };
  limitations: string[];
}

export interface HistoricalTrendsResult {
  generatedAt: string;
  eventsAnalyzedCount: number;
  sufficientForTrend: boolean;
  revenueTrend: TrendDirection;
  ticketTrend: TrendDirection;
  ratingTrend: TrendDirection;
  timeline: Array<{
    eventId: string;
    title: string;
    category: string;
    dateDisplay: string;
    status: string;
    confirmedSold: number;
    sellThroughPct: number;
    grossBookingValueInr: number;
    actualCollectedRevenueInr: number;
    netRevenueInr: number;
    refundRatePct: number | null;
    averageRating: number | null;
  }>;
  categoryPerformance: Array<{
    category: string;
    eventsCount: number;
    totalTicketsSold: number;
    avgSellThroughPct: number;
    totalGrossRevenueInr: number;
    totalNetRevenueInr: number;
    avgRating: number | null;
  }>;
  limitations: string[];
}

function safePctChange(base: number, next: number): number | null {
  if (!Number.isFinite(base) || base <= 0) return null;
  return Number((((next - base) / base) * 100).toFixed(1));
}

function computeSimpleTrend(values: number[]): TrendDirection {
  if (values.length < 2) return 'INSUFFICIENT_DATA';
  const first = values[0];
  const last = values[values.length - 1];
  if (first === 0 && last === 0) return 'FLAT';
  if (first === 0 && last > 0) return 'UP';
  const pct = ((last - first) / Math.abs(first)) * 100;
  if (pct >= 10) return 'UP';
  if (pct <= -10) return 'DOWN';
  return 'FLAT';
}

export function compareOrganizerEvents(
  metricsList: EventPerformanceMetrics[],
  now: Date = new Date()
): EventComparisonResult {
  const baseline = metricsList[0];
  const categories = new Set(metricsList.map((m) => m.overview.category.trim().toLowerCase()));
  const sameCategory = categories.size === 1;

  const comparabilityWarnings: string[] = [];
  if (!sameCategory) {
    comparabilityWarnings.push(
      'Selected events span multiple categories — interpret ticket and revenue comparisons cautiously.'
    );
  }
  const caps = metricsList.map((m) => m.tickets.totalCapacity).filter((c) => c > 0);
  if (caps.length >= 2) {
    const minCap = Math.min(...caps);
    const maxCap = Math.max(...caps);
    if (maxCap / minCap >= 3) {
      comparabilityWarnings.push(
        `Large capacity difference (${minCap} vs ${maxCap} tickets) — compare sell-through % rather than raw ticket counts.`
      );
    }
  }
  const nonCompleted = metricsList.filter((m) => m.overview.status !== 'COMPLETED');
  if (nonCompleted.length > 0) {
    comparabilityWarnings.push(
      `${nonCompleted.length} selected event(s) are not marked COMPLETED — their figures are preliminary.`
    );
  }

  const items: EventComparisonItem[] = metricsList.map((m, idx) => {
    const isBaseline = idx === 0;
    const deltasVsBaseline = isBaseline
      ? null
      : {
          ticketsSoldDiff: m.tickets.confirmedSold - baseline.tickets.confirmedSold,
          ticketsSoldPct: safePctChange(baseline.tickets.confirmedSold, m.tickets.confirmedSold),
          sellThroughPctDiff: Number((m.tickets.sellThroughPct - baseline.tickets.sellThroughPct).toFixed(1)),
          grossRevenueDiffInr: m.revenue.grossBookingValueInr - baseline.revenue.grossBookingValueInr,
          grossRevenuePct: safePctChange(baseline.revenue.grossBookingValueInr, m.revenue.grossBookingValueInr),
          collectedRevenueDiffInr: m.revenue.actualCollectedRevenueInr - baseline.revenue.actualCollectedRevenueInr,
          netRevenueDiffInr: m.revenue.netRevenueInr - baseline.revenue.netRevenueInr,
          netRevenuePct: safePctChange(baseline.revenue.netRevenueInr, m.revenue.netRevenueInr),
          ratingDiff:
            m.feedback.averageRating !== null && baseline.feedback.averageRating !== null
              ? Number((m.feedback.averageRating - baseline.feedback.averageRating).toFixed(2))
              : null,
        };

    return {
      eventId: m.overview.eventId,
      title: m.overview.title,
      category: m.overview.category,
      city: m.overview.city,
      status: m.overview.status,
      dateDisplay: m.overview.dateDisplay,
      totalCapacity: m.tickets.totalCapacity,
      confirmedSold: m.tickets.confirmedSold,
      sellThroughPct: m.tickets.sellThroughPct,
      grossBookingValueInr: m.revenue.grossBookingValueInr,
      actualCollectedRevenueInr: m.revenue.actualCollectedRevenueInr,
      completedRefundAmountInr: m.revenue.completedRefundAmountInr,
      netCollectedRevenueAfterRefundsInr: m.revenue.netCollectedRevenueAfterRefundsInr,
      netRevenueInr: m.revenue.netRevenueInr,
      refundRatePct: m.revenue.refundRatePct,
      averageRating: m.feedback.averageRating,
      totalPublishedReviews: m.feedback.totalPublishedReviews,
      attendanceRatePct: m.tickets.attendanceRatePct,
      deltasVsBaseline,
    };
  });

  const byNet = [...items].sort((a, b) => b.netRevenueInr - a.netRevenueInr);
  const bySell = [...items].sort((a, b) => b.sellThroughPct - a.sellThroughPct);
  const rated = items.filter((i) => i.averageRating !== null).sort((a, b) => (b.averageRating ?? 0) - (a.averageRating ?? 0));

  const needsAttention: Array<{ eventId: string; title: string; reasons: string[] }> = [];
  for (const it of items) {
    const reasons: string[] = [];
    if (it.totalCapacity > 0 && it.sellThroughPct < 30) reasons.push(`Low sell-through (${it.sellThroughPct}%)`);
    if (it.refundRatePct !== null && it.refundRatePct >= 10) reasons.push(`Elevated refund rate (${it.refundRatePct}%)`);
    if (it.averageRating !== null && it.totalPublishedReviews >= 3 && it.averageRating < 3.5) {
      reasons.push(`Low rating (${it.averageRating}/5)`);
    }
    if (reasons.length > 0) needsAttention.push({ eventId: it.eventId, title: it.title, reasons });
  }

  return {
    generatedAt: now.toISOString(),
    baselineEventId: baseline.overview.eventId,
    eventsIncludedCount: items.length,
    sameCategory,
    comparabilityWarnings,
    items,
    highlights: {
      strongestByNetRevenue: byNet[0]
        ? { eventId: byNet[0].eventId, title: byNet[0].title, valueInr: byNet[0].netRevenueInr }
        : null,
      strongestBySellThrough: bySell[0]
        ? { eventId: bySell[0].eventId, title: bySell[0].title, valuePct: bySell[0].sellThroughPct }
        : null,
      strongestByRating: rated[0] && rated[0].averageRating !== null
        ? { eventId: rated[0].eventId, title: rated[0].title, valueRating: rated[0].averageRating }
        : null,
      needsAttention,
    },
    limitations: [
      'Comparisons include strictly the logged-in organizer’s authorized events (never cross-organizer data).',
      'Percentage changes return null when the baseline value is zero to prevent misleading or infinite percentages.',
      'Correlation across events does not prove causation (e.g., pricing, weather, or promotions may vary).',
    ],
  };
}

export function computeHistoricalPerformanceTrends(
  metricsList: EventPerformanceMetrics[],
  now: Date = new Date()
): HistoricalTrendsResult {
  const timeline = metricsList.map((m) => ({
    eventId: m.overview.eventId,
    title: m.overview.title,
    category: m.overview.category,
    dateDisplay: m.overview.dateDisplay,
    status: m.overview.status,
    confirmedSold: m.tickets.confirmedSold,
    sellThroughPct: m.tickets.sellThroughPct,
    grossBookingValueInr: m.revenue.grossBookingValueInr,
    actualCollectedRevenueInr: m.revenue.actualCollectedRevenueInr,
    netRevenueInr: m.revenue.netRevenueInr,
    refundRatePct: m.revenue.refundRatePct,
    averageRating: m.feedback.averageRating,
  }));

  const catMap = new Map<
    string,
    { category: string; count: number; sold: number; sellSum: number; gross: number; net: number; ratings: number[] }
  >();
  for (const m of metricsList) {
    const key = m.overview.category.trim().toLowerCase();
    const cur = catMap.get(key) || {
      category: m.overview.category,
      count: 0,
      sold: 0,
      sellSum: 0,
      gross: 0,
      net: 0,
      ratings: [],
    };
    cur.count += 1;
    cur.sold += m.tickets.confirmedSold;
    cur.sellSum += m.tickets.sellThroughPct;
    cur.gross += m.revenue.grossBookingValueInr;
    cur.net += m.revenue.netRevenueInr;
    if (m.feedback.averageRating !== null) cur.ratings.push(m.feedback.averageRating);
    catMap.set(key, cur);
  }

  const categoryPerformance = Array.from(catMap.values())
    .map((c) => ({
      category: c.category,
      eventsCount: c.count,
      totalTicketsSold: c.sold,
      avgSellThroughPct: Number((c.sellSum / c.count).toFixed(1)),
      totalGrossRevenueInr: c.gross,
      totalNetRevenueInr: c.net,
      avgRating:
        c.ratings.length > 0
          ? Number((c.ratings.reduce((s, r) => s + r, 0) / c.ratings.length).toFixed(2))
          : null,
    }))
    .sort((a, b) => b.totalNetRevenueInr - a.totalNetRevenueInr);

  const sufficientForTrend = timeline.length >= 2;
  const ratingVals = timeline.map((t) => t.averageRating).filter((v): v is number => v !== null);

  const limitations: string[] = [];
  if (!sufficientForTrend) {
    limitations.push('At least 2 authorized events are required to compute historical trend direction.');
  }
  if (ratingVals.length < 2) {
    limitations.push('At least 2 reviewed events are required to compute a rating trend.');
  }

  return {
    generatedAt: now.toISOString(),
    eventsAnalyzedCount: timeline.length,
    sufficientForTrend,
    revenueTrend: computeSimpleTrend(timeline.map((t) => t.netRevenueInr)),
    ticketTrend: computeSimpleTrend(timeline.map((t) => t.confirmedSold)),
    ratingTrend: computeSimpleTrend(ratingVals),
    timeline,
    categoryPerformance,
    limitations,
  };
}

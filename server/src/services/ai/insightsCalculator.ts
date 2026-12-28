// Deterministic Booking & Privacy-Safe Audience Analytics Engine (AI 4)
// Zero PII leaves this module; cohort buckets < 5 are suppressed via k-anonymity.

import { calcPctDelta, toIstDateKey } from '../metricsService.js';
import {
  classifySellThroughLeadBucket,
  toIstMonthKey,
  toIstWeekKey,
} from '../analyticsService.js';

export const MIN_COHORT_SIZE = 5;

export interface AggregateEventInput {
  id: string;
  title: string;
  category: string;
  city: string;
  startAt?: Date | string | null;
  status: string;
  ticketTiers?: Array<{ name?: string; priceInr?: number; capacity?: number; sold?: number }>;
}

export interface AggregateBookingInput {
  id: string;
  userId: string | null;
  eventMongoId: string;
  city: string;
  status: string;
  subtotalInr: number;
  promoCode: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  ticketCount: number;
  capturedPaymentInr?: number;
  createdAt: Date;
}

export interface BucketItem {
  label: string;
  count: number;
  pct: number;
  suppressed?: boolean;
}

export function applyMinCohortSuppression(
  countsMap: Map<string, number>,
  total: number,
  minSize = MIN_COHORT_SIZE
): BucketItem[] {
  const safeBuckets: Array<{ label: string; count: number }> = [];
  let suppressedSum = 0;

  for (const [label, count] of countsMap.entries()) {
    if (count <= 0) continue;
    if (count < minSize) {
      suppressedSum += count;
    } else {
      safeBuckets.push({ label, count });
    }
  }

  safeBuckets.sort((a, b) => b.count - a.count);

  const out: BucketItem[] = safeBuckets.map((b) => ({
    label: b.label,
    count: b.count,
    pct: total > 0 ? Math.round((b.count / total) * 100) : 0,
  }));

  if (suppressedSum > 0) {
    out.push({
      label: `Other (<${minSize} bookings)`,
      count: suppressedSum,
      pct: total > 0 ? Math.round((suppressedSum / total) * 100) : 0,
      suppressed: true,
    });
  }

  return out;
}

function buildTrendSeries(
  bookings: AggregateBookingInput[],
  keyFn: (d: Date) => string
): Array<{ period: string; bookings: number; tickets: number; grossSubtotalInr: number }> {
  const map = new Map<string, { bookings: number; tickets: number; grossSubtotalInr: number }>();
  for (const b of bookings) {
    if (b.status !== 'CONFIRMED') continue;
    const key = keyFn(b.createdAt);
    const cur = map.get(key) || { bookings: 0, tickets: 0, grossSubtotalInr: 0 };
    cur.bookings += 1;
    cur.tickets += b.ticketCount;
    cur.grossSubtotalInr += b.subtotalInr;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, val]) => ({ period, ...val }));
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function computeAudienceAndBookingSummary(params: {
  events: AggregateEventInput[];
  bookings: AggregateBookingInput[];
  rangeLabel: string;
  rangeDays: number | null;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const seenBookingIds = new Set<string>();
  const dedupedBookings: AggregateBookingInput[] = [];
  for (const b of params.bookings) {
    if (seenBookingIds.has(b.id)) continue;
    seenBookingIds.add(b.id);
    dedupedBookings.push(b);
  }

  const eventMap = new Map<string, AggregateEventInput>();
  for (const ev of params.events) eventMap.set(ev.id, ev);

  // Separate counts strictly by status — never double-count
  let confirmedBookings = 0;
  let pendingBookings = 0;
  let cancelledBookings = 0;
  let refundedBookings = 0;
  let paidTickets = 0;
  let grossConfirmedSubtotalInr = 0;
  let totalBookingValueInr = 0;
  let confirmedPaymentValueInr = 0;

  const userConfirmedCount = new Map<string, number>();
  const userLastBookingMs = new Map<string, number>();
  const userCategories = new Map<string, Set<string>>();
  const catUsers = new Map<string, Map<string, number>>();
  const catBookings = new Map<string, number>();
  let guestConfirmedBookings = 0;

  const cityMap = new Map<string, number>();
  const categoryMap = new Map<string, number>();
  const leadTimeMap = new Map<string, number>();
  const sourceMap = new Map<string, number>();
  const weekdayMap = new Map<string, number>();
  const hourBucketMap = new Map<string, number>();

  const perEventMap = new Map<
    string,
    { confirmed: number; pending: number; cancelled: number; refunded: number; paidTickets: number; grossSubtotalInr: number }
  >();

  for (const b of dedupedBookings) {
    totalBookingValueInr += Math.max(0, Number(b.subtotalInr) || 0);
    const evStats = perEventMap.get(b.eventMongoId) || {
      confirmed: 0,
      pending: 0,
      cancelled: 0,
      refunded: 0,
      paidTickets: 0,
      grossSubtotalInr: 0,
    };

    if (b.status === 'CONFIRMED') {
      confirmedBookings += 1;
      paidTickets += b.ticketCount;
      grossConfirmedSubtotalInr += b.subtotalInr;
      confirmedPaymentValueInr += Math.max(0, Number(b.capturedPaymentInr) || 0);
      evStats.confirmed += 1;
      evStats.paidTickets += b.ticketCount;
      evStats.grossSubtotalInr += b.subtotalInr;

      const ev = eventMap.get(b.eventMongoId);
      const evCat = ev?.category || 'Uncategorized';
      if (b.userId) {
        userConfirmedCount.set(b.userId, (userConfirmedCount.get(b.userId) || 0) + 1);
        const prevLast = userLastBookingMs.get(b.userId) || 0;
        if (b.createdAt.getTime() > prevLast) userLastBookingMs.set(b.userId, b.createdAt.getTime());
        const uSet = userCategories.get(b.userId) || new Set<string>();
        uSet.add(evCat);
        userCategories.set(b.userId, uSet);

        const cuMap = catUsers.get(evCat) || new Map<string, number>();
        cuMap.set(b.userId, (cuMap.get(b.userId) || 0) + 1);
        catUsers.set(evCat, cuMap);
      } else {
        guestConfirmedBookings += 1;
      }

      catBookings.set(evCat, (catBookings.get(evCat) || 0) + 1);
      cityMap.set(b.city || 'Unknown', (cityMap.get(b.city || 'Unknown') || 0) + 1);
      if (ev?.category) categoryMap.set(ev.category, (categoryMap.get(ev.category) || 0) + 1);

      const startAtDate = ev?.startAt ? new Date(ev.startAt) : null;
      const leadBucket = classifySellThroughLeadBucket(
        b.createdAt,
        startAtDate && !Number.isNaN(startAtDate.getTime()) ? startAtDate : null
      );
      leadTimeMap.set(leadBucket, (leadTimeMap.get(leadBucket) || 0) + 1);

      const src = b.utmSource?.trim() || (b.promoCode?.trim() ? `Promo: ${b.promoCode.trim().toUpperCase()}` : 'Direct / Organic');
      sourceMap.set(src, (sourceMap.get(src) || 0) + 1);

      // IST day-of-week & hour window
      const istMs = b.createdAt.getTime() + 5.5 * 3600 * 1000;
      const istDate = new Date(istMs);
      const wk = WEEKDAYS[istDate.getUTCDay()];
      weekdayMap.set(wk, (weekdayMap.get(wk) || 0) + 1);
      const hr = istDate.getUTCHours();
      const bucket =
        hr < 6
          ? '12 AM – 6 AM IST'
          : hr < 12
            ? '6 AM – 12 PM IST'
            : hr < 18
              ? '12 PM – 6 PM IST'
              : '6 PM – 12 AM IST';
      hourBucketMap.set(bucket, (hourBucketMap.get(bucket) || 0) + 1);
    } else if (b.status === 'PENDING') {
      pendingBookings += 1;
      evStats.pending += 1;
    } else if (b.status === 'CANCELLED') {
      cancelledBookings += 1;
      evStats.cancelled += 1;
    } else if (b.status === 'REFUNDED') {
      refundedBookings += 1;
      evStats.refunded += 1;
    }

    perEventMap.set(b.eventMongoId, evStats);
  }

  // New vs Returning anonymized buyer counts & transparent segments (raw userIds never leave this function)
  let oneTimeBuyers = 0;
  let repeatBuyers = 0;
  let exactTwoBookings = 0;
  let frequentBookers = 0;
  let recentlyActive = 0;
  let lapsedBuyers = 0;
  let multiCategoryBuyers = 0;
  const recentCutoffMs = now.getTime() - 30 * 86400000;
  const lapsedCutoffMs = now.getTime() - 90 * 86400000;

  for (const [uid, cnt] of userConfirmedCount.entries()) {
    if (cnt >= 2) repeatBuyers += 1;
    else oneTimeBuyers += 1;
    if (cnt === 2) exactTwoBookings += 1;
    if (cnt >= 3) frequentBookers += 1;
    const lastMs = userLastBookingMs.get(uid) || 0;
    if (lastMs >= recentCutoffMs) recentlyActive += 1;
    else if (lastMs < lapsedCutoffMs) lapsedBuyers += 1;
    if ((userCategories.get(uid)?.size || 0) >= 2) multiCategoryBuyers += 1;
  }
  const identifiedBuyers = oneTimeBuyers + repeatBuyers;
  const totalIdentifiedConfirmedBookings = Array.from(userConfirmedCount.values()).reduce((s, c) => s + c, 0);
  const avgBookingsPerCustomer =
    identifiedBuyers > 0 ? Number((totalIdentifiedConfirmedBookings / identifiedBuyers).toFixed(2)) : 0;

  const mkSegment = (
    key: string,
    name: string,
    count: number,
    definition: string,
    overlapping: boolean
  ) => {
    const suppressed = count > 0 && count < MIN_COHORT_SIZE;
    return {
      key,
      name,
      count: suppressed ? null : count,
      pct: suppressed || identifiedBuyers <= 0 ? null : Math.round((count / identifiedBuyers) * 100),
      suppressed,
      overlapping,
      definition,
    };
  };

  const segments = [
    mkSegment('FIRST_TIME', 'First-Time Customers', oneTimeBuyers, 'Exactly 1 confirmed booking in period', false),
    mkSegment('REPEAT', 'Repeat Customers', exactTwoBookings, 'Exactly 2 confirmed bookings in period', false),
    mkSegment('FREQUENT', 'Frequent Bookers', frequentBookers, '3+ confirmed bookings in period', false),
    mkSegment('RECENTLY_ACTIVE', 'Recently Active', recentlyActive, 'Last confirmed booking within 30 days', true),
    mkSegment('LAPSED', 'Lapsed Customers', lapsedBuyers, 'Last confirmed booking more than 90 days ago', true),
  ];

  const categoryInterestDetails = Array.from(catBookings.entries())
    .map(([category, confirmedCount]) => {
      const uMap = catUsers.get(category) || new Map<string, number>();
      const uniqueCustomers = uMap.size;
      let repeatInCat = 0;
      for (const c of uMap.values()) {
        if (c >= 2) repeatInCat += 1;
      }
      const suppressed = uniqueCustomers > 0 && uniqueCustomers < MIN_COHORT_SIZE;
      return {
        category,
        confirmedBookings: confirmedCount,
        uniqueCustomers: suppressed ? null : uniqueCustomers,
        repeatCustomers: suppressed ? null : repeatInCat,
        repeatPct:
          !suppressed && uniqueCustomers >= MIN_COHORT_SIZE
            ? Math.round((repeatInCat / uniqueCustomers) * 100)
            : null,
        suppressed,
      };
    })
    .sort((a, b) => b.confirmedBookings - a.confirmedBookings);

  // Trend series
  const dailyTrend = buildTrendSeries(dedupedBookings, toIstDateKey);
  const weeklyTrend = buildTrendSeries(dedupedBookings, toIstWeekKey);
  const monthlyTrend = buildTrendSeries(dedupedBookings, toIstMonthKey);

  // Period-over-period growth % (comparing recent half vs prior half when rangeDays provided)
  let growthPct: number | null = null;
  if (params.rangeDays && params.rangeDays > 0) {
    const midMs = now.getTime() - (params.rangeDays / 2) * 86400000;
    const recentCount = dedupedBookings.filter(
      (b) => b.status === 'CONFIRMED' && b.createdAt.getTime() >= midMs
    ).length;
    const priorCount = dedupedBookings.filter(
      (b) => b.status === 'CONFIRMED' && b.createdAt.getTime() < midMs
    ).length;
    growthPct = priorCount > 0 || recentCount > 0 ? calcPctDelta(recentCount, priorCount) : null;
  }

  // Peaks & slow periods
  const weekdaySorted = Array.from(weekdayMap.entries()).sort((a, b) => b[1] - a[1]);
  const hourSorted = Array.from(hourBucketMap.entries()).sort((a, b) => b[1] - a[1]);

  // Event-wise performance & remaining capacity
  const eventPerformance = params.events.map((ev) => {
    const stats = perEventMap.get(ev.id) || {
      confirmed: 0,
      pending: 0,
      cancelled: 0,
      refunded: 0,
      paidTickets: 0,
      grossSubtotalInr: 0,
    };
    const tiers = Array.isArray(ev.ticketTiers) ? ev.ticketTiers : [];
    const totalCapacity = tiers.reduce((s, t) => s + Math.max(0, Number(t.capacity) || 0), 0);
    const tierSoldTotal = tiers.reduce((s, t) => s + Math.max(0, Number(t.sold) || 0), 0);
    const remaining = Math.max(0, totalCapacity - tierSoldTotal);
    return {
      eventId: ev.id,
      title: ev.title,
      category: ev.category,
      city: ev.city,
      status: ev.status,
      confirmedBookings: stats.confirmed,
      pendingBookings: stats.pending,
      cancelledBookings: stats.cancelled,
      refundedBookings: stats.refunded,
      paidTickets: stats.paidTickets,
      grossSubtotalInr: stats.grossSubtotalInr,
      totalCapacity,
      remainingCapacity: remaining,
      fillPct: totalCapacity > 0 ? Math.round((tierSoldTotal / totalCapacity) * 100) : 0,
    };
  });

  // Ticket category aggregate performance from owned events
  const tierAggMap = new Map<string, { name: string; capacity: number; sold: number; revenueInr: number }>();
  for (const ev of params.events) {
    const tiers = Array.isArray(ev.ticketTiers) ? ev.ticketTiers : [];
    for (const t of tiers) {
      const name = String(t.name || 'Tier').trim();
      const cap = Math.max(0, Number(t.capacity) || 0);
      const sold = Math.max(0, Number(t.sold) || 0);
      const price = Math.max(0, Number(t.priceInr) || 0);
      const cur = tierAggMap.get(name) || { name, capacity: 0, sold: 0, revenueInr: 0 };
      cur.capacity += cap;
      cur.sold += sold;
      cur.revenueInr += sold * price;
      tierAggMap.set(name, cur);
    }
  }
  const categoryTierPerformance = Array.from(tierAggMap.values())
    .map((r) => ({
      ...r,
      remaining: Math.max(0, r.capacity - r.sold),
      fillPct: r.capacity > 0 ? Math.round((r.sold / r.capacity) * 100) : 0,
    }))
    .sort((a, b) => b.revenueInr - a.revenueInr);

  const hasAttributedSources = Array.from(sourceMap.keys()).some((k) => k !== 'Direct / Organic');

  const totalRemainingCapacity = eventPerformance.reduce((s, e) => s + e.remainingCapacity, 0);
  const topEventId =
    eventPerformance.length > 0
      ? [...eventPerformance].sort((a, b) => b.confirmedBookings - a.confirmedBookings)[0].eventId
      : null;
  const annotatedEventPerformance = eventPerformance
    .map((ev) => ({
      ...ev,
      highlight:
        ev.totalCapacity > 0 && ev.fillPct >= 80
          ? 'NEAR_CAPACITY'
          : ev.eventId === topEventId && ev.confirmedBookings > 0
            ? 'TOP_PERFORMER'
            : ev.confirmedBookings === 0 || (ev.totalCapacity > 0 && ev.fillPct < 20)
              ? 'SLOW_ACTIVITY'
              : null,
    }))
    .sort((a, b) => b.confirmedBookings - a.confirmedBookings);

  const totalBookingsCount = dedupedBookings.length;
  const statusDistribution = [
    { status: 'CONFIRMED', label: 'Confirmed', count: confirmedBookings, pct: totalBookingsCount > 0 ? Math.round((confirmedBookings / totalBookingsCount) * 100) : 0 },
    { status: 'PENDING', label: 'Pending', count: pendingBookings, pct: totalBookingsCount > 0 ? Math.round((pendingBookings / totalBookingsCount) * 100) : 0 },
    { status: 'CANCELLED', label: 'Cancelled', count: cancelledBookings, pct: totalBookingsCount > 0 ? Math.round((cancelledBookings / totalBookingsCount) * 100) : 0 },
    { status: 'REFUNDED', label: 'Refunded', count: refundedBookings, pct: totalBookingsCount > 0 ? Math.round((refundedBookings / totalBookingsCount) * 100) : 0 },
  ];

  return {
    rangeLabel: params.rangeLabel,
    hasData: totalBookingsCount > 0,
    overview: {
      totalBookings: totalBookingsCount,
      confirmedBookings,
      pendingBookings,
      cancelledBookings,
      refundedBookings,
      paidTickets,
      totalRemainingCapacity,
      grossConfirmedSubtotalInr,
      totalBookingValueInr,
      confirmedPaymentValueInr,
      growthPct,
      cancellationRatePct:
        totalBookingsCount > 0
          ? Number((((cancelledBookings + refundedBookings) / totalBookingsCount) * 100).toFixed(1))
          : 0,
    },
    statusDistribution,
    trends: {
      daily: dailyTrend,
      weekly: weeklyTrend,
      monthly: monthlyTrend,
    },
    peaks: {
      peakDay: weekdaySorted.length > 0 ? weekdaySorted[0][0] : null,
      slowDay: weekdaySorted.length > 1 ? weekdaySorted[weekdaySorted.length - 1][0] : null,
      peakHourWindow: hourSorted.length > 0 ? hourSorted[0][0] : null,
      slowHourWindow: hourSorted.length > 1 ? hourSorted[hourSorted.length - 1][0] : null,
    },
    eventPerformance: annotatedEventPerformance,
    categoryTierPerformance,
    audience: {
      minCohortSize: MIN_COHORT_SIZE,
      privacyNote: `Cohort buckets with fewer than ${MIN_COHORT_SIZE} bookings are grouped into "Other (<${MIN_COHORT_SIZE} bookings)". No individual customer PII or sensitive attributes are exposed.`,
      repeatBehavior: {
        identifiedBuyers,
        oneTimeBuyers,
        repeatBuyers,
        guestConfirmedBookings,
        avgBookingsPerCustomer,
        multiCategoryBuyers: multiCategoryBuyers >= MIN_COHORT_SIZE ? multiCategoryBuyers : null,
        repeatRatePct:
          identifiedBuyers >= MIN_COHORT_SIZE
            ? Math.round((repeatBuyers / identifiedBuyers) * 100)
            : null,
      },
      segments,
      categoryInterestDetails,
      cities: applyMinCohortSuppression(cityMap, confirmedBookings),
      categories: applyMinCohortSuppression(categoryMap, confirmedBookings),
      leadTimes: applyMinCohortSuppression(leadTimeMap, confirmedBookings),
      acquisitionSources: hasAttributedSources
        ? applyMinCohortSuppression(sourceMap, confirmedBookings)
        : [],
    },
    limitations: [
      !hasAttributedSources ? 'UTM/campaign attribution data is not yet recorded on most bookings.' : null,
      identifiedBuyers < MIN_COHORT_SIZE && confirmedBookings > 0
        ? `Repeat-buyer percentage suppressed until at least ${MIN_COHORT_SIZE} identified buyers exist.`
        : null,
      'Customer demographics (age, gender, income, sensitive attributes) are intentionally not collected or inferred.',
    ].filter((x): x is string => Boolean(x)),
  };
}

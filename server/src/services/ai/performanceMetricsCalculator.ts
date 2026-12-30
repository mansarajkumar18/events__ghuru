// AI 7 – Event Performance Analyzer Deterministic Calculator
// Pure TypeScript — zero DB/LLM calls, zero fabricated metrics, strict PII exclusion.

import { DEFAULT_FEE_RATES, type FeeRates } from './pricingCalculator.js';
import { redactPii, sanitizeString } from './safety.js';

export interface PerfEventInput {
  id: string;
  title: string;
  category: string;
  city: string;
  venueName: string;
  dateDisplay: string;
  status: string;
  isDemo: boolean;
  startAt: Date | null;
  endAt: Date | null;
  ticketTiers: Array<{ name: string; priceInr: number; capacity: number }>;
}

export interface PerfTicketInput {
  id: string;
  tierName: string;
  priceInr: number;
  status: 'VALID' | 'USED' | 'CANCELLED';
  checkedInAt: Date | null;
}

export interface PerfPaymentInput {
  id: string;
  amountInr: number;
  status: 'CAPTURED' | 'PENDING' | 'FAILED' | 'REFUNDED';
  method: string;
}

export interface PerfRefundInput {
  id: string;
  amountInr: number;
  organizerBearInr: number;
  status: string;
}

export interface PerfBookingInput {
  id: string;
  eventMongoId: string;
  status: 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REFUNDED';
  subtotalInr: number;
  commissionInr: number;
  commissionRateApplied: number;
  isDemo: boolean;
  tickets: PerfTicketInput[];
  payments: PerfPaymentInput[];
  refunds: PerfRefundInput[];
}

export interface PerfReviewInput {
  id: string;
  rating: number;
  title: string;
  comment: string;
  tags: string[];
  verifiedBookingId: string | null;
  moderationStatus: string;
  isDemo: boolean;
}

export interface AnomalyFlag {
  code: string;
  severity: 'INFO' | 'WARNING' | 'HIGH';
  title: string;
  evidenceMetric: string;
  detail: string;
}

export interface EventPerformanceMetrics {
  generatedAt: string;
  overview: {
    eventId: string;
    title: string;
    category: string;
    city: string;
    venueName: string;
    dateDisplay: string;
    status: string;
    totalCapacity: number;
    isDemo: boolean;
  };
  demoMode: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  tickets: {
    totalCapacity: number;
    totalBooked: number;
    confirmedSold: number;
    remaining: number;
    cancelledBookings: number;
    refundedBookings: number;
    pendingBookings: number;
    sellThroughPct: number;
    checkedInCount: number;
    hasCheckInActivity: boolean;
    attendanceRatePct: number | null;
    viewCount: number | null;
    conversionRatePct: number | null;
    tierBreakdown: Array<{
      tierName: string;
      capacity: number;
      sold: number;
      checkedIn: number;
      revenueInr: number;
      sellThroughPct: number;
    }>;
  };
  revenue: {
    grossBookingValueInr: number;
    actualCollectedRevenueInr: number;
    refundAmountInr: number;
    completedRefundAmountInr: number;
    pendingRefundAmountInr: number;
    totalRefundRequests: number;
    approvedRefundsCount: number;
    completedRefundsCount: number;
    netCollectedRevenueAfterRefundsInr: number;
    commissionInr: number;
    gstOnCommissionInr: number;
    tdsInr: number;
    netRevenueInr: number;
    feeRates: FeeRates;
    paymentStatusBreakdown: Array<{
      status: string;
      count: number;
      amountInr: number;
    }>;
    paymentFailureRatePct: number | null;
    refundRatePct: number | null;
  };
  feedback: {
    hasReviews: boolean;
    totalPublishedReviews: number;
    verifiedReviewsCount: number;
    verifiedRatioPct: number | null;
    averageRating: number | null;
    ratingDistribution: Array<{ stars: number; count: number; pct: number }>;
    topTags: Array<{ tag: string; count: number }>;
    anonymizedExcerpts: Array<{ rating: number; excerpt: string }>;
  };
  comparisons: {
    hasComparableEvents: boolean;
    ownEventsCount: number;
    sameCategoryEventsCount: number;
    organizerAvgSellThroughPct: number | null;
    organizerAvgNetRevenueInr: number | null;
    organizerAvgRating: number | null;
    sameCategoryAvgSellThroughPct: number | null;
    sameCategoryAvgNetRevenueInr: number | null;
    note: string;
  };
  anomalies: AnomalyFlag[];
  limitations: string[];
}

export function computeEventPerformanceMetrics(params: {
  event: PerfEventInput;
  bookings: PerfBookingInput[];
  reviews: PerfReviewInput[];
  viewCount: number | null;
  feeRates?: Partial<FeeRates>;
  comparisons?: EventPerformanceMetrics['comparisons'];
  demoMeta: EventPerformanceMetrics['demoMode'];
  now?: Date;
}): EventPerformanceMetrics {
  const now = params.now ?? new Date();
  const feeRates: FeeRates = {
    commissionPercent:
      typeof params.feeRates?.commissionPercent === 'number' && params.feeRates.commissionPercent >= 0
        ? params.feeRates.commissionPercent
        : DEFAULT_FEE_RATES.commissionPercent,
    gstOnCommissionPercent:
      typeof params.feeRates?.gstOnCommissionPercent === 'number' && params.feeRates.gstOnCommissionPercent >= 0
        ? params.feeRates.gstOnCommissionPercent
        : DEFAULT_FEE_RATES.gstOnCommissionPercent,
    tdsPercent:
      typeof params.feeRates?.tdsPercent === 'number' && params.feeRates.tdsPercent >= 0
        ? params.feeRates.tdsPercent
        : DEFAULT_FEE_RATES.tdsPercent,
  };

  // Deduplicate bookings defensively by id
  const uniqueBookings = new Map<string, PerfBookingInput>();
  for (const b of params.bookings) {
    if (!uniqueBookings.has(b.id)) uniqueBookings.set(b.id, b);
  }

  const tierMap = new Map<
    string,
    { tierName: string; capacity: number; sold: number; checkedIn: number; revenueInr: number }
  >();
  let totalCapacity = 0;
  for (const t of params.event.ticketTiers) {
    const name = (t.name || 'General').trim();
    const key = name.toLowerCase();
    const cap = Math.max(0, Math.round(Number(t.capacity) || 0));
    totalCapacity += cap;
    const cur = tierMap.get(key) || { tierName: name, capacity: 0, sold: 0, checkedIn: 0, revenueInr: 0 };
    cur.capacity += cap;
    tierMap.set(key, cur);
  }

  let confirmedBookings = 0;
  let cancelledBookings = 0;
  let refundedBookings = 0;
  let pendingBookings = 0;
  let confirmedSold = 0;
  let checkedInCount = 0;
  let grossBookingValueInr = 0;
  let actualCollectedRevenueInr = 0;
  let refundAmountInr = 0;
  let pendingRefundAmountInr = 0;
  let totalRefundRequests = 0;
  let approvedRefundsCount = 0;
  let completedRefundsCount = 0;
  let commissionInr = 0;

  const seenPayments = new Set<string>();
  const seenRefunds = new Set<string>();
  const payStatusMap = new Map<string, { count: number; amountInr: number }>();

  for (const b of uniqueBookings.values()) {
    if (b.status === 'CONFIRMED') confirmedBookings += 1;
    else if (b.status === 'CANCELLED') cancelledBookings += 1;
    else if (b.status === 'REFUNDED') refundedBookings += 1;
    else if (b.status === 'PENDING') pendingBookings += 1;

    for (const p of b.payments) {
      if (seenPayments.has(p.id)) continue;
      seenPayments.add(p.id);
      const amt = Math.max(0, Math.round(Number(p.amountInr) || 0));
      const pRec = payStatusMap.get(p.status) || { count: 0, amountInr: 0 };
      pRec.count += 1;
      pRec.amountInr += amt;
      payStatusMap.set(p.status, pRec);
      if (p.status === 'CAPTURED') actualCollectedRevenueInr += amt;
    }

    for (const r of b.refunds) {
      if (seenRefunds.has(r.id)) continue;
      seenRefunds.add(r.id);
      totalRefundRequests += 1;
      const amt = r.organizerBearInr > 0 ? Math.round(r.organizerBearInr) : Math.round(r.amountInr);
      if (r.status === 'PROCESSED') {
        completedRefundsCount += 1;
        refundAmountInr += amt;
      } else if (r.status === 'APPROVED') {
        approvedRefundsCount += 1;
        pendingRefundAmountInr += Math.max(0, amt);
      } else if (r.status === 'PENDING') {
        pendingRefundAmountInr += Math.max(0, amt);
      }
    }

    if (b.status === 'CONFIRMED' || b.status === 'REFUNDED') {
      const sub = Math.max(0, Math.round(Number(b.subtotalInr) || 0));
      grossBookingValueInr += sub;
      const comm =
        b.commissionInr > 0
          ? Math.round(b.commissionInr)
          : Math.round((sub * (b.commissionRateApplied || feeRates.commissionPercent)) / 100);
      commissionInr += comm;
    }

    if (b.status === 'CONFIRMED') {
      for (const tk of b.tickets) {
        if (tk.status === 'CANCELLED') continue;
        confirmedSold += 1;
        const isCheckedIn = tk.status === 'USED' || tk.checkedInAt !== null;
        if (isCheckedIn) checkedInCount += 1;
        const tName = (tk.tierName || 'General').trim();
        const k = tName.toLowerCase();
        const cur = tierMap.get(k) || { tierName: tName, capacity: 0, sold: 0, checkedIn: 0, revenueInr: 0 };
        cur.sold += 1;
        if (isCheckedIn) cur.checkedIn += 1;
        cur.revenueInr += Math.max(0, Math.round(Number(tk.priceInr) || 0));
        tierMap.set(k, cur);
      }
    }
  }

  const gstOnCommissionInr = Math.round((commissionInr * feeRates.gstOnCommissionPercent) / 100);
  const tdsInr = Math.round((grossBookingValueInr * feeRates.tdsPercent) / 100);
  const netCollectedRevenueAfterRefundsInr = Math.max(0, actualCollectedRevenueInr - refundAmountInr);
  const netRevenueInr = Math.max(0, grossBookingValueInr - commissionInr - gstOnCommissionInr - tdsInr - refundAmountInr);

  const paymentStatusBreakdown = ['CAPTURED', 'PENDING', 'FAILED', 'REFUNDED'].map((st) => {
    const rec = payStatusMap.get(st) || { count: 0, amountInr: 0 };
    return { status: st, count: rec.count, amountInr: rec.amountInr };
  });

  const totalPayAttempts = paymentStatusBreakdown.reduce((s, p) => s + p.count, 0);
  const failedPayCount = payStatusMap.get('FAILED')?.count || 0;
  const paymentFailureRatePct =
    totalPayAttempts > 0 ? Number(((failedPayCount / totalPayAttempts) * 100).toFixed(1)) : null;

  const eligibleBookingsCount = confirmedBookings + refundedBookings;
  const refundRatePct =
    eligibleBookingsCount > 0 ? Number(((refundedBookings / eligibleBookingsCount) * 100).toFixed(1)) : null;

  const remaining = Math.max(0, totalCapacity - confirmedSold);
  const sellThroughPct = totalCapacity > 0 ? Number(((confirmedSold / totalCapacity) * 100).toFixed(1)) : 0;
  const hasCheckInActivity = checkedInCount > 0;
  const attendanceRatePct =
    confirmedSold > 0 && hasCheckInActivity
      ? Number(((checkedInCount / confirmedSold) * 100).toFixed(1))
      : null;

  const viewCount = typeof params.viewCount === 'number' && params.viewCount >= 0 ? params.viewCount : null;
  const conversionRatePct =
    viewCount !== null && viewCount > 0
      ? Number(Math.min(100, (confirmedBookings / viewCount) * 100).toFixed(2))
      : null;

  // Customer feedback (PUBLISHED reviews only, zero PII)
  const publishedReviews = params.reviews.filter((r) => r.moderationStatus === 'PUBLISHED');
  const totalPublishedReviews = publishedReviews.length;
  const verifiedReviewsCount = publishedReviews.filter((r) => Boolean(r.verifiedBookingId)).length;
  const verifiedRatioPct =
    totalPublishedReviews > 0
      ? Number(((verifiedReviewsCount / totalPublishedReviews) * 100).toFixed(1))
      : null;
  const starCounts = [0, 0, 0, 0, 0];
  const tagCounts = new Map<string, number>();
  let ratingSum = 0;

  for (const rv of publishedReviews) {
    const stars = Math.max(1, Math.min(5, Math.round(Number(rv.rating) || 0)));
    starCounts[stars - 1] += 1;
    ratingSum += stars;
    for (const tag of rv.tags || []) {
      const clean = sanitizeString(tag, 40).toLowerCase();
      if (!clean) continue;
      tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
    }
  }

  const averageRating =
    totalPublishedReviews > 0 ? Number((ratingSum / totalPublishedReviews).toFixed(2)) : null;

  const ratingDistribution = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: starCounts[stars - 1],
    pct: totalPublishedReviews > 0 ? Number(((starCounts[stars - 1] / totalPublishedReviews) * 100).toFixed(1)) : 0,
  }));

  const topTags = Array.from(tagCounts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const anonymizedExcerpts = publishedReviews
    .filter((r) => String(r.comment || '').trim().length > 0)
    .slice(0, 12)
    .map((r) => ({
      rating: Math.max(1, Math.min(5, Math.round(Number(r.rating) || 0))),
      excerpt: redactPii(sanitizeString(r.comment, 200)),
    }));

  // Deterministic anomaly detection (evidence-backed only)
  const anomalies: AnomalyFlag[] = [];
  if (refundRatePct !== null && refundRatePct >= 10 && refundedBookings >= 2) {
    anomalies.push({
      code: 'HIGH_REFUND_RATE',
      severity: refundRatePct >= 20 ? 'HIGH' : 'WARNING',
      title: 'Elevated Refund Rate',
      evidenceMetric: `${refundRatePct}% (${refundedBookings} refunded booking(s))`,
      detail: 'Refund share exceeded 10% of confirmed/refunded bookings.',
    });
  }
  if (paymentFailureRatePct !== null && paymentFailureRatePct >= 20 && failedPayCount >= 2) {
    anomalies.push({
      code: 'PAYMENT_FAILURE_SPIKE',
      severity: paymentFailureRatePct >= 35 ? 'HIGH' : 'WARNING',
      title: 'Payment Failure Spike',
      evidenceMetric: `${paymentFailureRatePct}% (${failedPayCount} failed attempt(s))`,
      detail: 'High checkout payment failure rate may indicate gateway friction or dropped UPI intents.',
    });
  }
  if (attendanceRatePct !== null && attendanceRatePct < 60 && confirmedSold >= 5) {
    anomalies.push({
      code: 'LOW_CHECKIN_RATE',
      severity: 'WARNING',
      title: 'Low Recorded Check-In Rate',
      evidenceMetric: `${attendanceRatePct}% (${checkedInCount}/${confirmedSold} tickets scanned)`,
      detail: 'Fewer than 60% of confirmed tickets were scanned in (or partial gate scanner usage).',
    });
  }
  if (averageRating !== null && totalPublishedReviews >= 3 && averageRating < 3.5) {
    anomalies.push({
      code: 'LOW_CUSTOMER_RATING',
      severity: 'HIGH',
      title: 'Below-Average Customer Rating',
      evidenceMetric: `${averageRating}/5 across ${totalPublishedReviews} review(s)`,
      detail: 'Average published review rating is below 3.5/5 — review attendee feedback themes.',
    });
  }

  const limitations: string[] = [
    'Event operating costs, external ad spend, and off-platform feedback are not stored in the database.',
  ];
  if (totalPublishedReviews > 0 && totalPublishedReviews < 5) {
    limitations.push(`Small review sample (${totalPublishedReviews} published review(s)): ratings may not be representative.`);
  }
  if (confirmedSold > 0 && !hasCheckInActivity) {
    limitations.push('No QR check-in scans recorded — cannot confirm actual on-site attendance rate.');
  }
  if (viewCount === null) {
    limitations.push('No page-view tracking records found for booking conversion calculation.');
  }
  if (params.demoMeta.hasDemoRecords && !params.demoMeta.excludeDemoApplied) {
    limitations.push('Demo records are included because demo exclusion is disabled.');
  }

  const comparisons = params.comparisons ?? {
    hasComparableEvents: false,
    ownEventsCount: 1,
    sameCategoryEventsCount: 0,
    organizerAvgSellThroughPct: null,
    organizerAvgNetRevenueInr: null,
    organizerAvgRating: null,
    sameCategoryAvgSellThroughPct: null,
    sameCategoryAvgNetRevenueInr: null,
    note: 'At least 2 authorized events are required for historical self-comparison.',
  };

  return {
    generatedAt: now.toISOString(),
    overview: {
      eventId: params.event.id,
      title: params.event.title,
      category: params.event.category,
      city: params.event.city,
      venueName: params.event.venueName,
      dateDisplay: params.event.dateDisplay,
      status: params.event.status,
      totalCapacity,
      isDemo: params.event.isDemo,
    },
    demoMode: params.demoMeta,
    tickets: {
      totalCapacity,
      totalBooked: uniqueBookings.size,
      confirmedSold,
      remaining,
      cancelledBookings,
      refundedBookings,
      pendingBookings,
      sellThroughPct,
      checkedInCount,
      hasCheckInActivity,
      attendanceRatePct,
      viewCount,
      conversionRatePct,
      tierBreakdown: Array.from(tierMap.values()).map((t) => ({
        ...t,
        sellThroughPct: t.capacity > 0 ? Number(((t.sold / t.capacity) * 100).toFixed(1)) : 0,
      })),
    },
    revenue: {
      grossBookingValueInr,
      actualCollectedRevenueInr,
      refundAmountInr,
      completedRefundAmountInr: refundAmountInr,
      pendingRefundAmountInr,
      totalRefundRequests,
      approvedRefundsCount,
      completedRefundsCount,
      netCollectedRevenueAfterRefundsInr,
      commissionInr,
      gstOnCommissionInr,
      tdsInr,
      netRevenueInr,
      feeRates,
      paymentStatusBreakdown,
      paymentFailureRatePct,
      refundRatePct,
    },
    feedback: {
      hasReviews: totalPublishedReviews > 0,
      totalPublishedReviews,
      verifiedReviewsCount,
      verifiedRatioPct,
      averageRating,
      ratingDistribution,
      topTags,
      anonymizedExcerpts,
    },
    comparisons,
    anomalies,
    limitations,
  };
}

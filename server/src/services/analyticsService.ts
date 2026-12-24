import { prisma } from '../config/postgres.js';
import {
  calcPctDelta,
  getAdminDashboardKpis,
  getDashboardPerformance,
  resolveDateWindow,
  toIstDateKey,
  type DashboardQueryFilters,
} from './metricsService.js';
import { shouldExcludeDemoData } from './catalogDefinition.js';
import { normalizeFunnelStage } from './funnelService.js';
import { asJsonArray } from '../utils/prismaCompat.js';

export function classifyPriceBand(priceInr: number): string {
  if (priceInr <= 0) return 'Free (₹0)';
  if (priceInr <= 499) return 'Budget (₹1–₹499)';
  if (priceInr <= 1499) return 'Mid (₹500–₹1,499)';
  if (priceInr <= 2999) return 'Premium (₹1,500–₹2,999)';
  return 'VIP (₹3,000+)';
}

export function classifySellThroughLeadBucket(
  bookingCreatedAt: Date,
  eventStartAt?: Date | null
): string {
  if (!eventStartAt) return 'Unscheduled';
  const hrs = (eventStartAt.getTime() - bookingCreatedAt.getTime()) / 3600000;
  if (hrs <= 24) return '<24h before event';
  if (hrs <= 168) return '1–7 days early';
  if (hrs <= 336) return '7–14 days early';
  if (hrs <= 720) return '14–30 days early';
  return '30+ days early';
}

export function toIstWeekKey(d: Date): string {
  const istDate = toIstDateKey(d);
  const dt = new Date(`${istDate}T00:00:00Z`);
  const day = dt.getUTCDay(); // 0=Sun
  const diffToMon = (day + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - diffToMon);
  return dt.toISOString().slice(0, 10);
}

export function toIstMonthKey(d: Date): string {
  return toIstDateKey(d).slice(0, 7);
}

export function computeCustomerCohortsAndLtv(
  users: Array<{ id: string; createdAt: Date; city: string }>,
  bookings: Array<{ userId: string | null; totalInr: number; status: string; createdAt: Date }>,
  nowMs = Date.now()
) {
  const bookingsByUser = new Map<string, Array<{ totalInr: number; createdAt: Date }>>();
  for (const b of bookings) {
    if (!b.userId || (b.status !== 'CONFIRMED' && b.status !== 'REFUNDED')) continue;
    const arr = bookingsByUser.get(b.userId) || [];
    arr.push({ totalInr: b.totalInr, createdAt: b.createdAt });
    bookingsByUser.set(b.userId, arr);
  }

  const cohortsMap = new Map<
    string,
    {
      cohortMonth: string;
      signups: number;
      buyers: number;
      repeatBuyers: number;
      realizedRevenueInr: number;
    }
  >();

  let totalPayingCustomers = 0;
  let totalRepeatCustomers = 0;
  let totalRealizedSpendInr = 0;
  let secondBookingDaysSum = 0;
  let secondBookingSamples = 0;

  let activeUnder30d = 0;
  let cooling30To60d = 0;
  let dormantOver60d = 0;

  for (const u of users) {
    const mKey = toIstMonthKey(u.createdAt);
    const cur = cohortsMap.get(mKey) || {
      cohortMonth: mKey,
      signups: 0,
      buyers: 0,
      repeatBuyers: 0,
      realizedRevenueInr: 0,
    };
    cur.signups += 1;

    const uOrders = (bookingsByUser.get(u.id) || []).sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
    );
    if (uOrders.length > 0) {
      totalPayingCustomers += 1;
      cur.buyers += 1;
      const spend = uOrders.reduce((s, o) => s + o.totalInr, 0);
      totalRealizedSpendInr += spend;
      cur.realizedRevenueInr += spend;

      if (uOrders.length >= 2) {
        totalRepeatCustomers += 1;
        cur.repeatBuyers += 1;
        const diffDays =
          (uOrders[1].createdAt.getTime() - uOrders[0].createdAt.getTime()) / 86400000;
        if (diffDays >= 0) {
          secondBookingDaysSum += diffDays;
          secondBookingSamples += 1;
        }
      }

      const lastAgeDays = (nowMs - uOrders[uOrders.length - 1].createdAt.getTime()) / 86400000;
      if (lastAgeDays <= 30) activeUnder30d += 1;
      else if (lastAgeDays <= 60) cooling30To60d += 1;
      else dormantOver60d += 1;
    }

    cohortsMap.set(mKey, cur);
  }

  return {
    cohorts: Array.from(cohortsMap.values())
      .map((c) => ({
        ...c,
        conversionRatePct: c.signups > 0 ? Number(((c.buyers / c.signups) * 100).toFixed(1)) : 0,
        repeatRatePct: c.buyers > 0 ? Number(((c.repeatBuyers / c.buyers) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.cohortMonth.localeCompare(a.cohortMonth)),
    summary: {
      totalUsers: users.length,
      payingCustomers: totalPayingCustomers,
      repeatBuyers: totalRepeatCustomers,
      repeatPurchaseRatePct:
        totalPayingCustomers > 0
          ? Number(((totalRepeatCustomers / totalPayingCustomers) * 100).toFixed(1))
          : 0,
      avgDaysToSecondBooking:
        secondBookingSamples > 0
          ? Number((secondBookingDaysSum / secondBookingSamples).toFixed(1))
          : null,
      realizedLtvInr:
        totalPayingCustomers > 0
          ? Math.round(totalRealizedSpendInr / totalPayingCustomers)
          : 0,
      ltvLabel: 'Realized LTV (mean cumulative GMV per paying customer)',
      dormancy: {
        activeUnder30d,
        cooling30To60d,
        dormantOver60d,
      },
    },
  };
}

export async function getComprehensiveAnalytics(
  filters: DashboardQueryFilters,
  granularity: 'day' | 'week' | 'month' = 'day'
) {
  const window = resolveDateWindow(filters.range, filters.from, filters.to);
  const config = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
  const excludeDemo = await shouldExcludeDemoData({
    excludeDemoOverride: filters.excludeDemo,
    configFlags: config?.featureFlags,
  });
  const [kpiSummary, perfSummary] = await Promise.all([
    getAdminDashboardKpis(filters),
    getDashboardPerformance(filters),
  ]);

  const defaultCommRate = config?.commissionPercent ?? 8.0;

  const [
    allEvents,
    organizers,
    periodBookings,
    periodRefunds,
    periodTickets,
    allUsers,
    allBookingsForCohorts,
    trackedEventsInRange,
    promoCodes,
    reviewsInRange,
  ] = await Promise.all([
    prisma.event.findMany({
      where: excludeDemo ? { isDemo: false } : undefined,
      select: {
        id: true,
        title: true,
        category: true,
        city: true,
        neighborhood: true,
        organizerPgId: true,
        organizerName: true,
        minPriceInr: true,
        startAt: true,
        ticketTiers: true,
        ratingAvg: true,
        ratingCount: true,
        status: true,
      },
    }),
    prisma.organizerProfile.findMany({
      where: excludeDemo ? { isDemo: false } : undefined,
      select: { id: true, userId: true, brandName: true },
    }),
    prisma.booking.findMany({
      where: {
        createdAt: { gte: window.start, lte: window.end },
        ...(excludeDemo ? { isDemo: false } : {}),
        ...(filters.city && filters.city !== 'All' ? { city: filters.city } : {}),
        ...(filters.organizerId ? { organizerPgId: filters.organizerId } : {}),
      },
      include: { tickets: { select: { status: true } } },
    }),
    prisma.refund.findMany({
      where: {
        status: 'PROCESSED',
        processedAt: { gte: window.start, lte: window.end },
        ...(excludeDemo ? { isDemo: false } : {}),
      },
      select: { bookingId: true, amountInr: true, processedAt: true },
    }),
    prisma.ticket.findMany({
      where: {
        createdAt: { gte: window.start, lte: window.end },
        ...(excludeDemo ? { booking: { isDemo: false } } : {}),
      },
      select: { bookingId: true, status: true, priceInr: true },
    }),
    prisma.user.findMany({
      where: { role: 'USER' },
      select: { id: true, createdAt: true, city: true },
    }),
    prisma.booking.findMany({
      where: excludeDemo ? { isDemo: false } : undefined,
      select: { userId: true, totalInr: true, status: true, createdAt: true, city: true },
    }),
    prisma.analyticsEvent.findMany({
      where: {
        createdAt: { gte: window.start, lte: window.end },
        ...(excludeDemo ? { isDemo: false } : {}),
        ...(filters.city && filters.city !== 'All' ? { city: filters.city } : {}),
        ...(filters.category && filters.category !== 'All' ? { category: filters.category } : {}),
      },
    }),
    prisma.promoCode.findMany({
      where: excludeDemo ? { isDemo: false } : undefined,
      orderBy: { usedCount: 'desc' },
    }),
    prisma.review.findMany({
      where: {
        createdAt: { gte: window.start, lte: window.end },
        moderationStatus: 'PUBLISHED',
        ...(excludeDemo ? { isDemo: false } : {}),
      },
      select: { rating: true, createdAt: true, eventId: true },
    }),
  ]);

  const eventMap = new Map(allEvents.map((e) => [e.id, e]));
  const orgMap = new Map(organizers.map((o) => [o.userId, o.brandName]));

  // Scope bookings by category if category filter is set (keeps exact parity with metricsService)
  const scopedBookings = periodBookings.filter((b) => {
    if (filters.category && filters.category !== 'All') {
      return eventMap.get(b.eventMongoId)?.category === filters.category;
    }
    return true;
  });
  const successfulBookings = scopedBookings.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'REFUNDED'
  );
  const bookingMap = new Map(scopedBookings.map((b) => [b.id, b]));

  // 1. Funnel Segmentation (real tracked events)
  const segmentFunnel = (
    extractor: (ev: (typeof trackedEventsInRange)[0]) => string
  ) => {
    const seg = new Map<
      string,
      { key: string; views: number; detail: number; checkout: number; attempt: number; success: number; checkin: number }
    >();
    for (const ev of trackedEventsInRange) {
      if (ev.stage === 'SEARCH_ZERO_RESULTS' || ev.stage === 'BANNER_CLICK') continue;
      const k = extractor(ev) || 'Unknown';
      const cur = seg.get(k) || {
        key: k,
        views: 0,
        detail: 0,
        checkout: 0,
        attempt: 0,
        success: 0,
        checkin: 0,
      };
      const norm = normalizeFunnelStage(ev.stage);
      if (norm === 'EVENT_VIEW') cur.views += 1;
      else if (norm === 'EVENT_DETAIL') cur.detail += 1;
      else if (norm === 'CHECKOUT_STARTED') cur.checkout += 1;
      else if (norm === 'PAYMENT_ATTEMPTED') cur.attempt += 1;
      else if (norm === 'PAYMENT_SUCCEEDED') cur.success += 1;
      else if (norm === 'CHECKED_IN') cur.checkin += 1;
      seg.set(k, cur);
    }
    return Array.from(seg.values())
      .map((s) => {
        const top = s.views || s.detail || s.checkout;
        return {
          ...s,
          overallConversionPct: top > 0 ? Number(((s.success / top) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => b.success - a.success || b.detail - a.detail);
  };

  // 2. Revenue Time-Series by requested granularity (day / week / month)
  const revBucketMap = new Map<
    string,
    {
      label: string;
      gmvInr: number;
      netRevenueInr: number;
      commissionInr: number;
      gstInr: number;
      refundsInr: number;
      orders: number;
    }
  >();
  const getBucket = (d: Date) =>
    granularity === 'month'
      ? toIstMonthKey(d)
      : granularity === 'week'
        ? toIstWeekKey(d)
        : toIstDateKey(d);

  for (const b of successfulBookings) {
    const key = getBucket(b.createdAt);
    const cur = revBucketMap.get(key) || {
      label: key,
      gmvInr: 0,
      netRevenueInr: 0,
      commissionInr: 0,
      gstInr: 0,
      refundsInr: 0,
      orders: 0,
    };
    const comm =
      b.commissionInr > 0
        ? b.commissionInr
        : Math.round((b.subtotalInr * (b.commissionRateApplied || defaultCommRate)) / 100);
    cur.gmvInr += b.totalInr;
    cur.commissionInr += comm;
    cur.netRevenueInr += comm + b.convenienceFeeInr;
    cur.gstInr += b.gstInr;
    cur.orders += 1;
    revBucketMap.set(key, cur);
  }
  for (const r of periodRefunds) {
    if (!r.processedAt) continue;
    const b = bookingMap.get(r.bookingId);
    if (!b && (filters.city !== 'All' || filters.category !== 'All' || filters.organizerId)) continue;
    const key = getBucket(r.processedAt);
    const cur = revBucketMap.get(key) || {
      label: key,
      gmvInr: 0,
      netRevenueInr: 0,
      commissionInr: 0,
      gstInr: 0,
      refundsInr: 0,
      orders: 0,
    };
    cur.refundsInr += r.amountInr;
    if (b) {
      const comm =
        b.commissionInr > 0
          ? b.commissionInr
          : Math.round((b.subtotalInr * (b.commissionRateApplied || defaultCommRate)) / 100);
      cur.netRevenueInr = Math.max(0, cur.netRevenueInr - comm - b.convenienceFeeInr);
    }
    revBucketMap.set(key, cur);
  }

  // Organizer revenue breakdown (top & bottom)
  const orgRevMap = new Map<
    string,
    { organizerId: string; brandName: string; orders: number; gmvInr: number; refundsCount: number }
  >();
  for (const b of successfulBookings) {
    const oid = b.organizerPgId || 'unknown';
    const cur = orgRevMap.get(oid) || {
      organizerId: oid,
      brandName: orgMap.get(oid) || eventMap.get(b.eventMongoId)?.organizerName || oid,
      orders: 0,
      gmvInr: 0,
      refundsCount: 0,
    };
    cur.orders += 1;
    cur.gmvInr += b.totalInr;
    if (b.status === 'REFUNDED') cur.refundsCount += 1;
    orgRevMap.set(oid, cur);
  }
  const byOrganizer = Array.from(orgRevMap.values())
    .map((o) => ({
      ...o,
      refundRatePct: o.orders > 0 ? Number(((o.refundsCount / o.orders) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.gmvInr - a.gmvInr);

  // 3. Customer Cohorts, LTV & Zero-Result Searches
  const cohortResult = computeCustomerCohortsAndLtv(allUsers, allBookingsForCohorts);

  const areaCounts = new Map<string, { city: string; orders: number; revenueInr: number }>();
  for (const b of successfulBookings) {
    const ev = eventMap.get(b.eventMongoId);
    const areaKey = ev?.neighborhood ? `${ev.city} • ${ev.neighborhood}` : b.city;
    const cur = areaCounts.get(areaKey) || { city: areaKey, orders: 0, revenueInr: 0 };
    cur.orders += 1;
    cur.revenueInr += b.totalInr;
    areaCounts.set(areaKey, cur);
  }

  const zeroSearchMap = new Map<string, { query: string; count: number; topCity: string }>();
  for (const ev of trackedEventsInRange) {
    if (ev.stage !== 'SEARCH_ZERO_RESULTS' || !ev.searchQuery) continue;
    const qk = ev.searchQuery;
    const cur = zeroSearchMap.get(qk) || { query: qk, count: 0, topCity: ev.city || 'All' };
    cur.count += 1;
    zeroSearchMap.set(qk, cur);
  }

  // 4. Event Analytics (sell-through lead curve, price-band, capacity utilisation, check-in vs no-show, rating trends)
  const leadBucketsMap = new Map<string, { bucket: string; orders: number; revenueInr: number }>();
  const priceBandMap = new Map<string, { band: string; orders: number; tickets: number; revenueInr: number }>();
  let totalTicketsCheckedIn = 0;
  let totalTicketsConfirmedValid = 0;

  for (const b of successfulBookings) {
    const ev = eventMap.get(b.eventMongoId);
    const leadKey = classifySellThroughLeadBucket(b.createdAt, ev?.startAt);
    const lCur = leadBucketsMap.get(leadKey) || { bucket: leadKey, orders: 0, revenueInr: 0 };
    lCur.orders += 1;
    lCur.revenueInr += b.totalInr;
    leadBucketsMap.set(leadKey, lCur);

    const bandKey = classifyPriceBand(ev?.minPriceInr ?? b.subtotalInr);
    const pCur = priceBandMap.get(bandKey) || {
      band: bandKey,
      orders: 0,
      tickets: 0,
      revenueInr: 0,
    };
    pCur.orders += 1;
    pCur.tickets += b.tickets.length;
    pCur.revenueInr += b.totalInr;
    priceBandMap.set(bandKey, pCur);

    for (const t of b.tickets) {
      if (t.status === 'USED') totalTicketsCheckedIn += 1;
      else if (t.status === 'VALID') totalTicketsConfirmedValid += 1;
    }
  }

  const totalCheckEligible = totalTicketsCheckedIn + totalTicketsConfirmedValid;
  const capacityUtilisation = allEvents
    .filter((e) => e.status === 'LIVE' || e.status === 'SCHEDULED')
    .map((e) => {
      const tiers = asJsonArray<{ capacity?: number; sold?: number }>(e.ticketTiers);
      const capacity = tiers.reduce((s, t) => s + (t.capacity || 0), 0);
      const sold = tiers.reduce((s, t) => s + (t.sold || 0), 0);
      return {
        eventId: e.id,
        title: e.title,
        city: e.city,
        category: e.category,
        sold,
        capacity,
        utilisationPct: capacity > 0 ? Number(((sold / capacity) * 100).toFixed(1)) : 0,
        ratingAvg: e.ratingAvg,
      };
    })
    .sort((a, b) => b.utilisationPct - a.utilisationPct)
    .slice(0, 15);

  const ratingTrendMap = new Map<string, { month: string; count: number; avgRating: number; sum: number }>();
  for (const r of reviewsInRange) {
    const mk = toIstMonthKey(new Date((r as { createdAt?: Date }).createdAt || Date.now()));
    const cur = ratingTrendMap.get(mk) || { month: mk, count: 0, avgRating: 0, sum: 0 };
    cur.count += 1;
    cur.sum += r.rating;
    cur.avgRating = Number((cur.sum / cur.count).toFixed(2));
    ratingTrendMap.set(mk, cur);
  }

  // 5. Marketing Analytics (Coupons, UTM, Banners, Referrals)
  const promoUsageMap = new Map<string, { orders: number; discountCostInr: number; attributedGmvInr: number }>();
  const utmAttrMap = new Map<string, { source: string; campaign: string; orders: number; gmvInr: number }>();
  const bannerOrderMap = new Map<string, { orders: number; gmvInr: number }>();

  for (const b of successfulBookings) {
    if (b.promoCode) {
      const pc = promoUsageMap.get(b.promoCode) || {
        orders: 0,
        discountCostInr: 0,
        attributedGmvInr: 0,
      };
      pc.orders += 1;
      pc.discountCostInr += b.discountInr;
      pc.attributedGmvInr += b.totalInr;
      promoUsageMap.set(b.promoCode, pc);
    }

    const utmKey = `${b.utmSource || 'direct'}::${b.utmCampaign || 'none'}`;
    const uCur = utmAttrMap.get(utmKey) || {
      source: b.utmSource || 'direct',
      campaign: b.utmCampaign || 'none',
      orders: 0,
      gmvInr: 0,
    };
    uCur.orders += 1;
    uCur.gmvInr += b.totalInr;
    utmAttrMap.set(utmKey, uCur);

    if (b.bannerSlot) {
      const bCur = bannerOrderMap.get(b.bannerSlot) || { orders: 0, gmvInr: 0 };
      bCur.orders += 1;
      bCur.gmvInr += b.totalInr;
      bannerOrderMap.set(b.bannerSlot, bCur);
    }
  }

  const bannerClicks = new Map<string, number>();
  for (const ev of trackedEventsInRange) {
    if (ev.stage === 'BANNER_CLICK' && ev.bannerSlot) {
      bannerClicks.set(ev.bannerSlot, (bannerClicks.get(ev.bannerSlot) || 0) + 1);
    }
  }
  const bannerPerformance = Array.from(
    new Set([
      ...bannerClicks.keys(),
      ...bannerOrderMap.keys(),
      ...asJsonArray<{ slot?: string }>(config?.featuredBannerSlots)
        .map((b) => String(b.slot || ''))
        .filter(Boolean),
    ])
  ).map((slot) => {
    const clicks = bannerClicks.get(slot) || 0;
    const conv = bannerOrderMap.get(slot) || { orders: 0, gmvInr: 0 };
    return {
      slot,
      clicks,
      orders: conv.orders,
      gmvInr: conv.gmvInr,
      conversionPct: clicks > 0 ? Number(((conv.orders / clicks) * 100).toFixed(1)) : 0,
    };
  });

  return {
    // Backwards-compatible + Phase 1 enriched dual-% funnel summary
    funnel: perfSummary.funnel.stages.map((s) => ({
      key: s.key,
      stage: s.label,
      count: s.count,
      pct: s.pctFromFirst,
      pctLabel: s.pctFromFirstLabel,
      pctFromFirst: s.pctFromFirst,
      pctFromFirstLabel: s.pctFromFirstLabel,
      pctFromPrev: s.pctFromPrev,
      pctFromPrevLabel: s.pctFromPrevLabel,
    })),
    collectingSince: perfSummary.funnel.collectingSince,
    categoryPerformance: perfSummary.byCategory.map((c) => ({
      category: c.category,
      events: c.orders,
      revenueInr: c.revenueInr,
    })),

    // Reconciled KPIs identical to Dashboard & Payments
    reconciledSummary: kpiSummary.kpis,
    deltas: kpiSummary.deltas,
    window: kpiSummary.window,

    funnelAnalytics: {
      collectingSince: perfSummary.funnel.collectingSince,
      stages: perfSummary.funnel.stages,
      byCategory: segmentFunnel((e) => e.category || 'Uncategorized'),
      byCity: segmentFunnel((e) => e.city || 'Unknown'),
      byDevice: segmentFunnel((e) => e.device || 'DESKTOP'),
      byUtmSource: segmentFunnel((e) => e.utmSource || 'direct'),
      byUserType: segmentFunnel((e) => (e.isReturning ? 'RETURNING' : 'NEW')),
    },

    revenueAnalytics: {
      granularity,
      series: Array.from(revBucketMap.values()).sort((a, b) => a.label.localeCompare(b.label)),
      byCity: perfSummary.byCity,
      byCategory: perfSummary.byCategory,
      byOrganizer,
      byPaymentMethod: perfSummary.paymentMethods,
    },

    customerAnalytics: {
      cohorts: cohortResult.cohorts,
      summary: cohortResult.summary,
      topAreas: Array.from(areaCounts.values()).sort((a, b) => b.revenueInr - a.revenueInr).slice(0, 10),
      zeroResultSearches: Array.from(zeroSearchMap.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 20),
    },

    eventAnalytics: {
      sellThroughCurve: Array.from(leadBucketsMap.values()),
      priceBands: Array.from(priceBandMap.values()).sort((a, b) => b.revenueInr - a.revenueInr),
      capacityUtilisation,
      checkInStats: {
        checkedIn: totalTicketsCheckedIn,
        noShowOrValid: totalTicketsConfirmedValid,
        checkInRatePct:
          totalCheckEligible > 0
            ? Number(((totalTicketsCheckedIn / totalCheckEligible) * 100).toFixed(1))
            : 0,
        noShowRatePct:
          totalCheckEligible > 0
            ? Number(((totalTicketsConfirmedValid / totalCheckEligible) * 100).toFixed(1))
            : 0,
      },
      ratingTrends: Array.from(ratingTrendMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    },

    marketingAnalytics: {
      coupons: promoCodes.map((p) => {
        const usage = promoUsageMap.get(p.code) || {
          orders: 0,
          discountCostInr: 0,
          attributedGmvInr: 0,
        };
        return {
          code: p.code,
          active: p.active,
          usedCountTotal: p.usedCount,
          periodOrders: usage.orders,
          discountCostInr: usage.discountCostInr,
          attributedGmvInr: usage.attributedGmvInr,
        };
      }),
      utmAttribution: Array.from(utmAttrMap.values()).sort((a, b) => b.gmvInr - a.gmvInr),
      banners: bannerPerformance,
      referrals: {
        configured: false,
        note: 'Not configured (no referral program schema/tracking in current platform build).',
      },
    },
    calcPctDelta,
    totalTicketsInPeriod: periodTickets.length,
  };
}

export async function buildAnalyticsCsv(filters: DashboardQueryFilters): Promise<string> {
  const analytics = await getComprehensiveAnalytics(filters, 'day');
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const lines: string[] = [];
  lines.push('SECTION,Dimension,Orders,Gross GMV INR,Net Revenue INR,Commission INR,GST INR,Refunds INR');
  for (const row of analytics.revenueAnalytics.series) {
    lines.push(
      ['REVENUE_SERIES', row.label, row.orders, row.gmvInr, row.netRevenueInr, row.commissionInr, row.gstInr, row.refundsInr]
        .map(esc)
        .join(',')
    );
  }
  for (const cat of analytics.revenueAnalytics.byCategory) {
    lines.push(
      ['CATEGORY', cat.category, cat.orders, cat.revenueInr, '', '', '', ''].map(esc).join(',')
    );
  }
  for (const city of analytics.revenueAnalytics.byCity) {
    lines.push(
      ['CITY', city.city, city.orders, city.revenueInr, '', '', '', ''].map(esc).join(',')
    );
  }
  return lines.join('\r\n');
}

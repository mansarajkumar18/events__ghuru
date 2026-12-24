import { prisma } from '../config/postgres.js';
import { maskEmail, maskName } from '../utils/privacy.js';
import { asJsonArray, withMongoId } from '../utils/prismaCompat.js';
import { isEventLiveBookable, shouldExcludeDemoData } from './catalogDefinition.js';
import { computeMonotonicFunnelStages } from './funnelService.js';

const IST_OFFSET_MS = 19800000; // +05:30

export type DateRangePreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | 'custom';

export interface DashboardQueryFilters {
  range?: string;
  from?: string;
  to?: string;
  compare?: boolean;
  city?: string;
  category?: string;
  organizerId?: string; // OrganizerProfile.id or userId
  excludeDemo?: boolean;
}

export interface DateWindow {
  preset: DateRangePreset;
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
  granularity: 'hour' | 'day' | 'week';
}

export function getIstParts(date: Date) {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth(),
    day: ist.getUTCDate(),
    hour: ist.getUTCHours(),
  };
}

export function istMidnightUtc(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS);
}

export function parseIstDateInput(ymd: string, endOfDay = false): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const base = istMidnightUtc(year, month, day);
  return endOfDay ? new Date(base.getTime() + 86400000 - 1) : base;
}

export function resolveDateWindow(
  presetRaw?: string,
  fromRaw?: string,
  toRaw?: string,
  now = new Date()
): DateWindow {
  const p = getIstParts(now);
  const todayStart = istMidnightUtc(p.year, p.month, p.day);

  const validPresets: DateRangePreset[] = [
    'today',
    'yesterday',
    '7d',
    '30d',
    'this_month',
    'last_month',
    'custom',
  ];
  const preset: DateRangePreset = validPresets.includes(presetRaw as DateRangePreset)
    ? (presetRaw as DateRangePreset)
    : '30d';

  let start: Date;
  let end: Date = now;

  if (preset === 'today') {
    start = todayStart;
  } else if (preset === 'yesterday') {
    start = new Date(todayStart.getTime() - 86400000);
    end = new Date(todayStart.getTime() - 1);
  } else if (preset === '7d') {
    start = new Date(todayStart.getTime() - 6 * 86400000);
  } else if (preset === 'this_month') {
    start = istMidnightUtc(p.year, p.month, 1);
  } else if (preset === 'last_month') {
    const prevMonth = p.month === 0 ? 11 : p.month - 1;
    const prevYear = p.month === 0 ? p.year - 1 : p.year;
    start = istMidnightUtc(prevYear, prevMonth, 1);
    const thisMonthStart = istMidnightUtc(p.year, p.month, 1);
    end = new Date(thisMonthStart.getTime() - 1);
  } else if (preset === 'custom' && fromRaw && toRaw) {
    const customStart = parseIstDateInput(fromRaw, false);
    const customEnd = parseIstDateInput(toRaw, true);
    if (customStart && customEnd && customStart <= customEnd) {
      start = customStart;
      end = customEnd;
    } else {
      start = new Date(todayStart.getTime() - 29 * 86400000);
    }
  } else {
    // 30d default
    start = new Date(todayStart.getTime() - 29 * 86400000);
  }

  const durationMs = Math.max(60000, end.getTime() - start.getTime());
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs);

  const daysSpan = durationMs / 86400000;
  const granularity: 'hour' | 'day' | 'week' =
    daysSpan <= 2 ? 'hour' : daysSpan > 45 ? 'week' : 'day';

  return { preset, start, end, prevStart, prevEnd, granularity };
}

export function calcPctDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

export function toIstDateKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function toIstHourKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 13) + ':00';
}

export interface KpiDelta {
  abs: number;
  pct: number | null;
}

export interface RawMetricBooking {
  id: string;
  userId: string | null;
  eventMongoId: string;
  organizerPgId: string | null;
  city: string;
  status: string;
  subtotalInr: number;
  convenienceFeeInr: number;
  gstInr: number;
  discountInr: number;
  totalInr: number;
  commissionRateApplied: number;
  commissionInr: number;
  createdAt: Date;
}

export interface RawMetricPayment {
  bookingId: string;
  amountInr: number;
  method: string;
  status: string;
  paidAt: Date;
}

export interface RawMetricRefund {
  bookingId: string;
  amountInr: number;
  status: string;
  processedAt: Date | null;
}

export interface RawMetricTicket {
  bookingId: string;
  status: string;
  createdAt: Date;
}

/**
 * Authoritative single-definition monetary and count calculations:
 * - Successful Orders: Booking WHERE status IN ('CONFIRMED','REFUNDED') (captured at checkout)
 * - Gross GMV: SUM(Booking.totalInr) for Successful Orders (explicitly includes subtotal + convenienceFee + GST - discount)
 * - Refunds Issued: COUNT & SUM(Refund.amountInr) WHERE status = 'PROCESSED'
 * - Net GMV: Gross GMV - Refunds Issued
 * - Platform Fee Revenue: SUM(commissionInr + convenienceFeeInr) on CONFIRMED orders minus fee portion of REFUNDED orders
 * - GST Collected / Payable: SUM(Booking.gstInr) on CONFIRMED orders vs REFUNDED orders
 * - Payment Success Rate: COUNT(Payment WHERE status IN ('CAPTURED','REFUNDED')) / COUNT(Payment) * 100
 */
export function computePeriodMetrics(params: {
  bookings: RawMetricBooking[];
  payments: RawMetricPayment[];
  refunds: RawMetricRefund[];
  tickets: RawMetricTicket[];
  defaultCommissionRate: number;
}) {
  const successfulBookings = params.bookings.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'REFUNDED'
  );
  const confirmedBookings = params.bookings.filter((b) => b.status === 'CONFIRMED');
  const bookingById = new Map(params.bookings.map((b) => [b.id, b]));

  const grossGmvInr = successfulBookings.reduce((s, b) => s + b.totalInr, 0);
  const processedRefunds = params.refunds.filter((r) => r.status === 'PROCESSED');
  const refundsInr = processedRefunds.reduce((s, r) => s + r.amountInr, 0);
  const refundsCount = processedRefunds.length;
  const netGmvInr = Math.max(0, grossGmvInr - refundsInr);

  const getCommission = (b: RawMetricBooking) =>
    b.commissionInr > 0
      ? b.commissionInr
      : Math.round((b.subtotalInr * (b.commissionRateApplied || params.defaultCommissionRate)) / 100);

  const grossCommissionInr = successfulBookings.reduce((s, b) => s + getCommission(b), 0);
  const grossConvenienceFeeInr = successfulBookings.reduce((s, b) => s + b.convenienceFeeInr, 0);
  const refundedFeeInr = processedRefunds.reduce((s, r) => {
    const b = bookingById.get(r.bookingId);
    if (!b) return s;
    return s + getCommission(b) + b.convenienceFeeInr;
  }, 0);
  const netPlatformRevenueInr = Math.max(
    0,
    grossCommissionInr + grossConvenienceFeeInr - refundedFeeInr
  );

  const gstCollectedInr = successfulBookings.reduce((s, b) => s + b.gstInr, 0);
  const gstRefundedInr = processedRefunds.reduce((s, r) => {
    const b = bookingById.get(r.bookingId);
    return s + (b?.gstInr ?? 0);
  }, 0);
  const gstPayableInr = Math.max(0, gstCollectedInr - gstRefundedInr);

  const successfulOrders = successfulBookings.length;
  const activeOrders = confirmedBookings.length;
  const aovInr = successfulOrders > 0 ? Math.round(grossGmvInr / successfulOrders) : 0;

  const validBookingIds = new Set(confirmedBookings.map((b) => b.id));
  const ticketsSold = params.tickets.filter(
    (t) => (t.status === 'VALID' || t.status === 'USED') && validBookingIds.has(t.bookingId)
  ).length;

  const attemptedPayments = params.payments.length;
  const succeededPayments = params.payments.filter(
    (p) => p.status === 'CAPTURED' || p.status === 'REFUNDED'
  ).length;
  const paymentSuccessRatePct =
    attemptedPayments > 0 ? Number(((succeededPayments / attemptedPayments) * 100).toFixed(1)) : null;

  const refundRatePct =
    successfulOrders > 0 ? Number(((refundsCount / successfulOrders) * 100).toFixed(1)) : 0;

  return {
    grossGmvInr,
    refundsInr,
    refundsCount,
    refundRatePct,
    netGmvInr,
    grossCommissionInr,
    grossConvenienceFeeInr,
    refundedFeeInr,
    netPlatformRevenueInr,
    gstCollectedInr,
    gstPayableInr,
    successfulOrders,
    activeOrders,
    ticketsSold,
    aovInr,
    attemptedPayments,
    succeededPayments,
    paymentSuccessRatePct,
  };
}

async function resolveEventScope(filters: DashboardQueryFilters, excludeDemo = false) {
  const eventWhere: Record<string, unknown> = {};
  if (excludeDemo) eventWhere.isDemo = false;
  if (filters.city && filters.city !== 'All') eventWhere.city = filters.city;
  if (filters.category && filters.category !== 'All') eventWhere.category = filters.category;

  let organizerUserId: string | null = null;
  if (filters.organizerId && filters.organizerId !== 'All') {
    const org = await prisma.organizerProfile.findFirst({
      where: {
        OR: [{ id: filters.organizerId }, { userId: filters.organizerId }],
        ...(excludeDemo ? { isDemo: false } : {}),
      },
      select: { userId: true },
    });
    organizerUserId = org?.userId ?? filters.organizerId;
    eventWhere.organizerPgId = organizerUserId;
  }

  const rawEvents = await prisma.event.findMany({ where: eventWhere });
  const events = rawEvents.map((e) => ({
    ...withMongoId(e),
    ticketTiers: asJsonArray<{ name: string; priceInr: number; capacity: number; sold: number }>(
      e.ticketTiers
    ),
  }));
  const hasFilter = Boolean(
    (filters.city && filters.city !== 'All') ||
      (filters.category && filters.category !== 'All') ||
      organizerUserId
  );

  return {
    events,
    eventIds: events.map((e) => String(e._id)),
    organizerUserId,
    hasFilter,
  };
}

function buildBookingWhere(
  start: Date,
  end: Date,
  scope: Awaited<ReturnType<typeof resolveEventScope>>,
  filters: DashboardQueryFilters,
  excludeDemo = false
) {
  const where: Record<string, unknown> = {
    createdAt: { gte: start, lte: end },
  };
  if (excludeDemo) where.isDemo = false;
  if (filters.city && filters.city !== 'All') where.city = filters.city;
  if (scope.hasFilter) {
    where.eventMongoId = { in: scope.eventIds.length ? scope.eventIds : ['__none__'] };
  }
  return where;
}

export async function getDashboardFilterOptions() {
  const [config, organizers, distinctEvents] = await Promise.all([
    prisma.platformConfig.findUnique({ where: { key: 'default' } }),
    prisma.organizerProfile.findMany({
      select: { id: true, userId: true, brandName: true, kycStatus: true },
      orderBy: { brandName: 'asc' },
    }),
    prisma.event.findMany({ select: { city: true, category: true } }),
  ]);

  const activeCities = asJsonArray<{ name?: string }>(config?.activeCities);
  const activeCategories = asJsonArray<{ name?: string }>(config?.activeCategories);
  const citySet = new Set<string>(
    activeCities.map((c) => c.name).filter(Boolean) as string[]
  );
  const categorySet = new Set<string>(
    activeCategories.map((c) => c.name).filter(Boolean) as string[]
  );
  for (const ev of distinctEvents) {
    if (ev.city) citySet.add(ev.city);
    if (ev.category) categorySet.add(ev.category);
  }

  return {
    cities: [...citySet].sort(),
    categories: [...categorySet].sort(),
    organizers,
  };
}

async function fetchPeriodData(
  start: Date,
  end: Date,
  scope: Awaited<ReturnType<typeof resolveEventScope>>,
  filters: DashboardQueryFilters,
  excludeDemo = false
) {
  const bookingWhere = buildBookingWhere(start, end, scope, filters, excludeDemo);
  const bookings = await prisma.booking.findMany({
    where: bookingWhere,
    select: {
      id: true,
      userId: true,
      eventMongoId: true,
      organizerPgId: true,
      city: true,
      status: true,
      subtotalInr: true,
      convenienceFeeInr: true,
      gstInr: true,
      discountInr: true,
      totalInr: true,
      commissionRateApplied: true,
      commissionInr: true,
      createdAt: true,
    },
  });

  const bookingIds = bookings.map((b) => b.id);
  const [payments, refunds, tickets] = await Promise.all([
    prisma.payment.findMany({
      where: {
        paidAt: { gte: start, lte: end },
        ...(excludeDemo ? { isDemo: false } : {}),
        ...(scope.hasFilter
          ? { bookingId: { in: bookingIds.length ? bookingIds : ['__none__'] } }
          : {}),
      },
      select: { bookingId: true, amountInr: true, method: true, status: true, paidAt: true },
    }),
    prisma.refund.findMany({
      where: {
        processedAt: { gte: start, lte: end },
        status: 'PROCESSED',
        ...(excludeDemo ? { isDemo: false } : {}),
        ...(scope.hasFilter
          ? { bookingId: { in: bookingIds.length ? bookingIds : ['__none__'] } }
          : {}),
      },
      select: { bookingId: true, amountInr: true, status: true, processedAt: true },
    }),
    prisma.ticket.findMany({
      where: {
        createdAt: { gte: start, lte: end },
        ...(excludeDemo || scope.hasFilter
          ? { bookingId: { in: bookingIds.length ? bookingIds : ['__none__'] } }
          : {}),
      },
      select: { bookingId: true, status: true, createdAt: true },
    }),
  ]);

  return { bookings, payments, refunds, tickets };
}

export async function getAdminDashboardKpis(filters: DashboardQueryFilters) {
  const window = resolveDateWindow(filters.range, filters.from, filters.to);
  const compareEnabled = filters.compare !== false;
  const config = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
  const defaultCommissionRate = config?.commissionPercent ?? 8.0;
  const excludeDemo = await shouldExcludeDemoData({
    excludeDemoOverride: filters.excludeDemo,
    configFlags: config?.featureFlags,
  });

  const scope = await resolveEventScope(filters, excludeDemo);
  const now = new Date();
  const ist = getIstParts(now);
  const todayStartIst = istMidnightUtc(ist.year, ist.month, ist.day);
  const todayEndIst = new Date(todayStartIst.getTime() + 86400000 - 1);
  const next7dEndIst = new Date(todayStartIst.getTime() + 7 * 86400000);

  const [
    curData,
    newUsersCount,
    newOrganizersCount,
    pendingApprovals,
    pendingKyc,
    pendingRefundAgg,
    openReports,
    payoutDueAgg,
  ] = await Promise.all([
    fetchPeriodData(window.start, window.end, scope, filters, excludeDemo),
    prisma.user.count({
      where: {
        role: 'USER',
        createdAt: { gte: window.start, lte: window.end },
        ...(filters.city && filters.city !== 'All' ? { city: filters.city } : {}),
      },
    }),
    prisma.organizerProfile.count({
      where: {
        createdAt: { gte: window.start, lte: window.end },
        ...(excludeDemo ? { isDemo: false } : {}),
      },
    }),
    prisma.event.count({
      where: {
        status: 'PENDING_APPROVAL',
        ...(excludeDemo ? { isDemo: false } : {}),
        ...(filters.city && filters.city !== 'All' ? { city: filters.city } : {}),
        ...(filters.category && filters.category !== 'All' ? { category: filters.category } : {}),
        ...(scope.organizerUserId ? { organizerPgId: scope.organizerUserId } : {}),
      },
    }),
    prisma.organizerProfile.count({
      where: {
        kycStatus: 'PENDING',
        ...(excludeDemo ? { isDemo: false } : {}),
      },
    }),
    prisma.refund.aggregate({
      where: {
        status: 'PENDING',
        ...(excludeDemo ? { isDemo: false } : {}),
      },
      _count: { _all: true },
      _sum: { amountInr: true },
    }),
    prisma.moderationReport.count({
      where: {
        status: 'OPEN',
        ...(excludeDemo ? { isDemo: false } : {}),
      },
    }),
    prisma.payout.aggregate({
      where: {
        status: { in: ['SCHEDULED', 'PROCESSING'] },
        ...(excludeDemo ? { isDemo: false } : {}),
      },
      _sum: { amountInr: true },
      _count: { _all: true },
    }),
  ]);

  const current = computePeriodMetrics({
    ...curData,
    defaultCommissionRate,
  });

  // Repeat buyer % among users with successful bookings in range
  const periodUserIds = [
    ...new Set(
      curData.bookings
        .filter((b) => (b.status === 'CONFIRMED' || b.status === 'REFUNDED') && b.userId)
        .map((b) => b.userId as string)
    ),
  ];
  let repeatBuyerPct = 0;
  if (periodUserIds.length > 0) {
    const lifetimeCounts = await prisma.booking.groupBy({
      by: ['userId'],
      where: {
        userId: { in: periodUserIds },
        status: { in: ['CONFIRMED', 'REFUNDED'] },
        ...(excludeDemo ? { isDemo: false } : {}),
      },
      _count: { _all: true },
    });
    const repeatCount = lifetimeCounts.filter((c) => c._count._all >= 2).length;
    repeatBuyerPct = Number(((repeatCount / periodUserIds.length) * 100).toFixed(1));
  }

  // Event inventory counts (Live future-bookable vs ended — strictly matches Customer & Organizer)
  const liveEvents = scope.events.filter((e) => isEventLiveBookable(e, now, excludeDemo));
  const endedLiveCount = scope.events.filter(
    (e) => e.status === 'LIVE' && !(excludeDemo && e.isDemo) && !isEventLiveBookable(e, now, excludeDemo)
  ).length;
  const startingTodayCount = liveEvents.filter(
    (e) => e.startAt && e.startAt >= todayStartIst && e.startAt <= todayEndIst
  ).length;
  const next7DaysCount = liveEvents.filter(
    (e) => e.startAt && e.startAt >= now && e.startAt <= next7dEndIst
  ).length;

  let deltas: Record<string, KpiDelta> | null = null;
  if (compareEnabled) {
    const [prevData, prevUsers, prevOrgs] = await Promise.all([
      fetchPeriodData(window.prevStart, window.prevEnd, scope, filters, excludeDemo),
      prisma.user.count({
        where: {
          role: 'USER',
          createdAt: { gte: window.prevStart, lte: window.prevEnd },
          ...(filters.city && filters.city !== 'All' ? { city: filters.city } : {}),
        },
      }),
      prisma.organizerProfile.count({
        where: {
          createdAt: { gte: window.prevStart, lte: window.prevEnd },
          ...(excludeDemo ? { isDemo: false } : {}),
        },
      }),
    ]);

    const prev = computePeriodMetrics({ ...prevData, defaultCommissionRate });
    deltas = {
      grossGmvInr: {
        abs: current.grossGmvInr - prev.grossGmvInr,
        pct: calcPctDelta(current.grossGmvInr, prev.grossGmvInr),
      },
      netPlatformRevenueInr: {
        abs: current.netPlatformRevenueInr - prev.netPlatformRevenueInr,
        pct: calcPctDelta(current.netPlatformRevenueInr, prev.netPlatformRevenueInr),
      },
      ticketsSold: {
        abs: current.ticketsSold - prev.ticketsSold,
        pct: calcPctDelta(current.ticketsSold, prev.ticketsSold),
      },
      successfulOrders: {
        abs: current.successfulOrders - prev.successfulOrders,
        pct: calcPctDelta(current.successfulOrders, prev.successfulOrders),
      },
      aovInr: {
        abs: current.aovInr - prev.aovInr,
        pct: calcPctDelta(current.aovInr, prev.aovInr),
      },
      newUsers: {
        abs: newUsersCount - prevUsers,
        pct: calcPctDelta(newUsersCount, prevUsers),
      },
      newOrganizers: {
        abs: newOrganizersCount - prevOrgs,
        pct: calcPctDelta(newOrganizersCount, prevOrgs),
      },
      refundsInr: {
        abs: current.refundsInr - prev.refundsInr,
        pct: calcPctDelta(current.refundsInr, prev.refundsInr),
      },
    };
  }

  return {
    window: {
      preset: window.preset,
      start: window.start.toISOString(),
      end: window.end.toISOString(),
      prevStart: window.prevStart.toISOString(),
      prevEnd: window.prevEnd.toISOString(),
      granularity: window.granularity,
    },
    timezone: 'Asia/Kolkata',
    lastUpdatedAt: new Date().toISOString(),
    commissionPercent: defaultCommissionRate,
    kpis: {
      ...current,
      liveEventsCount: liveEvents.length,
      endedLiveCount,
      excludeDemoApplied: excludeDemo,
      startingTodayCount,
      next7DaysCount,
      newUsersCount,
      newOrganizersCount,
      repeatBuyerPct,
      pendingApprovals,
      pendingKyc,
      pendingRefundsCount: pendingRefundAgg._count._all,
      pendingRefundsInr: pendingRefundAgg._sum.amountInr ?? 0,
      openReports,
      payoutsDueCount: payoutDueAgg._count._all,
      payoutsDueInr: payoutDueAgg._sum.amountInr ?? 0,
    },
    deltas,
  };
}

export interface ActionQueueItem {
  id: string;
  type: string;
  label: string;
  count: number;
  amountInr?: number;
  oldestAt: string | null;
  ageHours: number;
  severity: 'NORMAL' | 'AGEING' | 'CRITICAL';
  href: string;
}

export async function getActionRequiredQueue(filters: DashboardQueryFilters): Promise<{
  items: ActionQueueItem[];
  lastUpdatedAt: string;
}> {
  const excludeDemo = await shouldExcludeDemoData({ excludeDemoOverride: filters.excludeDemo });
  const scope = await resolveEventScope(filters, excludeDemo);
  const now = Date.now();
  const in24h = new Date(now + 86400000);
  const since24h = new Date(now - 86400000);

  const [
    pendingEvents,
    pendingKycList,
    pendingRefunds,
    failedRefunds,
    openReports,
    flaggedReviews,
    problemPayouts,
    failedPayments,
    webhookFailures,
    reconciliationMismatches,
  ] = await Promise.all([
    prisma.event.findMany({
      where: {
        status: 'PENDING_APPROVAL',
        ...(excludeDemo ? { isDemo: false } : {}),
        ...(filters.city && filters.city !== 'All' ? { city: filters.city } : {}),
        ...(filters.category && filters.category !== 'All' ? { category: filters.category } : {}),
        ...(scope.organizerUserId ? { organizerPgId: scope.organizerUserId } : {}),
      },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    prisma.organizerProfile.findMany({
      where: { kycStatus: 'PENDING', ...(excludeDemo ? { isDemo: false } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    prisma.refund.findMany({
      where: { status: 'PENDING', ...(excludeDemo ? { isDemo: false } : {}) },
      orderBy: { requestedAt: 'asc' },
      select: { requestedAt: true, amountInr: true },
    }),
    prisma.refund.findMany({
      where: { status: 'FAILED', ...(excludeDemo ? { isDemo: false } : {}) },
      orderBy: { requestedAt: 'asc' },
      select: { requestedAt: true, amountInr: true },
    }),
    prisma.moderationReport.findMany({
      where: { status: 'OPEN', ...(excludeDemo ? { isDemo: false } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    prisma.review.findMany({
      where: { moderationStatus: 'FLAGGED', ...(excludeDemo ? { isDemo: false } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    prisma.payout.findMany({
      where: { status: { in: ['FAILED', 'ON_HOLD'] }, ...(excludeDemo ? { isDemo: false } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, amountInr: true },
    }),
    prisma.payment.findMany({
      where: { status: 'FAILED', paidAt: { gte: since24h }, ...(excludeDemo ? { isDemo: false } : {}) },
      orderBy: { paidAt: 'asc' },
      select: { paidAt: true, amountInr: true },
    }),
    prisma.webhookEvent.findMany({
      where: { status: 'FAILED', receivedAt: { gte: since24h } },
      orderBy: { receivedAt: 'asc' },
      select: { receivedAt: true },
    }),
    prisma.payment.findMany({
      where: {
        reconciliationStatus: { notIn: ['MATCHED', 'RESOLVED'] },
        ...(excludeDemo ? { isDemo: false } : {}),
      },
      orderBy: { paidAt: 'asc' },
      select: { paidAt: true, amountInr: true },
    }),
  ]);

  const toSeverity = (ageHours: number, moneyStuck = false): 'NORMAL' | 'AGEING' | 'CRITICAL' => {
    if (moneyStuck || ageHours >= 24) return 'CRITICAL';
    if (ageHours >= 4) return 'AGEING';
    return 'NORMAL';
  };
  const ageHrs = (d?: Date | null) =>
    d ? Math.max(0, Math.round((now - new Date(d).getTime()) / 3600000)) : 0;

  const items: ActionQueueItem[] = [];

  if (pendingEvents.length > 0) {
    const oldest = (pendingEvents[0] as { createdAt?: Date }).createdAt ?? null;
    const hrs = ageHrs(oldest);
    items.push({
      id: 'pending-events',
      type: 'EVENT_APPROVAL',
      label: 'Events waiting approval',
      count: pendingEvents.length,
      oldestAt: oldest ? new Date(oldest).toISOString() : null,
      ageHours: hrs,
      severity: toSeverity(hrs),
      href: '/admin/approvals?status=PENDING_APPROVAL',
    });
  }

  if (pendingKycList.length > 0) {
    const oldest = pendingKycList[0].createdAt;
    const hrs = ageHrs(oldest);
    items.push({
      id: 'pending-kyc',
      type: 'ORGANIZER_KYC',
      label: 'Organizer KYC pending verification',
      count: pendingKycList.length,
      oldestAt: oldest.toISOString(),
      ageHours: hrs,
      severity: toSeverity(hrs),
      href: '/admin/organizers?kycStatus=PENDING',
    });
  }

  if (pendingRefunds.length > 0) {
    const oldest = pendingRefunds[0].requestedAt;
    const hrs = ageHrs(oldest);
    items.push({
      id: 'pending-refunds',
      type: 'REFUND_PENDING',
      label: 'Refunds pending approval',
      count: pendingRefunds.length,
      amountInr: pendingRefunds.reduce((s, r) => s + r.amountInr, 0),
      oldestAt: oldest.toISOString(),
      ageHours: hrs,
      severity: toSeverity(hrs),
      href: '/admin/refunds?status=PENDING',
    });
  }

  if (failedRefunds.length > 0) {
    const oldest = failedRefunds[0].requestedAt;
    items.push({
      id: 'failed-refunds',
      type: 'REFUND_FAILED',
      label: 'Refunds failed at Razorpay',
      count: failedRefunds.length,
      amountInr: failedRefunds.reduce((s, r) => s + r.amountInr, 0),
      oldestAt: oldest.toISOString(),
      ageHours: ageHrs(oldest),
      severity: 'CRITICAL',
      href: '/admin/refunds?status=FAILED',
    });
  }

  const totalModCount = openReports.length + flaggedReviews.length;
  if (totalModCount > 0) {
    const oldest =
      (openReports[0] as { createdAt?: Date })?.createdAt ??
      (flaggedReviews[0] as { createdAt?: Date })?.createdAt ??
      null;
    const hrs = ageHrs(oldest);
    items.push({
      id: 'open-moderation',
      type: 'MODERATION',
      label: 'Open moderation reports & flagged reviews',
      count: totalModCount,
      oldestAt: oldest ? new Date(oldest).toISOString() : null,
      ageHours: hrs,
      severity: toSeverity(hrs),
      href: '/admin/moderation?status=OPEN',
    });
  }

  if (problemPayouts.length > 0) {
    const oldest = problemPayouts[0].createdAt;
    items.push({
      id: 'problem-payouts',
      type: 'PAYOUT_HOLD',
      label: 'Failed / on-hold organizer payouts',
      count: problemPayouts.length,
      amountInr: problemPayouts.reduce((s, p) => s + p.amountInr, 0),
      oldestAt: oldest.toISOString(),
      ageHours: ageHrs(oldest),
      severity: 'CRITICAL',
      href: '/admin/payouts?status=FAILED',
    });
  }

  // Upcoming <24h events with low sales (<15% sold) & fast-selling/sold-out events
  const liveEvents = scope.events.filter((e) => e.status === 'LIVE');
  const lowSalesImminent = liveEvents.filter((e) => {
    if (!e.startAt || e.startAt > in24h || e.startAt < new Date(now)) return false;
    const cap = e.ticketTiers.reduce((s, t) => s + (t.capacity || 0), 0);
    const sold = e.ticketTiers.reduce((s, t) => s + (t.sold || 0), 0);
    return cap > 0 && sold / cap < 0.15;
  });
  if (lowSalesImminent.length > 0) {
    items.push({
      id: 'low-sales-imminent',
      type: 'EVENT_AT_RISK',
      label: 'Events starting in <24h with <15% sell-through',
      count: lowSalesImminent.length,
      oldestAt: null,
      ageHours: 0,
      severity: 'AGEING',
      href: '/admin/approvals?status=LIVE',
    });
  }

  const hotEvents = liveEvents.filter((e) => {
    const cap = e.ticketTiers.reduce((s, t) => s + (t.capacity || 0), 0);
    const sold = e.ticketTiers.reduce((s, t) => s + (t.sold || 0), 0);
    return (
      e.availabilityStatus === 'SOLD_OUT' ||
      e.availabilityStatus === 'ALMOST_SOLD_OUT' ||
      (cap > 0 && sold / cap >= 0.85)
    );
  });
  if (hotEvents.length > 0) {
    items.push({
      id: 'fast-selling',
      type: 'CAPACITY_FEATURE',
      label: 'Fast-selling / sold-out events (>85% sold)',
      count: hotEvents.length,
      oldestAt: null,
      ageHours: 0,
      severity: 'NORMAL',
      href: '/admin/approvals?status=LIVE',
    });
  }

  if (failedPayments.length > 0 || webhookFailures.length > 0) {
    const oldest = failedPayments[0]?.paidAt ?? webhookFailures[0]?.receivedAt ?? null;
    items.push({
      id: 'payment-failures',
      type: 'PAYMENT_WEBHOOK_FAILURE',
      label: 'Failed payments / webhook errors (24h)',
      count: failedPayments.length + webhookFailures.length,
      amountInr: failedPayments.reduce((s, p) => s + p.amountInr, 0),
      oldestAt: oldest ? oldest.toISOString() : null,
      ageHours: ageHrs(oldest),
      severity: 'CRITICAL',
      href: '/admin/payments?status=FAILED',
    });
  }

  if (reconciliationMismatches.length > 0) {
    const oldest = reconciliationMismatches[0]?.paidAt ?? null;
    items.push({
      id: 'payment-reconciliation-mismatches',
      type: 'PAYMENT_RECONCILIATION_MISMATCH',
      label: 'Unresolved payment reconciliation mismatches',
      count: reconciliationMismatches.length,
      amountInr: reconciliationMismatches.reduce((s, p) => s + p.amountInr, 0),
      oldestAt: oldest ? oldest.toISOString() : null,
      ageHours: ageHrs(oldest),
      severity: 'CRITICAL',
      href: '/admin/payments?tab=reconciliation&reconciliationStatus=MISMATCH',
    });
  }

  const orderWeight = { CRITICAL: 0, AGEING: 1, NORMAL: 2 };
  items.sort((a, b) => orderWeight[a.severity] - orderWeight[b.severity] || b.ageHours - a.ageHours);

  return { items, lastUpdatedAt: new Date().toISOString() };
}

export async function getLivePulse(filters: DashboardQueryFilters) {
  const excludeDemo = await shouldExcludeDemoData({ excludeDemoOverride: filters.excludeDemo });
  const scope = await resolveEventScope(filters, excludeDemo);
  const now = new Date();
  const min15Ago = new Date(now.getTime() - 15 * 60000);
  const hour1Ago = new Date(now.getTime() - 60 * 60000);

  const ist = getIstParts(now);
  const todayStartIst = istMidnightUtc(ist.year, ist.month, ist.day);
  const elapsedTodayMs = now.getTime() - todayStartIst.getTime();
  const yesterdayStartIst = new Date(todayStartIst.getTime() - 86400000);
  const yesterdaySameTimeIst = new Date(yesterdayStartIst.getTime() + elapsedTodayMs);

  const eventFilter = scope.hasFilter
    ? { eventMongoId: { in: scope.eventIds.length ? scope.eventIds : ['__none__'] } }
    : {};
  const cityFilter = filters.city && filters.city !== 'All' ? { city: filters.city } : {};
  const demoFilter = excludeDemo ? { isDemo: false } : {};

  const [
    bookings15m,
    bookings1h,
    todayBookings,
    yesterdayBookings,
    checkedInToday,
    recentBookings,
    recentRefunds,
    recentLogs,
  ] = await Promise.all([
    prisma.booking.count({
      where: {
        status: { in: ['CONFIRMED', 'REFUNDED'] },
        createdAt: { gte: min15Ago },
        ...eventFilter,
        ...cityFilter,
        ...demoFilter,
      },
    }),
    prisma.booking.count({
      where: {
        status: { in: ['CONFIRMED', 'REFUNDED'] },
        createdAt: { gte: hour1Ago },
        ...eventFilter,
        ...cityFilter,
        ...demoFilter,
      },
    }),
    prisma.booking.aggregate({
      where: {
        status: { in: ['CONFIRMED', 'REFUNDED'] },
        createdAt: { gte: todayStartIst, lte: now },
        ...eventFilter,
        ...cityFilter,
        ...demoFilter,
      },
      _sum: { totalInr: true },
      _count: { _all: true },
    }),
    prisma.booking.aggregate({
      where: {
        status: { in: ['CONFIRMED', 'REFUNDED'] },
        createdAt: { gte: yesterdayStartIst, lte: yesterdaySameTimeIst },
        ...eventFilter,
        ...cityFilter,
        ...demoFilter,
      },
      _sum: { totalInr: true },
    }),
    prisma.ticket.count({
      where: {
        status: 'USED',
        checkedInAt: { gte: todayStartIst },
        ...(excludeDemo ? { booking: { isDemo: false } } : {}),
      },
    }),
    prisma.booking.findMany({
      where: { ...eventFilter, ...cityFilter, ...demoFilter },
      take: 6,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        bookingCode: true,
        eventTitle: true,
        attendeeName: true,
        attendeeEmail: true,
        totalInr: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.refund.findMany({
      where: demoFilter,
      take: 4,
      orderBy: { requestedAt: 'desc' },
      include: { booking: { select: { bookingCode: true, eventTitle: true } } },
    }),
    prisma.adminAuditLog.findMany({
      take: 6,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        actorName: true,
        action: true,
        targetType: true,
        targetId: true,
        createdAt: true,
      },
    }),
  ]);

  const eventsLiveRightNow = scope.events.filter(
    (e) =>
      e.status === 'LIVE' &&
      (!e.startAt || (e.startAt <= now && (!e.endAt || e.endAt >= now)))
  ).length;

  const revenueTodayInr = todayBookings._sum.totalInr ?? 0;
  const revenueYesterdaySameTimeInr = yesterdayBookings._sum.totalInr ?? 0;

  const feed = [
    ...recentBookings.map((b) => ({
      id: `bk-${b.id}`,
      kind: 'BOOKING',
      title: `Booking ${b.bookingCode} (${b.status})`,
      detail: `${maskName(b.attendeeName)} (${maskEmail(b.attendeeEmail)}) • ${b.eventTitle}`,
      amountInr: b.totalInr,
      timestamp: b.createdAt.toISOString(),
    })),
    ...recentRefunds.map((r) => ({
      id: `rf-${r.id}`,
      kind: 'REFUND',
      title: `Refund ${r.status} • ${r.booking.bookingCode}`,
      detail: r.booking.eventTitle,
      amountInr: r.amountInr,
      timestamp: r.requestedAt.toISOString(),
    })),
    ...recentLogs.map((l) => ({
      id: `au-${l.id}`,
      kind: 'AUDIT',
      title: `${l.action} (${l.targetType})`,
      detail: `By ${l.actorName}${l.targetId ? ` • ${l.targetId}` : ''}`,
      timestamp: l.createdAt.toISOString(),
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 12);

  return {
    bookings15m,
    bookings1h,
    revenueTodayInr,
    revenueYesterdaySameTimeInr,
    revenueVsYesterdayPct: calcPctDelta(revenueTodayInr, revenueYesterdaySameTimeInr),
    ticketsCheckedInToday: checkedInToday,
    eventsLiveRightNow,
    feed,
    lastUpdatedAt: now.toISOString(),
  };
}

export async function getDashboardPerformance(filters: DashboardQueryFilters) {
  const window = resolveDateWindow(filters.range, filters.from, filters.to);
  const config = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
  const defaultCommissionRate = config?.commissionPercent ?? 8.0;
  const excludeDemo = await shouldExcludeDemoData({
    excludeDemoOverride: filters.excludeDemo,
    configFlags: config?.featureFlags,
  });
  const scope = await resolveEventScope(filters, excludeDemo);

  const [curData, prevData, organizers, openReports, earliestTrack, trackAgg, checkedInCount] =
    await Promise.all([
      fetchPeriodData(window.start, window.end, scope, filters, excludeDemo),
      fetchPeriodData(window.prevStart, window.prevEnd, scope, filters, excludeDemo),
      prisma.organizerProfile.findMany({
        where: excludeDemo ? { isDemo: false } : undefined,
        select: { id: true, userId: true, brandName: true, kycStatus: true, createdAt: true },
      }),
      prisma.moderationReport.findMany({
        where: { status: 'OPEN', ...(excludeDemo ? { isDemo: false } : {}) },
        select: { targetId: true, targetType: true },
      }),
      prisma.analyticsEvent.findFirst({
        where: excludeDemo ? { isDemo: false } : undefined,
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      prisma.analyticsEvent.groupBy({
        by: ['stage'],
        where: {
          createdAt: { gte: window.start, lte: window.end },
          ...(excludeDemo ? { isDemo: false } : {}),
          ...(filters.city && filters.city !== 'All' ? { city: filters.city } : {}),
          ...(filters.category && filters.category !== 'All' ? { category: filters.category } : {}),
        },
        _count: { _all: true },
      }),
      prisma.ticket.count({
        where: {
          status: 'USED',
          checkedInAt: { gte: window.start, lte: window.end },
          ...(excludeDemo ? { booking: { isDemo: false } } : {}),
        },
      }),
    ]);

  const bucketKey = (d: Date) =>
    window.granularity === 'hour' ? toIstHourKey(d) : toIstDateKey(d);

  // 1. Revenue trend (GMV vs Net Revenue vs Refunds)
  const trendMap = new Map<
    string,
    { label: string; gmvInr: number; netRevenueInr: number; refundsInr: number; orders: number }
  >();
  const bookingMap = new Map(curData.bookings.map((b) => [b.id, b]));
  for (const b of curData.bookings) {
    if (b.status !== 'CONFIRMED' && b.status !== 'REFUNDED') continue;
    const key = bucketKey(b.createdAt);
    const cur = trendMap.get(key) || { label: key, gmvInr: 0, netRevenueInr: 0, refundsInr: 0, orders: 0 };
    const comm =
      b.commissionInr > 0
        ? b.commissionInr
        : Math.round((b.subtotalInr * (b.commissionRateApplied || defaultCommissionRate)) / 100);
    cur.gmvInr += b.totalInr;
    cur.netRevenueInr += comm + b.convenienceFeeInr;
    cur.orders += 1;
    trendMap.set(key, cur);
  }
  for (const r of curData.refunds) {
    if (!r.processedAt) continue;
    const key = bucketKey(r.processedAt);
    const cur = trendMap.get(key) || { label: key, gmvInr: 0, netRevenueInr: 0, refundsInr: 0, orders: 0 };
    cur.refundsInr += r.amountInr;
    const b = bookingMap.get(r.bookingId);
    if (b) {
      const comm =
        b.commissionInr > 0
          ? b.commissionInr
          : Math.round((b.subtotalInr * (b.commissionRateApplied || defaultCommissionRate)) / 100);
      cur.netRevenueInr = Math.max(0, cur.netRevenueInr - comm - b.convenienceFeeInr);
    }
    trendMap.set(key, cur);
  }
  const revenueTrend = [...trendMap.values()].sort((a, b) => a.label.localeCompare(b.label));

  // 2. Category & City performance + City x Category matrix
  const eventMap = new Map(scope.events.map((e) => [String(e._id), e]));
  const totalCurRev = curData.bookings
    .filter((b) => b.status === 'CONFIRMED' || b.status === 'REFUNDED')
    .reduce((s, b) => s + b.totalInr, 0);

  const catCur = new Map<string, { orders: number; revenueInr: number }>();
  const catPrev = new Map<string, number>();
  const cityCur = new Map<string, { orders: number; revenueInr: number }>();
  const cityPrev = new Map<string, number>();
  const matrixMap = new Map<string, { city: string; category: string; revenueInr: number; orders: number }>();

  for (const b of curData.bookings) {
    if (b.status !== 'CONFIRMED' && b.status !== 'REFUNDED') continue;
    const ev = eventMap.get(b.eventMongoId);
    const cat = ev?.category || 'Other';

    const cc = catCur.get(cat) || { orders: 0, revenueInr: 0 };
    cc.orders += 1;
    cc.revenueInr += b.totalInr;
    catCur.set(cat, cc);

    const ci = cityCur.get(b.city) || { orders: 0, revenueInr: 0 };
    ci.orders += 1;
    ci.revenueInr += b.totalInr;
    cityCur.set(b.city, ci);

    const mk = `${b.city}::${cat}`;
    const mc = matrixMap.get(mk) || { city: b.city, category: cat, revenueInr: 0, orders: 0 };
    mc.orders += 1;
    mc.revenueInr += b.totalInr;
    matrixMap.set(mk, mc);
  }
  for (const b of prevData.bookings) {
    if (b.status !== 'CONFIRMED' && b.status !== 'REFUNDED') continue;
    const cat = eventMap.get(b.eventMongoId)?.category || 'Other';
    catPrev.set(cat, (catPrev.get(cat) || 0) + b.totalInr);
    cityPrev.set(b.city, (cityPrev.get(b.city) || 0) + b.totalInr);
  }

  const byCategory = [...catCur.entries()]
    .map(([category, val]) => ({
      category,
      orders: val.orders,
      revenueInr: val.revenueInr,
      sharePct: totalCurRev > 0 ? Number(((val.revenueInr / totalCurRev) * 100).toFixed(1)) : 0,
      growthPct: calcPctDelta(val.revenueInr, catPrev.get(category) || 0),
    }))
    .sort((a, b) => b.revenueInr - a.revenueInr);

  const byCity = [...cityCur.entries()]
    .map(([city, val]) => ({
      city,
      orders: val.orders,
      revenueInr: val.revenueInr,
      sharePct: totalCurRev > 0 ? Number(((val.revenueInr / totalCurRev) * 100).toFixed(1)) : 0,
      growthPct: calcPctDelta(val.revenueInr, cityPrev.get(city) || 0),
    }))
    .sort((a, b) => b.revenueInr - a.revenueInr);

  // 3. Payment method split
  const methodMap = new Map<
    string,
    { method: string; attempts: number; orders: number; amountInr: number }
  >();
  for (const p of curData.payments) {
    const cur = methodMap.get(p.method) || { method: p.method, attempts: 0, orders: 0, amountInr: 0 };
    cur.attempts += 1;
    if (p.status === 'CAPTURED' || p.status === 'REFUNDED') {
      cur.orders += 1;
      cur.amountInr += p.amountInr;
    }
    methodMap.set(p.method, cur);
  }
  const paymentMethods = [...methodMap.values()].map((m) => ({
    ...m,
    successRatePct: m.attempts > 0 ? Number(((m.orders / m.attempts) * 100).toFixed(1)) : 0,
  }));

  // 4. Real Tracked Booking Funnel (canonical order, monotonic, <1% aware)
  const stageCounts = new Map(trackAgg.map((t) => [t.stage, t._count._all]));
  const totalPaymentAttempted = curData.payments.length;
  const totalPaymentSuccess = curData.payments.filter(
    (p) => p.status === 'CAPTURED' || p.status === 'REFUNDED'
  ).length;

  const funnelStages = computeMonotonicFunnelStages({
    rawStageCounts: stageCounts,
    fallbackPaymentAttempts: totalPaymentAttempted,
    fallbackPaymentSuccesses: totalPaymentSuccess,
    fallbackCheckedIn: checkedInCount,
  });

  // 5. Top Events, Organizers, Velocity & At-Risk Events
  const ticketCountByBooking = new Map<string, number>();
  for (const t of curData.tickets) {
    if (t.status === 'VALID' || t.status === 'USED') {
      ticketCountByBooking.set(t.bookingId, (ticketCountByBooking.get(t.bookingId) || 0) + 1);
    }
  }
  const evAgg = new Map<string, { revenueInr: number; tickets: number; orders: number; refunds: number }>();
  for (const b of curData.bookings) {
    if (b.status !== 'CONFIRMED' && b.status !== 'REFUNDED') continue;
    const cur = evAgg.get(b.eventMongoId) || { revenueInr: 0, tickets: 0, orders: 0, refunds: 0 };
    cur.orders += 1;
    cur.revenueInr += b.totalInr;
    cur.tickets += ticketCountByBooking.get(b.id) || 0;
    if (b.status === 'REFUNDED') cur.refunds += 1;
    evAgg.set(b.eventMongoId, cur);
  }

  const reportEventIds = new Set(
    openReports.filter((r) => r.targetType === 'EVENT').map((r) => r.targetId)
  );
  const now = new Date();
  const in48h = new Date(now.getTime() + 48 * 3600000);

  const eventStats = scope.events.map((e) => {
    const id = String(e._id);
    const agg = evAgg.get(id) || { revenueInr: 0, tickets: 0, orders: 0, refunds: 0 };
    const capacity = e.ticketTiers.reduce((s, t) => s + (t.capacity || 0), 0);
    const sold = e.ticketTiers.reduce((s, t) => s + (t.sold || 0), 0);
    const sellThroughPct = capacity > 0 ? Number(((sold / capacity) * 100).toFixed(1)) : 0;
    const refundRatePct = agg.orders > 0 ? Number(((agg.refunds / agg.orders) * 100).toFixed(1)) : 0;
    return {
      id,
      title: e.title,
      city: e.city,
      category: e.category,
      organizerName: e.organizerName,
      organizerPgId: e.organizerPgId,
      status: e.status,
      startAt: e.startAt ? new Date(e.startAt).toISOString() : null,
      ratingAvg: e.ratingAvg,
      revenueInr: agg.revenueInr,
      ticketsInRange: agg.tickets,
      sold,
      capacity,
      sellThroughPct,
      refundRatePct,
      hasOpenReport: reportEventIds.has(id),
    };
  });

  const topEvents = [...eventStats]
    .sort((a, b) => b.revenueInr - a.revenueInr || b.sold - a.sold)
    .slice(0, 6);

  const fastestSelling = [...eventStats]
    .filter((e) => e.ticketsInRange > 0 || e.sold > 0)
    .sort((a, b) => b.ticketsInRange - a.ticketsInRange || b.sellThroughPct - a.sellThroughPct)
    .slice(0, 5);

  const atRiskEvents = eventStats.filter(
    (e) =>
      e.refundRatePct > 10 ||
      e.hasOpenReport ||
      e.ratingAvg < 3.5 ||
      (e.status === 'LIVE' &&
        e.startAt &&
        new Date(e.startAt) <= in48h &&
        new Date(e.startAt) >= now &&
        e.sellThroughPct < 20)
  );

  const orgMap = new Map(organizers.map((o) => [o.userId, o]));
  const orgAgg = new Map<
    string,
    { organizerPgId: string; brandName: string; kycStatus: string; revenueInr: number; tickets: number }
  >();
  for (const ev of eventStats) {
    const org = orgMap.get(ev.organizerPgId);
    const cur = orgAgg.get(ev.organizerPgId) || {
      organizerPgId: ev.organizerPgId,
      brandName: org?.brandName || ev.organizerName,
      kycStatus: org?.kycStatus || 'PENDING',
      revenueInr: 0,
      tickets: 0,
    };
    cur.revenueInr += ev.revenueInr;
    cur.tickets += ev.ticketsInRange;
    orgAgg.set(ev.organizerPgId, cur);
  }
  const topOrganizers = [...orgAgg.values()]
    .sort((a, b) => b.revenueInr - a.revenueInr || b.tickets - a.tickets)
    .slice(0, 5);

  // 6. User & KYC funnel
  const buyersInPeriod = new Set(
    curData.bookings
      .filter((b) => (b.status === 'CONFIRMED' || b.status === 'REFUNDED') && b.userId)
      .map((b) => b.userId as string)
  );
  let newBuyers = 0;
  let returningBuyers = 0;
  if (buyersInPeriod.size > 0) {
    const buyerFirstBookings = await prisma.booking.groupBy({
      by: ['userId'],
      where: {
        userId: { in: [...buyersInPeriod] },
        status: { in: ['CONFIRMED', 'REFUNDED'] },
      },
      _min: { createdAt: true },
    });
    for (const row of buyerFirstBookings) {
      if (row._min.createdAt && row._min.createdAt >= window.start) newBuyers += 1;
      else returningBuyers += 1;
    }
  }

  const kycFunnel = {
    signedUpOrganizers: await prisma.user.count({ where: { role: 'ORGANIZER' } }),
    submittedKyc: organizers.length,
    verifiedKyc: organizers.filter((o) => o.kycStatus === 'VERIFIED').length,
  };

  return {
    granularity: window.granularity,
    revenueTrend,
    byCategory,
    byCity,
    cityCategoryMatrix: [...matrixMap.values()].sort((a, b) => b.revenueInr - a.revenueInr).slice(0, 12),
    paymentMethods,
    funnel: {
      collectingSince: earliestTrack?.createdAt
        ? earliestTrack.createdAt.toISOString()
        : null,
      stages: funnelStages,
    },
    topEvents,
    topOrganizers,
    fastestSelling,
    atRiskEvents,
    occupancy: eventStats.filter((e) => e.status === 'LIVE').slice(0, 6),
    userGrowth: {
      newBuyers,
      returningBuyers,
      kycFunnel,
    },
    lastUpdatedAt: now.toISOString(),
  };
}

export async function buildDashboardCsv(filters: DashboardQueryFilters): Promise<string> {
  const [kpiRes, perfRes] = await Promise.all([
    getAdminDashboardKpis(filters),
    getDashboardPerformance(filters),
  ]);

  const lines: string[] = [
    'Section,Metric/Name,City/Category,Orders/Count,Amount (INR),Notes',
    `Summary,Gross GMV,${filters.city || 'All'},${kpiRes.kpis.successfulOrders},${kpiRes.kpis.grossGmvInr},Includes fees & GST`,
    `Summary,Refunds Issued,${filters.city || 'All'},${kpiRes.kpis.refundsCount},${kpiRes.kpis.refundsInr},Refund Rate ${kpiRes.kpis.refundRatePct}%`,
    `Summary,Net GMV,${filters.city || 'All'},${kpiRes.kpis.activeOrders},${kpiRes.kpis.netGmvInr},Gross GMV - Refunds`,
    `Summary,Net Platform Revenue,${filters.city || 'All'},${kpiRes.kpis.successfulOrders},${kpiRes.kpis.netPlatformRevenueInr},Commission + Convenience Fee - Fee Refunds`,
    `Summary,Net GST Payable,${filters.city || 'All'},${kpiRes.kpis.successfulOrders},${kpiRes.kpis.gstPayableInr},GST Collected ${kpiRes.kpis.gstCollectedInr}`,
    `Summary,Tickets Sold,${filters.city || 'All'},${kpiRes.kpis.ticketsSold},0,AOV ${kpiRes.kpis.aovInr}`,
  ];

  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

  for (const c of perfRes.byCity) {
    lines.push(
      `City,${esc(c.city)},All,${c.orders},${c.revenueInr},Share ${c.sharePct}%`
    );
  }
  for (const cat of perfRes.byCategory) {
    lines.push(
      `Category,${esc(cat.category)},All,${cat.orders},${cat.revenueInr},Share ${cat.sharePct}%`
    );
  }
  for (const ev of perfRes.topEvents) {
    lines.push(
      `TopEvent,${esc(ev.title)},${esc(ev.city + ' / ' + ev.category)},${ev.ticketsInRange},${ev.revenueInr},Sell-through ${ev.sellThroughPct}%`
    );
  }

  return lines.join('\r\n');
}

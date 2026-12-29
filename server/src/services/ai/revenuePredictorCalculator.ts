// AI 5 – Revenue Predictor Deterministic Calculator
// Pure TypeScript math — zero DB/network/LLM calls.
// Canonical revenue & fee rules aligned strictly with payoutService.ts & pricingCalculator.ts.

import { DEFAULT_FEE_RATES, type FeeRates } from './pricingCalculator.js';

export type ConfidenceLevel = 'INSUFFICIENT_DATA' | 'LOW' | 'MEDIUM' | 'HIGH';
export type ProjectionBasis =
  | 'EVENT_VELOCITY'
  | 'CATEGORY_HISTORY'
  | 'ORGANIZER_ASSUMPTION'
  | 'INSUFFICIENT_DATA';

export interface PredictorTierInput {
  name: string;
  priceInr: number;
  capacity: number;
  sold?: number;
}

export interface PredictorEventInput {
  id: string;
  title: string;
  category: string;
  city: string;
  status: string;
  isDemo: boolean;
  startAt: Date | null;
  createdAt: Date;
  ticketTiers: PredictorTierInput[];
}

export interface PredictorTicketInput {
  id: string;
  tierName: string;
  priceInr: number;
  status: 'VALID' | 'USED' | 'CANCELLED';
}

export interface PredictorBookingInput {
  id: string;
  eventMongoId: string;
  status: 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REFUNDED';
  subtotalInr: number;
  commissionInr: number;
  commissionRateApplied: number;
  isDemo: boolean;
  ticketCount: number;
  tickets?: PredictorTicketInput[];
  capturedPaymentInr: number;
  pendingPaymentInr: number;
  failedPaymentInr: number;
  hasIncompletePayment?: boolean;
  refundClawbackInr: number;
  createdAt: Date;
}

export interface ForecastScenario {
  key: 'conservative' | 'expected' | 'optimistic';
  label: string;
  bookingPct: number;
  projectedTotalTickets: number;
  projectedAdditionalTickets: number;
  projectedGrossRevenueInr: number;
  estimatedCommissionInr: number;
  gstOnCommissionInr: number;
  tdsInr: number;
  refundDeductionsInr: number;
  estimatedNetPayoutInr: number;
  estimatedNetAfterCostsInr: number | null;
  basisNote: string;
}

export interface ActualRevenueMetrics {
  confirmedBookingsCount: number;
  refundedBookingsCount: number;
  pendingBookingsCount: number;
  cancelledBookingsCount: number;
  actualTicketsSold: number;
  totalCapacity: number;
  remainingCapacity: number;
  sellThroughPct: number;
  actualGrossSalesInr: number;
  capturedPaymentsInr: number;
  pendingPipelineInr: number;
  failedPaymentsInr: number;
  commissionInr: number;
  gstOnCommissionInr: number;
  tdsInr: number;
  refundClawbacksInr: number;
  realizedNetRevenueInr: number;
  weightedAvgRealizedTicketPriceInr: number;
}

export interface PacingMetrics {
  distinctBookingDays: number;
  elapsedDays: number;
  daysRemaining: number | null;
  avgDailyTickets: number | null;
  recent7DayDailyTickets: number | null;
  historicalCategorySellThroughPct: number | null;
  historicalCategoryEventsCount: number;
}

export type BookingTrendDirection = 'ACCELERATING' | 'STEADY' | 'SLOWING' | 'INSUFFICIENT_DATA';

export interface SalesProgressPoint {
  stage: 'CURRENT' | 'MIDPOINT' | 'EVENT_COMPLETION';
  label: string;
  daysFromNow: number;
  projectedTotalTickets: number;
  projectedGrossRevenueInr: number;
  sellThroughPct: number;
}

export interface BacktestMetrics {
  sampleCount: number;
  meanAbsoluteErrorTickets: number;
  meanAbsolutePctError: number | null;
  note: string;
}

export interface RevenueForecastResult {
  scope: 'EVENT' | 'PORTFOLIO';
  eventId: string | null;
  eventTitle: string;
  eventCategory: string | null;
  eventCity: string | null;
  eventStatus: string | null;
  generatedAt: string;
  isFullyBooked: boolean;
  remainingPotential: {
    remainingTickets: number;
    avgRemainingTierPriceInr: number;
    maxAdditionalRevenueInr: number;
    maxPossibleGrossRevenueInr: number;
  };
  bookingTrend: BookingTrendDirection;
  salesProgress: SalesProgressPoint[];
  backtest: BacktestMetrics | null;
  methodology: {
    approach: 'BLENDED_LINEAR_VELOCITY' | 'CATEGORY_SELL_THROUGH_BASELINE' | 'MANUAL_SCENARIO_OVERRIDE' | 'REALIZED_ONLY_BASELINE';
    description: string;
    mlModelUsed: false;
    mlJustification: string;
  };
  demoMode: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  feeRates: FeeRates;
  totalCostInr: number | null;
  breakEvenTickets: number | null;
  actuals: ActualRevenueMetrics;
  pacing: PacingMetrics;
  projectionBasis: ProjectionBasis;
  confidence: ConfidenceLevel;
  confidenceReason: string;
  scenarios: ForecastScenario[];
  assumptions: string[];
  limitations: string[];
  disclaimer: string;
}

export interface AssumptionOverrides {
  conservativePct?: number | null;
  expectedPct?: number | null;
  optimisticPct?: number | null;
}

function toIstDayKey(d: Date): string {
  // Shift UTC +5:30 to produce IST calendar date key YYYY-MM-DD
  return new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function computeDeductions(params: {
  grossInr: number;
  feeRates: FeeRates;
  refundClawbacksInr: number;
  totalCostInr: number | null;
}) {
  const gross = Math.max(0, Math.round(params.grossInr));
  const estimatedCommissionInr = Math.round((gross * params.feeRates.commissionPercent) / 100);
  const gstOnCommissionInr = Math.round(
    (estimatedCommissionInr * params.feeRates.gstOnCommissionPercent) / 100
  );
  const tdsInr = Math.round((gross * params.feeRates.tdsPercent) / 100);
  const refundDeductionsInr = Math.max(0, Math.round(params.refundClawbacksInr));
  const estimatedNetPayoutInr = Math.max(
    0,
    gross - estimatedCommissionInr - gstOnCommissionInr - tdsInr - refundDeductionsInr
  );
  const estimatedNetAfterCostsInr =
    params.totalCostInr !== null ? estimatedNetPayoutInr - params.totalCostInr : null;

  return {
    estimatedCommissionInr,
    gstOnCommissionInr,
    tdsInr,
    refundDeductionsInr,
    estimatedNetPayoutInr,
    estimatedNetAfterCostsInr,
  };
}

export function computeActualRevenue(params: {
  bookings: PredictorBookingInput[];
  totalCapacity: number;
  feeRates: FeeRates;
}): ActualRevenueMetrics {
  let confirmedBookingsCount = 0;
  let refundedBookingsCount = 0;
  let pendingBookingsCount = 0;
  let cancelledBookingsCount = 0;
  let actualTicketsSold = 0;
  let actualGrossSalesInr = 0;
  let capturedPaymentsInr = 0;
  let pendingPipelineInr = 0;
  let failedPaymentsInr = 0;
  let commissionInr = 0;
  let refundClawbacksInr = 0;

  for (const b of params.bookings) {
    if (b.status === 'CONFIRMED') confirmedBookingsCount += 1;
    else if (b.status === 'REFUNDED') refundedBookingsCount += 1;
    else if (b.status === 'PENDING') pendingBookingsCount += 1;
    else if (b.status === 'CANCELLED') cancelledBookingsCount += 1;

    // Pending & failed amounts are tracked strictly as pipeline metadata — never revenue
    pendingPipelineInr += Math.max(0, Number(b.pendingPaymentInr) || 0);
    failedPaymentsInr += Math.max(0, Number(b.failedPaymentInr) || 0);

    // Canonical revenue rules aligned with payoutService.ts
    if (b.status === 'CONFIRMED' || b.status === 'REFUNDED') {
      const sub = Math.max(0, Math.round(Number(b.subtotalInr) || 0));
      actualGrossSalesInr += sub;
      capturedPaymentsInr += Math.max(0, Math.round(Number(b.capturedPaymentInr) || 0));
      refundClawbacksInr += Math.max(0, Math.round(Number(b.refundClawbackInr) || 0));

      const appliedComm =
        b.commissionInr > 0
          ? Math.round(b.commissionInr)
          : Math.round((sub * (b.commissionRateApplied || params.feeRates.commissionPercent)) / 100);
      commissionInr += appliedComm;

      if (b.status === 'CONFIRMED') {
        actualTicketsSold += Math.max(0, Math.round(Number(b.ticketCount) || 0));
      }
    }
  }

  const gstOnCommissionInr = Math.round(
    (commissionInr * params.feeRates.gstOnCommissionPercent) / 100
  );
  const tdsInr = Math.round((actualGrossSalesInr * params.feeRates.tdsPercent) / 100);
  const realizedNetRevenueInr = Math.max(
    0,
    actualGrossSalesInr - commissionInr - gstOnCommissionInr - tdsInr - refundClawbacksInr
  );

  const cap = Math.max(0, Math.round(params.totalCapacity));
  const remainingCapacity = Math.max(0, cap - actualTicketsSold);
  const sellThroughPct = cap > 0 ? Number(((actualTicketsSold / cap) * 100).toFixed(1)) : 0;
  const weightedAvgRealizedTicketPriceInr =
    actualTicketsSold > 0 ? Math.round(actualGrossSalesInr / actualTicketsSold) : 0;

  return {
    confirmedBookingsCount,
    refundedBookingsCount,
    pendingBookingsCount,
    cancelledBookingsCount,
    actualTicketsSold,
    totalCapacity: cap,
    remainingCapacity,
    sellThroughPct,
    actualGrossSalesInr,
    capturedPaymentsInr,
    pendingPipelineInr,
    failedPaymentsInr,
    commissionInr,
    gstOnCommissionInr,
    tdsInr,
    refundClawbacksInr,
    realizedNetRevenueInr,
    weightedAvgRealizedTicketPriceInr,
  };
}

export function validateAssumptionOverrides(
  raw: unknown
): { valid: true; overrides: AssumptionOverrides } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') return { valid: true, overrides: {} };
  const rec = raw as Record<string, unknown>;
  const parsePct = (key: string): number | null | 'INVALID' => {
    const val = rec[key];
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0 || n > 100) return 'INVALID';
    return Math.round(n);
  };

  const conservativePct = parsePct('conservativePct');
  const expectedPct = parsePct('expectedPct');
  const optimisticPct = parsePct('optimisticPct');

  if (conservativePct === 'INVALID' || expectedPct === 'INVALID' || optimisticPct === 'INVALID') {
    return { valid: false, error: 'Scenario booking percentages must be numbers between 0 and 100.' };
  }
  if (
    conservativePct !== null &&
    expectedPct !== null &&
    conservativePct > expectedPct
  ) {
    return { valid: false, error: 'Conservative percentage cannot exceed Expected percentage.' };
  }
  if (
    expectedPct !== null &&
    optimisticPct !== null &&
    expectedPct > optimisticPct
  ) {
    return { valid: false, error: 'Expected percentage cannot exceed Optimistic percentage.' };
  }
  if (
    conservativePct !== null &&
    optimisticPct !== null &&
    conservativePct > optimisticPct
  ) {
    return { valid: false, error: 'Conservative percentage cannot exceed Optimistic percentage.' };
  }

  return {
    valid: true,
    overrides: { conservativePct, expectedPct, optimisticPct },
  };
}

export function buildRevenueForecast(params: {
  scope: 'EVENT' | 'PORTFOLIO';
  targetEvent: PredictorEventInput | null;
  allEvents: PredictorEventInput[];
  bookings: PredictorBookingInput[];
  historicalCategoryBookings?: PredictorBookingInput[];
  historicalCategoryEvents?: PredictorEventInput[];
  feeRates?: Partial<FeeRates>;
  totalCostInr?: number | null;
  overrides?: AssumptionOverrides;
  demoMeta: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  now?: Date;
}): RevenueForecastResult {
  const now = params.now ?? new Date();
  const feeRates: FeeRates = {
    commissionPercent:
      typeof params.feeRates?.commissionPercent === 'number' && params.feeRates.commissionPercent >= 0
        ? params.feeRates.commissionPercent
        : DEFAULT_FEE_RATES.commissionPercent,
    gstOnCommissionPercent:
      typeof params.feeRates?.gstOnCommissionPercent === 'number' &&
      params.feeRates.gstOnCommissionPercent >= 0
        ? params.feeRates.gstOnCommissionPercent
        : DEFAULT_FEE_RATES.gstOnCommissionPercent,
    tdsPercent:
      typeof params.feeRates?.tdsPercent === 'number' && params.feeRates.tdsPercent >= 0
        ? params.feeRates.tdsPercent
        : DEFAULT_FEE_RATES.tdsPercent,
  };

  const hasCost =
    typeof params.totalCostInr === 'number' &&
    Number.isFinite(params.totalCostInr) &&
    params.totalCostInr >= 0;
  const totalCostInr = hasCost ? Math.round(params.totalCostInr!) : null;

  const eventsInScope = params.targetEvent ? [params.targetEvent] : params.allEvents;
  let totalCapacity = 0;
  let weightedTierSum = 0;
  for (const ev of eventsInScope) {
    for (const tier of ev.ticketTiers) {
      const cap = Math.max(0, Math.round(Number(tier.capacity) || 0));
      const price = Math.max(0, Math.round(Number(tier.priceInr) || 0));
      totalCapacity += cap;
      weightedTierSum += cap * price;
    }
  }
  const tierWeightedAvgPriceInr = totalCapacity > 0 ? Math.round(weightedTierSum / totalCapacity) : 0;

  const actuals = computeActualRevenue({
    bookings: params.bookings,
    totalCapacity,
    feeRates,
  });

  // Compute remaining unsold capacity weighted-average price per tier
  // so mixed-tier events (e.g. Early Bird sold out, VIP remaining) price future sales accurately.
  const soldByTierKey = new Map<string, number>();
  for (const b of params.bookings) {
    if (b.status !== 'CONFIRMED' || !Array.isArray(b.tickets)) continue;
    for (const tk of b.tickets) {
      if (tk.status === 'CANCELLED') continue;
      const k = (tk.tierName || 'General').trim().toLowerCase();
      soldByTierKey.set(k, (soldByTierKey.get(k) || 0) + 1);
    }
  }
  let remainingWeightedPriceSum = 0;
  let remainingTierCapSum = 0;
  for (const ev of eventsInScope) {
    for (const tier of ev.ticketTiers) {
      const cap = Math.max(0, Math.round(Number(tier.capacity) || 0));
      const price = Math.max(0, Math.round(Number(tier.priceInr) || 0));
      const k = (tier.name || 'General').trim().toLowerCase();
      const soldFromTickets = soldByTierKey.get(k) || 0;
      const soldUsed = soldByTierKey.size > 0 ? soldFromTickets : Math.max(0, Math.round(Number(tier.sold) || 0));
      const unsold = Math.max(0, cap - soldUsed);
      if (unsold > 0) {
        remainingTierCapSum += unsold;
        remainingWeightedPriceSum += unsold * price;
      }
      if (soldByTierKey.size > 0) {
        soldByTierKey.set(k, Math.max(0, soldFromTickets - cap));
      }
    }
  }
  const unsoldTierAvgPriceInr =
    remainingTierCapSum > 0 ? Math.round(remainingWeightedPriceSum / remainingTierCapSum) : 0;

  // Authoritative unit price for *additional* projected tickets:
  // prefer unsold tier weighted average when multiple tiers exist, else realized avg, else configured tier avg
  const avgPriceForAdditionalInr =
    unsoldTierAvgPriceInr > 0
      ? unsoldTierAvgPriceInr
      : actuals.weightedAvgRealizedTicketPriceInr > 0
        ? actuals.weightedAvgRealizedTicketPriceInr
        : tierWeightedAvgPriceInr;

  const isFullyBooked = totalCapacity > 0 && actuals.actualTicketsSold >= totalCapacity;
  const maxAdditionalRevenueInr = actuals.remainingCapacity * avgPriceForAdditionalInr;
  const maxPossibleGrossRevenueInr = actuals.actualGrossSalesInr + maxAdditionalRevenueInr;

  // Compute booking day span & pacing
  const confirmedBookings = params.bookings.filter((b) => b.status === 'CONFIRMED');
  const daySet = new Set(confirmedBookings.map((b) => toIstDayKey(b.createdAt)));
  const distinctBookingDays = daySet.size;

  const earliestRef =
    params.targetEvent?.createdAt ??
    (confirmedBookings.length > 0
      ? confirmedBookings.reduce((min, b) => (b.createdAt < min ? b.createdAt : min), confirmedBookings[0].createdAt)
      : now);
  const elapsedDays = Math.max(1, Math.ceil((now.getTime() - earliestRef.getTime()) / 86_400_000));

  const daysRemaining =
    params.targetEvent?.startAt && params.targetEvent.startAt.getTime() > now.getTime()
      ? Math.max(0, Math.ceil((params.targetEvent.startAt.getTime() - now.getTime()) / 86_400_000))
      : params.targetEvent?.startAt
        ? 0
        : null;

  const avgDailyTickets =
    distinctBookingDays > 0 ? Number((actuals.actualTicketsSold / elapsedDays).toFixed(2)) : null;

  let recent7DayDailyTickets: number | null = null;
  let bookingTrend: BookingTrendDirection = 'INSUFFICIENT_DATA';
  if (elapsedDays >= 14 && distinctBookingDays >= 3) {
    const sevenDaysAgo = now.getTime() - 7 * 86_400_000;
    const recentTickets = confirmedBookings
      .filter((b) => b.createdAt.getTime() >= sevenDaysAgo)
      .reduce((s, b) => s + Math.max(0, b.ticketCount), 0);
    recent7DayDailyTickets = Number((recentTickets / 7).toFixed(2));

    const priorTickets = Math.max(0, actuals.actualTicketsSold - recentTickets);
    const priorDays = Math.max(1, elapsedDays - 7);
    const priorDaily = priorTickets / priorDays;
    if (priorDaily > 0) {
      const ratio = recent7DayDailyTickets / priorDaily;
      bookingTrend = ratio >= 1.15 ? 'ACCELERATING' : ratio <= 0.85 ? 'SLOWING' : 'STEADY';
    } else if (recent7DayDailyTickets > 0) {
      bookingTrend = 'ACCELERATING';
    }
  }

  // Historical same-category sell-through fallback (strictly organizer's own past events)
  const histEvents = (params.historicalCategoryEvents ?? []).filter(
    (e) => !params.targetEvent || e.id !== params.targetEvent.id
  );
  let historicalCategorySellThroughPct: number | null = null;
  if (histEvents.length > 0) {
    const histEventIds = new Set(histEvents.map((e) => e.id));
    const histCap = histEvents.reduce(
      (s, e) => s + e.ticketTiers.reduce((ts, t) => ts + Math.max(0, Math.round(Number(t.capacity) || 0)), 0),
      0
    );
    const histSold = (params.historicalCategoryBookings ?? [])
      .filter((b) => histEventIds.has(b.eventMongoId) && b.status === 'CONFIRMED')
      .reduce((s, b) => s + Math.max(0, b.ticketCount), 0);
    if (histCap > 0) {
      historicalCategorySellThroughPct = Number(clamp((histSold / histCap) * 100, 0, 100).toFixed(1));
    }
  }

  const overrides = params.overrides ?? {};
  const hasManualOverride =
    overrides.conservativePct !== null && overrides.conservativePct !== undefined ||
    overrides.expectedPct !== null && overrides.expectedPct !== undefined ||
    overrides.optimisticPct !== null && overrides.optimisticPct !== undefined;

  // Determine projection basis & confidence honestly
  let projectionBasis: ProjectionBasis = 'INSUFFICIENT_DATA';
  let confidence: ConfidenceLevel = 'INSUFFICIENT_DATA';
  let confidenceReason = '';
  let baseAdditionalTickets = 0;

  const isEventEnded = daysRemaining === 0;

  if (isFullyBooked) {
    projectionBasis = 'EVENT_VELOCITY';
    confidence = actuals.confirmedBookingsCount > 0 ? 'HIGH' : 'LOW';
    confidenceReason =
      'Event has reached 100% ticket capacity; zero additional ticket sales are projected beyond confirmed bookings.';
    baseAdditionalTickets = 0;
  } else if (isEventEnded) {
    projectionBasis = 'EVENT_VELOCITY';
    confidence = actuals.confirmedBookingsCount > 0 ? 'HIGH' : 'INSUFFICIENT_DATA';
    confidenceReason =
      'Event start date has passed; projections reflect realized bookings only with zero additional ticket sales forecasted.';
    baseAdditionalTickets = 0;
  } else if (hasManualOverride) {
    projectionBasis = 'ORGANIZER_ASSUMPTION';
    confidence = distinctBookingDays >= 3 ? 'MEDIUM' : 'LOW';
    confidenceReason =
      'Using organizer-supplied booking percentage assumptions. Confidence depends on real market demand matching your inputs.';
  } else if (distinctBookingDays >= 3 && avgDailyTickets !== null) {
    projectionBasis = 'EVENT_VELOCITY';
    const pace = recent7DayDailyTickets !== null ? recent7DayDailyTickets * 0.6 + avgDailyTickets * 0.4 : avgDailyTickets;
    const horizonDays = daysRemaining !== null ? daysRemaining : 30;
    baseAdditionalTickets = Math.round(pace * horizonDays);
    if (distinctBookingDays >= 10 && actuals.actualTicketsSold >= 20) {
      confidence = 'HIGH';
      confidenceReason = `Based on ${distinctBookingDays} distinct booking days and ${actuals.actualTicketsSold} confirmed tickets for this scope.`;
    } else if (distinctBookingDays >= 5) {
      confidence = 'MEDIUM';
      confidenceReason = `Based on ${distinctBookingDays} distinct booking days (${actuals.actualTicketsSold} confirmed tickets). More days will sharpen the forecast.`;
    } else {
      confidence = 'LOW';
      confidenceReason = `Only ${distinctBookingDays} distinct booking days recorded so far; short booking windows carry higher variance.`;
    }
  } else if (historicalCategorySellThroughPct !== null && totalCapacity > 0) {
    projectionBasis = 'CATEGORY_HISTORY';
    confidence = histEvents.length >= 3 ? 'MEDIUM' : 'LOW';
    confidenceReason = `Fewer than 3 booking days on this event. Expected pace uses your own ${histEvents.length} past event(s) in the same category (${historicalCategorySellThroughPct}% sell-through).`;
    const targetTotal = Math.round((totalCapacity * historicalCategorySellThroughPct) / 100);
    baseAdditionalTickets = Math.max(0, targetTotal - actuals.actualTicketsSold);
  } else {
    projectionBasis = 'INSUFFICIENT_DATA';
    confidence = 'INSUFFICIENT_DATA';
    confidenceReason =
      'Not enough verified booking history (need at least 3 distinct booking days or past events in this category). Enter manual Conservative/Expected/Optimistic booking percentages to model scenarios.';
    baseAdditionalTickets = 0;
  }

  // Build 3 capacity-clamped scenarios
  const buildScenario = (paramsS: {
    key: 'conservative' | 'expected' | 'optimistic';
    label: string;
    multiplier: number;
    overridePct?: number | null;
    note: string;
  }): ForecastScenario => {
    let projectedTotalTickets: number;

    if (paramsS.overridePct !== null && paramsS.overridePct !== undefined && totalCapacity > 0) {
      const target = Math.round((totalCapacity * paramsS.overridePct) / 100);
      projectedTotalTickets = clamp(target, actuals.actualTicketsSold, totalCapacity);
    } else if (projectionBasis === 'INSUFFICIENT_DATA' || isEventEnded) {
      projectedTotalTickets = actuals.actualTicketsSold;
    } else {
      const add = Math.max(0, Math.round(baseAdditionalTickets * paramsS.multiplier));
      projectedTotalTickets = clamp(
        actuals.actualTicketsSold + add,
        actuals.actualTicketsSold,
        totalCapacity > 0 ? totalCapacity : actuals.actualTicketsSold + add
      );
    }

    const projectedAdditionalTickets = Math.max(0, projectedTotalTickets - actuals.actualTicketsSold);
    const projectedGrossRevenueInr =
      actuals.actualGrossSalesInr + projectedAdditionalTickets * avgPriceForAdditionalInr;
    const bookingPct =
      totalCapacity > 0 ? Number(((projectedTotalTickets / totalCapacity) * 100).toFixed(1)) : 0;

    const deductions = computeDeductions({
      grossInr: projectedGrossRevenueInr,
      feeRates,
      refundClawbacksInr: actuals.refundClawbacksInr,
      totalCostInr,
    });

    return {
      key: paramsS.key,
      label: paramsS.label,
      bookingPct,
      projectedTotalTickets,
      projectedAdditionalTickets,
      projectedGrossRevenueInr,
      ...deductions,
      basisNote: paramsS.note,
    };
  };

  const scenarios: ForecastScenario[] = [
    buildScenario({
      key: 'conservative',
      label: 'Conservative',
      multiplier: 0.65,
      overridePct: overrides.conservativePct,
      note:
        overrides.conservativePct != null
          ? `Organizer override (${overrides.conservativePct}% target sell-through)`
          : projectionBasis === 'EVENT_VELOCITY'
            ? '0.65× verified booking pace (slower demand cushion)'
            : projectionBasis === 'CATEGORY_HISTORY'
              ? '0.65× historical category remaining sell-through'
              : 'Realized tickets only (insufficient history for projection)',
    }),
    buildScenario({
      key: 'expected',
      label: 'Expected',
      multiplier: 1.0,
      overridePct: overrides.expectedPct,
      note:
        overrides.expectedPct != null
          ? `Organizer override (${overrides.expectedPct}% target sell-through)`
          : projectionBasis === 'EVENT_VELOCITY'
            ? '1.0× verified booking pace'
            : projectionBasis === 'CATEGORY_HISTORY'
              ? `Matches your past category average (${historicalCategorySellThroughPct}%)`
              : 'Realized tickets only (insufficient history for projection)',
    }),
    buildScenario({
      key: 'optimistic',
      label: 'Optimistic',
      multiplier: 1.3,
      overridePct: overrides.optimisticPct,
      note:
        overrides.optimisticPct != null
          ? `Organizer override (${overrides.optimisticPct}% target sell-through)`
          : projectionBasis === 'EVENT_VELOCITY'
            ? '1.30× verified booking pace (stronger late surge, capped at capacity)'
            : projectionBasis === 'CATEGORY_HISTORY'
              ? '1.30× historical category remaining sell-through (capped at capacity)'
              : 'Realized tickets only (insufficient history for projection)',
    }),
  ];

  // Break-even tickets using canonical net retained fraction
  const netRetentionPct =
    1 -
    (feeRates.commissionPercent / 100) * (1 + feeRates.gstOnCommissionPercent / 100) -
    feeRates.tdsPercent / 100;
  const netPerTicket = avgPriceForAdditionalInr * Math.max(0.01, netRetentionPct);
  const breakEvenTickets =
    totalCostInr !== null && totalCostInr > 0 && netPerTicket > 0
      ? Math.ceil(totalCostInr / netPerTicket)
      : totalCostInr === 0
        ? 0
        : null;

  // Assumptions & honest limitations
  const assumptions: string[] = [
    `Platform commission ${feeRates.commissionPercent}%, GST on commission ${feeRates.gstOnCommissionPercent}%, TDS ${feeRates.tdsPercent}% applied (matching PlatformConfig / payout rules).`,
    `Additional projected tickets priced at ₹${avgPriceForAdditionalInr.toLocaleString('en-IN')} (${actuals.weightedAvgRealizedTicketPriceInr > 0 ? 'weighted realized average ticket price' : 'current tier-weighted average price'}).`,
    'PENDING and FAILED payments are excluded from confirmed revenue; PROCESSED refunds are deducted.',
  ];
  if (daysRemaining !== null && daysRemaining > 0 && projectionBasis === 'EVENT_VELOCITY') {
    assumptions.push(`Linear pacing projected across ${daysRemaining} remaining day(s) until event start.`);
  }
  if (params.demoMeta.excludeDemoApplied && params.demoMeta.demoRecordsExcludedCount > 0) {
    assumptions.push(`Excluded ${params.demoMeta.demoRecordsExcludedCount} demo booking record(s) from calculations.`);
  }

  const limitations: string[] = [
    'External signals (competitor pricing, ad spend, weather, regional holidays, virality) are not in the database.',
    'Because Event.ticketTiers is stored as JSON without price-change history, future ticket-tier discounts or price hikes cannot be modeled automatically.',
    'Future refunds and chargebacks are not predicted; only PROCESSED refunds to date are deducted.',
  ];
  if (params.demoMeta.hasDemoRecords && !params.demoMeta.excludeDemoApplied) {
    limitations.push('Demo records are included in this forecast because demo exclusion is turned off.');
  }
  if (confidence === 'INSUFFICIENT_DATA' || confidence === 'LOW') {
    limitations.push('Small sample size: treat scenario bands as rough planning ranges rather than statistically robust predictions.');
  }
  if (daysRemaining !== null && daysRemaining > 0 && daysRemaining <= 3 && !isFullyBooked) {
    limitations.push(`Event is approaching (${daysRemaining} day(s) remaining): late walk-in/urgency swings increase short-term variance.`);
  }

  // Sales progress milestones derived strictly from Expected scenario
  const expectedScenario = scenarios[1];
  const horizon = daysRemaining !== null && daysRemaining > 0 ? daysRemaining : 30;
  const midDays = Math.max(1, Math.round(horizon / 2));
  const midTickets = Math.min(
    totalCapacity > 0 ? totalCapacity : expectedScenario.projectedTotalTickets,
    Math.round(actuals.actualTicketsSold + expectedScenario.projectedAdditionalTickets * 0.5)
  );
  const midAdditional = Math.max(0, midTickets - actuals.actualTicketsSold);
  const salesProgress: SalesProgressPoint[] = [
    {
      stage: 'CURRENT',
      label: 'Current (Verified)',
      daysFromNow: 0,
      projectedTotalTickets: actuals.actualTicketsSold,
      projectedGrossRevenueInr: actuals.actualGrossSalesInr,
      sellThroughPct: actuals.sellThroughPct,
    },
    ...(horizon > 1 && !isEventEnded && !isFullyBooked
      ? [
          {
            stage: 'MIDPOINT' as const,
            label: `In ~${midDays} day(s)`,
            daysFromNow: midDays,
            projectedTotalTickets: midTickets,
            projectedGrossRevenueInr: actuals.actualGrossSalesInr + midAdditional * avgPriceForAdditionalInr,
            sellThroughPct:
              totalCapacity > 0 ? Number(((midTickets / totalCapacity) * 100).toFixed(1)) : 0,
          },
        ]
      : []),
    {
      stage: 'EVENT_COMPLETION',
      label: isEventEnded ? 'Completed' : 'Event Start (Expected)',
      daysFromNow: isEventEnded ? 0 : horizon,
      projectedTotalTickets: expectedScenario.projectedTotalTickets,
      projectedGrossRevenueInr: expectedScenario.projectedGrossRevenueInr,
      sellThroughPct: expectedScenario.bookingPct,
    },
  ];

  // Walk-forward backtest against organizer's completed past events (strictly no future data leakage)
  const backtest = evaluateHistoricalBacktest(
    params.historicalCategoryEvents ?? [],
    params.historicalCategoryBookings ?? [],
    now
  );

  const methodologyApproach: RevenueForecastResult['methodology']['approach'] = hasManualOverride
    ? 'MANUAL_SCENARIO_OVERRIDE'
    : projectionBasis === 'EVENT_VELOCITY' && !isEventEnded && !isFullyBooked
      ? 'BLENDED_LINEAR_VELOCITY'
      : projectionBasis === 'CATEGORY_HISTORY'
        ? 'CATEGORY_SELL_THROUGH_BASELINE'
        : 'REALIZED_ONLY_BASELINE';

  const methodologyDescription =
    methodologyApproach === 'BLENDED_LINEAR_VELOCITY'
      ? 'Blends recent 7-day booking velocity (60%) with overall elapsed daily pace (40%) when ≥14 days elapsed, projected linearly over remaining days and clamped to ticket capacity.'
      : methodologyApproach === 'CATEGORY_SELL_THROUGH_BASELINE'
        ? 'Uses the organizer’s own historical sell-through average in the same event category as a transparent baseline while this event has fewer than 3 booking days.'
        : methodologyApproach === 'MANUAL_SCENARIO_OVERRIDE'
          ? 'Computes capacity-clamped Conservative/Expected/Optimistic revenue outcomes directly from organizer-supplied booking percentages.'
          : 'Reports verified realized bookings only because insufficient historical velocity exists (or the event is ended / sold out).';

  return {
    scope: params.scope,
    eventId: params.targetEvent?.id ?? null,
    eventTitle: params.targetEvent?.title ?? 'All Organizer Events (Portfolio)',
    eventCategory: params.targetEvent?.category ?? null,
    eventCity: params.targetEvent?.city ?? null,
    eventStatus: params.targetEvent?.status ?? null,
    generatedAt: now.toISOString(),
    isFullyBooked,
    remainingPotential: {
      remainingTickets: actuals.remainingCapacity,
      avgRemainingTierPriceInr: avgPriceForAdditionalInr,
      maxAdditionalRevenueInr,
      maxPossibleGrossRevenueInr,
    },
    bookingTrend,
    salesProgress,
    backtest,
    methodology: {
      approach: methodologyApproach,
      description: methodologyDescription,
      mlModelUsed: false,
      mlJustification:
        'Statistical velocity & category-baseline forecasting is used instead of a trained ML model to avoid overfitting on small organizer-level datasets.',
    },
    demoMode: params.demoMeta,
    feeRates,
    totalCostInr,
    breakEvenTickets,
    actuals,
    pacing: {
      distinctBookingDays,
      elapsedDays,
      daysRemaining,
      avgDailyTickets,
      recent7DayDailyTickets,
      historicalCategorySellThroughPct,
      historicalCategoryEventsCount: histEvents.length,
    },
    projectionBasis,
    confidence,
    confidenceReason,
    scenarios,
    assumptions,
    limitations,
    disclaimer:
      'Forecast estimates only — calculated deterministically from your verified database records and stated assumptions. Not guaranteed ticket sales, income, or profit.',
  };
}

// ===================== PHASE 2: EVENT & CATEGORY REVENUE DATA BREAKDOWN =====================

export interface TicketCategoryRevenueRow {
  tierName: string;
  configuredPriceInr: number;
  capacity: number;
  confirmedTicketsSold: number;
  remainingTickets: number;
  sellThroughPct: number;
  realizedTicketRevenueInr: number;
  avgRealizedPriceInr: number;
}

export interface EventRevenueRow {
  eventId: string;
  title: string;
  category: string;
  city: string;
  status: string;
  isDemo: boolean;
  hasBookings: boolean;
  totalCapacity: number;
  confirmedBookingsCount: number;
  cancelledBookingsCount: number;
  refundedBookingsCount: number;
  pendingBookingsCount: number;
  incompletePaymentsCount: number;
  confirmedTicketsSold: number;
  remainingCapacity: number;
  sellThroughPct: number;
  grossBookingValueInr: number;
  actualCollectedRevenueInr: number;
  pendingPaymentValueInr: number;
  failedPaymentValueInr: number;
  refundAdjustmentInr: number;
  commissionInr: number;
  gstOnCommissionInr: number;
  tdsInr: number;
  realizedNetRevenueInr: number;
  viewCount: number | null;
  bookingConversionPct: number | null;
  categories: TicketCategoryRevenueRow[];
}

export interface RevenueDataBreakdownResult {
  generatedAt: string;
  feeRates: FeeRates;
  demoMode: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  totals: {
    eventsCount: number;
    eventsWithBookingsCount: number;
    eventsWithoutBookingsCount: number;
    totalCapacity: number;
    confirmedBookingsCount: number;
    cancelledBookingsCount: number;
    refundedBookingsCount: number;
    pendingBookingsCount: number;
    incompletePaymentsCount: number;
    confirmedTicketsSold: number;
    grossBookingValueInr: number;
    actualCollectedRevenueInr: number;
    pendingPaymentValueInr: number;
    failedPaymentValueInr: number;
    refundAdjustmentInr: number;
    commissionInr: number;
    gstOnCommissionInr: number;
    tdsInr: number;
    realizedNetRevenueInr: number;
    totalViewCount: number | null;
    bookingConversionPct: number | null;
  };
  categorySummary: TicketCategoryRevenueRow[];
  events: EventRevenueRow[];
}

export function computeRevenueDataBreakdown(params: {
  events: PredictorEventInput[];
  bookings: PredictorBookingInput[];
  viewCountsByEventId?: Record<string, number>;
  feeRates?: Partial<FeeRates>;
  demoMeta: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  now?: Date;
}): RevenueDataBreakdownResult {
  const now = params.now ?? new Date();
  const feeRates: FeeRates = {
    commissionPercent:
      typeof params.feeRates?.commissionPercent === 'number' && params.feeRates.commissionPercent >= 0
        ? params.feeRates.commissionPercent
        : DEFAULT_FEE_RATES.commissionPercent,
    gstOnCommissionPercent:
      typeof params.feeRates?.gstOnCommissionPercent === 'number' &&
      params.feeRates.gstOnCommissionPercent >= 0
        ? params.feeRates.gstOnCommissionPercent
        : DEFAULT_FEE_RATES.gstOnCommissionPercent,
    tdsPercent:
      typeof params.feeRates?.tdsPercent === 'number' && params.feeRates.tdsPercent >= 0
        ? params.feeRates.tdsPercent
        : DEFAULT_FEE_RATES.tdsPercent,
  };

  // Deduplicate bookings defensively by id so double-counting can never happen
  const uniqueBookingsMap = new Map<string, PredictorBookingInput>();
  for (const b of params.bookings) {
    if (!uniqueBookingsMap.has(b.id)) uniqueBookingsMap.set(b.id, b);
  }
  const bookingsByEvent = new Map<string, PredictorBookingInput[]>();
  for (const b of uniqueBookingsMap.values()) {
    const arr = bookingsByEvent.get(b.eventMongoId) || [];
    arr.push(b);
    bookingsByEvent.set(b.eventMongoId, arr);
  }

  const globalCategoryMap = new Map<
    string,
    { tierName: string; capacity: number; priceWeightedSum: number; sold: number; revenueInr: number }
  >();

  let hasAnyViewData = false;
  const viewMap = params.viewCountsByEventId ?? {};

  const eventRows: EventRevenueRow[] = params.events.map((ev) => {
    const evBookings = bookingsByEvent.get(ev.id) || [];
    const tierMap = new Map<
      string,
      { tierName: string; configuredPriceInr: number; capacity: number; sold: number; revenueInr: number }
    >();

    let totalCapacity = 0;
    for (const t of ev.ticketTiers) {
      const tierName = (t.name || 'General').trim();
      const key = tierName.toLowerCase();
      const cap = Math.max(0, Math.round(Number(t.capacity) || 0));
      const price = Math.max(0, Math.round(Number(t.priceInr) || 0));
      totalCapacity += cap;
      const cur = tierMap.get(key) || {
        tierName,
        configuredPriceInr: price,
        capacity: 0,
        sold: 0,
        revenueInr: 0,
      };
      cur.capacity += cap;
      cur.configuredPriceInr = price;
      tierMap.set(key, cur);
    }

    let confirmedBookingsCount = 0;
    let cancelledBookingsCount = 0;
    let refundedBookingsCount = 0;
    let pendingBookingsCount = 0;
    let incompletePaymentsCount = 0;
    let confirmedTicketsSold = 0;
    let grossBookingValueInr = 0;
    let actualCollectedRevenueInr = 0;
    let pendingPaymentValueInr = 0;
    let failedPaymentValueInr = 0;
    let refundAdjustmentInr = 0;
    let commissionInr = 0;

    for (const b of evBookings) {
      if (b.status === 'CONFIRMED') confirmedBookingsCount += 1;
      else if (b.status === 'CANCELLED') cancelledBookingsCount += 1;
      else if (b.status === 'REFUNDED') refundedBookingsCount += 1;
      else if (b.status === 'PENDING') pendingBookingsCount += 1;

      if (b.hasIncompletePayment || (b.status === 'CONFIRMED' && b.capturedPaymentInr <= 0 && b.subtotalInr > 0)) {
        incompletePaymentsCount += 1;
      }

      pendingPaymentValueInr += Math.max(0, Math.round(Number(b.pendingPaymentInr) || 0));
      failedPaymentValueInr += Math.max(0, Math.round(Number(b.failedPaymentInr) || 0));
      actualCollectedRevenueInr += Math.max(0, Math.round(Number(b.capturedPaymentInr) || 0));
      refundAdjustmentInr += Math.max(0, Math.round(Number(b.refundClawbackInr) || 0));

      if (b.status === 'CONFIRMED' || b.status === 'REFUNDED') {
        const sub = Math.max(0, Math.round(Number(b.subtotalInr) || 0));
        grossBookingValueInr += sub;
        const appliedComm =
          b.commissionInr > 0
            ? Math.round(b.commissionInr)
            : Math.round((sub * (b.commissionRateApplied || feeRates.commissionPercent)) / 100);
        commissionInr += appliedComm;
      }

      if (b.status === 'CONFIRMED') {
        if (Array.isArray(b.tickets) && b.tickets.length > 0) {
          for (const tk of b.tickets) {
            if (tk.status === 'CANCELLED') continue;
            confirmedTicketsSold += 1;
            const tierName = (tk.tierName || 'General').trim();
            const key = tierName.toLowerCase();
            const cur = tierMap.get(key) || {
              tierName,
              configuredPriceInr: Math.max(0, Math.round(Number(tk.priceInr) || 0)),
              capacity: 0,
              sold: 0,
              revenueInr: 0,
            };
            cur.sold += 1;
            cur.revenueInr += Math.max(0, Math.round(Number(tk.priceInr) || 0));
            tierMap.set(key, cur);
          }
        } else {
          confirmedTicketsSold += Math.max(0, Math.round(Number(b.ticketCount) || 0));
        }
      }
    }

    const gstOnCommissionInr = Math.round(
      (commissionInr * feeRates.gstOnCommissionPercent) / 100
    );
    const tdsInr = Math.round((grossBookingValueInr * feeRates.tdsPercent) / 100);
    const realizedNetRevenueInr = Math.max(
      0,
      grossBookingValueInr - commissionInr - gstOnCommissionInr - tdsInr - refundAdjustmentInr
    );

    const categories: TicketCategoryRevenueRow[] = Array.from(tierMap.values()).map((c) => {
      const remaining = Math.max(0, c.capacity - c.sold);
      const sellThroughPct = c.capacity > 0 ? Number(((c.sold / c.capacity) * 100).toFixed(1)) : 0;
      const avgRealizedPriceInr = c.sold > 0 ? Math.round(c.revenueInr / c.sold) : c.configuredPriceInr;

      const gk = c.tierName.toLowerCase();
      const gCur = globalCategoryMap.get(gk) || {
        tierName: c.tierName,
        capacity: 0,
        priceWeightedSum: 0,
        sold: 0,
        revenueInr: 0,
      };
      gCur.capacity += c.capacity;
      gCur.priceWeightedSum += c.capacity * c.configuredPriceInr;
      gCur.sold += c.sold;
      gCur.revenueInr += c.revenueInr;
      globalCategoryMap.set(gk, gCur);

      return {
        tierName: c.tierName,
        configuredPriceInr: c.configuredPriceInr,
        capacity: c.capacity,
        confirmedTicketsSold: c.sold,
        remainingTickets: remaining,
        sellThroughPct,
        realizedTicketRevenueInr: c.revenueInr,
        avgRealizedPriceInr,
      };
    });

    const rawViews = viewMap[ev.id];
    const viewCount = typeof rawViews === 'number' && rawViews >= 0 ? rawViews : null;
    if (viewCount !== null && viewCount > 0) hasAnyViewData = true;
    const bookingConversionPct =
      viewCount !== null && viewCount > 0
        ? Number(clamp((confirmedBookingsCount / viewCount) * 100, 0, 100).toFixed(2))
        : null;

    const remainingCapacity = Math.max(0, totalCapacity - confirmedTicketsSold);
    const sellThroughPct =
      totalCapacity > 0 ? Number(((confirmedTicketsSold / totalCapacity) * 100).toFixed(1)) : 0;

    return {
      eventId: ev.id,
      title: ev.title,
      category: ev.category,
      city: ev.city,
      status: ev.status,
      isDemo: ev.isDemo,
      hasBookings: evBookings.length > 0,
      totalCapacity,
      confirmedBookingsCount,
      cancelledBookingsCount,
      refundedBookingsCount,
      pendingBookingsCount,
      incompletePaymentsCount,
      confirmedTicketsSold,
      remainingCapacity,
      sellThroughPct,
      grossBookingValueInr,
      actualCollectedRevenueInr,
      pendingPaymentValueInr,
      failedPaymentValueInr,
      refundAdjustmentInr,
      commissionInr,
      gstOnCommissionInr,
      tdsInr,
      realizedNetRevenueInr,
      viewCount,
      bookingConversionPct,
      categories,
    };
  });

  const totals = eventRows.reduce(
    (acc, r) => {
      acc.eventsCount += 1;
      if (r.hasBookings) acc.eventsWithBookingsCount += 1;
      else acc.eventsWithoutBookingsCount += 1;
      acc.totalCapacity += r.totalCapacity;
      acc.confirmedBookingsCount += r.confirmedBookingsCount;
      acc.cancelledBookingsCount += r.cancelledBookingsCount;
      acc.refundedBookingsCount += r.refundedBookingsCount;
      acc.pendingBookingsCount += r.pendingBookingsCount;
      acc.incompletePaymentsCount += r.incompletePaymentsCount;
      acc.confirmedTicketsSold += r.confirmedTicketsSold;
      acc.grossBookingValueInr += r.grossBookingValueInr;
      acc.actualCollectedRevenueInr += r.actualCollectedRevenueInr;
      acc.pendingPaymentValueInr += r.pendingPaymentValueInr;
      acc.failedPaymentValueInr += r.failedPaymentValueInr;
      acc.refundAdjustmentInr += r.refundAdjustmentInr;
      acc.commissionInr += r.commissionInr;
      acc.gstOnCommissionInr += r.gstOnCommissionInr;
      acc.tdsInr += r.tdsInr;
      acc.realizedNetRevenueInr += r.realizedNetRevenueInr;
      if (r.viewCount !== null) acc.viewSum += r.viewCount;
      return acc;
    },
    {
      eventsCount: 0,
      eventsWithBookingsCount: 0,
      eventsWithoutBookingsCount: 0,
      totalCapacity: 0,
      confirmedBookingsCount: 0,
      cancelledBookingsCount: 0,
      refundedBookingsCount: 0,
      pendingBookingsCount: 0,
      incompletePaymentsCount: 0,
      confirmedTicketsSold: 0,
      grossBookingValueInr: 0,
      actualCollectedRevenueInr: 0,
      pendingPaymentValueInr: 0,
      failedPaymentValueInr: 0,
      refundAdjustmentInr: 0,
      commissionInr: 0,
      gstOnCommissionInr: 0,
      tdsInr: 0,
      realizedNetRevenueInr: 0,
      viewSum: 0,
    }
  );

  const totalViewCount = hasAnyViewData ? totals.viewSum : null;
  const bookingConversionPct =
    totalViewCount !== null && totalViewCount > 0
      ? Number(clamp((totals.confirmedBookingsCount / totalViewCount) * 100, 0, 100).toFixed(2))
      : null;

  const categorySummary: TicketCategoryRevenueRow[] = Array.from(globalCategoryMap.values())
    .map((g) => ({
      tierName: g.tierName,
      configuredPriceInr: g.capacity > 0 ? Math.round(g.priceWeightedSum / g.capacity) : 0,
      capacity: g.capacity,
      confirmedTicketsSold: g.sold,
      remainingTickets: Math.max(0, g.capacity - g.sold),
      sellThroughPct: g.capacity > 0 ? Number(((g.sold / g.capacity) * 100).toFixed(1)) : 0,
      realizedTicketRevenueInr: g.revenueInr,
      avgRealizedPriceInr: g.sold > 0 ? Math.round(g.revenueInr / g.sold) : 0,
    }))
    .sort((a, b) => b.realizedTicketRevenueInr - a.realizedTicketRevenueInr);

  return {
    generatedAt: now.toISOString(),
    feeRates,
    demoMode: params.demoMeta,
    totals: {
      eventsCount: totals.eventsCount,
      eventsWithBookingsCount: totals.eventsWithBookingsCount,
      eventsWithoutBookingsCount: totals.eventsWithoutBookingsCount,
      totalCapacity: totals.totalCapacity,
      confirmedBookingsCount: totals.confirmedBookingsCount,
      cancelledBookingsCount: totals.cancelledBookingsCount,
      refundedBookingsCount: totals.refundedBookingsCount,
      pendingBookingsCount: totals.pendingBookingsCount,
      incompletePaymentsCount: totals.incompletePaymentsCount,
      confirmedTicketsSold: totals.confirmedTicketsSold,
      grossBookingValueInr: totals.grossBookingValueInr,
      actualCollectedRevenueInr: totals.actualCollectedRevenueInr,
      pendingPaymentValueInr: totals.pendingPaymentValueInr,
      failedPaymentValueInr: totals.failedPaymentValueInr,
      refundAdjustmentInr: totals.refundAdjustmentInr,
      commissionInr: totals.commissionInr,
      gstOnCommissionInr: totals.gstOnCommissionInr,
      tdsInr: totals.tdsInr,
      realizedNetRevenueInr: totals.realizedNetRevenueInr,
      totalViewCount,
      bookingConversionPct,
    },
    categorySummary,
    events: eventRows,
  };
}

// Walk-forward historical backtest (strictly anti-leakage):
// For each completed past event, hides ALL bookings after its sales midpoint timestamp,
// projects total tickets linearly from the first half, and compares vs actual final confirmed tickets.
export function evaluateHistoricalBacktest(
  pastEvents: PredictorEventInput[],
  bookings: PredictorBookingInput[],
  now: Date = new Date()
): BacktestMetrics | null {
  const errors: number[] = [];
  const pctErrors: number[] = [];

  for (const ev of pastEvents) {
    if (!ev.startAt || ev.startAt.getTime() >= now.getTime()) continue;
    const totalMs = ev.startAt.getTime() - ev.createdAt.getTime();
    if (totalMs < 4 * 86_400_000) continue; // need at least 4-day sales window

    const midpointMs = ev.createdAt.getTime() + totalMs / 2;
    const evConfirmed = bookings.filter(
      (b) => b.eventMongoId === ev.id && b.status === 'CONFIRMED'
    );
    const actualFinal = evConfirmed.reduce((s, b) => s + Math.max(0, b.ticketCount), 0);
    if (actualFinal === 0) continue;

    // Strictly exclude bookings after midpointMs (zero future data leakage)
    const firstHalfTickets = evConfirmed
      .filter((b) => b.createdAt.getTime() <= midpointMs)
      .reduce((s, b) => s + Math.max(0, b.ticketCount), 0);

    const cap = ev.ticketTiers.reduce(
      (s, t) => s + Math.max(0, Math.round(Number(t.capacity) || 0)),
      0
    );
    const rawPredicted = firstHalfTickets * 2;
    const predictedFinal = cap > 0 ? Math.min(cap, rawPredicted) : rawPredicted;

    const absErr = Math.abs(predictedFinal - actualFinal);
    errors.push(absErr);
    pctErrors.push((absErr / actualFinal) * 100);
  }

  if (errors.length === 0) return null;

  const meanAbsoluteErrorTickets = Number(
    (errors.reduce((s, e) => s + e, 0) / errors.length).toFixed(1)
  );
  const meanAbsolutePctError = Number(
    (pctErrors.reduce((s, e) => s + e, 0) / pctErrors.length).toFixed(1)
  );

  return {
    sampleCount: errors.length,
    meanAbsoluteErrorTickets,
    meanAbsolutePctError,
    note: `Walk-forward midpoint validation across ${errors.length} completed past event(s) in your history (no future booking leakage).`,
  };
}

// AI 5 – Phase 4: Revenue Scenarios & Analytics Builder
// Pure deterministic TypeScript transforming Phase 2 data & Phase 3 forecasts into
// comparisons, KPI metrics, structured explanations, and chart-ready payloads.
// Zero DB/LLM calls — zero fabricated or hardcoded chart values.

import type {
  BookingTrendDirection,
  ConfidenceLevel,
  RevenueDataBreakdownResult,
  RevenueForecastResult,
  TicketCategoryRevenueRow,
} from './revenuePredictorCalculator.js';

export interface ScenarioExplanation {
  key: 'conservative' | 'expected' | 'optimistic';
  label: string;
  isActual: false;
  summary: string;
  influencingFactors: string[];
  assumptions: string[];
  missingOrInsufficientData: string[];
  confidence: ConfidenceLevel;
  confidenceReason: string;
  disclaimer: string;
}

export interface RevenueAnalyticsResult {
  generatedAt: string;
  scope: 'EVENT' | 'PORTFOLIO';
  eventId: string | null;
  eventTitle: string;
  demoMode: RevenueForecastResult['demoMode'];
  metrics: {
    totalTicketsSold: number;
    totalTicketsRemaining: number;
    totalCapacity: number;
    actualRevenueCollectedInr: number;
    grossBookingValueInr: number;
    realizedNetRevenueInr: number;
    expectedFinalGrossRevenueInr: number;
    expectedFinalNetPayoutInr: number;
    expectedRemainingRevenueInr: number;
    estimatedRevenueGrowthPct: number | null;
    ticketSalesProgressPct: number;
    eventCapacityUtilizationPct: number;
    bookingTrend: BookingTrendDirection;
    isFullyBooked: boolean;
  };
  comparisons: {
    actualVsPredicted: {
      actualGrossInr: number;
      actualCollectedInr: number;
      actualNetInr: number;
      conservativeGrossInr: number;
      expectedGrossInr: number;
      optimisticGrossInr: number;
      conservativeGapVsActualInr: number;
      expectedGapVsActualInr: number;
      optimisticGapVsActualInr: number;
    };
    scenarioDeltas: {
      expectedVsConservativeGrossInr: number;
      expectedVsConservativePct: number | null;
      optimisticVsExpectedGrossInr: number;
      optimisticVsExpectedPct: number | null;
      expectedVsConservativeNetInr: number;
      optimisticVsExpectedNetInr: number;
      ticketSpreadConservativeToOptimistic: number;
    };
    ticketProgress: {
      currentSold: number;
      expectedFinal: number;
      additionalExpected: number;
      remainingCapacity: number;
      currentSellThroughPct: number;
      expectedSellThroughPct: number;
    };
    categoryBreakdown: TicketCategoryRevenueRow[];
  };
  scenarioExplanations: ScenarioExplanation[];
  charts: {
    scenarioComparison: Array<{
      key: 'actual' | 'conservative' | 'expected' | 'optimistic';
      label: string;
      seriesType: 'ACTUAL' | 'PREDICTED';
      tickets: number;
      grossRevenueInr: number;
      netPayoutInr: number;
    }>;
    actualVsPredicted: Array<{
      label: string;
      actualInr: number;
      predictedInr: number;
      gapInr: number;
    }>;
    salesTrend: Array<{
      stage: string;
      label: string;
      daysFromNow: number;
      projectedTotalTickets: number;
      projectedGrossRevenueInr: number;
      sellThroughPct: number;
    }>;
    categoryBreakdown: Array<{
      tierName: string;
      ticketsSold: number;
      remainingTickets: number;
      realizedRevenueInr: number;
      sellThroughPct: number;
    }>;
  };
  methodology: RevenueForecastResult['methodology'];
  backtest: RevenueForecastResult['backtest'];
  limitations: string[];
  disclaimer: string;
}

function safeGrowthPct(base: number, target: number): number | null {
  if (!Number.isFinite(base) || base <= 0) return null;
  return Number((((target - base) / base) * 100).toFixed(1));
}

export function buildRevenueAnalytics(params: {
  forecast: RevenueForecastResult;
  revenueData: RevenueDataBreakdownResult;
}): RevenueAnalyticsResult {
  const { forecast, revenueData } = params;
  const conservative = forecast.scenarios.find((s) => s.key === 'conservative') ?? forecast.scenarios[0];
  const expected = forecast.scenarios.find((s) => s.key === 'expected') ?? forecast.scenarios[1] ?? conservative;
  const optimistic = forecast.scenarios.find((s) => s.key === 'optimistic') ?? forecast.scenarios[2] ?? expected;

  const actualGross = forecast.actuals.actualGrossSalesInr;
  const actualCollected = revenueData.totals.actualCollectedRevenueInr;
  const actualNet = forecast.actuals.realizedNetRevenueInr;
  const expectedRemainingRevenueInr = Math.max(0, expected.projectedGrossRevenueInr - actualGross);

  const missingDataNotes: string[] = [];
  if (forecast.pacing.distinctBookingDays < 3) {
    missingDataNotes.push('Fewer than 3 distinct booking days recorded for velocity modeling.');
  }
  if (forecast.pacing.historicalCategoryEventsCount === 0) {
    missingDataNotes.push('No completed past events in the same category for historical baseline comparison.');
  }
  if (revenueData.totals.totalViewCount === null) {
    missingDataNotes.push('Event page-view tracking data unavailable for booking conversion rate.');
  }
  if (forecast.backtest === null) {
    missingDataNotes.push('No qualifying completed past events for walk-forward accuracy backtesting.');
  }

  const sharedFactors: string[] = [
    `Verified baseline: ${forecast.actuals.actualTicketsSold} confirmed ticket(s) out of ${forecast.actuals.totalCapacity} capacity.`,
    `Active booking pace: ${forecast.pacing.avgDailyTickets !== null ? `${forecast.pacing.avgDailyTickets} tickets/day` : 'unavailable (insufficient history)'}.`,
    `Remaining horizon: ${forecast.pacing.daysRemaining !== null ? `${forecast.pacing.daysRemaining} day(s)` : 'no event start date set'}.`,
    `Remaining tier-weighted avg price: ₹${forecast.remainingPotential.avgRemainingTierPriceInr.toLocaleString('en-IN')}.`,
    `Booking trend: ${forecast.bookingTrend.replace('_', ' ')}.`,
  ];

  const scenarioExplanations: ScenarioExplanation[] = [conservative, expected, optimistic].map((s) => ({
    key: s.key,
    label: s.label,
    isActual: false,
    summary: s.basisNote,
    influencingFactors: sharedFactors,
    assumptions: forecast.assumptions,
    missingOrInsufficientData: missingDataNotes,
    confidence: forecast.confidence,
    confidenceReason: forecast.confidenceReason,
    disclaimer: 'Estimate only — not guaranteed ticket sales, revenue, or payout.',
  }));

  return {
    generatedAt: forecast.generatedAt,
    scope: forecast.scope,
    eventId: forecast.eventId,
    eventTitle: forecast.eventTitle,
    demoMode: forecast.demoMode,
    metrics: {
      totalTicketsSold: forecast.actuals.actualTicketsSold,
      totalTicketsRemaining: forecast.actuals.remainingCapacity,
      totalCapacity: forecast.actuals.totalCapacity,
      actualRevenueCollectedInr: actualCollected,
      grossBookingValueInr: actualGross,
      realizedNetRevenueInr: actualNet,
      expectedFinalGrossRevenueInr: expected.projectedGrossRevenueInr,
      expectedFinalNetPayoutInr: expected.estimatedNetPayoutInr,
      expectedRemainingRevenueInr,
      estimatedRevenueGrowthPct: safeGrowthPct(actualGross, expected.projectedGrossRevenueInr),
      ticketSalesProgressPct: forecast.actuals.sellThroughPct,
      eventCapacityUtilizationPct: forecast.actuals.sellThroughPct,
      bookingTrend: forecast.bookingTrend,
      isFullyBooked: forecast.isFullyBooked,
    },
    comparisons: {
      actualVsPredicted: {
        actualGrossInr: actualGross,
        actualCollectedInr: actualCollected,
        actualNetInr: actualNet,
        conservativeGrossInr: conservative.projectedGrossRevenueInr,
        expectedGrossInr: expected.projectedGrossRevenueInr,
        optimisticGrossInr: optimistic.projectedGrossRevenueInr,
        conservativeGapVsActualInr: conservative.projectedGrossRevenueInr - actualGross,
        expectedGapVsActualInr: expected.projectedGrossRevenueInr - actualGross,
        optimisticGapVsActualInr: optimistic.projectedGrossRevenueInr - actualGross,
      },
      scenarioDeltas: {
        expectedVsConservativeGrossInr: expected.projectedGrossRevenueInr - conservative.projectedGrossRevenueInr,
        expectedVsConservativePct: safeGrowthPct(
          conservative.projectedGrossRevenueInr,
          expected.projectedGrossRevenueInr
        ),
        optimisticVsExpectedGrossInr: optimistic.projectedGrossRevenueInr - expected.projectedGrossRevenueInr,
        optimisticVsExpectedPct: safeGrowthPct(
          expected.projectedGrossRevenueInr,
          optimistic.projectedGrossRevenueInr
        ),
        expectedVsConservativeNetInr: expected.estimatedNetPayoutInr - conservative.estimatedNetPayoutInr,
        optimisticVsExpectedNetInr: optimistic.estimatedNetPayoutInr - expected.estimatedNetPayoutInr,
        ticketSpreadConservativeToOptimistic: Math.max(
          0,
          optimistic.projectedTotalTickets - conservative.projectedTotalTickets
        ),
      },
      ticketProgress: {
        currentSold: forecast.actuals.actualTicketsSold,
        expectedFinal: expected.projectedTotalTickets,
        additionalExpected: expected.projectedAdditionalTickets,
        remainingCapacity: forecast.actuals.remainingCapacity,
        currentSellThroughPct: forecast.actuals.sellThroughPct,
        expectedSellThroughPct: expected.bookingPct,
      },
      categoryBreakdown: revenueData.categorySummary,
    },
    scenarioExplanations,
    charts: {
      scenarioComparison: [
        {
          key: 'actual',
          label: 'Actual (Verified)',
          seriesType: 'ACTUAL',
          tickets: forecast.actuals.actualTicketsSold,
          grossRevenueInr: actualGross,
          netPayoutInr: actualNet,
        },
        {
          key: 'conservative',
          label: conservative.label,
          seriesType: 'PREDICTED',
          tickets: conservative.projectedTotalTickets,
          grossRevenueInr: conservative.projectedGrossRevenueInr,
          netPayoutInr: conservative.estimatedNetPayoutInr,
        },
        {
          key: 'expected',
          label: expected.label,
          seriesType: 'PREDICTED',
          tickets: expected.projectedTotalTickets,
          grossRevenueInr: expected.projectedGrossRevenueInr,
          netPayoutInr: expected.estimatedNetPayoutInr,
        },
        {
          key: 'optimistic',
          label: optimistic.label,
          seriesType: 'PREDICTED',
          tickets: optimistic.projectedTotalTickets,
          grossRevenueInr: optimistic.projectedGrossRevenueInr,
          netPayoutInr: optimistic.estimatedNetPayoutInr,
        },
      ],
      actualVsPredicted: [
        {
          label: 'Conservative',
          actualInr: actualGross,
          predictedInr: conservative.projectedGrossRevenueInr,
          gapInr: conservative.projectedGrossRevenueInr - actualGross,
        },
        {
          label: 'Expected',
          actualInr: actualGross,
          predictedInr: expected.projectedGrossRevenueInr,
          gapInr: expected.projectedGrossRevenueInr - actualGross,
        },
        {
          label: 'Optimistic',
          actualInr: actualGross,
          predictedInr: optimistic.projectedGrossRevenueInr,
          gapInr: optimistic.projectedGrossRevenueInr - actualGross,
        },
      ],
      salesTrend: forecast.salesProgress.map((pt) => ({
        stage: pt.stage,
        label: pt.label,
        daysFromNow: pt.daysFromNow,
        projectedTotalTickets: pt.projectedTotalTickets,
        projectedGrossRevenueInr: pt.projectedGrossRevenueInr,
        sellThroughPct: pt.sellThroughPct,
      })),
      categoryBreakdown: revenueData.categorySummary.map((c) => ({
        tierName: c.tierName,
        ticketsSold: c.confirmedTicketsSold,
        remainingTickets: c.remainingTickets,
        realizedRevenueInr: c.realizedTicketRevenueInr,
        sellThroughPct: c.sellThroughPct,
      })),
    },
    methodology: forecast.methodology,
    backtest: forecast.backtest,
    limitations: forecast.limitations,
    disclaimer: forecast.disclaimer,
  };
}

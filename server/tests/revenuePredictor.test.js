import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';
import { signToken } from '../dist/middleware/auth.js';
import {
  buildRevenueForecast,
  computeActualRevenue,
  computeRevenueDataBreakdown,
  evaluateHistoricalBacktest,
  validateAssumptionOverrides,
} from '../dist/services/ai/revenuePredictorCalculator.js';
import { buildRevenueAnalytics } from '../dist/services/ai/revenueAnalyticsCalculator.js';
import {
  buildRevenuePredictorPrompts,
  validateRevenuePredictorOutput,
} from '../dist/services/ai/revenuePredictorTemplates.js';

const feeRates = { commissionPercent: 8, gstOnCommissionPercent: 18, tdsPercent: 1 };

test('computeActualRevenue excludes PENDING/FAILED from revenue and deducts PROCESSED refunds', () => {
  const actuals = computeActualRevenue({
    totalCapacity: 100,
    feeRates,
    bookings: [
      {
        id: 'b1',
        eventMongoId: 'ev1',
        status: 'CONFIRMED',
        subtotalInr: 1000,
        commissionInr: 80,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 2,
        capturedPaymentInr: 1065,
        pendingPaymentInr: 0,
        failedPaymentInr: 0,
        refundClawbackInr: 0,
        createdAt: new Date('2026-12-01T10:00:00Z'),
      },
      {
        id: 'b2',
        eventMongoId: 'ev1',
        status: 'REFUNDED',
        subtotalInr: 500,
        commissionInr: 40,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 0,
        capturedPaymentInr: 530,
        pendingPaymentInr: 0,
        failedPaymentInr: 0,
        refundClawbackInr: 500,
        createdAt: new Date('2026-12-02T10:00:00Z'),
      },
      {
        id: 'b3',
        eventMongoId: 'ev1',
        status: 'PENDING',
        subtotalInr: 2000,
        commissionInr: 0,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 4,
        capturedPaymentInr: 0,
        pendingPaymentInr: 2130,
        failedPaymentInr: 0,
        refundClawbackInr: 0,
        createdAt: new Date('2026-12-03T10:00:00Z'),
      },
      {
        id: 'b4',
        eventMongoId: 'ev1',
        status: 'CANCELLED',
        subtotalInr: 1500,
        commissionInr: 0,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 0,
        capturedPaymentInr: 0,
        pendingPaymentInr: 0,
        failedPaymentInr: 1500,
        refundClawbackInr: 0,
        createdAt: new Date('2026-12-04T10:00:00Z'),
      },
    ],
  });

  assert.equal(actuals.confirmedBookingsCount, 1);
  assert.equal(actuals.refundedBookingsCount, 1);
  assert.equal(actuals.pendingBookingsCount, 1);
  assert.equal(actuals.cancelledBookingsCount, 1);
  assert.equal(actuals.actualTicketsSold, 2);
  assert.equal(actuals.actualGrossSalesInr, 1500);
  assert.equal(actuals.pendingPipelineInr, 2130);
  assert.equal(actuals.failedPaymentsInr, 1500);
  assert.equal(actuals.commissionInr, 120);
  assert.equal(actuals.gstOnCommissionInr, Math.round(120 * 0.18));
  assert.equal(actuals.tdsInr, 15);
  assert.equal(actuals.refundClawbacksInr, 500);
  assert.equal(actuals.realizedNetRevenueInr, 1500 - 120 - 22 - 15 - 500);
});

test('validateAssumptionOverrides enforces monotonic ordering and 0-100 bounds', () => {
  assert.equal(validateAssumptionOverrides({ conservativePct: 30, expectedPct: 60, optimisticPct: 90 }).valid, true);
  assert.equal(validateAssumptionOverrides({ conservativePct: 70, expectedPct: 60, optimisticPct: 90 }).valid, false);
  assert.equal(validateAssumptionOverrides({ conservativePct: -5 }).valid, false);
  assert.equal(validateAssumptionOverrides({ optimisticPct: 120 }).valid, false);
});

test('buildRevenueForecast returns INSUFFICIENT_DATA cleanly with zero bookings', () => {
  const forecast = buildRevenueForecast({
    scope: 'EVENT',
    targetEvent: {
      id: 'ev1',
      title: 'Empty Launch Event',
      category: 'Concerts',
      city: 'Chennai',
      status: 'LIVE',
      isDemo: false,
      startAt: new Date('2027-01-15T14:00:00Z'),
      createdAt: new Date('2026-12-20T10:00:00Z'),
      ticketTiers: [{ name: 'GA', priceInr: 500, capacity: 100 }],
    },
    allEvents: [],
    bookings: [],
    feeRates,
    totalCostInr: 20000,
    demoMeta: {
      excludeDemoApplied: true,
      hasRealRecords: false,
      hasDemoRecords: false,
      demoRecordsExcludedCount: 0,
    },
    now: new Date('2026-12-29T00:00:00Z'),
  });

  assert.equal(forecast.confidence, 'INSUFFICIENT_DATA');
  assert.equal(forecast.projectionBasis, 'INSUFFICIENT_DATA');
  assert.equal(forecast.scenarios.length, 3);
  assert.equal(forecast.scenarios[0].projectedTotalTickets, 0);
  assert.ok(forecast.breakEvenTickets && forecast.breakEvenTickets > 0);
});

test('buildRevenueForecast projects velocity-based 3 scenarios clamped to capacity', () => {
  const bookings = [];
  for (let d = 1; d <= 10; d++) {
    bookings.push({
      id: `b${d}`,
      eventMongoId: 'ev1',
      status: 'CONFIRMED',
      subtotalInr: 2000,
      commissionInr: 160,
      commissionRateApplied: 8,
      isDemo: false,
      ticketCount: 4,
      capturedPaymentInr: 2130,
      pendingPaymentInr: 0,
      failedPaymentInr: 0,
      refundClawbackInr: 0,
      createdAt: new Date(`2026-12-${String(d + 10).padStart(2, '0')}T10:00:00Z`),
    });
  }

  const forecast = buildRevenueForecast({
    scope: 'EVENT',
    targetEvent: {
      id: 'ev1',
      title: 'Chennai Live Night',
      category: 'Concerts',
      city: 'Chennai',
      status: 'LIVE',
      isDemo: false,
      startAt: new Date('2027-01-10T14:00:00Z'),
      createdAt: new Date('2026-12-10T10:00:00Z'),
      ticketTiers: [{ name: 'GA', priceInr: 500, capacity: 100 }],
    },
    allEvents: [],
    bookings,
    feeRates,
    totalCostInr: 25000,
    demoMeta: {
      excludeDemoApplied: true,
      hasRealRecords: true,
      hasDemoRecords: false,
      demoRecordsExcludedCount: 0,
    },
    now: new Date('2026-12-29T00:00:00Z'),
  });

  assert.equal(forecast.projectionBasis, 'EVENT_VELOCITY');
  assert.equal(forecast.confidence, 'HIGH');
  assert.equal(forecast.scenarios.length, 3);
  const [cons, exp, opt] = forecast.scenarios;
  assert.ok(cons.projectedTotalTickets <= exp.projectedTotalTickets);
  assert.ok(exp.projectedTotalTickets <= opt.projectedTotalTickets);
  assert.ok(opt.projectedTotalTickets <= 100);
});

test('validateRevenuePredictorOutput accepts valid grounded JSON and rejects malformed output', () => {
  const dummyForecast = buildRevenueForecast({
    scope: 'PORTFOLIO',
    targetEvent: null,
    allEvents: [],
    bookings: [],
    feeRates,
    demoMeta: {
      excludeDemoApplied: true,
      hasRealRecords: false,
      hasDemoRecords: false,
      demoRecordsExcludedCount: 0,
    },
  });
  const prompts = buildRevenuePredictorPrompts(dummyForecast);
  assert.match(prompts.systemPrompt, /NEVER invent/i);

  const validRaw = JSON.stringify({
    executiveSummary: 'No confirmed bookings recorded yet; projections reflect realized actuals only.',
    scenarioCommentary: {
      conservative: 'Zero tickets sold.',
      expected: 'Zero tickets sold.',
      optimistic: 'Zero tickets sold.',
    },
    keyAssumptions: ['Platform fee assumptions applied.'],
    confidenceNotes: ['Insufficient historical booking data.'],
    risks: ['No early demand signal yet.'],
    recommendedActions: [
      { title: 'Launch early-bird promotion', reason: 'Zero sales recorded so far.', impactArea: 'MARKETING' },
    ],
  });

  const ok = validateRevenuePredictorOutput(validRaw);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.data.recommendedActions[0].impactArea, 'MARKETING');
  }

  const bad = validateRevenuePredictorOutput('not-json');
  assert.equal(bad.valid, false);
});

test('computeRevenueDataBreakdown handles all 7 revenue scenarios & prevents double counting', () => {
  const events = [
    {
      id: 'ev-multi',
      title: 'Chennai Music Fest',
      category: 'Concerts',
      city: 'Chennai',
      status: 'LIVE',
      isDemo: false,
      startAt: new Date('2027-01-20T14:00:00Z'),
      createdAt: new Date('2026-12-01T10:00:00Z'),
      ticketTiers: [
        { name: 'General', priceInr: 500, capacity: 100 },
        { name: 'VIP', priceInr: 1500, capacity: 20 },
      ],
    },
    {
      id: 'ev-empty',
      title: 'Upcoming Workshop',
      category: 'Workshops',
      city: 'Chennai',
      status: 'LIVE',
      isDemo: false,
      startAt: new Date('2027-02-10T10:00:00Z'),
      createdAt: new Date('2026-12-20T10:00:00Z'),
      ticketTiers: [{ name: 'Standard', priceInr: 800, capacity: 50 }],
    },
  ];

  const bookings = [
    // Confirmed with multiple ticket categories
    {
      id: 'b-conf',
      eventMongoId: 'ev-multi',
      status: 'CONFIRMED',
      subtotalInr: 2500,
      commissionInr: 200,
      commissionRateApplied: 8,
      isDemo: false,
      ticketCount: 3,
      tickets: [
        { id: 't1', tierName: 'General', priceInr: 500, status: 'VALID' },
        { id: 't2', tierName: 'General', priceInr: 500, status: 'USED' },
        { id: 't3', tierName: 'VIP', priceInr: 1500, status: 'VALID' },
      ],
      capturedPaymentInr: 2663,
      pendingPaymentInr: 0,
      failedPaymentInr: 0,
      hasIncompletePayment: false,
      refundClawbackInr: 0,
      createdAt: new Date('2026-12-10T10:00:00Z'),
    },
    // Duplicate of same booking id — MUST NOT be double-counted
    {
      id: 'b-conf',
      eventMongoId: 'ev-multi',
      status: 'CONFIRMED',
      subtotalInr: 2500,
      commissionInr: 200,
      commissionRateApplied: 8,
      isDemo: false,
      ticketCount: 3,
      capturedPaymentInr: 2663,
      pendingPaymentInr: 0,
      failedPaymentInr: 0,
      refundClawbackInr: 0,
      createdAt: new Date('2026-12-10T10:00:00Z'),
    },
    // Cancelled booking
    {
      id: 'b-cancel',
      eventMongoId: 'ev-multi',
      status: 'CANCELLED',
      subtotalInr: 500,
      commissionInr: 0,
      commissionRateApplied: 8,
      isDemo: false,
      ticketCount: 0,
      capturedPaymentInr: 0,
      pendingPaymentInr: 0,
      failedPaymentInr: 500,
      hasIncompletePayment: true,
      refundClawbackInr: 0,
      createdAt: new Date('2026-12-11T10:00:00Z'),
    },
    // Refunded booking with clawback
    {
      id: 'b-refund',
      eventMongoId: 'ev-multi',
      status: 'REFUNDED',
      subtotalInr: 1000,
      commissionInr: 80,
      commissionRateApplied: 8,
      isDemo: false,
      ticketCount: 0,
      capturedPaymentInr: 1065,
      pendingPaymentInr: 0,
      failedPaymentInr: 0,
      hasIncompletePayment: false,
      refundClawbackInr: 1000,
      createdAt: new Date('2026-12-12T10:00:00Z'),
    },
    // Confirmed booking with incomplete payment record (captured = 0)
    {
      id: 'b-incomplete',
      eventMongoId: 'ev-multi',
      status: 'CONFIRMED',
      subtotalInr: 500,
      commissionInr: 40,
      commissionRateApplied: 8,
      isDemo: false,
      ticketCount: 1,
      tickets: [{ id: 't4', tierName: 'General', priceInr: 500, status: 'VALID' }],
      capturedPaymentInr: 0,
      pendingPaymentInr: 533,
      failedPaymentInr: 0,
      hasIncompletePayment: true,
      refundClawbackInr: 0,
      createdAt: new Date('2026-12-13T10:00:00Z'),
    },
  ];

  const res = computeRevenueDataBreakdown({
    events,
    bookings,
    viewCountsByEventId: { 'ev-multi': 100 },
    feeRates,
    demoMeta: {
      excludeDemoApplied: true,
      hasRealRecords: true,
      hasDemoRecords: false,
      demoRecordsExcludedCount: 0,
    },
  });

  // Portfolio totals
  assert.equal(res.totals.eventsCount, 2);
  assert.equal(res.totals.eventsWithBookingsCount, 1);
  assert.equal(res.totals.eventsWithoutBookingsCount, 1);
  assert.equal(res.totals.confirmedBookingsCount, 2);
  assert.equal(res.totals.cancelledBookingsCount, 1);
  assert.equal(res.totals.refundedBookingsCount, 1);
  assert.equal(res.totals.incompletePaymentsCount, 2);
  assert.equal(res.totals.confirmedTicketsSold, 4);
  assert.equal(res.totals.grossBookingValueInr, 4000); // 2500 + 1000 + 500 (deduped)
  assert.equal(res.totals.actualCollectedRevenueInr, 3728); // 2663 + 1065
  assert.equal(res.totals.pendingPaymentValueInr, 533);
  assert.equal(res.totals.failedPaymentValueInr, 500);
  assert.equal(res.totals.refundAdjustmentInr, 1000);
  assert.equal(res.totals.bookingConversionPct, 2);

  // Event without bookings
  const emptyEv = res.events.find((e) => e.eventId === 'ev-empty');
  assert.ok(emptyEv);
  assert.equal(emptyEv.hasBookings, false);
  assert.equal(emptyEv.confirmedTicketsSold, 0);
  assert.equal(emptyEv.grossBookingValueInr, 0);
  assert.equal(emptyEv.bookingConversionPct, null);

  // Ticket category-wise breakdown
  const multiEv = res.events.find((e) => e.eventId === 'ev-multi');
  assert.ok(multiEv);
  const gen = multiEv.categories.find((c) => c.tierName === 'General');
  const vip = multiEv.categories.find((c) => c.tierName === 'VIP');
  assert.equal(gen?.confirmedTicketsSold, 3);
  assert.equal(gen?.realizedTicketRevenueInr, 1500);
  assert.equal(vip?.confirmedTicketsSold, 1);
  assert.equal(vip?.realizedTicketRevenueInr, 1500);
});

test('Phase 3: sold-out event, approaching deadline, unsold-tier pricing & anti-leakage backtest', () => {
  // 1) Fully booked / sold-out event
  const soldOut = buildRevenueForecast({
    scope: 'EVENT',
    targetEvent: {
      id: 'ev-full',
      title: 'Sold Out Show',
      category: 'Concerts',
      city: 'Chennai',
      status: 'LIVE',
      isDemo: false,
      startAt: new Date('2027-01-10T14:00:00Z'),
      createdAt: new Date('2026-12-01T10:00:00Z'),
      ticketTiers: [{ name: 'GA', priceInr: 1000, capacity: 10 }],
    },
    allEvents: [],
    bookings: [
      {
        id: 'b-full',
        eventMongoId: 'ev-full',
        status: 'CONFIRMED',
        subtotalInr: 10000,
        commissionInr: 800,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 10,
        capturedPaymentInr: 10650,
        pendingPaymentInr: 0,
        failedPaymentInr: 0,
        refundClawbackInr: 0,
        createdAt: new Date('2026-12-10T10:00:00Z'),
      },
    ],
    feeRates,
    demoMeta: {
      excludeDemoApplied: true,
      hasRealRecords: true,
      hasDemoRecords: false,
      demoRecordsExcludedCount: 0,
    },
    now: new Date('2026-12-29T00:00:00Z'),
  });
  assert.equal(soldOut.isFullyBooked, true);
  assert.equal(soldOut.remainingPotential.remainingTickets, 0);
  assert.equal(soldOut.scenarios[2].projectedTotalTickets, 10);
  assert.equal(soldOut.confidence, 'HIGH');
  assert.equal(soldOut.methodology.mlModelUsed, false);

  // 2) Approaching event + Early Bird sold out => remaining priced at VIP ₹2000
  const multiTier = buildRevenueForecast({
    scope: 'EVENT',
    targetEvent: {
      id: 'ev-soon',
      title: 'Soon Gala',
      category: 'Concerts',
      city: 'Chennai',
      status: 'LIVE',
      isDemo: false,
      startAt: new Date('2026-12-31T14:00:00Z'), // 2 days away
      createdAt: new Date('2026-12-01T10:00:00Z'),
      ticketTiers: [
        { name: 'Early Bird', priceInr: 500, capacity: 5 },
        { name: 'VIP', priceInr: 2000, capacity: 15 },
      ],
    },
    allEvents: [],
    bookings: [
      {
        id: 'b-eb',
        eventMongoId: 'ev-soon',
        status: 'CONFIRMED',
        subtotalInr: 2500,
        commissionInr: 200,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 5,
        tickets: Array.from({ length: 5 }, (_, i) => ({
          id: `t-eb-${i}`,
          tierName: 'Early Bird',
          priceInr: 500,
          status: 'VALID',
        })),
        capturedPaymentInr: 2663,
        pendingPaymentInr: 0,
        failedPaymentInr: 0,
        refundClawbackInr: 0,
        createdAt: new Date('2026-12-10T10:00:00Z'),
      },
    ],
    feeRates,
    demoMeta: {
      excludeDemoApplied: true,
      hasRealRecords: true,
      hasDemoRecords: false,
      demoRecordsExcludedCount: 0,
    },
    now: new Date('2026-12-29T00:00:00Z'),
  });
  assert.equal(multiTier.remainingPotential.avgRemainingTierPriceInr, 2000);
  assert.equal(multiTier.remainingPotential.maxAdditionalRevenueInr, 15 * 2000);
  assert.ok(multiTier.limitations.some((l) => /approaching/i.test(l)));

  // 3) Anti-leakage walk-forward backtest on a completed past event
  const pastEvents = [
    {
      id: 'ev-past',
      title: 'Past Fest',
      category: 'Concerts',
      city: 'Chennai',
      status: 'COMPLETED',
      isDemo: false,
      createdAt: new Date('2026-11-01T00:00:00Z'),
      startAt: new Date('2026-11-21T00:00:00Z'), // 20-day window -> midpoint Nov 11
      ticketTiers: [{ name: 'GA', priceInr: 500, capacity: 100 }],
    },
  ];
  const bt = evaluateHistoricalBacktest(
    pastEvents,
    [
      {
        id: 'bt-1',
        eventMongoId: 'ev-past',
        status: 'CONFIRMED',
        subtotalInr: 5000,
        commissionInr: 400,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 20, // before midpoint -> predicts 40
        capturedPaymentInr: 5000,
        pendingPaymentInr: 0,
        failedPaymentInr: 0,
        refundClawbackInr: 0,
        createdAt: new Date('2026-11-05T00:00:00Z'),
      },
      {
        id: 'bt-2',
        eventMongoId: 'ev-past',
        status: 'CONFIRMED',
        subtotalInr: 7500,
        commissionInr: 600,
        commissionRateApplied: 8,
        isDemo: false,
        ticketCount: 30, // after midpoint -> actual final = 50, error = |40 - 50| = 10
        capturedPaymentInr: 7500,
        pendingPaymentInr: 0,
        failedPaymentInr: 0,
        refundClawbackInr: 0,
        createdAt: new Date('2026-11-18T00:00:00Z'),
      },
    ],
    new Date('2026-12-29T00:00:00Z')
  );
  assert.ok(bt);
  assert.equal(bt.sampleCount, 1);
  assert.equal(bt.meanAbsoluteErrorTickets, 10);
  assert.equal(bt.meanAbsolutePctError, 20);
});

test('Phase 4: buildRevenueAnalytics produces comparisons, charts, explanations & handles zero bookings', () => {
  const events = [
    {
      id: 'ev-a',
      title: 'Chennai Comedy Night',
      category: 'Comedy',
      city: 'Chennai',
      status: 'LIVE',
      isDemo: false,
      startAt: new Date('2027-01-18T14:00:00Z'),
      createdAt: new Date('2026-12-01T10:00:00Z'),
      ticketTiers: [
        { name: 'Regular', priceInr: 500, capacity: 60 },
        { name: 'Front Row', priceInr: 1000, capacity: 40 },
      ],
    },
  ];
  const bookings = [];
  for (let d = 1; d <= 5; d++) {
    bookings.push({
      id: `ba-${d}`,
      eventMongoId: 'ev-a',
      status: 'CONFIRMED',
      subtotalInr: 1500,
      commissionInr: 120,
      commissionRateApplied: 8,
      isDemo: false,
      ticketCount: 2,
      tickets: [
        { id: `ta-${d}-1`, tierName: 'Regular', priceInr: 500, status: 'VALID' },
        { id: `ta-${d}-2`, tierName: 'Front Row', priceInr: 1000, status: 'VALID' },
      ],
      capturedPaymentInr: 1598,
      pendingPaymentInr: 0,
      failedPaymentInr: 0,
      refundClawbackInr: 0,
      createdAt: new Date(`2026-12-${String(d + 10).padStart(2, '0')}T10:00:00Z`),
    });
  }

  const demoMeta = {
    excludeDemoApplied: true,
    hasRealRecords: true,
    hasDemoRecords: false,
    demoRecordsExcludedCount: 0,
  };
  const forecast = buildRevenueForecast({
    scope: 'EVENT',
    targetEvent: events[0],
    allEvents: events,
    bookings,
    feeRates,
    demoMeta,
    now: new Date('2026-12-29T00:00:00Z'),
  });
  const revenueData = computeRevenueDataBreakdown({
    events,
    bookings,
    feeRates,
    demoMeta,
    now: new Date('2026-12-29T00:00:00Z'),
  });

  const analytics = buildRevenueAnalytics({ forecast, revenueData });
  assert.equal(analytics.metrics.totalTicketsSold, 10);
  assert.equal(analytics.metrics.totalTicketsRemaining, 90);
  assert.equal(analytics.metrics.grossBookingValueInr, 7500);
  assert.equal(analytics.metrics.actualRevenueCollectedInr, 7990);
  assert.ok(analytics.metrics.estimatedRevenueGrowthPct !== null);
  assert.ok(analytics.comparisons.scenarioDeltas.expectedVsConservativeGrossInr >= 0);
  assert.ok(analytics.comparisons.scenarioDeltas.optimisticVsExpectedGrossInr >= 0);
  assert.equal(analytics.charts.scenarioComparison.length, 4);
  assert.equal(analytics.charts.scenarioComparison[0].seriesType, 'ACTUAL');
  assert.equal(analytics.charts.actualVsPredicted.length, 3);
  assert.ok(analytics.charts.salesTrend.length >= 2);
  assert.equal(analytics.charts.categoryBreakdown.length, 2);
  assert.equal(analytics.scenarioExplanations.length, 3);
  assert.equal(analytics.scenarioExplanations[0].isActual, false);

  // Zero-booking case returns null growth % cleanly
  const emptyForecast = buildRevenueForecast({
    scope: 'EVENT',
    targetEvent: events[0],
    allEvents: events,
    bookings: [],
    feeRates,
    demoMeta: { ...demoMeta, hasRealRecords: false },
    now: new Date('2026-12-29T00:00:00Z'),
  });
  const emptyData = computeRevenueDataBreakdown({
    events,
    bookings: [],
    feeRates,
    demoMeta: { ...demoMeta, hasRealRecords: false },
    now: new Date('2026-12-29T00:00:00Z'),
  });
  const emptyAnalytics = buildRevenueAnalytics({ forecast: emptyForecast, revenueData: emptyData });
  assert.equal(emptyAnalytics.metrics.estimatedRevenueGrowthPct, null);
  assert.equal(emptyAnalytics.metrics.totalTicketsSold, 0);
  assert.ok(emptyAnalytics.scenarioExplanations[0].missingOrInsufficientData.length > 0);
});

test('Phase 6 HTTP Security: AI 5 routes enforce 401 guest, 403 customer, 400 validation & zero leaked keys', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const customerToken = signToken({
    id: 'test-cust-rp',
    email: 'cust@test.local',
    name: 'Test Customer',
    role: 'USER',
  });
  const organizerToken = signToken({
    id: 'test-org-rp',
    email: 'org@test.local',
    name: 'Test Organizer',
    role: 'ORGANIZER',
  });

  try {
    // 401 for unauthenticated requests
    assert.equal((await fetch(`${baseUrl}/api/organizer/revenue-predictor/status`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/organizer/revenue-predictor/data`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/organizer/revenue-predictor/analytics`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/organizer/revenue-predictor/forecast`, { method: 'POST' })).status,
      401
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/organizer/revenue-predictor/explain`, { method: 'POST' })).status,
      401
    );

    // 403 for customers
    const custHeaders = { Authorization: `Bearer ${customerToken}`, 'Content-Type': 'application/json' };
    assert.equal(
      (await fetch(`${baseUrl}/api/organizer/revenue-predictor/status`, { headers: custHeaders })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/organizer/revenue-predictor/data`, { headers: custHeaders })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/organizer/revenue-predictor/analytics`, { headers: custHeaders })).status,
      403
    );

    // Organizer safe status check (no API key leaked)
    const orgHeaders = { Authorization: `Bearer ${organizerToken}`, 'Content-Type': 'application/json' };
    const statusRes = await fetch(`${baseUrl}/api/organizer/revenue-predictor/status`, { headers: orgHeaders });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.ok(!('apiKey' in statusJson));
    assert.equal(typeof statusJson.configured, 'boolean');

    // Input validation checks (400)
    assert.equal(
      (await fetch(`${baseUrl}/api/organizer/revenue-predictor/data?page=0`, { headers: orgHeaders })).status,
      400
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/organizer/revenue-predictor/data?limit=99`, { headers: orgHeaders })).status,
      400
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/organizer/revenue-predictor/forecast`, {
          method: 'POST',
          headers: orgHeaders,
          body: JSON.stringify({ totalCostInr: -500 }),
        })
      ).status,
      400
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/organizer/revenue-predictor/forecast`, {
          method: 'POST',
          headers: orgHeaders,
          body: JSON.stringify({ overrides: { conservativePct: 80, expectedPct: 40 } }),
        })
      ).status,
      400
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/organizer/revenue-predictor/feedback`, {
          method: 'POST',
          headers: orgHeaders,
          body: JSON.stringify({ helpful: 'yes' }),
        })
      ).status,
      400
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/organizer/revenue-predictor/feedback`, {
          method: 'POST',
          headers: orgHeaders,
          body: JSON.stringify({ helpful: true }),
        })
      ).status,
      202
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

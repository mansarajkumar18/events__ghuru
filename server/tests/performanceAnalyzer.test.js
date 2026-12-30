import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';
import { signToken } from '../dist/middleware/auth.js';
import { computeEventPerformanceMetrics } from '../dist/services/ai/performanceMetricsCalculator.js';
import {
  buildPerformanceAnalyzerPrompts,
  validatePerformanceAnalyzerOutput,
} from '../dist/services/ai/performanceAnalyzerTemplates.js';
import {
  compareOrganizerEvents,
  computeHistoricalPerformanceTrends,
} from '../dist/services/ai/performanceComparisonCalculator.js';

const feeRates = { commissionPercent: 8, gstOnCommissionPercent: 18, tdsPercent: 1 };

test('AI 7 Calculator: computes check-in rate, separates gross vs collected, filters published reviews & flags anomalies', () => {
  const m = computeEventPerformanceMetrics({
    event: {
      id: 'ev-p1',
      title: 'Chennai Tech Summit',
      category: 'Tech',
      city: 'Chennai',
      venueName: 'ITC Grand Chola',
      dateDisplay: '20 Dec 2026',
      status: 'COMPLETED',
      isDemo: false,
      startAt: new Date('2026-12-20T04:00:00Z'),
      endAt: new Date('2026-12-20T12:00:00Z'),
      ticketTiers: [
        { name: 'Standard', priceInr: 1000, capacity: 20 },
        { name: 'VIP', priceInr: 2000, capacity: 5 },
      ],
    },
    bookings: [
      {
        id: 'b1',
        eventMongoId: 'ev-p1',
        status: 'CONFIRMED',
        subtotalInr: 2000,
        commissionInr: 160,
        commissionRateApplied: 8,
        isDemo: false,
        tickets: [
          { id: 't1', tierName: 'Standard', priceInr: 1000, status: 'USED', checkedInAt: new Date('2026-12-20T04:30:00Z') },
          { id: 't2', tierName: 'Standard', priceInr: 1000, status: 'VALID', checkedInAt: null },
        ],
        payments: [
          { id: 'p1', amountInr: 2130, status: 'CAPTURED', method: 'UPI' },
          { id: 'p1', amountInr: 2130, status: 'CAPTURED', method: 'UPI' }, // duplicate must be ignored
          { id: 'p2', amountInr: 2130, status: 'FAILED', method: 'CARD' },
        ],
        refunds: [],
      },
      {
        id: 'b2',
        eventMongoId: 'ev-p1',
        status: 'REFUNDED',
        subtotalInr: 1000,
        commissionInr: 80,
        commissionRateApplied: 8,
        isDemo: false,
        tickets: [],
        payments: [{ id: 'p3', amountInr: 1065, status: 'REFUNDED', method: 'UPI' }],
        refunds: [
          { id: 'r1', amountInr: 1000, organizerBearInr: 1000, status: 'PROCESSED' },
          { id: 'r1', amountInr: 1000, organizerBearInr: 1000, status: 'PROCESSED' }, // duplicate refund ignored
          { id: 'r-pend', amountInr: 500, organizerBearInr: 500, status: 'PENDING' }, // NOT subtracted
          { id: 'r-appr', amountInr: 300, organizerBearInr: 300, status: 'APPROVED' }, // NOT subtracted
        ],
      },
      {
        id: 'b3',
        eventMongoId: 'ev-p1',
        status: 'REFUNDED',
        subtotalInr: 1000,
        commissionInr: 80,
        commissionRateApplied: 8,
        isDemo: false,
        tickets: [],
        payments: [{ id: 'p4', amountInr: 1065, status: 'FAILED', method: 'CARD' }],
        refunds: [{ id: 'r2', amountInr: 1000, organizerBearInr: 1000, status: 'PROCESSED' }],
      },
    ],
    reviews: [
      { id: 'rv1', rating: 5, title: 'Great', comment: 'Loved it! Contact me at john@example.com', tags: ['sound', 'venue'], verifiedBookingId: 'b1', moderationStatus: 'PUBLISHED', isDemo: false },
      { id: 'rv2', rating: 4, title: 'Nice', comment: 'Good speakers', tags: ['venue'], verifiedBookingId: null, moderationStatus: 'PUBLISHED', isDemo: false },
      { id: 'rv3', rating: 1, title: 'Hidden', comment: 'Spam', tags: [], verifiedBookingId: null, moderationStatus: 'HIDDEN', isDemo: false },
    ],
    viewCount: 50,
    feeRates,
    demoMeta: { excludeDemoApplied: true, hasRealRecords: true, hasDemoRecords: false, demoRecordsExcludedCount: 0 },
  });

  assert.equal(m.tickets.confirmedSold, 2);
  assert.equal(m.tickets.checkedInCount, 1);
  assert.equal(m.tickets.attendanceRatePct, 50);
  assert.equal(m.revenue.grossBookingValueInr, 4000);
  assert.equal(m.revenue.actualCollectedRevenueInr, 2130); // deduped CAPTURED only
  assert.equal(m.revenue.refundAmountInr, 2000);
  assert.equal(m.revenue.completedRefundAmountInr, 2000);
  assert.equal(m.revenue.pendingRefundAmountInr, 800); // PENDING 500 + APPROVED 300, NOT subtracted
  assert.equal(m.revenue.totalRefundRequests, 4);
  assert.equal(m.revenue.approvedRefundsCount, 1);
  assert.equal(m.revenue.completedRefundsCount, 2);
  assert.equal(m.revenue.netCollectedRevenueAfterRefundsInr, 130); // 2130 - 2000
  assert.equal(m.feedback.totalPublishedReviews, 2); // HIDDEN excluded
  assert.equal(m.feedback.averageRating, 4.5);
  assert.equal(m.feedback.verifiedRatioPct, 50);
  assert.equal(m.feedback.topTags[0].tag, 'venue');
  assert.ok(!m.feedback.anonymizedExcerpts[0].excerpt.includes('john@example.com')); // PII redacted
  assert.ok(m.anomalies.some((a) => a.code === 'HIGH_REFUND_RATE'));
  assert.ok(m.anomalies.some((a) => a.code === 'PAYMENT_FAILURE_SPIKE'));
});

test('AI 7 Templates: validates structured output and rejects malformed JSON', () => {
  const dummy = computeEventPerformanceMetrics({
    event: { id: 'e', title: 'Test', category: 'Music', city: 'Chennai', venueName: 'V', dateDisplay: 'D', status: 'LIVE', isDemo: false, startAt: null, endAt: null, ticketTiers: [] },
    bookings: [],
    reviews: [],
    viewCount: null,
    demoMeta: { excludeDemoApplied: true, hasRealRecords: false, hasDemoRecords: false, demoRecordsExcludedCount: 0 },
  });
  const p = buildPerformanceAnalyzerPrompts(dummy, 'PRELIMINARY');
  assert.match(p.systemPrompt, /NEVER invent/i);
  assert.match(p.systemPrompt, /PRELIMINARY/i);

  const ok = validatePerformanceAnalyzerOutput(
    JSON.stringify({
      executiveSummary: 'No confirmed bookings recorded yet.',
      ticketAnalysis: 'Zero tickets sold out of configured capacity.',
      revenueAnalysis: 'No collected revenue or refunds recorded.',
      feedbackAnalysis: 'No published customer reviews yet.',
      strengths: [],
      weaknesses: [{ title: 'Zero sales', evidenceMetric: '0 confirmedSold', explanation: 'Event has no bookings.', isHypothesis: false }],
      anomaliesExplained: [],
      feedbackThemes: { positive: [], negative: [] },
      futureRecommendations: [{ priority: 'HIGH', area: 'MARKETING', action: 'Launch campaign', evidenceReason: '0 sold' }],
      dataLimitations: ['No reviews available'],
    })
  );
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.data.ticketAnalysis, 'Zero tickets sold out of configured capacity.');
    assert.equal(ok.data.revenueAnalysis, 'No collected revenue or refunds recorded.');
    assert.equal(ok.data.feedbackAnalysis, 'No published customer reviews yet.');
    assert.equal(ok.data.weaknesses[0].isHypothesis, false);
  }
  assert.equal(validatePerformanceAnalyzerOutput('bad-json').valid, false);
});

test('AI 7 HTTP Security: enforces 401 guest, 403 customer, 404 missing report, 400 validation & zero leaked keys', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const customerToken = signToken({ id: 'test-cust-pa', email: 'c@test.local', name: 'Cust', role: 'USER' });
  const organizerToken = signToken({ id: 'test-org-pa', email: 'o@test.local', name: 'Org', role: 'ORGANIZER' });
  const custH = { Authorization: `Bearer ${customerToken}`, 'Content-Type': 'application/json' };
  const orgH = { Authorization: `Bearer ${organizerToken}`, 'Content-Type': 'application/json' };

  try {
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/status`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/reports`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/events/ev1/metrics`)).status, 401);

    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/status`, { headers: custH })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/reports`, { headers: custH })).status, 403);

    const statusRes = await fetch(`${baseUrl}/api/organizer/performance-analyzer/status`, { headers: orgH });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.ok(!('apiKey' in statusJson));

    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/reports`, { headers: orgH })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/reports/nonexistent`, { headers: orgH })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/feedback`, { method: 'POST', headers: orgH, body: JSON.stringify({ helpful: 'no' }) })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/feedback`, { method: 'POST', headers: orgH, body: JSON.stringify({ helpful: true }) })).status, 202);

    // Phase 4: /compare & /trends auth + validation
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/compare`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/trends`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/compare`, { method: 'POST', headers: custH, body: JSON.stringify({ eventIds: ['a', 'b'] }) })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/organizer/performance-analyzer/compare`, { method: 'POST', headers: orgH, body: JSON.stringify({ eventIds: ['only-one'] }) })).status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AI 7 Phase 4: compareOrganizerEvents & computeHistoricalPerformanceTrends handle div-by-zero, warnings & trends', () => {
  const mk = (id, title, cat, cap, sold, net, rating) =>
    computeEventPerformanceMetrics({
      event: { id, title, category: cat, city: 'Chennai', venueName: 'V', dateDisplay: 'D', status: 'COMPLETED', isDemo: false, startAt: null, endAt: null, ticketTiers: [{ name: 'GA', priceInr: 1000, capacity: cap }] },
      bookings: sold > 0 ? [{ id: `b-${id}`, eventMongoId: id, status: 'CONFIRMED', subtotalInr: net, commissionInr: 0, commissionRateApplied: 0, isDemo: false, tickets: Array.from({ length: sold }, (_, i) => ({ id: `t-${id}-${i}`, tierName: 'GA', priceInr: 1000, status: 'VALID', checkedInAt: null })), payments: [{ id: `p-${id}`, amountInr: net, status: 'CAPTURED', method: 'UPI' }], refunds: [] }] : [],
      reviews: rating !== null ? [{ id: `rv-${id}`, rating, title: 'Ok', comment: 'Good', tags: [], verifiedBookingId: null, moderationStatus: 'PUBLISHED', isDemo: false }] : [],
      viewCount: null,
      feeRates: { commissionPercent: 0, gstOnCommissionPercent: 0, tdsPercent: 0 },
      demoMeta: { excludeDemoApplied: true, hasRealRecords: sold > 0, hasDemoRecords: false, demoRecordsExcludedCount: 0 },
    });

  const e1 = mk('e1', 'Empty Launch', 'Concerts', 50, 0, 0, null);
  const e2 = mk('e2', 'Big Gala', 'Workshops', 300, 120, 120000, 4.5);

  const comp = compareOrganizerEvents([e1, e2]);
  assert.equal(comp.sameCategory, false);
  assert.ok(comp.comparabilityWarnings.length >= 2); // mixed category + >=3x capacity diff
  assert.equal(comp.items[1].deltasVsBaseline?.netRevenuePct, null); // division-by-zero protected!
  assert.equal(comp.highlights.strongestByNetRevenue?.eventId, 'e2');
  assert.ok(comp.highlights.needsAttention.some((a) => a.eventId === 'e1'));

  const trends = computeHistoricalPerformanceTrends([e1, e2]);
  assert.equal(trends.sufficientForTrend, true);
  assert.equal(trends.revenueTrend, 'UP');
  assert.equal(trends.ticketTrend, 'UP');
  assert.equal(trends.ratingTrend, 'INSUFFICIENT_DATA'); // only 1 reviewed event
  assert.equal(trends.categoryPerformance.length, 2);
});

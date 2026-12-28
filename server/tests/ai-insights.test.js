import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';
import { signToken } from '../dist/middleware/auth.js';
import {
  applyMinCohortSuppression,
  computeAudienceAndBookingSummary,
} from '../dist/services/ai/insightsCalculator.js';
import {
  buildInsightsPrompts,
  validateInsightsOutput,
} from '../dist/services/ai/insightsTemplates.js';

let server;
let baseUrl;
let customerToken;
let organizerToken;

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
  customerToken = signToken({
    id: 'test-in-cust-1',
    email: 'cust-in@test.local',
    name: 'Test Customer',
    role: 'USER',
  });
  organizerToken = signToken({
    id: 'test-in-org-1',
    email: 'org-in@test.local',
    name: 'Test Organizer',
    role: 'ORGANIZER',
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('AI 4 Privacy: suppresses cohorts smaller than k=5', () => {
  const map = new Map([
    ['Chennai', 10],
    ['Madurai', 2],
    ['Coimbatore', 1],
  ]);
  const buckets = applyMinCohortSuppression(map, 13, 5);
  assert.equal(buckets.length, 2);
  assert.equal(buckets[0].label, 'Chennai');
  assert.equal(buckets[0].count, 10);
  assert.equal(buckets[1].label, 'Other (<5 bookings)');
  assert.equal(buckets[1].count, 3);
  assert.equal(buckets[1].suppressed, true);
});

test('AI 4 Calculator: deduplicates bookings, separates statuses, excludes PII & suppresses repeat rate when <5 buyers', () => {
  const baseDate = new Date('2026-12-20T12:00:00Z');
  const summary = computeAudienceAndBookingSummary({
    events: [
      {
        id: 'ev-1',
        title: 'Indie Night',
        category: 'Concerts',
        city: 'Chennai',
        startAt: new Date('2026-12-26T14:00:00Z'),
        status: 'LIVE',
        ticketTiers: [{ name: 'GA', priceInr: 1000, capacity: 100, sold: 3 }],
      },
    ],
    bookings: [
      { id: 'b1', userId: 'u-secret-1', eventMongoId: 'ev-1', city: 'Chennai', status: 'CONFIRMED', subtotalInr: 1000, promoCode: null, utmSource: null, utmCampaign: null, ticketCount: 1, capturedPaymentInr: 1050, createdAt: baseDate },
      { id: 'b1', userId: 'u-secret-1', eventMongoId: 'ev-1', city: 'Chennai', status: 'CONFIRMED', subtotalInr: 1000, promoCode: null, utmSource: null, utmCampaign: null, ticketCount: 1, capturedPaymentInr: 1050, createdAt: baseDate }, // duplicate
      { id: 'b2', userId: 'u-secret-1', eventMongoId: 'ev-1', city: 'Chennai', status: 'CONFIRMED', subtotalInr: 2000, promoCode: null, utmSource: null, utmCampaign: null, ticketCount: 2, capturedPaymentInr: 2100, createdAt: baseDate },
      { id: 'b3', userId: null, eventMongoId: 'ev-1', city: 'Chennai', status: 'PENDING', subtotalInr: 1000, promoCode: null, utmSource: null, utmCampaign: null, ticketCount: 1, capturedPaymentInr: 0, createdAt: baseDate },
      { id: 'b4', userId: 'u-secret-2', eventMongoId: 'ev-1', city: 'Chennai', status: 'CANCELLED', subtotalInr: 1000, promoCode: null, utmSource: null, utmCampaign: null, ticketCount: 1, capturedPaymentInr: 0, createdAt: baseDate },
    ],
    rangeLabel: 'Last 30 days',
    rangeDays: 30,
    now: new Date('2026-12-22T00:00:00Z'),
  });

  assert.equal(summary.overview.totalBookings, 4);
  assert.equal(summary.overview.confirmedBookings, 2);
  assert.equal(summary.overview.pendingBookings, 1);
  assert.equal(summary.overview.cancelledBookings, 1);
  assert.equal(summary.overview.paidTickets, 3);
  assert.equal(summary.overview.totalRemainingCapacity, 97);
  assert.equal(summary.overview.totalBookingValueInr, 5000);
  assert.equal(summary.overview.confirmedPaymentValueInr, 3150);
  assert.equal(summary.overview.grossConfirmedSubtotalInr, 3000);
  assert.equal(summary.statusDistribution.length, 4);
  assert.equal(summary.audience.repeatBehavior.repeatBuyers, 1);
  assert.equal(summary.audience.repeatBehavior.avgBookingsPerCustomer, 2);
  assert.equal(summary.audience.repeatBehavior.repeatRatePct, null); // suppressed (<5 identified buyers)
  assert.equal(summary.audience.segments.length, 5);
  assert.equal(summary.audience.segments[0].key, 'FIRST_TIME');
  assert.equal(summary.audience.segments[1].suppressed, true); // <5 repeat buyers suppressed
  assert.equal(summary.audience.categoryInterestDetails.length, 1);
  assert.equal(summary.audience.categoryInterestDetails[0].confirmedBookings, 2);
  assert.equal(summary.audience.categoryInterestDetails[0].suppressed, true);
  assert.ok(!JSON.stringify(summary).includes('u-secret-1'));
});

test('AI 4 Templates: validates structured output and enforces privacy rules', () => {
  const parsed = validateInsightsOutput(
    '{"summaryHeadline":"Confirmed bookings grew this week.","insights":[{"category":"BOOKING_TREND","priority":"HIGH","title":"Confirmed booking momentum","explanation":"Two confirmed bookings recorded.","supportingMetric":"2 confirmed bookings","dateRange":"Last 30 days","reason":"Indicates early traction","suggestedAction":"Share reminder copy","expectedBenefit":"May improve conversion visibility","confidence":"MEDIUM"}],"keyFindings":["2 confirmed bookings recorded."],"attentionAreas":["1 pending booking"],"recommendedActions":["Follow up with reminder copy."],"dataLimitations":["Small sample size"]}'
  );
  assert.equal(parsed.valid, true);
  assert.equal(parsed.data.keyFindings.length, 1);
  assert.equal(parsed.data.insights.length, 1);
  assert.equal(parsed.data.insights[0].priority, 'HIGH');
  assert.equal(parsed.data.insights[0].confidence, 'MEDIUM');
  assert.equal(parsed.data.insights[0].supportingMetric, '2 confirmed bookings');
  assert.equal(parsed.data.insights[0].expectedBenefit, 'May improve conversion visibility');
  assert.equal(validateInsightsOutput('not json').valid, false);
  const p = buildInsightsPrompts({ overview: { confirmedBookings: 2 } });
  assert.ok(p.systemPrompt.includes('NEVER mention individual customers'));
  assert.ok(p.systemPrompt.includes('causation'));
});

test('AI 4 Routes: enforces 401 guest, 403 customer, and safe status response', async () => {
  assert.equal((await fetch(`${baseUrl}/api/organizer/insights/status`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/organizer/insights/summary`)).status, 401);
  assert.equal(
    (await fetch(`${baseUrl}/api/organizer/insights/status`, { headers: { Authorization: `Bearer ${customerToken}` } })).status,
    403
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/organizer/insights/summary`, { headers: { Authorization: `Bearer ${customerToken}` } })).status,
    403
  );
  const statusRes = await fetch(`${baseUrl}/api/organizer/insights/status`, {
    headers: { Authorization: `Bearer ${organizerToken}` },
  });
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.ok(!('apiKey' in statusJson));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';
import { signToken } from '../dist/middleware/auth.js';
import {
  buildLiveEventWhere,
  isEventLiveBookable,
  parseFeatureFlags,
} from '../dist/services/catalogDefinition.js';
import {
  FUNNEL_STAGE_ORDER,
  buildAnalyticsDedupeKey,
  computeMonotonicFunnelStages,
  formatFunnelPct,
  normalizeFunnelStage,
} from '../dist/services/funnelService.js';

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('Phase 1 Truth: live bookable predicate excludes ended events and respects excludeDemo toggle', () => {
  const now = new Date('2026-12-24T12:00:00.000Z');
  const futureDemo = { status: 'LIVE', startAt: '2026-12-26T13:00:00.000Z', isDemo: true };
  const expiredDemo = { status: 'LIVE', startAt: '2026-12-23T13:30:00.000Z', isDemo: true };
  const futureReal = { status: 'LIVE', startAt: '2027-01-05T13:00:00.000Z', isDemo: false };
  const pendingReal = { status: 'PENDING_APPROVAL', startAt: '2027-01-05T13:00:00.000Z', isDemo: false };

  // Showcase mode (excludeDemo = false)
  assert.equal(isEventLiveBookable(futureDemo, now, false), true);
  assert.equal(isEventLiveBookable(expiredDemo, now, false), false);
  assert.equal(isEventLiveBookable(futureReal, now, false), true);
  assert.equal(isEventLiveBookable(pendingReal, now, false), false);

  // Strict production mode (excludeDemo = true)
  assert.equal(isEventLiveBookable(futureDemo, now, true), false);
  assert.equal(isEventLiveBookable(futureReal, now, true), true);

  const whereStrict = buildLiveEventWhere({ now, excludeDemo: true, city: 'Chennai' });
  assert.equal(whereStrict.status, 'LIVE');
  assert.equal(whereStrict.isDemo, false);
  assert.equal(whereStrict.city, 'Chennai');

  const flags = parseFeatureFlags({ excludeDemoData: true });
  assert.equal(flags.excludeDemoData, true);
  assert.equal(flags.ownerComplianceSignedOff, false);
});

test('Phase 1 Funnel: canonical order, monotonic clamping, <1% formatting, dual %, and dedupe keys', () => {
  assert.deepEqual(FUNNEL_STAGE_ORDER, [
    'EVENT_VIEW',
    'EVENT_DETAIL',
    'CHECKOUT_STARTED',
    'PAYMENT_ATTEMPTED',
    'PAYMENT_SUCCEEDED',
    'CHECKED_IN',
  ]);
  assert.equal(normalizeFunnelStage('PAYMENT_SUCCESSFUL'), 'PAYMENT_SUCCEEDED');

  assert.deepEqual(formatFunnelPct(1, 398), { value: 0.25, label: '<1%' });
  assert.deepEqual(formatFunnelPct(0, 398), { value: 0, label: '0%' });
  assert.deepEqual(formatFunnelPct(12, 100), { value: 12, label: '12%' });

  // Simulate upstream missing detail or checkout smaller than downstream order: monotonicity clamps cleanly
  const stages = computeMonotonicFunnelStages({
    rawStageCounts: {
      EVENT_VIEW: 398,
      EVENT_DETAIL: 1,
      CHECKOUT_STARTED: 1,
      PAYMENT_ATTEMPTED: 2,
      PAYMENT_SUCCESSFUL: 1,
      CHECKED_IN: 0,
    },
  });

  assert.equal(stages.length, 6);
  // Monotonic: every step <= previous step
  for (let i = 1; i < stages.length; i++) {
    assert.ok(
      stages[i].count <= stages[i - 1].count,
      `Expected stage ${stages[i].key} (${stages[i].count}) <= ${stages[i - 1].key} (${stages[i - 1].count})`
    );
  }
  assert.equal(stages[0].pctFromFirstLabel, '100%');
  assert.equal(stages[0].pctFromPrevLabel, '—');
  assert.equal(stages[4].key, 'PAYMENT_SUCCEEDED');
  assert.equal(stages[4].count, 1);
  assert.equal(stages[4].pctFromFirstLabel, '<1%');
  assert.equal(stages[4].pctFromPrevLabel, '50%');

  const key1 = buildAnalyticsDedupeKey({
    stage: 'PAYMENT_SUCCESSFUL',
    orderRef: 'EG-123456',
  });
  const key2 = buildAnalyticsDedupeKey({
    stage: 'PAYMENT_SUCCEEDED',
    orderRef: 'EG-123456',
  });
  assert.equal(key1, 'PAYMENT_SUCCEEDED:order:EG-123456');
  assert.equal(key1, key2);
});

test('Phase 1 Tracking & Webhook Truth: normalizes funnel stages & flags invalid Razorpay webhook signatures', async () => {
  const trackBad = await fetch(`${baseUrl}/api/events/track`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage: 'INVALID_STAGE' }),
  });
  assert.equal(trackBad.status, 400);

  const prevSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = 'phase1_test_whsec';
  const badWebhook = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-razorpay-signature': 'tampered_sig',
    },
    body: JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_tampered', order_id: 'order_tampered' } } },
    }),
  });
  assert.equal(badWebhook.status, 401);
  if (prevSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
  else process.env.RAZORPAY_WEBHOOK_SECRET = prevSecret;
});

test('Phase 1 Health Check: /api/admin/health responds rapidly without hanging', async () => {
  const adminToken = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Admin',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}/api/admin/health`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const elapsedMs = Date.now() - t0;
  assert.ok([200, 503].includes(res.status));
  assert.ok(elapsedMs < 10000, `Health probe took too long: ${elapsedMs}ms`);
});

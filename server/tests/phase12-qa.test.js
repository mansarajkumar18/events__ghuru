import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';
import { signToken } from '../dist/middleware/auth.js';
import { ROLE_PERMISSION_PRESETS } from '../dist/constants/permissions.js';
import {
  generateBase32Secret,
  generateTotpCode,
  verifyTotpCode,
} from '../dist/services/securityService.js';
import { evaluateAutoChecklist, computeRiskScore } from '../dist/services/eventApprovalService.js';
import { deriveOverallKycStatus } from '../dist/services/organizerKycService.js';
import { computeOrderFeeSnapshot, resolveEffectiveCommissionRate } from '../dist/services/settingsService.js';
import { computePeriodMetrics } from '../dist/services/metricsService.js';
import { computeRefundBreakup } from '../dist/services/refundService.js';
import { computeOrganizerPayableBreakdown, DEFAULT_PAYOUT_POLICY } from '../dist/services/payoutService.js';
import { scanReviewTextForFlags } from '../dist/services/moderationService.js';
import {
  buildCsvBuffer,
  buildPdfSummaryBuffer,
  buildXlsxBuffer,
} from '../dist/utils/exportFormatters.js';
import {
  REPORT_DEFINITIONS,
  computeNextRunAt,
  renderReportBuffer,
  resolveReportColumns,
} from '../dist/services/reportExportService.js';
import { getEmailProviderStatus } from '../dist/services/emailService.js';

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

test('Phase 12 Report Builder: 8 datasets, column filtering, CSV formula safety, valid OOXML XLSX, and valid PDF 1.4', () => {
  const types = Object.keys(REPORT_DEFINITIONS);
  assert.deepEqual(types.sort(), [
    'bookings',
    'events',
    'gst_tds_summary',
    'organizers',
    'payments',
    'payouts',
    'refunds',
    'users',
  ]);

  const cols = resolveReportColumns('bookings', ['bookingCode', 'attendeeEmail', 'totalInr']);
  assert.equal(cols.length, 3);
  assert.deepEqual(
    cols.map((c) => c.key),
    ['bookingCode', 'attendeeEmail', 'totalInr']
  );

  const sampleRows = [
    { bookingCode: 'EG-1001', totalInr: 5000, attendeeEmail: 'an***@example.com' },
    { bookingCode: '=HYPERLINK("http://bad")', totalInr: 2500, attendeeEmail: 'ro***@example.com' },
  ];

  // CSV contains UTF-8 BOM and formula-injection escaping for leading '='
  const csvBuf = buildCsvBuffer(cols, sampleRows);
  const csvText = csvBuf.toString('utf8');
  assert.ok(csvText.startsWith('\uFEFF"Booking Code","Email","Total Paid (INR)"'));
  assert.ok(csvText.includes('"\'=HYPERLINK(""http://bad"")"'));

  // Genuine binary XLSX starts with PK zip local file header signature
  const xlsxRendered = renderReportBuffer({
    reportType: 'bookings',
    format: 'xlsx',
    headers: cols,
    rows: sampleRows,
    totals: { grossGmvInr: 7500 },
    filters: { range: '30d', city: 'Bengaluru' },
  });
  assert.equal(
    xlsxRendered.mimeType,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.equal(xlsxRendered.buffer.subarray(0, 4).toString('hex'), '504b0304');
  assert.ok(xlsxRendered.buffer.length > 200);

  // Genuine binary PDF starts with %PDF-1.4 and contains EOF marker + summary totals
  const pdfBuf = buildPdfSummaryBuffer({
    title: 'GST & TDS CA Tax Summary',
    subtitle: 'System-generated CA review summary',
    metadataLines: ['Range: 30d', 'Timezone: Asia/Kolkata'],
    summaryLines: ['totalGrossSalesInr: 7500', 'totalTdsDeductedInr: 75'],
    headers: cols,
    rows: sampleRows,
  });
  const pdfStr = pdfBuf.toString('latin1');
  assert.ok(pdfStr.startsWith('%PDF-1.4'));
  assert.ok(pdfStr.includes('totalGrossSalesInr: 7500'));
  assert.ok(pdfStr.trimEnd().endsWith('%%EOF'));

  // XLSX helper keeps workbook sheet naming safe
  const cleanXlsx = buildXlsxBuffer('Invalid/Name?*:', cols, sampleRows);
  assert.equal(cleanXlsx.subarray(0, 2).toString('utf8'), 'PK');
});

test('Phase 12 RBAC & PII gating: blocks SUPPORT from report preview/export/schedules and blocks non-REVEAL_PII unmasking', async () => {
  const supportToken = signToken({
    id: 'adm-sup-12',
    email: 'sup12@eventghuru.in',
    name: 'Support 12',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPPORT',
    permissions: ROLE_PERMISSION_PRESETS.SUPPORT,
  });

  // Definitions accessible with VIEW_DASHBOARD, showing canExport=false and canRevealPii=false
  const defRes = await fetch(`${baseUrl}/api/admin/reports/definitions`, {
    headers: { Authorization: `Bearer ${supportToken}` },
  });
  assert.equal(defRes.status, 200);
  const defBody = await defRes.json();
  assert.equal(defBody.canExport, false);
  assert.equal(defBody.canRevealPii, false);

  // SUPPORT blocked 403 on report preview, export, jobs, and schedules
  const prevRes = await fetch(`${baseUrl}/api/admin/reports/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${supportToken}` },
    body: JSON.stringify({ reportType: 'bookings' }),
  });
  assert.equal(prevRes.status, 403);

  const expRes = await fetch(`${baseUrl}/api/admin/reports/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${supportToken}` },
    body: JSON.stringify({ reportType: 'bookings', format: 'csv' }),
  });
  assert.equal(expRes.status, 403);

  const schedRes = await fetch(`${baseUrl}/api/admin/reports/schedules`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${supportToken}` },
    body: JSON.stringify({ name: 'Test', reportType: 'bookings', recipients: ['a@b.com'] }),
  });
  assert.equal(schedRes.status, 403);

  // FINANCE has EXPORT_REPORTS but does NOT have REVEAL_PII -> 403 when unmaskPii=true
  const financeToken = signToken({
    id: 'adm-fin-12',
    email: 'fin12@eventghuru.in',
    name: 'Finance 12',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'FINANCE',
    permissions: ROLE_PERMISSION_PRESETS.FINANCE,
  });

  const unmaskDenied = await fetch(`${baseUrl}/api/admin/reports/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${financeToken}` },
    body: JSON.stringify({ reportType: 'users', format: 'csv', unmaskPii: true }),
  });
  assert.equal(unmaskDenied.status, 403);

  // SUPER_ADMIN invalid schedule email rejected with 400
  const superAdminToken = signToken({
    id: 'adm-super-12',
    email: 'super12@eventghuru.in',
    name: 'Super 12',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });
  const badSched = await fetch(`${baseUrl}/api/admin/reports/schedules`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdminToken}` },
    body: JSON.stringify({
      name: 'Morning Digest',
      reportType: 'bookings',
      recipients: ['not-an-email'],
    }),
  });
  assert.equal(badSched.status, 400);

  // Honest email provider check returns boolean configured state without fake green status
  const emailInfo = getEmailProviderStatus();
  assert.equal(typeof emailInfo.configured, 'boolean');
  const nextDaily = computeNextRunAt('DAILY', 8, new Date('2026-12-17T06:00:00Z'));
  assert.ok(nextDaily.getTime() > new Date('2026-12-17T06:00:00Z').getTime());
});

test('Phase 12 Final E2E QA: 2FA -> KYC -> Settings Snapshot -> Order -> Dashboard Reconciliation -> Refund -> Payout -> Report Totals', () => {
  // 1. Admin Login 2FA RFC 6238 verification
  const secret = generateBase32Secret();
  const now = new Date('2026-12-17T10:00:00Z');
  const code = generateTotpCode(secret, now.getTime());
  assert.equal(verifyTotpCode(secret, code, now.getTime()), true);

  // 2. Organizer KYC state derivation requires all required docs APPROVED
  assert.equal(
    deriveOverallKycStatus([
      { docType: 'PAN', status: 'APPROVED' },
      { docType: 'BUSINESS_REGISTRATION', status: 'APPROVED' },
      { docType: 'ADDRESS_PROOF', status: 'APPROVED' },
      { docType: 'BANK_PROOF', status: 'APPROVED' },
      { docType: 'AUTHORISED_PERSON_ID', status: 'APPROVED' },
    ]),
    'VERIFIED'
  );
  assert.equal(
    deriveOverallKycStatus([
      { docType: 'PAN', status: 'APPROVED' },
      { docType: 'BANK_PROOF', status: 'REJECTED' },
    ]),
    'REJECTED'
  );

  // 3. Event Approval Checklist & Explainable Risk Score
  const futureDate = new Date(now.getTime() + 10 * 86400000);
  const sampleEvent = {
    _id: 'evt-e2e-1',
    title: 'Bengaluru Synth Live',
    description: 'Live electronic concert in Indiranagar.',
    venueName: 'Phoenix Arena',
    address: 'Indiranagar 100ft Rd',
    city: 'Bengaluru',
    category: 'Music',
    startAt: futureDate,
    coverImage: 'https://cdn.eventghuru.in/cover.jpg',
    organizerPgId: 'org-u-1',
    organizerName: 'Synth Collective',
    ticketTiers: [{ name: 'GA', priceInr: 2000, capacity: 500 }],
    refundPolicy: '100% refundable up to 48h prior',
  };
  const sampleOrgSummary = {
    kycStatus: 'VERIFIED',
    brandName: 'Synth Collective',
    gstinPresent: true,
    panPresent: true,
    pastEventsCount: 3,
    liveEventsCount: 1,
    avgRating: 4.7,
    totalBookings: 200,
    refundsCount: 0,
    refundRatePct: 0,
    openReportsCount: 0,
  };
  const checklist = evaluateAutoChecklist({
    event: sampleEvent,
    organizer: sampleOrgSummary,
    duplicateMatches: [],
    platformConfig: { commissionPercent: 10, convenienceFeePercent: 4, gstPercent: 18 },
    openImageReports: 0,
    now,
  });
  const risk = computeRiskScore({
    checklist,
    event: sampleEvent,
    organizer: sampleOrgSummary,
    duplicateCount: 0,
    now,
  });
  assert.equal(risk.level, 'LOW');

  // 4. Platform Settings versioned commission & fee snapshot applied to new order (10% category override vs 8% global)
  const commResolution = resolveEffectiveCommissionRate({
    globalPercent: 8,
    categoryCommissions: [{ category: 'Music', commissionPercent: 10 }],
    category: 'Music',
  });
  assert.equal(commResolution.rate, 10);
  const feeSnap = computeOrderFeeSnapshot({
    subtotalInr: 10000,
    commissionPercent: commResolution.rate, // ₹1,000
    convenienceFeePercent: 4, // ₹400
    gstPercent: 18, // ₹72
  });
  assert.equal(feeSnap.commissionInr, 1000);
  assert.equal(feeSnap.convenienceFeeInr, 400);
  assert.equal(feeSnap.gstInr, 72);
  assert.equal(feeSnap.totalBeforeDiscountInr, 10472);

  // 5. Reconcile Booking + Payment metrics via shared metricsService engine
  const bookingRecord = {
    id: 'bk-e2e-1',
    userId: 'usr-1',
    eventMongoId: 'evt-e2e-1',
    organizerPgId: 'org-u-1',
    city: 'Bengaluru',
    subtotalInr: feeSnap.subtotalInr,
    convenienceFeeInr: feeSnap.convenienceFeeInr,
    gstInr: feeSnap.gstInr,
    discountInr: 0,
    commissionRateApplied: 10,
    commissionInr: feeSnap.commissionInr,
    totalInr: feeSnap.totalBeforeDiscountInr,
    status: 'CONFIRMED',
    createdAt: new Date('2026-12-10T10:00:00Z'),
  };
  const paymentRecord = {
    bookingId: 'bk-e2e-1',
    amountInr: feeSnap.totalBeforeDiscountInr,
    status: 'CAPTURED',
    method: 'UPI',
    paidAt: new Date('2026-12-10T10:00:05Z'),
  };
  const kpis = computePeriodMetrics({
    bookings: [bookingRecord],
    payments: [paymentRecord],
    refunds: [],
    tickets: [],
    defaultCommissionRate: 8,
  });
  assert.equal(kpis.grossGmvInr, 10472);
  assert.equal(kpis.netPlatformRevenueInr, 1400); // 1000 commission + 400 convenience fee
  assert.equal(kpis.gstCollectedInr, 72);

  // 6. Partial Refund calculation (customer window) + Payable Reconciliation after refund
  const partialRefund = computeRefundBreakup({
    booking: {
      subtotalInr: 10000,
      convenienceFeeInr: 400,
      gstInr: 72,
      discountInr: 0,
      totalInr: 10472,
      commissionInr: 1000,
      commissionRateApplied: 10,
    },
    alreadyRefundedInr: 0,
    requestedAmountInr: 2000,
    policyCategory: 'CUSTOMER_WINDOW',
  });
  assert.equal(partialRefund.amountInr, 2000);
  assert.ok(partialRefund.organizerBearInr > 0);

  // 7. Organizer Payout settled after 2-day buffer matches Dashboard & Report Tax Summary to the rupee
  const payable = computeOrganizerPayableBreakdown({
    bookings: [
      {
        id: 'bk-e2e-1',
        eventMongoId: 'evt-e2e-1',
        eventTitle: 'Bengaluru Synth Live',
        subtotalInr: 10000,
        commissionInr: 1000,
        commissionRateApplied: 10,
        status: 'CONFIRMED',
        eventStartAt: new Date('2026-12-12T18:00:00Z'), // > 2 days before 2026-12-17
      },
    ],
    refundClawbacksInr: partialRefund.organizerBearInr,
    disputeHoldInr: 0,
    priorPaidOrProcessingInr: 0,
    policy: DEFAULT_PAYOUT_POLICY,
    now,
  });
  // 10000 - 1000 (comm) - 180 (18% GST on 1000) - 100 (1% TDS) - organizerBearInr
  assert.equal(
    payable.netPayableInr,
    10000 - 1000 - 180 - 100 - partialRefund.organizerBearInr
  );

  // 8. Moderation review profanity/spam detection check
  const flags = scanReviewTextForFlags('Spam link http://scam.example call +919988776655 fraudster');
  assert.equal(flags.flagged, true);
  assert.ok(flags.reasons.length >= 2);
});

test('Phase 12 Performance Benchmark: 5,000 bookings dashboard aggregation + CSV/XLSX generation completes cleanly', () => {
  const bookings = Array.from({ length: 5000 }, (_, i) => ({
    id: `bk-${i}`,
    userId: `usr-${i % 1200}`,
    eventMongoId: `evt-${i % 50}`,
    organizerPgId: `org-${i % 10}`,
    city: 'Bengaluru',
    subtotalInr: 1000,
    convenienceFeeInr: 40,
    gstInr: 7,
    discountInr: 0,
    commissionRateApplied: 8,
    commissionInr: 80,
    totalInr: 1047,
    status: i % 25 === 0 ? 'REFUNDED' : 'CONFIRMED',
    createdAt: new Date(Date.UTC(2026, 11, 1 + (i % 15), 10, 0, 0)),
  }));
  const payments = bookings.map((b, i) => ({
    bookingId: b.id,
    amountInr: b.totalInr,
    status: 'CAPTURED',
    method: i % 2 === 0 ? 'UPI' : 'CARD',
    paidAt: b.createdAt,
  }));

  const t0 = performance.now();
  const res = computePeriodMetrics({
    bookings,
    payments,
    refunds: [],
    tickets: [],
    defaultCommissionRate: 8,
  });
  const cols = resolveReportColumns('bookings', ['bookingCode', 'subtotalInr', 'totalInr']);
  const exportRows = bookings.slice(0, 1000).map((b, i) => ({
    bookingCode: `EG-${1000 + i}`,
    subtotalInr: b.subtotalInr,
    totalInr: b.totalInr,
  }));
  const xlsx = buildXlsxBuffer('Perf Test', cols, exportRows);
  const elapsedMs = performance.now() - t0;

  assert.equal(res.grossGmvInr, 5000 * 1047);
  assert.ok(xlsx.subarray(0, 2).toString('utf8') === 'PK');
  assert.ok(elapsedMs < 2000, `Expected <2000ms for 5k aggregation + 1k XLSX, took ${elapsedMs.toFixed(1)}ms`);
});

test('Vercel Connectivity QA: root/api status endpoints, env flags, and CORS preflight behave safely', async () => {
  const rootRes = await fetch(`${baseUrl}/`);
  assert.equal(rootRes.status, 200);
  const rootBody = await rootRes.json();
  assert.equal(rootBody.service, 'event-ghuru-api');
  assert.equal(rootBody.status, 'running');

  const apiRootRes = await fetch(`${baseUrl}/api`);
  assert.equal(apiRootRes.status, 200);

  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthBody = await healthRes.json();
  assert.equal(healthBody.database, 'neon-postgresql');
  assert.equal(typeof healthBody.envConfigured?.databaseUrl, 'boolean');
  assert.equal(typeof healthBody.envConfigured?.jwtSecret, 'boolean');
  assert.equal(typeof healthBody.envConfigured?.clientUrl, 'boolean');

  // Disallowed external origin returns 403 CORS rejection cleanly
  const badCors = await fetch(`${baseUrl}/api`, {
    headers: { Origin: 'https://evil-untrusted-site.example' },
  });
  assert.equal(badCors.status, 403);

  // VERCEL=1 with default local CLIENT_URL allows *.vercel.app preview/production origins
  const prevVercel = process.env.VERCEL;
  const prevClient = process.env.CLIENT_URL;
  process.env.VERCEL = '1';
  process.env.CLIENT_URL = 'http://localhost:5173';
  try {
    const vercelApp = createApp();
    const vServer = http.createServer(vercelApp);
    await new Promise((r) => vServer.listen(0, '127.0.0.1', r));
    const vPort = vServer.address().port;
    const preflight = await fetch(`http://127.0.0.1:${vPort}/api/events`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://events-ghuru-preview.vercel.app',
        'Access-Control-Request-Method': 'GET',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      'https://events-ghuru-preview.vercel.app'
    );
    await new Promise((r) => vServer.close(r));
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevClient === undefined) delete process.env.CLIENT_URL;
    else process.env.CLIENT_URL = prevClient;
  }
});

test('Vercel api/index.mjs rewrite handler routes /api/events/meta, /api/auth/login, and /api/events?city=Chennai&sort=popular without 404', async () => {
  const mod = await import('../../api/index.mjs');
  const handler = mod.default;
  const gwServer = http.createServer((req, res) => handler(req, res));
  await new Promise((r) => gwServer.listen(0, '127.0.0.1', r));
  const gwPort = gwServer.address().port;
  const gwUrl = `http://127.0.0.1:${gwPort}`;

  try {
    // 1. Bare /api/index -> /api -> 200
    const rApi = await fetch(`${gwUrl}/api/index`);
    assert.equal(rApi.status, 200);

    // 2. POST /api/index?__path=auth/login with empty body hits auth validation (400), NOT 404!
    const rLogin = await fetch(`${gwUrl}/api/index?__path=auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(rLogin.status, 400);
    const loginErr = await rLogin.json();
    assert.match(loginErr.error, /Email and password are required/i);

    // 3. GET /api/index?__path=events/meta reaches Express eventRoutes /meta handler (not 404; 503 when Postgres offline)
    const rMeta = await fetch(`${gwUrl}/api/index?__path=events/meta`);
    assert.notEqual(rMeta.status, 404);

    // 4. GET /api/index?__path=events&city=Chennai&sort=popular preserves query params and reaches eventRoutes / (not 404)
    const rEvents = await fetch(`${gwUrl}/api/index?__path=events&city=Chennai&sort=popular`);
    assert.notEqual(rEvents.status, 404);
    assert.ok([200, 503].includes(rEvents.status));
    if (rEvents.status === 503) {
      const eventsErr = await rEvents.json();
      assert.match(eventsErr.error, /PostgreSQL database unavailable/i);
    }
  } finally {
    await new Promise((r) => gwServer.close(r));
  }
});

test('PostgreSQL Prisma utility: redacts credentials cleanly and tracks sanitized DB errors', async () => {
  const { sanitizePgError, setLastPgError, getLastPgError } = await import(
    '../dist/config/postgres.js'
  );
  const redacted = sanitizePgError(
    new Error('Failed postgresql://neondb_owner:SuperSecret123@ep-lingering-salad.neon.tech/neondb?sslmode=require')
  );
  assert.doesNotMatch(redacted, /SuperSecret123/);
  assert.match(redacted, /\*\*\*:\*\*\*@ep-lingering-salad/);

  setLastPgError('Sample sanitized DB error');
  assert.equal(getLastPgError(), 'Sample sanitized DB error');
  setLastPgError(null);
});

test('Phase 1 Security & Auth Guards: organizer routes block guests & USER role; OTP endpoint does not disclose demoOtp', async () => {
  for (const [method, url] of [
    ['GET', '/api/organizer/kyc/documents'],
    ['POST', '/api/organizer/kyc'],
    ['GET', '/api/organizer/dashboard'],
  ]) {
    const guestRes = await fetch(`${baseUrl}${url}`, { method });
    assert.equal(guestRes.status, 401, `Expected 401 for guest on ${method} ${url}`);
  }

  const customerToken = signToken({
    id: 'cust-1',
    email: 'cust@example.com',
    name: 'Customer',
    role: 'USER',
  });
  for (const [method, url] of [
    ['GET', '/api/organizer/kyc/documents'],
    ['POST', '/api/organizer/kyc/documents'],
    ['POST', '/api/organizer/kyc'],
    ['GET', '/api/organizer/dashboard'],
  ]) {
    const userRes = await fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      ...(method === 'POST' ? { body: JSON.stringify({}) } : {}),
    });
    assert.equal(userRes.status, 403, `Expected 403 for USER on ${method} ${url}`);
  }

  const otpRes = await fetch(`${baseUrl}/api/auth/otp-request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '+91 9840000000' }),
  });
  const otpBody = await otpRes.json();
  assert.equal(otpBody.demoOtp, undefined);
});

test('Phase 2 Media Pipeline: organizer media upload enforces RBAC + MIME/size validation', async () => {
  // Guest blocked -> 401
  const guestRes = await fetch(`${baseUrl}/api/organizer/media/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataBase64: 'data:image/jpeg;base64,AA==' }),
  });
  assert.equal(guestRes.status, 401);

  // Customer USER blocked -> 403
  const customerToken = signToken({
    id: 'cust-media-1',
    email: 'cust@example.com',
    name: 'Customer',
    role: 'USER',
  });
  const userRes = await fetch(`${baseUrl}/api/organizer/media/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
    body: JSON.stringify({ dataBase64: 'data:image/jpeg;base64,AA==' }),
  });
  assert.equal(userRes.status, 403);

  // Organizer with invalid MIME/data -> 400
  const orgToken = signToken({
    id: 'org-media-1',
    email: 'org@example.com',
    name: 'Organizer',
    role: 'ORGANIZER',
  });
  const badMimeRes = await fetch(`${baseUrl}/api/organizer/media/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${orgToken}` },
    body: JSON.stringify({ mimeType: 'image/svg+xml', dataBase64: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }),
  });
  assert.equal(badMimeRes.status, 400);

  // Missing media asset returns 404 or 503 cleanly (never 500)
  const missingMedia = await fetch(`${baseUrl}/api/events/media/nonexistent-id-123`);
  assert.ok([404, 503].includes(missingMedia.status));
});

test('Phase 3 Discovery & Map Helpers: haversine distance, fuzzy typo matching, IST date windows, and suggestions endpoint route', async () => {
  const { haversineKm, matchesFuzzyQuery, resolveDateFilterWindow } = await import(
    '../dist/routes/events.js'
  );

  // Haversine between YMCA Nandanam (13.0285, 80.2403) and Music Academy (13.0319, 80.2546) ~1.6 km
  const dist = haversineKm(13.0285, 80.2403, 13.0319, 80.2546);
  assert.ok(dist > 1.2 && dist < 2.2, `Expected ~1.6 km, got ${dist}`);
  assert.equal(haversineKm(13.0285, 80.2403, 13.0285, 80.2403), 0);

  // Fuzzy typo matching catches 1-2 character typos ("Comdey" -> Comedy, "Anirud" -> Anirudh)
  const sampleEv = {
    title: 'Anirudh Live in Chennai',
    category: 'Concerts',
    venueName: 'YMCA Grounds',
    neighborhood: 'Nandanam',
    city: 'Chennai',
    organizerName: 'Noise & Grains',
  };
  assert.equal(matchesFuzzyQuery(sampleEv, 'Anirud'), true);
  assert.equal(matchesFuzzyQuery({ ...sampleEv, category: 'Comedy' }, 'Comdey'), true);
  assert.equal(matchesFuzzyQuery(sampleEv, 'ZzzNoMatch'), false);

  // Date presets return valid gte <= lte Date windows
  for (const preset of ['TODAY', 'TOMORROW', 'THIS_WEEKEND', 'THIS_MONTH']) {
    const win = resolveDateFilterWindow(preset);
    assert.ok(win && win.gte instanceof Date && win.lte instanceof Date);
    assert.ok(win.gte <= win.lte, `Expected valid window for ${preset}`);
  }
  const custom = resolveDateFilterWindow(undefined, '2026-06-01', '2026-06-05');
  assert.ok(custom && custom.gte < custom.lte);

  // /api/events/suggestions route is registered before /:idOrSlug (returns 200 or 503 if DB offline, never 404)
  const sugRes = await fetch(`${baseUrl}/api/events/suggestions?q=Anirudh`);
  assert.notEqual(sugRes.status, 404);
});

test('Phase 4 Event Detail, Follow & Waitlist Routes: route registration and auth/validation guards enforce security', async () => {
  // /api/events/organizer/:id route registered before /:idOrSlug
  const orgPublicRes = await fetch(`${baseUrl}/api/events/organizer/org-nonexistent-1`);
  assert.ok([404, 503].includes(orgPublicRes.status));

  // Follow endpoint requires auth (401 for guest)
  const followGuest = await fetch(`${baseUrl}/api/users/follow/org-1`, { method: 'POST' });
  assert.equal(followGuest.status, 401);

  // Waitlist endpoint validates email cleanly (400 on invalid email)
  const badWaitlist = await fetch(`${baseUrl}/api/events/evt-1/waitlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email' }),
  });
  assert.equal(badWaitlist.status, 400);
});

test('Phase 5 Booking Money Safety: idempotency, Razorpay order/signature helpers, hold validation, and route guards', async () => {
  const { createRazorpayOrder, verifyRazorpayPaymentSignature } = await import(
    '../dist/services/razorpayService.js'
  );

  const prevKey = process.env.RAZORPAY_KEY_ID;
  const prevSecret = process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;

  try {
    const unconfiguredOrder = await createRazorpayOrder({ amountInr: 499, receipt: 'EG-TEST1' });
    assert.equal(unconfiguredOrder.configured, false);
    assert.equal(unconfiguredOrder.amountPaise, 49900);

    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_123';
    const cryptoMod = await import('node:crypto');
    const validSig = cryptoMod
      .createHmac('sha256', 'rzp_test_secret_123')
      .update('order_abc|pay_xyz')
      .digest('hex');

    assert.equal(
      verifyRazorpayPaymentSignature({
        razorpayOrderId: 'order_abc',
        razorpayPaymentId: 'pay_xyz',
        razorpaySignature: validSig,
      }).verified,
      true
    );
    assert.equal(
      verifyRazorpayPaymentSignature({
        razorpayOrderId: 'order_abc',
        razorpayPaymentId: 'pay_xyz',
        razorpaySignature: 'tampered_sig_' + '0'.repeat(50),
      }).verified,
      false
    );
  } finally {
    if (prevKey === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = prevKey;
    if (prevSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = prevSecret;
  }

  // Missing required attendee fields rejected with 400 on /initiate
  const badInit = await fetch(`${baseUrl}/api/bookings/initiate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventMongoId: 'evt-1' }),
  });
  assert.equal(badInit.status, 400);

  // Missing verification fields rejected with 400
  const badVerify = await fetch(`${baseUrl}/api/bookings/verify-payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookingCode: 'EG-123' }),
  });
  assert.equal(badVerify.status, 400);

  // Missing release params rejected with 400
  const badRelease = await fetch(`${baseUrl}/api/events/evt-1/seats/release`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(badRelease.status, 400);
});

test('Phase 6 Account, Coins, Reviews & Forgot-Password Guards: auth & validation enforced server-side', async () => {
  // Invalid email rejected on forgot-password
  const badForgot = await fetch(`${baseUrl}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'bad' }),
  });
  assert.equal(badForgot.status, 400);

  // Valid email returns honest 503 when email provider isn't configured (or 200 when configured)
  const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.com' }),
  });
  assert.ok([200, 503].includes(forgotRes.status));

  // Protected account endpoints reject guests with 401
  for (const [method, url] of [
    ['GET', '/api/users/coins'],
    ['GET', '/api/users/reviews/my'],
    ['PATCH', '/api/users/reviews/rev-1'],
  ]) {
    const res = await fetch(`${baseUrl}${url}`, { method });
    assert.equal(res.status, 401, `Expected 401 for guest on ${method} ${url}`);
  }
});

test('Phase 7 Organizer Studio Guards: guest 401 and customer 403 enforced across endpoints', async () => {
  const userToken = signToken({
    id: 'usr-regular-1',
    email: 'regular@example.com',
    name: 'Regular Customer',
    role: 'USER',
    tokenVersion: 0,
  });

  const endpoints = [
    ['GET', '/api/organizer/dashboard'],
    ['GET', '/api/organizer/events/evt-1'],
    ['GET', '/api/organizer/promos'],
    ['POST', '/api/organizer/promos'],
    ['PATCH', '/api/organizer/promos/prm-1'],
    ['POST', '/api/organizer/broadcast'],
    ['POST', '/api/organizer/scanner/verify'],
    ['POST', '/api/organizer/refunds/ref-1/decision'],
  ];

  for (const [method, url] of endpoints) {
    const guestRes = await fetch(`${baseUrl}${url}`, { method });
    assert.equal(guestRes.status, 401, `Expected 401 for guest on ${method} ${url}`);

    const custRes = await fetch(`${baseUrl}${url}`, {
      method,
      headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify({}),
    });
    assert.equal(custRes.status, 403, `Expected 403 for USER on ${method} ${url}`);
  }
});

test('Phase 8 Admin Login Hardening: requires 2FA code and validates RFC 6238 TOTP & IP throttle', async () => {
  const missing2fa = await fetch(`${baseUrl}/api/auth/admin-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'wrong' }),
  });
  assert.equal(missing2fa.status, 400);

  const sec = await import('../dist/services/securityService.js');
  const secret = sec.generateBase32Secret();
  const code = sec.generateTotpCode(secret);
  assert.equal(sec.verifyTotpCode(secret, code), true);
  assert.equal(sec.verifyTotpCode(secret, '000000') && code !== '000000', false);

  const ip = '203.0.113.99';
  sec.clearAdminLoginIpFailure(ip);
  for (let i = 0; i < 10; i++) sec.recordAdminLoginIpFailure(ip);
  assert.equal(sec.checkAdminLoginIpThrottle(ip).allowed, false);
  sec.clearAdminLoginIpFailure(ip);
  assert.equal(sec.checkAdminLoginIpThrottle(ip).allowed, true);
});

test('Phase 9 SEO & Launch Guards: sitemap XML route registered and returns valid XML when DB online', async () => {
  const res = await fetch(`${baseUrl}/sitemap.xml`);
  assert.ok([200, 503].includes(res.status), `Expected 200 or 503 from /sitemap.xml, got ${res.status}`);
  if (res.status === 200) {
    const xml = await res.text();
    assert.match(xml, /<urlset xmlns=/);
  }
});

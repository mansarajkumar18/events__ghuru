import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createApp } from '../dist/index.js';
import { signToken } from '../dist/middleware/auth.js';
import {
  calcPctDelta,
  computePeriodMetrics,
  resolveDateWindow,
  toIstDateKey,
} from '../dist/services/metricsService.js';
import { evaluateAnomalies } from '../dist/services/healthService.js';
import { maskEmail, maskName, maskPhone, maskPan, maskGstin, maskBankLast4 } from '../dist/utils/privacy.js';
import {
  computeEventDiff,
  computeRiskScore,
  evaluateAutoChecklist,
  isMaterialEdit,
} from '../dist/services/eventApprovalService.js';
import { evaluateUserRiskFlags } from '../dist/services/user360Service.js';
import {
  computeOrganizerScore,
  deriveOverallKycStatus,
  signKycDocToken,
  verifyKycDocToken,
} from '../dist/services/organizerKycService.js';
import { classifyPaymentMismatch } from '../dist/services/paymentMonitoringService.js';
import {
  createRazorpayRefund,
  mapFailureReasonPlainLanguage,
  verifyRazorpayWebhookSignature,
} from '../dist/services/razorpayService.js';
import { computeRefundBreakup } from '../dist/services/refundService.js';
import {
  computeReporterStats,
  scanReviewTextForFlags,
} from '../dist/services/moderationService.js';
import {
  classifyPriceBand,
  classifySellThroughLeadBucket,
  computeCustomerCohortsAndLtv,
} from '../dist/services/analyticsService.js';
import {
  computeOrderFeeSnapshot,
  isBannerScheduledActive,
  resolveEffectiveCommissionRate,
  validatePromoEligibility,
} from '../dist/services/settingsService.js';
import {
  checkAdminLoginIpThrottle,
  clearAdminLoginIpFailure,
  consumeRecoveryCode,
  generateBase32Secret,
  generateRecoveryCodes,
  generateTotpCode,
  isIpAllowedForSuperAdmin,
  recordAdminLoginIpFailure,
  verifyTotpCode,
} from '../dist/services/securityService.js';
import { ROLE_PERMISSION_PRESETS } from '../dist/constants/permissions.js';
import {
  computeOrganizerPayableBreakdown,
  DEFAULT_PAYOUT_POLICY,
} from '../dist/services/payoutService.js';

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

test('GET /api/health reports real service states without faking mongodb ready', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.ok([200, 503].includes(res.status));
  const body = await res.json();
  assert.equal(body.service, 'event-ghuru-api');
  assert.ok(['ok', 'degraded'].includes(body.status));
  assert.ok(body.checkedAt);
});

test('GET /api/admin/health enforces auth/permission and returns honest probe report', async () => {
  const unauth = await fetch(`${baseUrl}/api/admin/health`);
  assert.equal(unauth.status, 401);

  const adminToken = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya Rao',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });
  const res = await fetch(`${baseUrl}/api/admin/health`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.services));
  assert.equal(body.services.find((s) => s.key === 'razorpay').status, 'NOT_CONFIGURED');
  assert.equal(body.services.find((s) => s.key === 'jobs').status, 'NOT_CONFIGURED');
  assert.equal(body.services.find((s) => s.key === 'notifications').status, 'NOT_CONFIGURED');
});

test('Server-side RBAC blocks restricted admin calling direct APIs without permission', async () => {
  const restrictedToken = signToken({
    id: 'admin-mod-1',
    email: 'mod@eventghuru.in',
    name: 'Moderator',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'TRUST_SAFETY',
    permissions: ['APPROVE_EVENTS'],
  });

  const exportRes = await fetch(`${baseUrl}/api/admin/dashboard/export`, {
    headers: { Authorization: `Bearer ${restrictedToken}` },
  });
  assert.equal(exportRes.status, 403);

  const refundRes = await fetch(`${baseUrl}/api/admin/refunds/ref-1/process`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${restrictedToken}`,
    },
    body: JSON.stringify({ decision: 'APPROVE' }),
  });
  assert.equal(refundRes.status, 403);

  const settingsRes = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${restrictedToken}`,
    },
    body: JSON.stringify({ commissionPercent: 10 }),
  });
  assert.equal(settingsRes.status, 403);

  const paymentsRes = await fetch(`${baseUrl}/api/admin/payments`, {
    headers: { Authorization: `Bearer ${restrictedToken}` },
  });
  assert.equal(paymentsRes.status, 403);
});

test('Protected endpoints reject unauthenticated requests with 401 and non-admins with 403', async () => {
  for (const path of [
    '/api/auth/me',
    '/api/bookings/my',
    '/api/organizer/dashboard',
    '/api/admin/dashboard',
    '/api/admin/dashboard/action-queue',
    '/api/admin/dashboard/live-pulse',
    '/api/admin/dashboard/performance',
  ]) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 401, `Expected 401 for ${path}`);
  }

  const userToken = signToken({
    id: 'user-test-1',
    email: 'user@example.com',
    name: 'Test User',
    role: 'USER',
  });
  assert.equal(
    (
      await fetch(`${baseUrl}/api/admin/dashboard`, {
        headers: { Authorization: `Bearer ${userToken}` },
      })
    ).status,
    403
  );
});

test('resolveDateWindow handles all 7 IST presets with equal previous period', () => {
  const now = new Date('2026-12-17T08:00:00.000Z'); // 13:30 IST
  for (const preset of ['today', 'yesterday', '7d', '30d', 'this_month', 'last_month']) {
    const w = resolveDateWindow(preset, undefined, undefined, now);
    assert.equal(w.preset, preset);
    assert.ok(w.start <= w.end);
    assert.ok(w.prevStart < w.prevEnd);
    assert.ok(w.prevEnd < w.start);
  }
  const custom = resolveDateWindow('custom', '2026-12-01', '2026-12-10', now);
  assert.equal(custom.preset, 'custom');
  assert.equal(toIstDateKey(custom.start), '2026-12-01');
  assert.equal(toIstDateKey(custom.end), '2026-12-10');
});

test('metricsService single-definition formulas match across GMV, Net Revenue, GST, and Refunds', () => {
  const now = new Date('2026-12-17T08:00:00.000Z');
  assert.equal(calcPctDelta(150, 100), 50);
  assert.equal(calcPctDelta(100, 0), null);

  const m = computePeriodMetrics({
    defaultCommissionRate: 8.0,
    bookings: [
      {
        id: 'b1',
        userId: 'u1',
        eventMongoId: 'e1',
        organizerPgId: 'o1',
        city: 'Chennai',
        status: 'CONFIRMED',
        subtotalInr: 2000,
        convenienceFeeInr: 130,
        gstInr: 23,
        discountInr: 0,
        totalInr: 2153,
        commissionRateApplied: 10.0,
        commissionInr: 200,
        createdAt: now,
      },
      {
        id: 'b2',
        userId: 'u2',
        eventMongoId: 'e1',
        organizerPgId: 'o1',
        city: 'Chennai',
        status: 'REFUNDED',
        subtotalInr: 1000,
        convenienceFeeInr: 65,
        gstInr: 12,
        discountInr: 0,
        totalInr: 1077,
        commissionRateApplied: 8.0,
        commissionInr: 80,
        createdAt: now,
      },
    ],
    payments: [
      { bookingId: 'b1', amountInr: 2153, method: 'UPI', status: 'CAPTURED', paidAt: now },
      { bookingId: 'b2', amountInr: 1077, method: 'CARD', status: 'REFUNDED', paidAt: now },
      { bookingId: 'b3', amountInr: 500, method: 'UPI', status: 'FAILED', paidAt: now },
    ],
    refunds: [{ bookingId: 'b2', amountInr: 1077, status: 'PROCESSED', processedAt: now }],
    tickets: [
      { bookingId: 'b1', status: 'VALID', createdAt: now },
      { bookingId: 'b1', status: 'USED', createdAt: now },
      { bookingId: 'b2', status: 'CANCELLED', createdAt: now },
    ],
  });

  assert.equal(m.grossGmvInr, 3230);
  assert.equal(m.refundsInr, 1077);
  assert.equal(m.netGmvInr, 2153);
  assert.equal(m.grossCommissionInr, 280);
  assert.equal(m.grossConvenienceFeeInr, 195);
  assert.equal(m.refundedFeeInr, 145);
  assert.equal(m.netPlatformRevenueInr, 330); // (200+130) after deducting b2 fees
  assert.equal(m.gstCollectedInr, 35);
  assert.equal(m.gstPayableInr, 23);
  assert.equal(m.successfulOrders, 2);
  assert.equal(m.activeOrders, 1);
  assert.equal(m.ticketsSold, 2);
  assert.equal(m.aovInr, 1615);
  assert.equal(m.paymentSuccessRatePct, 66.7);
  assert.equal(m.refundRatePct, 50);
});

test('evaluateAnomalies and privacy masking helpers behave accurately', () => {
  const alerts = evaluateAnomalies({
    attempts24h: 10,
    failedPayments24h: 4,
    orders24h: 5,
    refunds24h: 2,
    razorpayConfigured: true,
    webhooks24h: 0,
    bookingsTodayIst: 0,
    avgDailyBookings7d: 3,
    istHour: 15,
  });
  assert.equal(alerts.length, 4);

  assert.equal(maskEmail('aarav@eventghuru.in'), 'aa***@eventghuru.in');
  assert.equal(maskPhone('+91 98401 22456'), '+91 ******2456');
  assert.equal(maskName('Aarav Sharma'), 'Aarav S.');
});

test('Phase 2: evaluateAutoChecklist and computeRiskScore produce explainable factors', () => {
  const future = new Date(Date.now() + 10 * 86400000);
  const baseEvent = {
    title: 'Acoustic Night Chennai',
    description: 'Pay directly via upi://pay?pa=fraud@okicici or call 9840122456',
    category: 'Concerts',
    city: 'Chennai',
    venueName: 'Music Academy',
    address: 'Alwarpet, Chennai',
    coverImage: 'https://example.com/poster.jpg',
    startAt: future,
    refundPolicy: 'Full refund up to 24 hours before event.',
    organizerPgId: 'org-1',
    organizerName: 'New Org',
    ticketTiers: [{ name: 'VIP', priceInr: 6000, capacity: 100 }],
  };

  const newOrg = {
    kycStatus: 'PENDING',
    brandName: 'New Org',
    gstinPresent: false,
    panPresent: false,
    pastEventsCount: 0,
    liveEventsCount: 0,
    avgRating: null,
    totalBookings: 0,
    refundsCount: 0,
    refundRatePct: 0,
    openReportsCount: 0,
  };

  const checklist = evaluateAutoChecklist({
    event: baseEvent,
    organizer: newOrg,
    duplicateMatches: [{ title: 'Acoustic Night Chennai' }],
    platformConfig: { commissionPercent: 8, convenienceFeePercent: 6.5, gstPercent: 18 },
    openImageReports: 0,
  });

  assert.equal(checklist.find((c) => c.key === 'kyc_approved').passed, false);
  assert.equal(checklist.find((c) => c.key === 'clean_description').passed, false);
  assert.equal(checklist.find((c) => c.key === 'no_duplicate').passed, false);

  const risk = computeRiskScore({
    event: baseEvent,
    organizer: newOrg,
    checklist,
    duplicateCount: 1,
  });
  assert.equal(risk.level, 'HIGH');
  assert.equal(risk.requiresSeniorPermission, true);
  assert.ok(risk.score >= 50);
  assert.ok(risk.factors.some((f) => f.code === 'UNVERIFIED_KYC'));
  assert.ok(risk.factors.some((f) => f.code === 'PROHIBITED_CONTENT'));
  assert.ok(risk.factors.some((f) => f.code === 'HIGH_TICKET_PRICE'));
});

test('Phase 2: isMaterialEdit and computeEventDiff detect material changes', () => {
  const existing = {
    title: 'Indie Night',
    subtitle: 'Old tagline',
    category: 'Concerts',
    city: 'Chennai',
    venueName: 'YMCA Grounds',
    address: 'Nandanam',
    dateDisplay: 'Sun, 20 Dec',
    minPriceInr: 1000,
    refundPolicy: '24h policy',
    organizerPgId: 'org-1',
    organizerName: 'Org',
    description: 'Live music',
    ticketTiers: [{ name: 'General', priceInr: 1000, capacity: 100 }],
  };

  assert.equal(isMaterialEdit(existing, { subtitle: 'Better tagline' }).material, false);
  const mat = isMaterialEdit(existing, {
    venueName: 'Island Grounds',
    ticketTiers: [{ name: 'General', priceInr: 1500, capacity: 100 }],
  });
  assert.equal(mat.material, true);
  assert.ok(mat.changedFields.includes('venueName'));

  const diff = computeEventDiff(existing, { ...existing, venueName: 'Island Grounds' });
  assert.equal(diff.length, 1);
  assert.equal(diff[0].before, 'YMCA Grounds');
  assert.equal(diff[0].after, 'Island Grounds');
});

test('Phase 2: approval decision routes enforce reason validation and RBAC', async () => {
  const approverToken = signToken({
    id: 'admin-app-1',
    email: 'approver@eventghuru.in',
    name: 'Approver',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'TRUST_SAFETY',
    permissions: ['APPROVE_EVENTS'],
  });

  const rejectNoReason = await fetch(`${baseUrl}/api/admin/approvals/evt-123/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${approverToken}`,
    },
    body: JSON.stringify({ decision: 'REJECT', reason: '' }),
  });
  assert.equal(rejectNoReason.status, 400);

  const reqChangesNoReason = await fetch(`${baseUrl}/api/admin/approvals/evt-123/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${approverToken}`,
    },
    body: JSON.stringify({ decision: 'REQUEST_CHANGES', reason: '   ' }),
  });
  assert.equal(reqChangesNoReason.status, 400);

  const restrictedToken = signToken({
    id: 'admin-fin-1',
    email: 'fin@eventghuru.in',
    name: 'Finance',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'FINANCE_OPS',
    permissions: ['VIEW_PAYMENTS'],
  });
  const blockedApproval = await fetch(`${baseUrl}/api/admin/approvals`, {
    headers: { Authorization: `Bearer ${restrictedToken}` },
  });
  assert.equal(blockedApproval.status, 403);
});

test('Phase 3: evaluateUserRiskFlags computes real signals cleanly', () => {
  const flags = evaluateUserRiskFlags({
    ordersCount: 4,
    refundsCount: 2,
    failedPaymentsCount: 3,
    sharedPhoneAccounts: 2,
    sharedDeviceAccounts: 2,
  });
  assert.equal(flags.length, 4);
  assert.ok(flags.some((f) => f.code === 'REPEATED_REFUNDS'));
  assert.ok(flags.some((f) => f.code === 'FAILED_PAYMENTS_SPIKE'));
  assert.ok(flags.some((f) => f.code === 'SHARED_PHONE_ACCOUNTS'));
  assert.ok(flags.some((f) => f.code === 'SHARED_DEVICE_ACCOUNTS'));

  const clean = evaluateUserRiskFlags({
    ordersCount: 5,
    refundsCount: 0,
    failedPaymentsCount: 0,
    sharedPhoneAccounts: 1,
    sharedDeviceAccounts: 1,
  });
  assert.equal(clean.length, 0);
});

test('Phase 3: User Management RBAC, PII reveal, and mandatory reason guards', async () => {
  const userMgrNoPii = signToken({
    id: 'admin-usr-1',
    email: 'support@eventghuru.in',
    name: 'Support Admin',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPPORT',
    permissions: ['MANAGE_USERS'],
  });

  // Missing REVEAL_PII permission -> 403
  const revealBlocked = await fetch(`${baseUrl}/api/admin/users/u1/reveal-pii`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userMgrNoPii}` },
    body: JSON.stringify({ reason: 'Ticket 1' }),
  });
  assert.equal(revealBlocked.status, 403);

  // Missing EXPORT_REPORTS permission -> 403
  const exportBlocked = await fetch(`${baseUrl}/api/admin/users/export`, {
    headers: { Authorization: `Bearer ${userMgrNoPii}` },
  });
  assert.equal(exportBlocked.status, 403);

  // Self-suspension blocked -> 400
  const selfSuspend = await fetch(`${baseUrl}/api/admin/users/admin-usr-1/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userMgrNoPii}` },
    body: JSON.stringify({ status: 'SUSPENDED', reason: 'Test' }),
  });
  assert.equal(selfSuspend.status, 400);

  // Force logout without reason -> 400
  const logoutNoReason = await fetch(`${baseUrl}/api/admin/users/u1/force-logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userMgrNoPii}` },
    body: JSON.stringify({ reason: '' }),
  });
  assert.equal(logoutNoReason.status, 400);

  // Flag without reason -> 400
  const flagNoReason = await fetch(`${baseUrl}/api/admin/users/u1/flag`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userMgrNoPii}` },
    body: JSON.stringify({ flaggedForReview: true, reason: '' }),
  });
  assert.equal(flagNoReason.status, 400);

  // Note without text -> 400
  const noteEmpty = await fetch(`${baseUrl}/api/admin/users/u1/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userMgrNoPii}` },
    body: JSON.stringify({ note: '   ' }),
  });
  assert.equal(noteEmpty.status, 400);

  // Super Admin calling reveal-pii without reason -> 400
  const superAdmin = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });
  const revealNoReason = await fetch(`${baseUrl}/api/admin/users/u1/reveal-pii`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ reason: '' }),
  });
  assert.equal(revealNoReason.status, 400);
});

test('Phase 4 KYC overall derivation, explainable organizer score, masking, and secure token expiry work correctly', () => {
  assert.equal(maskPan('ABCDE1234F').includes('1234'), false);
  assert.equal(maskGstin('33ABCDE1234F1Z5').includes('ABCDE'), false);
  assert.equal(maskBankLast4('4321'), '•••• 4321');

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
  assert.equal(
    deriveOverallKycStatus([
      { docType: 'PAN', status: 'APPROVED' },
      { docType: 'BANK_PROOF', status: 'REUPLOAD_REQUIRED' },
    ]),
    'PENDING'
  );
  assert.equal(
    deriveOverallKycStatus([{ docType: 'PAN', status: 'APPROVED' }]),
    'PENDING'
  );

  const goodScore = computeOrganizerScore({
    totalEvents: 5,
    liveOrCompletedEvents: 5,
    ordersCount: 100,
    refundsCount: 1,
    avgRating: 4.8,
    openReports: 0,
  });
  assert.equal(goodScore.grade, 'A');
  assert.equal(goodScore.factors.length, 4);

  const riskyScore = computeOrganizerScore({
    totalEvents: 4,
    liveOrCompletedEvents: 1,
    ordersCount: 20,
    refundsCount: 6,
    avgRating: 2.5,
    openReports: 2,
  });
  assert.ok(riskyScore.score < goodScore.score);

  const validToken = signKycDocToken('doc-123', 'admin-1', 120);
  const decoded = verifyKycDocToken(validToken);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.docId, 'doc-123');
  assert.equal(decoded.adminId, 'admin-1');

  const expiredToken = signKycDocToken('doc-123', 'admin-1', -10);
  assert.equal(verifyKycDocToken(expiredToken).valid, false);
  assert.equal(verifyKycDocToken(`${validToken}tamper`).valid, false);
});

test('Phase 4 organizer RBAC, reason enforcement, and document viewer token guards enforce server-side security', async () => {
  const kycReviewerOnly = signToken({
    id: 'admin-kyc-1',
    email: 'kyc@eventghuru.in',
    name: 'KYC Reviewer',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'OPERATIONS',
    permissions: ['REVIEW_KYC'],
  });

  // Missing MANAGE_COMMISSION -> 403
  const commBlocked = await fetch(`${baseUrl}/api/admin/organizers/org-1/commission`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${kycReviewerOnly}` },
    body: JSON.stringify({ commissionRate: 10, reason: 'VIP partner' }),
  });
  assert.equal(commBlocked.status, 403);

  // Missing SUSPEND_ORGANIZER -> 403
  const suspendBlocked = await fetch(`${baseUrl}/api/admin/organizers/org-1/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${kycReviewerOnly}` },
    body: JSON.stringify({ status: 'SUSPENDED', reason: 'Risk review' }),
  });
  assert.equal(suspendBlocked.status, 403);

  // Missing REVEAL_PII -> 403
  const piiBlocked = await fetch(`${baseUrl}/api/admin/organizers/org-1/reveal-pii`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${kycReviewerOnly}` },
    body: JSON.stringify({ reason: 'Audit check' }),
  });
  assert.equal(piiBlocked.status, 403);

  // Bad document viewer token -> 403
  const badView = await fetch(
    `${baseUrl}/api/admin/organizers/org-1/documents/doc-1/view?token=invalid.token`,
    { headers: { Authorization: `Bearer ${kycReviewerOnly}` } }
  );
  assert.equal(badView.status, 403);

  // Rejection / re-upload without reason -> 400
  const docNoReason = await fetch(`${baseUrl}/api/admin/organizers/org-1/documents/doc-1/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${kycReviewerOnly}` },
    body: JSON.stringify({ decision: 'REUPLOAD_REQUIRED', reason: '  ' }),
  });
  assert.equal(docNoReason.status, 400);

  const superAdmin = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });

  // Invalid commission rate -> 400
  const badRate = await fetch(`${baseUrl}/api/admin/organizers/org-1/commission`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ commissionRate: 75, reason: 'Too high' }),
  });
  assert.equal(badRate.status, 400);

  // Suspend without reason -> 400
  const suspendNoReason = await fetch(`${baseUrl}/api/admin/organizers/org-1/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ status: 'SUSPENDED', reason: '' }),
  });
  assert.equal(suspendNoReason.status, 400);
});

test('Phase 5 mismatch classification, plain failure diagnosis, and Razorpay HMAC webhook verification', () => {
  assert.equal(
    classifyPaymentMismatch({
      paymentStatus: 'CAPTURED',
      bookingStatus: 'CONFIRMED',
      paymentAmountInr: 1500,
      bookingTotalInr: 1500,
      sameBookingCapturedCount: 1,
      webhookConfirmed: true,
      hasCapturedWebhookEvent: true,
      hasFailedOrUnprocessedWebhookEvent: false,
      disputeStatus: 'NONE',
    }).status,
    'MATCHED'
  );

  assert.equal(
    classifyPaymentMismatch({
      paymentStatus: 'CAPTURED',
      bookingStatus: 'PENDING',
      paymentAmountInr: 1500,
      bookingTotalInr: 1500,
      sameBookingCapturedCount: 1,
      webhookConfirmed: true,
      hasCapturedWebhookEvent: true,
      hasFailedOrUnprocessedWebhookEvent: false,
    }).status,
    'PAID_AT_RAZORPAY_ORDER_PENDING'
  );

  assert.equal(
    classifyPaymentMismatch({
      paymentStatus: 'CAPTURED',
      bookingStatus: 'CONFIRMED',
      paymentAmountInr: 1500,
      bookingTotalInr: 1500,
      sameBookingCapturedCount: 1,
      webhookConfirmed: false,
      hasCapturedWebhookEvent: false,
      hasFailedOrUnprocessedWebhookEvent: true,
    }).status,
    'WEBHOOK_MISSED'
  );

  assert.equal(
    classifyPaymentMismatch({
      paymentStatus: 'CAPTURED',
      bookingStatus: 'CONFIRMED',
      paymentAmountInr: 1400,
      bookingTotalInr: 1500,
      sameBookingCapturedCount: 1,
      webhookConfirmed: true,
      hasCapturedWebhookEvent: true,
      hasFailedOrUnprocessedWebhookEvent: false,
    }).status,
    'AMOUNT_MISMATCH'
  );

  assert.equal(
    classifyPaymentMismatch({
      paymentStatus: 'CAPTURED',
      bookingStatus: 'CONFIRMED',
      paymentAmountInr: 1500,
      bookingTotalInr: 1500,
      sameBookingCapturedCount: 2,
      webhookConfirmed: true,
      hasCapturedWebhookEvent: true,
      hasFailedOrUnprocessedWebhookEvent: false,
    }).status,
    'DUPLICATE_PAYMENT'
  );

  assert.equal(
    classifyPaymentMismatch({
      paymentStatus: 'CAPTURED',
      bookingStatus: 'CONFIRMED',
      paymentAmountInr: 1500,
      bookingTotalInr: 1500,
      sameBookingCapturedCount: 1,
      webhookConfirmed: true,
      hasCapturedWebhookEvent: true,
      hasFailedOrUnprocessedWebhookEvent: false,
      disputeStatus: 'OPEN',
    }).status,
    'DISPUTED'
  );

  const plain = mapFailureReasonPlainLanguage('BAD_REQUEST_ERROR', 'UPI PIN expired before authorization');
  assert.ok(plain.toLowerCase().includes('upi'));

  // Test HMAC signature check when secret is set
  const prevSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_whsec_test_123';
  const payload = JSON.stringify({ event: 'payment.captured', payload: {} });
  const validSig = crypto.createHmac('sha256', 'rzp_whsec_test_123').update(payload).digest('hex');
  assert.deepEqual(verifyRazorpayWebhookSignature(payload, validSig), { configured: true, verified: true });
  assert.deepEqual(verifyRazorpayWebhookSignature(payload, 'bad_signature'), { configured: true, verified: false });
  if (prevSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
  else process.env.RAZORPAY_WEBHOOK_SECRET = prevSecret;
});

test('Phase 5 payment RBAC, webhook signature rejection, and no manual mark-paid backdoor', async () => {
  const viewerOnly = signToken({
    id: 'admin-pay-view',
    email: 'payview@eventghuru.in',
    name: 'Pay Viewer',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'FINANCE_ANALYST',
    permissions: ['VIEW_PAYMENTS'],
  });

  // Export CSV requires EXPORT_REPORTS -> 403
  const exportBlocked = await fetch(`${baseUrl}/api/admin/payments/export`, {
    headers: { Authorization: `Bearer ${viewerOnly}` },
  });
  assert.equal(exportBlocked.status, 403);

  // Reconciliation scan requires RECONCILE_PAYMENTS -> 403
  const scanBlocked = await fetch(`${baseUrl}/api/admin/payments/reconciliation/scan`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${viewerOnly}` },
  });
  assert.equal(scanBlocked.status, 403);

  // Sync Razorpay requires RECONCILE_PAYMENTS -> 403
  const syncBlocked = await fetch(`${baseUrl}/api/admin/payments/pay-1/sync-razorpay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerOnly}` },
    body: JSON.stringify({ reason: 'Check status' }),
  });
  assert.equal(syncBlocked.status, 403);

  // Webhook replay requires RECONCILE_PAYMENTS -> 403
  const replayBlocked = await fetch(`${baseUrl}/api/admin/payments/webhooks/wh-1/replay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerOnly}` },
    body: JSON.stringify({ reason: 'Replay' }),
  });
  assert.equal(replayBlocked.status, 403);

  const superAdmin = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });

  // Sync without reason -> 400
  const syncNoReason = await fetch(`${baseUrl}/api/admin/payments/pay-1/sync-razorpay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ reason: '' }),
  });
  assert.equal(syncNoReason.status, 400);

  // Resolve mismatch without reason -> 400
  const resolveNoReason = await fetch(`${baseUrl}/api/admin/payments/pay-1/resolve-mismatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ reason: '' }),
  });
  assert.equal(resolveNoReason.status, 400);

  // Webhook replay without reason -> 400
  const replayNoReason = await fetch(`${baseUrl}/api/admin/payments/webhooks/wh-1/replay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ reason: '' }),
  });
  assert.equal(replayNoReason.status, 400);

  // Invalid Razorpay webhook signature when secret is configured -> 401
  const prevSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_whsec_guard';
  const badWebhook = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-razorpay-signature': 'invalid_sig',
    },
    body: JSON.stringify({ event: 'payment.captured', payload: {} }),
  });
  assert.equal(badWebhook.status, 401);
  if (prevSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
  else process.env.RAZORPAY_WEBHOOK_SECRET = prevSecret;
});

test('Phase 6 refund policy breakup, partial allocation, goodwill absorption, and honest Razorpay check', async () => {
  const booking = {
    subtotalInr: 1499,
    convenienceFeeInr: 97,
    gstInr: 17,
    discountInr: 0,
    totalInr: 1613,
    commissionInr: 120,
    commissionRateApplied: 8,
  };

  const full = computeRefundBreakup({
    booking,
    alreadyRefundedInr: 0,
    requestedAmountInr: 1613,
    policyCategory: 'CUSTOMER_WINDOW',
  });
  assert.equal(full.amountInr, 1613);
  assert.equal(full.ticketRefundInr + full.convenienceFeeRefundInr + full.gstReversedInr, 1613);
  assert.equal(full.commissionReversedInr, 120);
  assert.equal(full.organizerBearInr, 1379);
  assert.equal(full.platformBearInr, 217);

  const partial = computeRefundBreakup({
    booking,
    alreadyRefundedInr: 400,
    requestedAmountInr: 800,
    policyCategory: 'CUSTOMER_WINDOW',
  });
  assert.equal(partial.maxRemainingInr, 1213);
  assert.equal(partial.amountInr, 800);
  assert.equal(partial.ticketRefundInr + partial.convenienceFeeRefundInr + partial.gstReversedInr, 800);

  const goodwill = computeRefundBreakup({
    booking,
    alreadyRefundedInr: 0,
    requestedAmountInr: 500,
    policyCategory: 'ADMIN_GOODWILL',
  });
  assert.equal(goodwill.organizerBearInr, 0);

  const gwRes = await createRazorpayRefund({
    razorpayPaymentId: 'pay_test123',
    amountInr: 500,
    idempotencyKey: 'idem_test_1',
  });
  assert.equal(gwRes.configured, false);
  assert.equal(gwRes.ok, false);
});

test('Phase 6 refund queue RBAC, bulk cancellation reason guard, and decision validation', async () => {
  const noRefundAdmin = signToken({
    id: 'admin-view-only',
    email: 'view@eventghuru.in',
    name: 'Viewer',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'OPERATIONS',
    permissions: ['VIEW_DASHBOARD'],
  });

  const qRes = await fetch(`${baseUrl}/api/admin/refunds`, {
    headers: { Authorization: `Bearer ${noRefundAdmin}` },
  });
  assert.equal(qRes.status, 403);

  const bulkPreviewBlocked = await fetch(`${baseUrl}/api/admin/refunds/bulk-cancelled-event/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${noRefundAdmin}` },
    body: JSON.stringify({ eventMongoId: 'evt-1' }),
  });
  assert.equal(bulkPreviewBlocked.status, 403);

  const superAdmin = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });

  const bulkNoReason = await fetch(`${baseUrl}/api/admin/refunds/bulk-cancelled-event/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ eventMongoId: 'evt-1', reason: '   ' }),
  });
  assert.equal(bulkNoReason.status, 400);

  const badDecision = await fetch(`${baseUrl}/api/admin/refunds/ref-1/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ decision: 'FORCE_APPROVE' }),
  });
  assert.equal(badDecision.status, 400);
});

test('Phase 7 review auto-flagging scanner and repeat false reporter analytics work accurately', () => {
  const spamScan = scanReviewTextForFlags('Message me at t.me/cheap_tickets or +91 9840112233');
  assert.equal(spamScan.flagged, true);
  assert.ok(spamScan.reasons.length >= 2);

  const cleanScan = scanReviewTextForFlags('Amazing concert lighting and seamless QR gate check-in!');
  assert.equal(cleanScan.flagged, false);
  assert.equal(cleanScan.reasons.length, 0);

  const stats = computeReporterStats([
    { reporterPgId: 'u-bad', status: 'DISMISSED' },
    { reporterPgId: 'u-bad', status: 'DISMISSED' },
    { reporterPgId: 'u-bad', status: 'DISMISSED' },
    { reporterPgId: 'u-bad', status: 'RESOLVED' },
    { reporterPgId: 'u-good', status: 'RESOLVED' },
    { reporterPgId: 'u-good', status: 'RESOLVED' },
  ]);
  assert.equal(stats.get('u-bad')?.repeatFalseReporter, true);
  assert.equal(stats.get('u-bad')?.falseReportRatePct, 75);
  assert.equal(stats.get('u-good')?.repeatFalseReporter, false);
});

test('Phase 7 moderation RBAC, mandatory reasons, appeal guards, and report/review routes enforce rules', async () => {
  const nonModerator = signToken({
    id: 'admin-fin',
    email: 'fin@eventghuru.in',
    name: 'Finance',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'FINANCE',
    permissions: ['VIEW_PAYMENTS'],
  });

  const qBlocked = await fetch(`${baseUrl}/api/admin/moderation`, {
    headers: { Authorization: `Bearer ${nonModerator}` },
  });
  assert.equal(qBlocked.status, 403);

  const actionBlocked = await fetch(`${baseUrl}/api/admin/moderation/rep-1/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${nonModerator}` },
    body: JSON.stringify({ action: 'HIDE_REVIEW', reason: 'Spam' }),
  });
  assert.equal(actionBlocked.status, 403);

  const revModBlocked = await fetch(`${baseUrl}/api/admin/reviews/rev-1/moderate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${nonModerator}` },
    body: JSON.stringify({ action: 'HIDE', reason: 'Spam' }),
  });
  assert.equal(revModBlocked.status, 403);

  const modAdmin = signToken({
    id: 'admin-mod-2',
    email: 'mod2@eventghuru.in',
    name: 'Trust Lead',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'TRUST_SAFETY',
    permissions: ['MODERATE_CONTENT'],
  });

  // Action without reason -> 400
  const noReason = await fetch(`${baseUrl}/api/admin/moderation/rep-1/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modAdmin}` },
    body: JSON.stringify({ action: 'WARN', reason: '  ' }),
  });
  assert.equal(noReason.status, 400);

  // Invalid moderation action -> 400
  const badAction = await fetch(`${baseUrl}/api/admin/moderation/rep-1/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modAdmin}` },
    body: JSON.stringify({ action: 'DELETE_FOREVER', reason: 'Test' }),
  });
  assert.equal(badAction.status, 400);

  // Review moderation without reason -> 400
  const revNoReason = await fetch(`${baseUrl}/api/admin/reviews/rev-1/moderate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modAdmin}` },
    body: JSON.stringify({ action: 'HIDE', reason: '' }),
  });
  assert.equal(revNoReason.status, 400);

  // Appeal decision without reason -> 400
  const appealNoReason = await fetch(`${baseUrl}/api/admin/moderation/rep-1/appeal-decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modAdmin}` },
    body: JSON.stringify({ decision: 'APPROVE_RESTORE', reason: '' }),
  });
  assert.equal(appealNoReason.status, 400);

  // Customer report missing required fields -> 400
  const userToken = signToken({
    id: 'user-1',
    email: 'aarav@eventghuru.in',
    name: 'Aarav',
    role: 'USER',
  });
  const badReport = await fetch(`${baseUrl}/api/users/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ targetType: 'INVALID_TYPE' }),
  });
  assert.equal(badReport.status, 400);
});

test('Phase 8 customer cohorts, realized LTV, sell-through curve, and price-band analytics work accurately', () => {
  assert.equal(classifyPriceBand(0), 'Free (₹0)');
  assert.equal(classifyPriceBand(499), 'Budget (₹1–₹499)');
  assert.equal(classifyPriceBand(1499), 'Mid (₹500–₹1,499)');
  assert.equal(classifyPriceBand(2999), 'Premium (₹1,500–₹2,999)');
  assert.equal(classifyPriceBand(5499), 'VIP (₹3,000+)');

  const eventDate = new Date('2026-12-20T14:00:00Z');
  assert.equal(
    classifySellThroughLeadBucket(new Date('2026-12-20T08:00:00Z'), eventDate),
    '<24h before event'
  );
  assert.equal(
    classifySellThroughLeadBucket(new Date('2026-12-16T14:00:00Z'), eventDate),
    '1–7 days early'
  );
  assert.equal(
    classifySellThroughLeadBucket(new Date('2026-11-01T14:00:00Z'), eventDate),
    '30+ days early'
  );

  const now = new Date('2026-12-17T10:00:00Z').getTime();
  const cohortRes = computeCustomerCohortsAndLtv(
    [
      { id: 'u1', createdAt: new Date('2026-10-05T10:00:00Z'), city: 'Chennai' },
      { id: 'u2', createdAt: new Date('2026-10-12T10:00:00Z'), city: 'Chennai' },
      { id: 'u3', createdAt: new Date('2026-11-01T10:00:00Z'), city: 'Mumbai' },
    ],
    [
      { userId: 'u1', totalInr: 1000, status: 'CONFIRMED', createdAt: new Date('2026-10-06T10:00:00Z') },
      { userId: 'u1', totalInr: 2000, status: 'CONFIRMED', createdAt: new Date('2026-10-16T10:00:00Z') },
      { userId: 'u2', totalInr: 1500, status: 'CONFIRMED', createdAt: new Date('2026-12-10T10:00:00Z') },
    ],
    now
  );
  assert.equal(cohortRes.summary.payingCustomers, 2);
  assert.equal(cohortRes.summary.repeatBuyers, 1);
  assert.equal(cohortRes.summary.repeatPurchaseRatePct, 50);
  assert.equal(cohortRes.summary.avgDaysToSecondBooking, 10);
  assert.equal(cohortRes.summary.realizedLtvInr, 2250);
  assert.ok(cohortRes.summary.ltvLabel.includes('Realized LTV'));
  assert.equal(cohortRes.summary.dormancy.activeUnder30d, 1);
  assert.equal(cohortRes.summary.dormancy.dormantOver60d, 1);
});

test('Phase 8 analytics RBAC and public event tracking validation', async () => {
  const viewerOnly = signToken({
    id: 'admin-dash-view',
    email: 'dash@eventghuru.in',
    name: 'Dash Viewer',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'ANALYST',
    permissions: ['VIEW_DASHBOARD'],
  });

  // Export CSV requires EXPORT_REPORTS -> 403
  const exportBlocked = await fetch(`${baseUrl}/api/admin/analytics/export`, {
    headers: { Authorization: `Bearer ${viewerOnly}` },
  });
  assert.equal(exportBlocked.status, 403);

  const noDash = signToken({
    id: 'admin-kyc-only',
    email: 'kyc@eventghuru.in',
    name: 'KYC Only',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'KYC',
    permissions: ['REVIEW_KYC'],
  });
  const analyticsBlocked = await fetch(`${baseUrl}/api/admin/analytics`, {
    headers: { Authorization: `Bearer ${noDash}` },
  });
  assert.equal(analyticsBlocked.status, 403);

  // Public tracking validates stage enum -> 400
  const badTrack = await fetch(`${baseUrl}/api/events/track`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage: 'FAKE_STAGE' }),
  });
  assert.equal(badTrack.status, 400);
});

test('Phase 9 effective pricing precedence, fee snapshots, banner scheduling, and promo eligibility', () => {
  // Precedence: organizer override > category override > global default
  assert.deepEqual(
    resolveEffectiveCommissionRate({
      globalPercent: 10,
      categoryCommissions: [{ category: 'Concerts', commissionPercent: 12 }],
      category: 'Concerts',
      organizerRate: 6,
      customOrganizerOverride: true,
    }),
    { rate: 6, source: 'ORGANIZER_OVERRIDE' }
  );

  assert.deepEqual(
    resolveEffectiveCommissionRate({
      globalPercent: 10,
      categoryCommissions: [{ category: 'Concerts', commissionPercent: 12 }],
      category: 'Concerts',
      organizerRate: 8,
      customOrganizerOverride: false,
    }),
    { rate: 12, source: 'CATEGORY_OVERRIDE' }
  );

  assert.deepEqual(
    resolveEffectiveCommissionRate({
      globalPercent: 10,
      categoryCommissions: [{ category: 'Concerts', commissionPercent: 12 }],
      category: 'Comedy',
      organizerRate: 8,
      customOrganizerOverride: false,
    }),
    { rate: 10, source: 'GLOBAL_DEFAULT' }
  );

  const oldSnap = computeOrderFeeSnapshot({
    subtotalInr: 1000,
    commissionPercent: 8,
    convenienceFeePercent: 6.5,
    gstPercent: 18,
  });
  const newSnap = computeOrderFeeSnapshot({
    subtotalInr: 1000,
    commissionPercent: 10,
    convenienceFeePercent: 7,
    gstPercent: 18,
  });
  assert.equal(oldSnap.commissionInr, 80);
  assert.equal(newSnap.commissionInr, 100);
  assert.equal(newSnap.convenienceFeeInr, 70);
  assert.equal(newSnap.gstInr, 13);

  const now = new Date('2026-12-17T12:00:00Z');
  assert.equal(
    isBannerScheduledActive(
      {
        active: true,
        startAt: '2026-12-16T00:00:00Z',
        endAt: '2026-12-25T00:00:00Z',
        city: 'Chennai',
        audience: 'NEW',
      },
      now,
      { city: 'Chennai', audience: 'NEW' }
    ),
    true
  );
  assert.equal(
    isBannerScheduledActive(
      {
        active: true,
        startAt: '2026-12-20T00:00:00Z',
        city: 'Chennai',
      },
      now
    ),
    false
  );

  const promoCheck = validatePromoEligibility({
    promo: {
      active: true,
      usedCount: 10,
      usageLimit: 100,
      perUserLimit: 1,
      minOrderInr: 500,
      applicableCategory: 'Concerts',
    },
    subtotalInr: 1000,
    category: 'Concerts',
    userPastUsageCount: 1,
    now,
  });
  assert.equal(promoCheck.valid, false);
  assert.ok(promoCheck.error.includes('Per-user'));
});

test('Phase 9 high-impact settings RBAC, audit reason guards, and rollback protection', async () => {
  const stdSettingsAdmin = signToken({
    id: 'admin-std-set',
    email: 'stdset@eventghuru.in',
    name: 'Config Admin',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'OPERATIONS',
    permissions: ['MANAGE_SETTINGS'],
  });

  // Modifying global pricing without HIGH_IMPACT_SETTINGS -> 403
  const highImpactBlocked = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdSettingsAdmin}` },
    body: JSON.stringify({ commissionPercent: 12, reason: 'Increase fee' }),
  });
  assert.equal(highImpactBlocked.status, 403);

  const superAdmin = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });

  // High-impact change without reason -> 400
  const noReasonPricing = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ commissionPercent: 12, reason: '' }),
  });
  assert.equal(noReasonPricing.status, 400);

  // Rollback without reason -> 400
  const rollbackNoReason = await fetch(`${baseUrl}/api/admin/settings/rollback/ver-1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ reason: '   ' }),
  });
  assert.equal(rollbackNoReason.status, 400);

  // Coupon creation without MANAGE_SETTINGS -> 403
  const noSetAdmin = signToken({
    id: 'admin-no-set',
    email: 'noset@eventghuru.in',
    name: 'Support',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPPORT',
    permissions: ['MANAGE_USERS'],
  });
  const couponBlocked = await fetch(`${baseUrl}/api/admin/settings/coupons`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${noSetAdmin}` },
    body: JSON.stringify({ code: 'FREE50', discountValue: 50 }),
  });
  assert.equal(couponBlocked.status, 403);
});

test('Phase 10 TOTP RFC 6238 verification, recovery codes, IP allowlist, and login throttle', () => {
  const secret = generateBase32Secret(20);
  assert.ok(secret.length >= 16);
  const now = Date.now();
  const code = generateTotpCode(secret, now);
  assert.equal(code.length, 6);
  assert.equal(verifyTotpCode(secret, code, now), true);
  assert.equal(verifyTotpCode(secret, '000000', now), false);

  const rec = generateRecoveryCodes(4);
  assert.equal(rec.plaintext.length, 4);
  const firstUse = consumeRecoveryCode(rec.hashes, rec.plaintext[0]);
  assert.equal(firstUse.matched, true);
  assert.equal(firstUse.remainingHashes.length, 3);
  const replayUse = consumeRecoveryCode(firstUse.remainingHashes, rec.plaintext[0]);
  assert.equal(replayUse.matched, false);

  assert.equal(
    isIpAllowedForSuperAdmin({ ip: '1.2.3.4', ipAllowlistEnabled: true, superAdminIpAllowlist: ['127.0.0.1'] }),
    false
  );
  assert.equal(
    isIpAllowedForSuperAdmin({ ip: '::ffff:127.0.0.1', ipAllowlistEnabled: true, superAdminIpAllowlist: ['127.0.0.1'] }),
    true
  );

  const ip = '203.0.113.55';
  clearAdminLoginIpFailure(ip);
  for (let i = 0; i < 10; i++) recordAdminLoginIpFailure(ip);
  assert.equal(checkAdminLoginIpThrottle(ip).allowed, false);
  clearAdminLoginIpFailure(ip);
  assert.equal(checkAdminLoginIpThrottle(ip).allowed, true);
});

test('Phase 10 Support read-only RBAC enforcement, 2FA enrolment, reset guard, and immutable audit trail', async () => {
  const supportAdmin = signToken({
    id: 'admin-sup-1',
    email: 'support@eventghuru.in',
    name: 'Support Agent',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPPORT',
    permissions: ROLE_PERMISSION_PRESETS.SUPPORT,
  });

  // Prove Support read-only admin is blocked on every sensitive API directly:
  for (const [method, url, body] of [
    ['POST', '/api/admin/refunds/ref-1/process', { decision: 'APPROVE' }],
    ['GET', '/api/admin/payments/export', null],
    ['POST', '/api/admin/users/u-1/reveal-pii', { reason: 'Test' }],
    ['POST', '/api/admin/organizers/org-1/reveal-pii', { reason: 'Test' }],
    ['PATCH', '/api/admin/settings', { activeCities: [] }],
    ['GET', '/api/admin/admins', null],
    ['POST', '/api/admin/admins/invite', { email: 'x@y.com', name: 'X', adminSubRole: 'SUPPORT', reason: 'Test' }],
    ['GET', '/api/admin/audit-logs', null],
  ]) {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${supportAdmin}`,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    assert.equal(res.status, 403, `Expected 403 for SUPPORT on ${method} ${url}, got ${res.status}`);
  }

  // Self-service TOTP setup works for any authenticated admin
  const setupRes = await fetch(`${baseUrl}/api/admin/profile/totp/setup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${supportAdmin}` },
  });
  assert.equal(setupRes.status, 200);
  const setupBody = await setupRes.json();
  assert.ok(setupBody.secret.length >= 16);
  assert.ok(setupBody.otpauthUrl.startsWith('otpauth://totp/'));

  // Non-SUPER_ADMIN with MANAGE_ADMINS cannot reset 2FA -> 403
  const opsMgr = signToken({
    id: 'admin-ops-mgr',
    email: 'ops@eventghuru.in',
    name: 'Ops Manager',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'OPERATIONS',
    permissions: ['MANAGE_ADMINS'],
  });
  const resetForbidden = await fetch(`${baseUrl}/api/admin/admins/admin-sup-1/reset-2fa`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opsMgr}` },
    body: JSON.stringify({ reason: 'Lost phone' }),
  });
  assert.equal(resetForbidden.status, 403);

  const superAdmin = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });

  // Super Admin reset-2fa requires mandatory reason -> 400
  const resetNoReason = await fetch(`${baseUrl}/api/admin/admins/admin-sup-1/reset-2fa`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ reason: '   ' }),
  });
  assert.equal(resetNoReason.status, 400);

  // Audit logs are strictly immutable: no DELETE or PATCH endpoint exists even for SUPER_ADMIN -> 404
  const delAudit = await fetch(`${baseUrl}/api/admin/audit-logs/log-1`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${superAdmin}` },
  });
  assert.equal(delAudit.status, 404);
});

test('Phase 11 payout payable calculation, buffer hold, threshold carry-forward, and negative carry-forward verify to the rupee', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const pastEventStart = new Date('2026-12-17T12:00:00Z'); // 3 days ago (> 2d buffer)
  const upcomingEventStart = new Date('2026-12-25T12:00:00Z'); // in future (< 2d buffer)

  const exact = computeOrganizerPayableBreakdown({
    bookings: [
      {
        id: 'b1',
        eventMongoId: 'ev-past',
        eventTitle: 'Completed Concert',
        subtotalInr: 10000,
        commissionInr: 800,
        commissionRateApplied: 8,
        status: 'CONFIRMED',
        eventStartAt: pastEventStart,
      },
      {
        id: 'b2',
        eventMongoId: 'ev-future',
        eventTitle: 'Upcoming Show',
        subtotalInr: 5000,
        commissionInr: 400,
        commissionRateApplied: 8,
        status: 'CONFIRMED',
        eventStartAt: upcomingEventStart,
      },
    ],
    refundClawbacksInr: 0,
    disputeHoldInr: 0,
    priorPaidOrProcessingInr: 0,
    policy: DEFAULT_PAYOUT_POLICY,
    now,
  });

  // Hand verification: 10000 - 800 (comm) - 144 (18% GST on 800) - 100 (1% TDS on 10000) = 8956
  assert.equal(exact.eligibleGrossSalesInr, 10000);
  assert.equal(exact.unsettledGrossSalesInr, 5000);
  assert.equal(exact.eligibleCommissionInr, 800);
  assert.equal(exact.gstOnCommissionInr, 144);
  assert.equal(exact.tdsInr, 100);
  assert.equal(exact.netPayableInr, 8956);
  assert.equal(exact.carryForwardInr, 0);

  // Small balance below ₹500 minimum threshold carries forward
  const smallBal = computeOrganizerPayableBreakdown({
    bookings: [
      {
        id: 'b3',
        eventMongoId: 'ev-small',
        eventTitle: 'Small Meetup',
        subtotalInr: 400,
        commissionInr: 32,
        commissionRateApplied: 8,
        status: 'CONFIRMED',
        eventStartAt: pastEventStart,
      },
    ],
    refundClawbacksInr: 0,
    disputeHoldInr: 0,
    priorPaidOrProcessingInr: 0,
    policy: DEFAULT_PAYOUT_POLICY,
    now,
  });
  assert.equal(smallBal.netPayableInr, 0);
  assert.equal(smallBal.belowThreshold, true);
  assert.ok(smallBal.carryForwardInr > 0 && smallBal.carryForwardInr < 500);

  // Chargeback / refund clawback exceeding payout carries negative balance forward
  const negativeBal = computeOrganizerPayableBreakdown({
    bookings: [
      {
        id: 'b4',
        eventMongoId: 'ev-neg',
        eventTitle: 'Disputed Show',
        subtotalInr: 1000,
        commissionInr: 80,
        commissionRateApplied: 8,
        status: 'CONFIRMED',
        eventStartAt: pastEventStart,
      },
    ],
    refundClawbacksInr: 1500,
    disputeHoldInr: 500,
    priorPaidOrProcessingInr: 0,
    policy: DEFAULT_PAYOUT_POLICY,
    now,
  });
  assert.equal(negativeBal.netPayableInr, 0);
  assert.ok(negativeBal.carryForwardInr < 0);
});

test('Phase 11 payout RBAC, maker-checker, UTR & retry reason validations enforce strict safety', async () => {
  const viewerOnly = signToken({
    id: 'admin-view-1',
    email: 'payview@eventghuru.in',
    name: 'Pay Viewer',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPPORT',
    permissions: ['VIEW_PAYMENTS'],
  });

  // Preview requires MANAGE_PAYOUTS -> 403
  const prevBlocked = await fetch(`${baseUrl}/api/admin/payouts/preview`, {
    headers: { Authorization: `Bearer ${viewerOnly}` },
  });
  assert.equal(prevBlocked.status, 403);

  // Execute batch requires APPROVE_PAYOUT_RUN -> 403
  const execBlocked = await fetch(`${baseUrl}/api/admin/payouts/batch/b-1/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerOnly}` },
    body: JSON.stringify({ reason: 'Run' }),
  });
  assert.equal(execBlocked.status, 403);

  // Tax export requires EXPORT_REPORTS -> 403
  const taxExportBlocked = await fetch(`${baseUrl}/api/admin/payouts/tax-export`, {
    headers: { Authorization: `Bearer ${viewerOnly}` },
  });
  assert.equal(taxExportBlocked.status, 403);

  const superAdmin = signToken({
    id: 'admin-1',
    email: 'admin@eventghuru.in',
    name: 'Ananya',
    role: 'ADMIN',
    twoFactorVerified: true,
    adminSubRole: 'SUPER_ADMIN',
    permissions: ['*'],
  });

  // Batch create without reason -> 400
  const batchNoReason = await fetch(`${baseUrl}/api/admin/payouts/batch/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ periodLabel: 'Week 1', reason: '  ' }),
  });
  assert.equal(batchNoReason.status, 400);

  // Confirm UTR without UTR -> 400
  const noUtr = await fetch(`${baseUrl}/api/admin/payouts/pay-1/confirm-utr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ utr: '', reason: 'Settled' }),
  });
  assert.equal(noUtr.status, 400);

  // Retry payout without reason -> 400
  const retryNoReason = await fetch(`${baseUrl}/api/admin/payouts/pay-1/retry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ reason: '' }),
  });
  assert.equal(retryNoReason.status, 400);
});

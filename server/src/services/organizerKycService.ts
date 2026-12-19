import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { prisma } from '../config/postgres.js';
import { maskBankLast4, maskEmail, maskGstin, maskPan, maskPhone } from '../utils/privacy.js';
import { withMongoIds } from '../utils/prismaCompat.js';

export interface OrganizerListFilters {
  q?: string;
  kycStatus?: string;
  city?: string;
  category?: string;
  status?: string;
  payoutStatus?: string;
  minEvents?: number;
  minRevenue?: number;
  minRating?: number;
  sort?: string;
  page?: number;
  limit?: number;
}

export interface OrganizerScoreFactor {
  code: string;
  label: string;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface OrganizerScoreResult {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  factors: OrganizerScoreFactor[];
}

export function signKycDocToken(docId: string, adminId: string, ttlSeconds = 120): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ docId, adminId, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', env.jwtSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyKycDocToken(
  token: string
): { valid: boolean; docId?: string; adminId?: string; error?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, error: 'Malformed document token' };
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', env.jwtSecret).update(payload).digest('base64url');
  if (sig !== expected) return { valid: false, error: 'Invalid document token signature' };
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      docId: string;
      adminId: string;
      exp: number;
    };
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return { valid: false, error: 'Document access token expired' };
    }
    return { valid: true, docId: parsed.docId, adminId: parsed.adminId };
  } catch {
    return { valid: false, error: 'Corrupt document token' };
  }
}

export function deriveOverallKycStatus(
  docs: Array<{ docType: string; status: string }>
): 'PENDING' | 'VERIFIED' | 'REJECTED' {
  if (docs.length === 0) return 'PENDING';
  if (docs.some((d) => d.status === 'REJECTED')) return 'REJECTED';
  if (docs.some((d) => d.status === 'PENDING' || d.status === 'REUPLOAD_REQUIRED')) {
    return 'PENDING';
  }
  const requiredTypes = [
    'PAN',
    'BUSINESS_REGISTRATION',
    'ADDRESS_PROOF',
    'BANK_PROOF',
    'AUTHORISED_PERSON_ID',
  ];
  const approvedSet = new Set(docs.filter((d) => d.status === 'APPROVED').map((d) => d.docType));
  const allRequiredApproved = requiredTypes.every((t) => approvedSet.has(t));
  return allRequiredApproved ? 'VERIFIED' : 'PENDING';
}

export function computeOrganizerScore(params: {
  totalEvents: number;
  liveOrCompletedEvents: number;
  ordersCount: number;
  refundsCount: number;
  avgRating: number | null;
  openReports: number;
}): OrganizerScoreResult {
  const factors: OrganizerScoreFactor[] = [];

  // 1. Fulfilment (30 pts)
  const fulfilmentRatio =
    params.totalEvents > 0 ? params.liveOrCompletedEvents / params.totalEvents : 0;
  const fulfilmentPts = Math.round(fulfilmentRatio * 30);
  factors.push({
    code: 'FULFILMENT',
    label: 'Event Fulfilment',
    points: fulfilmentPts,
    maxPoints: 30,
    detail: `${params.liveOrCompletedEvents}/${params.totalEvents} submitted events live/approved`,
  });

  // 2. Refund Health (25 pts)
  const refundRatePct =
    params.ordersCount > 0 ? (params.refundsCount / params.ordersCount) * 100 : 0;
  const refundPts = Math.max(0, Math.round(25 * (1 - Math.min(100, refundRatePct) / 100)));
  factors.push({
    code: 'REFUND_HEALTH',
    label: 'Refund Rate Health',
    points: refundPts,
    maxPoints: 25,
    detail: `${refundRatePct.toFixed(1)}% refund rate (${params.refundsCount}/${params.ordersCount} orders)`,
  });

  // 3. Ratings (25 pts)
  const ratingPts =
    params.avgRating !== null ? Math.round((Math.min(5, params.avgRating) / 5) * 25) : 15;
  factors.push({
    code: 'RATINGS',
    label: 'Customer Ratings',
    points: ratingPts,
    maxPoints: 25,
    detail: params.avgRating !== null ? `${params.avgRating}/5.0 average rating` : 'No ratings yet (baseline 15/25)',
  });

  // 4. Moderation & Report Standing (20 pts)
  const reportPts = Math.max(0, 20 - params.openReports * 10);
  factors.push({
    code: 'REPORT_RESPONSE',
    label: 'Trust & Moderation Standing',
    points: reportPts,
    maxPoints: 20,
    detail: `${params.openReports} open moderation report(s)`,
  });

  const score = factors.reduce((s, f) => s + f.points, 0);
  const grade: 'A' | 'B' | 'C' | 'D' =
    score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D';

  return { score, grade, factors };
}

export async function queryAdminOrganizers(filters: OrganizerListFilters) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 15));

  const where: Record<string, unknown> = {};
  if (filters.kycStatus && ['PENDING', 'VERIFIED', 'REJECTED'].includes(filters.kycStatus)) {
    where.kycStatus = filters.kycStatus;
  }
  if (filters.city && filters.city !== 'All') where.city = filters.city;
  if (filters.category && filters.category !== 'All') where.categoryFocus = filters.category;
  if (filters.status && ['ACTIVE', 'SUSPENDED'].includes(filters.status)) {
    where.status = filters.status;
  }
  if (filters.q && filters.q.trim()) {
    const q = filters.q.trim();
    where.OR = [
      { id: { contains: q, mode: 'insensitive' } },
      { brandName: { contains: q, mode: 'insensitive' } },
      { legalName: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
      { user: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const [organizers, allEvents, bookingsByOrg] = await Promise.all([
    prisma.organizerProfile.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, city: true } },
        payouts: { orderBy: { createdAt: 'desc' }, take: 5 },
        documents: { select: { id: true, docType: true, status: true, expiresAt: true } },
      },
      orderBy: filters.sort === 'newest' ? { createdAt: 'desc' } : { submittedAt: 'asc' },
    }),
    prisma.event.findMany({
      select: { organizerPgId: true, status: true, ratingAvg: true, ratingCount: true },
    }),
    prisma.booking.groupBy({
      by: ['organizerPgId'],
      where: { status: { in: ['CONFIRMED', 'REFUNDED'] }, organizerPgId: { not: null } },
      _sum: { totalInr: true },
      _count: { _all: true },
    }),
  ]);

  const revMap = new Map(
    bookingsByOrg.map((r) => [r.organizerPgId || '', r._sum.totalInr ?? 0])
  );
  const nowMs = Date.now();

  let rows = organizers.map((org) => {
    const orgEvs = allEvents.filter((e) => e.organizerPgId === org.userId);
    const rated = orgEvs.filter((e) => (e.ratingCount || 0) > 0);
    const avgRating =
      rated.length > 0
        ? Number((rated.reduce((s, e) => s + (e.ratingAvg || 0), 0) / rated.length).toFixed(1))
        : null;
    const revenueInr = revMap.get(org.userId) ?? 0;
    const ageHours =
      org.kycStatus === 'PENDING'
        ? Math.max(0, Math.round((nowMs - new Date(org.submittedAt).getTime()) / 3600000))
        : 0;
    const slaSeverity = ageHours >= 24 ? 'CRITICAL' : ageHours >= 4 ? 'AGEING' : 'NORMAL';
    const latestPayoutStatus = org.payouts[0]?.status ?? 'NONE';
    const approvedDocs = org.documents.filter((d) => d.status === 'APPROVED').length;
    const expiringDocs = org.documents.filter(
      (d) => d.expiresAt && new Date(d.expiresAt).getTime() - nowMs < 30 * 86400000
    ).length;

    return {
      id: org.id,
      userId: org.userId,
      brandName: org.brandName,
      legalName: org.legalName,
      city: org.city,
      categoryFocus: org.categoryFocus,
      kycStatus: org.kycStatus,
      kycNotes: org.kycNotes,
      status: org.status,
      featuredBadge: org.featuredBadge,
      commissionRate: org.commissionRate,
      bankName: org.bankName,
      bankAccountLast4: maskBankLast4(org.bankAccountLast4),
      bankVerified: org.bankVerified,
      bankChangeAlert: org.bankChangeAlert,
      payoutHoldUntil: org.payoutHoldUntil,
      pan: maskPan(org.pan),
      gstin: maskGstin(org.gstin),
      submittedAt: org.submittedAt,
      ageHours,
      slaSeverity,
      eventsCount: orgEvs.length,
      liveEventsCount: orgEvs.filter((e) => e.status === 'LIVE').length,
      revenueInr,
      avgRating,
      latestPayoutStatus,
      docsSummary: { approved: approvedDocs, total: org.documents.length, expiring: expiringDocs },
      user: {
        id: org.user.id,
        name: org.user.name,
        email: maskEmail(org.user.email),
        phone: maskPhone(org.user.phone),
        city: org.user.city,
      },
    };
  });

  if (filters.payoutStatus && filters.payoutStatus !== 'All') {
    rows = rows.filter((r) => r.latestPayoutStatus === filters.payoutStatus);
  }
  if (filters.minEvents !== undefined && !Number.isNaN(filters.minEvents)) {
    rows = rows.filter((r) => r.eventsCount >= filters.minEvents!);
  }
  if (filters.minRevenue !== undefined && !Number.isNaN(filters.minRevenue)) {
    rows = rows.filter((r) => r.revenueInr >= filters.minRevenue!);
  }
  if (filters.minRating !== undefined && !Number.isNaN(filters.minRating)) {
    rows = rows.filter((r) => (r.avgRating ?? 0) >= filters.minRating!);
  }

  if (filters.sort === 'revenue_desc') rows.sort((a, b) => b.revenueInr - a.revenueInr);
  if (filters.sort === 'events_desc') rows.sort((a, b) => b.eventsCount - a.eventsCount);
  if (filters.sort === 'rating_desc') rows.sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0));

  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = rows.slice((page - 1) * limit, page * limit);

  return { organizers: paged, total, page, limit, totalPages };
}

export async function getOrganizer360(orgId: string, adminUserId: string) {
  const org = await prisma.organizerProfile.findUnique({
    where: { id: orgId },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, city: true, createdAt: true } },
      payouts: { orderBy: { createdAt: 'desc' } },
      documents: { orderBy: { docType: 'asc' } },
      notes: { orderBy: { createdAt: 'desc' } },
    },
  });

  if (!org) return null;

  const [events, bookings, refunds, openReports] = await Promise.all([
    prisma.event
      .findMany({
        where: { organizerPgId: org.userId },
        orderBy: { createdAt: 'desc' },
      })
      .then(withMongoIds),
    prisma.booking.findMany({
      where: { organizerPgId: org.userId },
      select: { id: true, totalInr: true, commissionInr: true, status: true, createdAt: true },
    }),
    prisma.refund.findMany({
      where: { booking: { organizerPgId: org.userId } },
      include: { booking: { select: { bookingCode: true, eventTitle: true } } },
      orderBy: { requestedAt: 'desc' },
    }),
    prisma.moderationReport
      .findMany({
        where: { organizerName: org.brandName },
        orderBy: { createdAt: 'desc' },
      })
      .then(withMongoIds),
  ]);

  const rated = events.filter((e) => (e.ratingCount || 0) > 0);
  const avgRating =
    rated.length > 0
      ? Number((rated.reduce((s, e) => s + (e.ratingAvg || 0), 0) / rated.length).toFixed(1))
      : null;

  const successfulOrders = bookings.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'REFUNDED'
  );
  const totalSalesInr = successfulOrders.reduce((s, b) => s + b.totalInr, 0);
  const totalCommissionInr = successfulOrders.reduce((s, b) => s + b.commissionInr, 0);
  const processedRefunds = refunds.filter((r) => r.status === 'PROCESSED');
  const openReportCount = openReports.filter((r) => r.status === 'OPEN').length;

  const score = computeOrganizerScore({
    totalEvents: events.length,
    liveOrCompletedEvents: events.filter((e) => e.status === 'LIVE' || e.status === 'SCHEDULED').length,
    ordersCount: successfulOrders.length,
    refundsCount: processedRefunds.length,
    avgRating,
    openReports: openReportCount,
  });

  const hasRazorpayX = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  const pennyDropStatus = hasRazorpayX
    ? org.bankVerified
      ? 'VERIFIED'
      : 'READY_TO_VERIFY'
    : 'Not configured (RazorpayX Fund Account Validation keys missing)';

  return {
    profile: {
      id: org.id,
      userId: org.userId,
      brandName: org.brandName,
      legalName: org.legalName,
      city: org.city,
      categoryFocus: org.categoryFocus,
      businessType: org.businessType,
      address: org.address,
      pan: maskPan(org.pan),
      gstin: maskGstin(org.gstin),
      bankName: org.bankName,
      bankHolderName: org.bankHolderName,
      bankAccountLast4: maskBankLast4(org.bankAccountLast4),
      ifsc: org.ifsc,
      bankVerified: org.bankVerified,
      pennyDropStatus,
      payoutHoldUntil: org.payoutHoldUntil,
      bankChangeAlert: org.bankChangeAlert,
      kycStatus: org.kycStatus,
      kycNotes: org.kycNotes,
      kycExpiresAt: org.kycExpiresAt,
      status: org.status,
      suspendedReason: org.suspendedReason,
      featuredBadge: org.featuredBadge,
      commissionRate: org.commissionRate,
      submittedAt: org.submittedAt,
      previousKycSnapshot: org.previousKycSnapshot,
      user: {
        id: org.user.id,
        name: org.user.name,
        email: maskEmail(org.user.email),
        phone: maskPhone(org.user.phone),
        city: org.user.city,
        createdAt: org.user.createdAt,
      },
    },
    metrics: {
      totalSalesInr,
      totalCommissionInr,
      ordersCount: successfulOrders.length,
      refundsCount: processedRefunds.length,
      refundsInr: processedRefunds.reduce((s, r) => s + r.amountInr, 0),
      avgRating,
      openReportCount,
    },
    score,
    events,
    refunds,
    reports: openReports,
    payouts: org.payouts,
    notes: org.notes,
    documents: org.documents.map((doc) => ({
      id: doc.id,
      docType: doc.docType,
      label: doc.label,
      documentNumber: doc.documentNumber ? maskPan(doc.documentNumber) : null,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      status: doc.status,
      rejectionReason: doc.rejectionReason,
      expiresAt: doc.expiresAt,
      reviewedBy: doc.reviewedBy,
      reviewedAt: doc.reviewedAt,
      previousVersionJson: doc.previousVersionJson,
      updatedAt: doc.updatedAt,
      // Short-lived (120s) signed access token; never a public URL!
      secureViewToken: signKycDocToken(doc.id, adminUserId, 120),
    })),
  };
}

export function renderPrivateDocumentSvg(params: {
  brandName: string;
  legalName: string;
  docType: string;
  label: string;
  documentNumber?: string | null;
  fileName: string;
}): string {
  const esc = (v: string) =>
    v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="680" height="400" viewBox="0 0 680 400">
    <rect width="680" height="400" fill="#F7F7FB" rx="16"/>
    <rect x="20" y="20" width="640" height="360" fill="#FFFFFF" stroke="#E6E8F0" stroke-width="2" rx="12"/>
    <rect x="20" y="20" width="640" height="64" fill="#0B1026" rx="12"/>
    <text x="44" y="58" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="20" font-weight="bold">EVENT GHURU • PRIVATE KYC DOCUMENT</text>
    <text x="44" y="124" fill="#7C3AED" font-family="Arial, sans-serif" font-size="14" font-weight="bold">TYPE: ${esc(params.docType)} — ${esc(params.label)}</text>
    <text x="44" y="162" fill="#12142B" font-family="Arial, sans-serif" font-size="18" font-weight="bold">Legal Entity: ${esc(params.legalName)}</text>
    <text x="44" y="196" fill="#12142B" font-family="Arial, sans-serif" font-size="16">Brand Name: ${esc(params.brandName)}</text>
    <text x="44" y="232" fill="#12142B" font-family="Arial, sans-serif" font-size="16">Reference / ID: ${esc(params.documentNumber || 'On file')}</text>
    <text x="44" y="268" fill="#667085" font-family="Arial, sans-serif" font-size="14">Stored File: ${esc(params.fileName)}</text>
    <text x="44" y="340" fill="#667085" font-family="Arial, sans-serif" font-size="12">Confidential • Access Audited &amp; Token-Restricted</text>
  </svg>`;
}

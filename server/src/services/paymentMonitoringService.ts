import { prisma } from '../config/postgres.js';
import { maskEmail, maskName, maskPhone } from '../utils/privacy.js';
import { withMongoId } from '../utils/prismaCompat.js';
import { computePeriodMetrics, resolveDateWindow } from './metricsService.js';
import { shouldExcludeDemoData } from './catalogDefinition.js';
import {
  fetchRazorpayOrderPayments,
  fetchRazorpayPaymentById,
  isRazorpayConfigured,
  isRazorpayWebhookSecretConfigured,
  mapFailureReasonPlainLanguage,
} from './razorpayService.js';
import { processRazorpayWebhookPayload } from '../routes/webhooks.js';

export interface PaymentListFilters {
  q?: string;
  status?: string;
  method?: string;
  city?: string;
  category?: string;
  range?: string;
  from?: string;
  to?: string;
  minAmount?: number;
  maxAmount?: number;
  failureReason?: string;
  reconciliationStatus?: string;
  sort?: string;
  page?: number;
  limit?: number;
}

export function classifyPaymentMismatch(params: {
  paymentStatus: string;
  bookingStatus: string;
  paymentAmountInr: number;
  bookingTotalInr: number;
  sameBookingCapturedCount: number;
  webhookConfirmed: boolean;
  hasCapturedWebhookEvent: boolean;
  hasFailedOrUnprocessedWebhookEvent: boolean;
  disputeStatus?: string | null;
}): {
  status:
    | 'MATCHED'
    | 'PAID_AT_RAZORPAY_ORDER_PENDING'
    | 'WEBHOOK_MISSED'
    | 'AMOUNT_MISMATCH'
    | 'DUPLICATE_PAYMENT'
    | 'DISPUTED';
  notes: string | null;
} {
  if (params.sameBookingCapturedCount > 1) {
    return {
      status: 'DUPLICATE_PAYMENT',
      notes: `${params.sameBookingCapturedCount} captured payments linked to the same booking.`,
    };
  }
  if (params.disputeStatus === 'OPEN' || params.disputeStatus === 'UNDER_REVIEW') {
    return {
      status: 'DISPUTED',
      notes: `Active Razorpay dispute/chargeback (${params.disputeStatus}).`,
    };
  }
  if (params.paymentStatus === 'CAPTURED' && params.paymentAmountInr !== params.bookingTotalInr) {
    return {
      status: 'AMOUNT_MISMATCH',
      notes: `Captured ₹${params.paymentAmountInr} differs from booking total ₹${params.bookingTotalInr}.`,
    };
  }
  if (
    (params.paymentStatus === 'CAPTURED' && params.bookingStatus === 'PENDING') ||
    (params.paymentStatus === 'PENDING' && params.hasCapturedWebhookEvent)
  ) {
    return {
      status: 'PAID_AT_RAZORPAY_ORDER_PENDING',
      notes: 'Gateway capture recorded while booking remains PENDING confirmation.',
    };
  }
  if (
    (params.paymentStatus === 'CAPTURED' && !params.webhookConfirmed && !params.hasCapturedWebhookEvent) ||
    (params.paymentStatus === 'PENDING' && params.hasFailedOrUnprocessedWebhookEvent)
  ) {
    return {
      status: 'WEBHOOK_MISSED',
      notes: 'Missing confirmed payment.captured webhook confirmation.',
    };
  }
  return { status: 'MATCHED', notes: null };
}

async function fetchMatchingPaymentsScope(filters: PaymentListFilters) {
  const window = resolveDateWindow(filters.range, filters.from, filters.to);
  const excludeDemo = await shouldExcludeDemoData();

  const [allEvents, organizers] = await Promise.all([
    prisma.event.findMany({
      where: excludeDemo ? { isDemo: false } : undefined,
      select: { id: true, title: true, category: true, city: true, organizerPgId: true },
    }),
    prisma.organizerProfile.findMany({
      where: excludeDemo ? { isDemo: false } : undefined,
      select: { userId: true, id: true, brandName: true },
    }),
  ]);

  const eventMap = new Map(allEvents.map((e) => [e.id, e]));
  const orgByUserId = new Map(organizers.map((o) => [o.userId, o]));

  const where: Record<string, unknown> = {
    paidAt: { gte: window.start, lte: window.end },
    ...(excludeDemo ? { isDemo: false } : {}),
  };
  if (filters.status && ['CAPTURED', 'PENDING', 'FAILED', 'REFUNDED'].includes(filters.status)) {
    where.status = filters.status;
  }
  if (filters.method && ['UPI', 'CARD', 'NETBANKING', 'WALLET'].includes(filters.method)) {
    where.method = filters.method;
  }
  if (filters.reconciliationStatus && filters.reconciliationStatus !== 'ALL') {
    if (filters.reconciliationStatus === 'MISMATCH') {
      where.reconciliationStatus = { notIn: ['MATCHED', 'RESOLVED'] };
    } else if (
      [
        'MATCHED',
        'PAID_AT_RAZORPAY_ORDER_PENDING',
        'WEBHOOK_MISSED',
        'AMOUNT_MISMATCH',
        'DUPLICATE_PAYMENT',
        'DISPUTED',
        'RESOLVED',
      ].includes(filters.reconciliationStatus)
    ) {
      where.reconciliationStatus = filters.reconciliationStatus;
    }
  }
  if (filters.minAmount !== undefined && !Number.isNaN(filters.minAmount)) {
    where.amountInr = { ...(where.amountInr as object), gte: filters.minAmount };
  }
  if (filters.maxAmount !== undefined && !Number.isNaN(filters.maxAmount)) {
    where.amountInr = { ...(where.amountInr as object), lte: filters.maxAmount };
  }

  const orderBy =
    filters.sort === 'paidAt_asc'
      ? { paidAt: 'asc' as const }
      : filters.sort === 'amount_desc'
        ? { amountInr: 'desc' as const }
        : filters.sort === 'amount_asc'
          ? { amountInr: 'asc' as const }
          : { paidAt: 'desc' as const };

  const rawPayments = await prisma.payment.findMany({
    where,
    include: {
      booking: {
        include: {
          refunds: { select: { id: true, amountInr: true, status: true, processedAt: true } },
          tickets: { select: { id: true, status: true, createdAt: true } },
        },
      },
      user: { select: { id: true, name: true, email: true, phone: true } },
    },
    orderBy,
  });

  const qLower = filters.q?.trim().toLowerCase() || '';
  const failureFilter = filters.failureReason?.trim().toLowerCase() || '';

  const filtered = rawPayments.filter((p) => {
    const ev = eventMap.get(p.booking.eventMongoId);
    const org = p.booking.organizerPgId ? orgByUserId.get(p.booking.organizerPgId) : undefined;

    if (filters.city && filters.city !== 'All' && p.booking.city !== filters.city) return false;
    if (filters.category && filters.category !== 'All' && ev?.category !== filters.category) return false;

    if (failureFilter) {
      const hay = `${p.failureCode || ''} ${p.failureReason || ''} ${p.plainFailureReason || ''}`.toLowerCase();
      if (!hay.includes(failureFilter)) return false;
    }

    if (qLower) {
      const searchFields = [
        p.id,
        p.txnRef,
        p.razorpayOrderId || '',
        p.razorpayPaymentId || '',
        p.utrReference || '',
        p.booking.id,
        p.booking.bookingCode,
        p.booking.eventTitle,
        p.booking.userId || '',
        p.booking.attendeeName,
        p.booking.attendeeEmail,
        p.booking.organizerPgId || '',
        org?.brandName || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!searchFields.includes(qLower)) return false;
    }
    return true;
  });

  return { filtered, eventMap, orgByUserId, window };
}

export async function queryAdminPayments(filters: PaymentListFilters) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(100, Math.max(1, filters.limit || 25));

  const { filtered, eventMap, orgByUserId, window } = await fetchMatchingPaymentsScope(filters);

  // Deduplicate bookings & refunds for exact single-definition totals reconciling with Dashboard
  const uniqueBookingsMap = new Map<string, (typeof filtered)[0]['booking']>();
  for (const p of filtered) {
    if (!uniqueBookingsMap.has(p.booking.id)) {
      uniqueBookingsMap.set(p.booking.id, p.booking);
    }
  }
  const uniqueBookings = Array.from(uniqueBookingsMap.values());
  const uniqueRefunds = uniqueBookings.flatMap((b) =>
    b.refunds.map((r) => ({
      bookingId: b.id,
      amountInr: r.amountInr,
      status: r.status,
      processedAt: r.processedAt,
    }))
  );
  const uniqueTickets = uniqueBookings.flatMap((b) =>
    b.tickets.map((t) => ({
      bookingId: b.id,
      status: t.status,
      createdAt: t.createdAt,
    }))
  );

  const metrics = computePeriodMetrics({
    bookings: uniqueBookings,
    payments: filtered.map((p) => ({
      bookingId: p.bookingId,
      amountInr: p.amountInr,
      method: p.method,
      status: p.status,
      paidAt: p.paidAt,
    })),
    refunds: uniqueRefunds,
    tickets: uniqueTickets,
    defaultCommissionRate: 8,
  });

  const totalsRow = {
    orders: metrics.successfulOrders,
    gmvInr: metrics.grossGmvInr,
    feesInr: metrics.grossCommissionInr + metrics.grossConvenienceFeeInr,
    commissionInr: metrics.grossCommissionInr,
    convenienceFeeInr: metrics.grossConvenienceFeeInr,
    gstInr: metrics.gstCollectedInr,
    refundsInr: metrics.refundsInr,
    netRevenueInr: metrics.netPlatformRevenueInr,
    attemptedCount: filtered.length,
    paymentSuccessRatePct: metrics.paymentSuccessRatePct,
  };

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = filtered.slice((page - 1) * limit, page * limit);

  const rows = paged.map((p) => {
    const ev = eventMap.get(p.booking.eventMongoId);
    const org = p.booking.organizerPgId ? orgByUserId.get(p.booking.organizerPgId) : undefined;
    const processedRefund = p.booking.refunds
      .filter((r) => r.status === 'PROCESSED')
      .reduce((s, r) => s + r.amountInr, 0);

    return {
      id: p.id,
      txnRef: p.txnRef,
      razorpayOrderId: p.razorpayOrderId,
      razorpayPaymentId: p.razorpayPaymentId,
      utrReference: p.utrReference,
      method: p.method,
      provider: p.provider,
      bankCode: p.bankCode,
      amountInr: p.amountInr,
      status: p.status,
      isSimulated: p.isSimulated || Boolean(p.razorpayPaymentId?.startsWith('pay_sandbox_')) || p.provider.toLowerCase().includes('simulated'),
      isDemo: p.isDemo,
      failureCode: p.failureCode,
      plainFailureReason: p.plainFailureReason,
      reconciliationStatus: p.reconciliationStatus,
      disputeStatus: p.disputeStatus,
      disputeEvidenceDueAt: p.disputeEvidenceDueAt,
      webhookConfirmedAt: p.webhookConfirmedAt,
      attemptNumber: p.attemptNumber,
      paidAt: p.paidAt,
      refundedInr: processedRefund,
      booking: {
        id: p.booking.id,
        bookingCode: p.booking.bookingCode,
        eventMongoId: p.booking.eventMongoId,
        eventTitle: p.booking.eventTitle,
        category: ev?.category ?? 'Events',
        city: p.booking.city,
        organizerPgId: p.booking.organizerPgId,
        organizerBrand: org?.brandName ?? null,
        attendeeName: maskName(p.booking.attendeeName),
        attendeeEmail: maskEmail(p.booking.attendeeEmail),
        status: p.booking.status,
        totalInr: p.booking.totalInr,
      },
    };
  });

  const cities = Array.from(new Set(Array.from(eventMap.values()).map((e) => e.city))).sort();
  const categories = Array.from(new Set(Array.from(eventMap.values()).map((e) => e.category))).sort();

  return {
    payments: rows,
    totalsRow,
    total,
    page,
    limit,
    totalPages,
    window: {
      start: window.start.toISOString(),
      end: window.end.toISOString(),
    },
    filtersMeta: { cities, categories },
  };
}

export async function getPaymentDetail(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      booking: {
        include: {
          tickets: true,
          refunds: { orderBy: { requestedAt: 'desc' } },
          payments: { orderBy: { paidAt: 'asc' } },
        },
      },
      user: { select: { id: true, name: true, email: true, phone: true } },
    },
  });
  if (!payment) return null;

  const [ev, organizerProfile, webhooks] = await Promise.all([
    prisma.event
      .findUnique({
        where: { id: payment.booking.eventMongoId },
        select: { id: true, title: true, category: true, city: true, venueName: true, slug: true },
      })
      .then((r) => (r ? withMongoId(r) : null)),
    payment.booking.organizerPgId
      ? prisma.organizerProfile.findUnique({
          where: { userId: payment.booking.organizerPgId },
          include: { payouts: { orderBy: { createdAt: 'desc' }, take: 3 } },
        })
      : Promise.resolve(null),
    prisma.webhookEvent.findMany({
      where: {
        OR: [
          { paymentId: payment.id },
          ...(payment.razorpayOrderId ? [{ razorpayOrderId: payment.razorpayOrderId }] : []),
          ...(payment.razorpayPaymentId ? [{ razorpayPaymentId: payment.razorpayPaymentId }] : []),
          { bookingCode: payment.booking.bookingCode },
        ],
      },
      orderBy: { receivedAt: 'asc' },
    }),
  ]);

  const b = payment.booking;
  const organizerPayableInr = Math.max(0, b.subtotalInr - b.discountInr - b.commissionInr);

  const timeline: Array<{
    key: string;
    label: string;
    status: 'DONE' | 'PENDING' | 'FAILED' | 'WARNING';
    timestamp: string | null;
    detail: string;
  }> = [
    {
      key: 'ORDER_CREATED',
      label: 'Order Created',
      status: 'DONE',
      timestamp: b.createdAt.toISOString(),
      detail: `Booking ${b.bookingCode} initialized for ${b.eventTitle}`,
    },
    {
      key: 'PAYMENT_ATTEMPTED',
      label: `Payment Attempt #${payment.attemptNumber}`,
      status: payment.status === 'FAILED' ? 'FAILED' : 'DONE',
      timestamp: payment.paidAt.toISOString(),
      detail: `${payment.provider} (${payment.method})${payment.bankCode ? ` • Bank ${payment.bankCode}` : ''}`,
    },
    {
      key: 'GATEWAY_RESPONSE',
      label: 'Razorpay Gateway Response',
      status:
        payment.status === 'CAPTURED' || payment.status === 'REFUNDED'
          ? 'DONE'
          : payment.status === 'FAILED'
            ? 'FAILED'
            : 'PENDING',
      timestamp: payment.paidAt.toISOString(),
      detail:
        payment.status === 'FAILED'
          ? payment.plainFailureReason ||
            mapFailureReasonPlainLanguage(payment.failureCode, payment.failureReason)
          : `Status: ${payment.status} • Ref: ${payment.razorpayPaymentId || payment.txnRef}`,
    },
    {
      key: 'WEBHOOK_RECEIVED',
      label: 'Razorpay Webhook Confirmation',
      status:
        webhooks.some((w) => w.status === 'PROCESSED') || payment.webhookConfirmedAt
          ? 'DONE'
          : webhooks.some((w) => w.status === 'FAILED' || w.status === 'ORPHAN_NO_MATCH')
            ? 'WARNING'
            : 'PENDING',
      timestamp:
        webhooks[webhooks.length - 1]?.receivedAt.toISOString() ??
        payment.webhookConfirmedAt?.toISOString() ??
        null,
      detail:
        webhooks.length > 0
          ? `${webhooks.length} webhook event(s) logged (${webhooks.map((w) => `${w.eventType}:${w.status}`).join(', ')})`
          : payment.webhookConfirmedAt
            ? 'Confirmed synchronously via gateway signature'
            : 'No Razorpay webhook received yet',
    },
    {
      key: 'TICKET_ISSUED',
      label: 'Tickets Issued',
      status: b.tickets.length > 0 ? 'DONE' : b.status === 'CONFIRMED' ? 'WARNING' : 'PENDING',
      timestamp: b.tickets[0]?.createdAt.toISOString() ?? null,
      detail:
        b.tickets.length > 0
          ? `${b.tickets.length} QR pass(es) • ${b.tickets.filter((t) => t.status === 'USED').length} checked in`
          : 'No tickets issued yet',
    },
  ];

  if (b.refunds.length > 0) {
    const latestRef = b.refunds[0];
    timeline.push({
      key: 'REFUND',
      label: 'Refund Status',
      status:
        latestRef.status === 'PROCESSED'
          ? 'DONE'
          : latestRef.status === 'FAILED'
            ? 'FAILED'
            : 'WARNING',
      timestamp: (latestRef.processedAt || latestRef.requestedAt).toISOString(),
      detail: `₹${latestRef.amountInr} • ${latestRef.status} (${latestRef.reason})`,
    });
  }

  if (organizerProfile?.payouts[0]) {
    const pBatch = organizerProfile.payouts[0];
    timeline.push({
      key: 'PAYOUT',
      label: 'Organizer Payout Batch',
      status:
        pBatch.status === 'PAID'
          ? 'DONE'
          : pBatch.status === 'FAILED' || pBatch.status === 'ON_HOLD'
            ? 'WARNING'
            : 'PENDING',
      timestamp: (pBatch.settledAt || pBatch.createdAt).toISOString(),
      detail: `${pBatch.payoutRef} (${pBatch.periodLabel}) • ${pBatch.status}`,
    });
  }

  return {
    payment: {
      id: payment.id,
      txnRef: payment.txnRef,
      razorpayOrderId: payment.razorpayOrderId,
      razorpayPaymentId: payment.razorpayPaymentId,
      utrReference: payment.utrReference,
      method: payment.method,
      provider: payment.provider,
      bankCode: payment.bankCode,
      amountInr: payment.amountInr,
      status: payment.status,
      isSimulated:
        payment.isSimulated ||
        Boolean(payment.razorpayPaymentId?.startsWith('pay_sandbox_')) ||
        payment.provider.toLowerCase().includes('simulated'),
      isDemo: payment.isDemo,
      failureCode: payment.failureCode,
      failureReason: payment.failureReason,
      plainFailureReason:
        payment.plainFailureReason ||
        (payment.status === 'FAILED'
          ? mapFailureReasonPlainLanguage(payment.failureCode, payment.failureReason)
          : null),
      attemptNumber: payment.attemptNumber,
      retryOfPaymentId: payment.retryOfPaymentId,
      webhookConfirmedAt: payment.webhookConfirmedAt,
      reconciliationStatus: payment.reconciliationStatus,
      reconciliationNotes: payment.reconciliationNotes,
      reconciledAt: payment.reconciledAt,
      disputeStatus: payment.disputeStatus,
      disputeReason: payment.disputeReason,
      disputeAmountInr: payment.disputeAmountInr,
      disputeEvidenceDueAt: payment.disputeEvidenceDueAt,
      paidAt: payment.paidAt,
    },
    breakup: {
      ticketSubtotalInr: b.subtotalInr,
      discountInr: b.discountInr,
      convenienceFeeInr: b.convenienceFeeInr,
      gstInr: b.gstInr,
      totalInr: b.totalInr,
      commissionRateApplied: b.commissionRateApplied,
      commissionInr: b.commissionInr,
      organizerPayableInr,
    },
    customer: {
      userId: payment.userId || b.userId,
      name: maskName(b.attendeeName),
      email: maskEmail(b.attendeeEmail),
      phone: maskPhone(b.attendeePhone),
    },
    organizer: organizerProfile
      ? {
          id: organizerProfile.id,
          userId: organizerProfile.userId,
          brandName: organizerProfile.brandName,
          kycStatus: organizerProfile.kycStatus,
          latestPayout: organizerProfile.payouts[0] ?? null,
        }
      : null,
    event: {
      id: b.eventMongoId,
      title: b.eventTitle,
      city: b.city,
      venueName: b.venueName,
      category: ev?.category ?? 'Events',
    },
    tickets: b.tickets,
    refunds: b.refunds,
    webhooks,
    siblingAttempts: b.payments.map((sp) => ({
      id: sp.id,
      txnRef: sp.txnRef,
      method: sp.method,
      status: sp.status,
      amountInr: sp.amountInr,
      attemptNumber: sp.attemptNumber,
      paidAt: sp.paidAt,
    })),
    timeline,
    razorpayConfigured: isRazorpayConfigured(),
  };
}

export async function runReconciliationScan() {
  const [payments, webhooks] = await Promise.all([
    prisma.payment.findMany({
      include: {
        booking: {
          select: {
            id: true,
            bookingCode: true,
            status: true,
            totalInr: true,
            payments: { select: { id: true, status: true } },
          },
        },
      },
      orderBy: { paidAt: 'desc' },
      take: 300,
    }),
    prisma.webhookEvent.findMany({
      where: { provider: 'RAZORPAY' },
      orderBy: { receivedAt: 'desc' },
      take: 300,
    }),
  ]);

  let mismatchesUpdated = 0;
  for (const p of payments) {
    if (p.reconciliationStatus === 'RESOLVED') continue;

    const relatedHooks = webhooks.filter(
      (w) =>
        w.paymentId === p.id ||
        (p.razorpayPaymentId && w.razorpayPaymentId === p.razorpayPaymentId) ||
        (p.razorpayOrderId && w.razorpayOrderId === p.razorpayOrderId) ||
        w.bookingCode === p.booking.bookingCode
    );
    const sameBookingCapturedCount = p.booking.payments.filter(
      (sp) => sp.status === 'CAPTURED' || sp.status === 'REFUNDED'
    ).length;

    const classified = classifyPaymentMismatch({
      paymentStatus: p.status,
      bookingStatus: p.booking.status,
      paymentAmountInr: p.amountInr,
      bookingTotalInr: p.booking.totalInr,
      sameBookingCapturedCount,
      webhookConfirmed: Boolean(p.webhookConfirmedAt),
      hasCapturedWebhookEvent: relatedHooks.some(
        (w) => w.eventType === 'payment.captured' && w.status === 'PROCESSED'
      ),
      hasFailedOrUnprocessedWebhookEvent: relatedHooks.some(
        (w) => w.status === 'RECEIVED' || w.status === 'FAILED' || w.status === 'ORPHAN_NO_MATCH'
      ),
      disputeStatus: p.disputeStatus,
    });

    if (classified.status !== p.reconciliationStatus || classified.notes !== p.reconciliationNotes) {
      await prisma.payment.update({
        where: { id: p.id },
        data: {
          reconciliationStatus: classified.status,
          reconciliationNotes: classified.notes,
          reconciledAt: new Date(),
        },
      });
      mismatchesUpdated += 1;
    }
  }

  return getReconciliationSummary(mismatchesUpdated);
}

export async function getReconciliationSummary(scanUpdates?: number) {
  const [mismatches, totalChecked, disputes, webhookIssues] = await Promise.all([
    prisma.payment.findMany({
      where: {
        reconciliationStatus: { notIn: ['MATCHED', 'RESOLVED'] },
      },
      include: {
        booking: {
          select: {
            bookingCode: true,
            eventTitle: true,
            city: true,
            status: true,
            totalInr: true,
            attendeeName: true,
          },
        },
      },
      orderBy: { paidAt: 'desc' },
      take: 100,
    }),
    prisma.payment.count(),
    prisma.payment.findMany({
      where: { disputeStatus: { not: 'NONE' } },
      include: { booking: { select: { bookingCode: true, eventTitle: true } } },
      orderBy: { disputeEvidenceDueAt: 'asc' },
      take: 50,
    }),
    prisma.webhookEvent.findMany({
      where: { status: { in: ['FAILED', 'RECEIVED', 'ORPHAN_NO_MATCH'] } },
      orderBy: { receivedAt: 'desc' },
      take: 50,
    }),
  ]);

  const counts = {
    totalChecked,
    unresolvedCount: mismatches.length,
    matchedCount: Math.max(0, totalChecked - mismatches.length),
    paidAtRazorpayOrderPending: mismatches.filter(
      (m) => m.reconciliationStatus === 'PAID_AT_RAZORPAY_ORDER_PENDING'
    ).length,
    webhookMissed: mismatches.filter((m) => m.reconciliationStatus === 'WEBHOOK_MISSED').length,
    amountMismatch: mismatches.filter((m) => m.reconciliationStatus === 'AMOUNT_MISMATCH').length,
    duplicatePayment: mismatches.filter((m) => m.reconciliationStatus === 'DUPLICATE_PAYMENT')
      .length,
    disputed: mismatches.filter((m) => m.reconciliationStatus === 'DISPUTED').length,
    scanUpdates: scanUpdates ?? 0,
  };

  return {
    razorpayConfigured: isRazorpayConfigured(),
    webhookSecretConfigured: isRazorpayWebhookSecretConfigured(),
    summary: counts,
    mismatches: mismatches.map((m) => ({
      ...m,
      booking: {
        ...m.booking,
        attendeeName: maskName(m.booking.attendeeName),
      },
    })),
    disputes,
    webhookIssues,
  };
}

export async function syncPaymentFromRazorpay(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { booking: true },
  });
  if (!payment) {
    return { status: 404, error: 'Payment not found' };
  }

  // Strictly require actual Razorpay gateway proof; never mark paid without gateway verification
  if (!isRazorpayConfigured()) {
    return {
      status: 503,
      error:
        'Razorpay API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured. Cannot verify payment proof with Razorpay.',
    };
  }

  let gatewayPayment = null;
  if (payment.razorpayPaymentId) {
    const res = await fetchRazorpayPaymentById(payment.razorpayPaymentId);
    if (!res.ok || !res.payment) {
      return { status: 502, error: res.error || 'Failed to query Razorpay payment' };
    }
    gatewayPayment = res.payment;
  } else if (payment.razorpayOrderId) {
    const res = await fetchRazorpayOrderPayments(payment.razorpayOrderId);
    if (!res.ok || !res.payments) {
      return { status: 502, error: res.error || 'Failed to query Razorpay order payments' };
    }
    gatewayPayment =
      res.payments.find((gp) => gp.status === 'captured') || res.payments[0] || null;
  } else {
    return {
      status: 400,
      error: 'Payment has no Razorpay payment_id or order_id to query against gateway',
    };
  }

  if (!gatewayPayment) {
    return { status: 404, error: 'No payment attempt found on Razorpay for this order' };
  }

  const gatewayInr = Math.round((gatewayPayment.amount || 0) / 100);
  if (gatewayPayment.status === 'captured') {
    const syntheticEventId = `sync_${gatewayPayment.id}_${gatewayPayment.status}`;
    const result = await processRazorpayWebhookPayload({
      eventId: syntheticEventId,
      eventType: 'payment.captured',
      signatureVerified: true,
      payload: {
        payload: {
          payment: {
            entity: {
              ...gatewayPayment,
              notes: { bookingCode: payment.booking.bookingCode, paymentId: payment.id },
            },
          },
        },
      },
    });
    return { status: 200, gatewayStatus: gatewayPayment.status, gatewayInr, result };
  }

  if (gatewayPayment.status === 'failed') {
    const code = gatewayPayment.error_code || 'GATEWAY_ERROR';
    const raw = gatewayPayment.error_description || 'Payment failed at Razorpay';
    const updated = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        razorpayPaymentId: gatewayPayment.id,
        status: 'FAILED',
        failureCode: code,
        failureReason: raw,
        plainFailureReason: mapFailureReasonPlainLanguage(code, raw),
        reconciliationStatus: 'MATCHED',
        reconciledAt: new Date(),
      },
    });
    return { status: 200, gatewayStatus: gatewayPayment.status, payment: updated };
  }

  return {
    status: 200,
    gatewayStatus: gatewayPayment.status,
    message: `Gateway currently reports status "${gatewayPayment.status}" (not captured yet).`,
  };
}

export async function replayStoredWebhookEvent(webhookId: string) {
  const hook = await prisma.webhookEvent.findUnique({ where: { id: webhookId } });
  if (!hook) return { status: 404, error: 'Webhook event not found' };
  if (!hook.payloadJson || typeof hook.payloadJson !== 'object') {
    return { status: 400, error: 'Stored webhook payload is empty; cannot replay' };
  }
  const result = await processRazorpayWebhookPayload({
    eventId: hook.eventId,
    eventType: hook.eventType,
    payload: hook.payloadJson as Record<string, unknown>,
    signatureVerified: hook.signatureVerified,
  });
  return { status: 200, result };
}

export async function getFailedPaymentAnalytics(filters: PaymentListFilters) {
  const { filtered } = await fetchMatchingPaymentsScope({
    ...filters,
    status: undefined,
  });

  const failed = filtered.filter((p) => p.status === 'FAILED');
  const retriedPayments = filtered.filter((p) => p.attemptNumber > 1 || Boolean(p.retryOfPaymentId));
  const retrySucceeded = retriedPayments.filter(
    (p) => p.status === 'CAPTURED' || p.status === 'REFUNDED'
  );

  const methodAgg = new Map<
    string,
    { method: string; totalAttempts: number; failedCount: number; failedInr: number }
  >();
  for (const p of filtered) {
    const cur = methodAgg.get(p.method) || {
      method: p.method,
      totalAttempts: 0,
      failedCount: 0,
      failedInr: 0,
    };
    cur.totalAttempts += 1;
    if (p.status === 'FAILED') {
      cur.failedCount += 1;
      cur.failedInr += p.amountInr;
    }
    methodAgg.set(p.method, cur);
  }

  const bankAgg = new Map<string, { bank: string; failedCount: number; failedInr: number }>();
  const reasonAgg = new Map<
    string,
    { code: string; plainReason: string; failedCount: number; failedInr: number }
  >();

  for (const p of failed) {
    const bankKey = p.bankCode || p.provider || 'Unknown Bank/Provider';
    const bCur = bankAgg.get(bankKey) || { bank: bankKey, failedCount: 0, failedInr: 0 };
    bCur.failedCount += 1;
    bCur.failedInr += p.amountInr;
    bankAgg.set(bankKey, bCur);

    const code = p.failureCode || 'UNSPECIFIED';
    const rCur = reasonAgg.get(code) || {
      code,
      plainReason:
        p.plainFailureReason || mapFailureReasonPlainLanguage(p.failureCode, p.failureReason),
      failedCount: 0,
      failedInr: 0,
    };
    rCur.failedCount += 1;
    rCur.failedInr += p.amountInr;
    reasonAgg.set(code, rCur);
  }

  return {
    summary: {
      totalFailed: failed.length,
      failedInr: failed.reduce((s, p) => s + p.amountInr, 0),
      retriedCount: retriedPayments.length,
      retrySuccessCount: retrySucceeded.length,
      retrySuccessRatePct:
        retriedPayments.length > 0
          ? Number(((retrySucceeded.length / retriedPayments.length) * 100).toFixed(1))
          : 0,
    },
    byMethod: Array.from(methodAgg.values()).map((m) => ({
      ...m,
      failureRatePct:
        m.totalAttempts > 0 ? Number(((m.failedCount / m.totalAttempts) * 100).toFixed(1)) : 0,
    })),
    byBank: Array.from(bankAgg.values()).sort((a, b) => b.failedCount - a.failedCount),
    byReason: Array.from(reasonAgg.values()).sort((a, b) => b.failedCount - a.failedCount),
  };
}

export async function buildMaskedPaymentsCsv(filters: PaymentListFilters): Promise<string> {
  const { filtered, eventMap, orgByUserId } = await fetchMatchingPaymentsScope(filters);
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const headers = [
    'Payment ID',
    'Booking Code',
    'Txn Ref',
    'Razorpay Order ID',
    'Razorpay Payment ID',
    'UTR Reference',
    'Customer (Masked)',
    'Customer Email (Masked)',
    'Organizer',
    'Event',
    'Category',
    'City',
    'Method',
    'Provider',
    'Amount INR',
    'Status',
    'Reconciliation Status',
    'Failure Reason',
    'Paid At (IST)',
  ];

  const rows = filtered.map((p) => {
    const ev = eventMap.get(p.booking.eventMongoId);
    const org = p.booking.organizerPgId ? orgByUserId.get(p.booking.organizerPgId) : undefined;
    return [
      p.id,
      p.booking.bookingCode,
      p.txnRef,
      p.razorpayOrderId || '',
      p.razorpayPaymentId || '',
      p.utrReference || '',
      maskName(p.booking.attendeeName),
      maskEmail(p.booking.attendeeEmail),
      org?.brandName || p.booking.organizerPgId || '',
      p.booking.eventTitle,
      ev?.category || 'Events',
      p.booking.city,
      p.method,
      p.provider,
      p.amountInr,
      p.status,
      p.reconciliationStatus,
      p.plainFailureReason || p.failureReason || '',
      p.paidAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    ]
      .map(esc)
      .join(',');
  });

  return [headers.map(esc).join(','), ...rows].join('\r\n');
}

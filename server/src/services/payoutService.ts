import crypto from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../config/postgres.js';
import { EventModel } from '../models/mongo/Event.js';
import { NotificationModel } from '../models/mongo/Notification.js';
import { PlatformConfigModel } from '../models/mongo/PlatformConfig.js';
import { maskBankLast4, maskPan } from '../utils/privacy.js';
import { writeAuditLog } from './auditLogService.js';
import { resolveDateWindow, toIstDateKey } from './metricsService.js';
import { createRazorpayXPayout, isRazorpayXConfigured } from './razorpayService.js';
import type { AuthUser } from '../middleware/auth.js';

export interface PayoutPolicy {
  settlementBufferDaysAfterEvent: number;
  minimumPayoutThresholdInr: number;
  tdsPercent: number;
  gstOnCommissionPercent: number;
}

export const DEFAULT_PAYOUT_POLICY: PayoutPolicy = {
  settlementBufferDaysAfterEvent: 2,
  minimumPayoutThresholdInr: 500,
  tdsPercent: 1.0,
  gstOnCommissionPercent: 18.0,
};

export interface PayoutOrderInput {
  id: string;
  eventMongoId: string;
  eventTitle: string;
  subtotalInr: number;
  commissionInr: number;
  commissionRateApplied: number;
  status: string;
  eventStartAt?: Date | null;
}

export function computeOrganizerPayableBreakdown(params: {
  bookings: PayoutOrderInput[];
  refundClawbacksInr: number;
  disputeHoldInr: number;
  priorPaidOrProcessingInr: number;
  policy: PayoutPolicy;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const bufferMs = params.policy.settlementBufferDaysAfterEvent * 86400000;

  const perEventMap = new Map<
    string,
    {
      eventMongoId: string;
      eventTitle: string;
      eligibleForSettlement: boolean;
      unlocksAt: string | null;
      ordersCount: number;
      grossSalesInr: number;
      commissionInr: number;
    }
  >();

  let eligibleGrossSalesInr = 0;
  let eligibleCommissionInr = 0;
  let unsettledGrossSalesInr = 0;

  for (const b of params.bookings) {
    if (b.status !== 'CONFIRMED' && b.status !== 'REFUNDED') continue;

    const unlockTime = b.eventStartAt ? b.eventStartAt.getTime() + bufferMs : null;
    const isEligible = unlockTime === null || unlockTime <= now.getTime();
    const comm =
      b.commissionInr > 0
        ? b.commissionInr
        : Math.round((b.subtotalInr * (b.commissionRateApplied || 8)) / 100);

    const cur = perEventMap.get(b.eventMongoId) || {
      eventMongoId: b.eventMongoId,
      eventTitle: b.eventTitle,
      eligibleForSettlement: isEligible,
      unlocksAt: unlockTime ? new Date(unlockTime).toISOString() : null,
      ordersCount: 0,
      grossSalesInr: 0,
      commissionInr: 0,
    };
    cur.ordersCount += 1;
    cur.grossSalesInr += b.subtotalInr;
    cur.commissionInr += comm;
    perEventMap.set(b.eventMongoId, cur);

    if (isEligible) {
      eligibleGrossSalesInr += b.subtotalInr;
      eligibleCommissionInr += comm;
    } else {
      unsettledGrossSalesInr += b.subtotalInr;
    }
  }

  const gstOnCommissionInr = Math.round(
    (eligibleCommissionInr * params.policy.gstOnCommissionPercent) / 100
  );
  const tdsInr = Math.round((eligibleGrossSalesInr * params.policy.tdsPercent) / 100);

  const rawBalanceInr =
    eligibleGrossSalesInr -
    eligibleCommissionInr -
    gstOnCommissionInr -
    tdsInr -
    params.refundClawbacksInr -
    params.disputeHoldInr -
    params.priorPaidOrProcessingInr;

  let netPayableInr = 0;
  let carryForwardInr = 0;
  let belowThreshold = false;

  if (rawBalanceInr < 0) {
    carryForwardInr = rawBalanceInr; // negative balance carried forward
  } else if (rawBalanceInr < params.policy.minimumPayoutThresholdInr) {
    carryForwardInr = rawBalanceInr; // small positive balance carried forward
    belowThreshold = rawBalanceInr > 0;
  } else {
    netPayableInr = rawBalanceInr;
  }

  return {
    policy: params.policy,
    eligibleGrossSalesInr,
    unsettledGrossSalesInr,
    eligibleCommissionInr,
    gstOnCommissionInr,
    tdsInr,
    refundClawbacksInr: params.refundClawbacksInr,
    disputeHoldInr: params.disputeHoldInr,
    priorPaidOrProcessingInr: params.priorPaidOrProcessingInr,
    rawBalanceInr,
    netPayableInr,
    carryForwardInr,
    belowThreshold,
    perEvent: Array.from(perEventMap.values()),
  };
}

export async function getActivePayoutPolicy(): Promise<PayoutPolicy> {
  const cfg = await PlatformConfigModel.findOne({ key: 'default' })
    .select('payoutPolicy gstPercent')
    .lean()
    .catch(() => null);
  const pp = (cfg as { payoutPolicy?: Partial<PayoutPolicy>; gstPercent?: number } | null)
    ?.payoutPolicy;
  return {
    settlementBufferDaysAfterEvent: pp?.settlementBufferDaysAfterEvent ?? 2,
    minimumPayoutThresholdInr: pp?.minimumPayoutThresholdInr ?? 500,
    tdsPercent: pp?.tdsPercent ?? 1.0,
    gstOnCommissionPercent: pp?.gstOnCommissionPercent ?? (cfg?.gstPercent ?? 18.0),
  };
}

export async function getOrganizerPayableSummary(organizerUserId: string) {
  const policy = await getActivePayoutPolicy();
  const org = await prisma.organizerProfile.findUnique({
    where: { userId: organizerUserId },
    include: { payouts: true },
  });
  if (!org) return null;

  const [bookings, refunds, activeDisputes, events] = await Promise.all([
    prisma.booking.findMany({
      where: { organizerPgId: organizerUserId, status: { in: ['CONFIRMED', 'REFUNDED'] } },
      select: {
        id: true,
        eventMongoId: true,
        eventTitle: true,
        subtotalInr: true,
        commissionInr: true,
        commissionRateApplied: true,
        status: true,
      },
    }),
    prisma.refund.findMany({
      where: { status: 'PROCESSED', booking: { organizerPgId: organizerUserId } },
      select: { organizerBearInr: true, amountInr: true, ticketRefundInr: true },
    }),
    prisma.payment.findMany({
      where: {
        disputeStatus: { in: ['OPEN', 'UNDER_REVIEW', 'LOST'] },
        booking: { organizerPgId: organizerUserId },
      },
      select: { disputeAmountInr: true, amountInr: true },
    }),
    EventModel.find({ organizerPgId: organizerUserId }).select('_id startAt').lean(),
  ]);

  const startMap = new Map(events.map((e) => [String(e._id), e.startAt ?? null]));

  const refundClawbacksInr = refunds.reduce(
    (s, r) => s + (r.organizerBearInr > 0 ? r.organizerBearInr : r.amountInr),
    0
  );
  const disputeHoldInr = activeDisputes.reduce(
    (s, d) => s + (d.disputeAmountInr ?? d.amountInr),
    0
  );
  const priorPaidOrProcessingInr = org.payouts
    .filter((p) => p.status === 'PAID' || p.status === 'PROCESSING')
    .reduce((s, p) => s + p.amountInr, 0);

  return computeOrganizerPayableBreakdown({
    bookings: bookings.map((b) => ({
      ...b,
      eventStartAt: startMap.get(b.eventMongoId) ?? null,
    })),
    refundClawbacksInr,
    disputeHoldInr,
    priorPaidOrProcessingInr,
    policy,
  });
}

export async function previewPayoutRun() {
  const policy = await getActivePayoutPolicy();
  const [organizers, allEvents, allBookings, processedRefunds, activeDisputes] = await Promise.all([
    prisma.organizerProfile.findMany({
      include: { payouts: true, user: { select: { email: true } } },
    }),
    EventModel.find({}).select('_id organizerPgId startAt').lean(),
    prisma.booking.findMany({
      where: { status: { in: ['CONFIRMED', 'REFUNDED'] }, organizerPgId: { not: null } },
      select: {
        id: true,
        organizerPgId: true,
        eventMongoId: true,
        eventTitle: true,
        subtotalInr: true,
        commissionInr: true,
        commissionRateApplied: true,
        status: true,
      },
    }),
    prisma.refund.findMany({
      where: { status: 'PROCESSED' },
      select: {
        organizerBearInr: true,
        amountInr: true,
        booking: { select: { organizerPgId: true } },
      },
    }),
    prisma.payment.findMany({
      where: { disputeStatus: { in: ['OPEN', 'UNDER_REVIEW', 'LOST'] } },
      select: {
        disputeAmountInr: true,
        amountInr: true,
        booking: { select: { organizerPgId: true } },
      },
    }),
  ]);

  const startMap = new Map(allEvents.map((e) => [String(e._id), e.startAt ?? null]));
  const now = new Date();

  const eligibleItems: Array<{
    organizerId: string;
    userId: string;
    brandName: string;
    legalName: string;
    bankName: string | null;
    bankAccountLast4: string;
    ifsc: string | null;
    breakdown: ReturnType<typeof computeOrganizerPayableBreakdown>;
  }> = [];

  const excludedItems: Array<{
    organizerId: string;
    brandName: string;
    reason: string;
    rawBalanceInr: number;
  }> = [];

  for (const org of organizers) {
    const orgBookings = allBookings
      .filter((b) => b.organizerPgId === org.userId)
      .map((b) => ({ ...b, eventStartAt: startMap.get(b.eventMongoId) ?? null }));

    const refundClaw = processedRefunds
      .filter((r) => r.booking.organizerPgId === org.userId)
      .reduce((s, r) => s + (r.organizerBearInr > 0 ? r.organizerBearInr : r.amountInr), 0);

    const orgDisputes = activeDisputes.filter((d) => d.booking.organizerPgId === org.userId);
    const disputeHold = orgDisputes.reduce((s, d) => s + (d.disputeAmountInr ?? d.amountInr), 0);

    const priorPaid = org.payouts
      .filter((p) => p.status === 'PAID' || p.status === 'PROCESSING' || p.status === 'SCHEDULED')
      .reduce((s, p) => s + p.amountInr, 0);

    const breakdown = computeOrganizerPayableBreakdown({
      bookings: orgBookings,
      refundClawbacksInr: refundClaw,
      disputeHoldInr: disputeHold,
      priorPaidOrProcessingInr: priorPaid,
      policy,
      now,
    });

    if (org.status === 'SUSPENDED') {
      excludedItems.push({
        organizerId: org.id,
        brandName: org.brandName,
        reason: `Organizer suspended${org.suspendedReason ? ` (${org.suspendedReason})` : ''}`,
        rawBalanceInr: breakdown.rawBalanceInr,
      });
      continue;
    }
    if (org.kycStatus !== 'VERIFIED') {
      excludedItems.push({
        organizerId: org.id,
        brandName: org.brandName,
        reason: `KYC incomplete (status=${org.kycStatus})`,
        rawBalanceInr: breakdown.rawBalanceInr,
      });
      continue;
    }
    if (org.bankChangeAlert || (org.payoutHoldUntil && org.payoutHoldUntil > now)) {
      excludedItems.push({
        organizerId: org.id,
        brandName: org.brandName,
        reason: '48h bank account change security hold active',
        rawBalanceInr: breakdown.rawBalanceInr,
      });
      continue;
    }
    if (orgDisputes.length > 0) {
      excludedItems.push({
        organizerId: org.id,
        brandName: org.brandName,
        reason: `${orgDisputes.length} open/active chargeback dispute(s)`,
        rawBalanceInr: breakdown.rawBalanceInr,
      });
      continue;
    }
    if (breakdown.netPayableInr <= 0) {
      excludedItems.push({
        organizerId: org.id,
        brandName: org.brandName,
        reason:
          breakdown.rawBalanceInr < 0
            ? `Negative balance ₹${breakdown.rawBalanceInr} carried forward`
            : `Below minimum threshold ₹${policy.minimumPayoutThresholdInr} (₹${breakdown.rawBalanceInr} carried forward)`,
        rawBalanceInr: breakdown.rawBalanceInr,
      });
      continue;
    }

    eligibleItems.push({
      organizerId: org.id,
      userId: org.userId,
      brandName: org.brandName,
      legalName: org.legalName,
      bankName: org.bankName,
      bankAccountLast4: maskBankLast4(org.bankAccountLast4),
      ifsc: org.ifsc,
      breakdown,
    });
  }

  return {
    policy,
    razorpayXConfigured: isRazorpayXConfigured(),
    transferMode: isRazorpayXConfigured() ? 'RAZORPAYX' : 'MANUAL_BANK_FILE',
    eligibleItems,
    excludedItems,
    totalPayableInr: eligibleItems.reduce((s, e) => s + e.breakdown.netPayableInr, 0),
  };
}

export async function createPayoutBatchRun(params: {
  req: Request;
  actor: AuthUser;
  periodLabel: string;
  reason: string;
}) {
  const preview = await previewPayoutRun();
  if (preview.eligibleItems.length === 0) {
    return {
      status: 400,
      error: 'No eligible organizers qualify for payout in this run (check exclusions).',
    };
  }

  const batchId = `BATCH_${toIstDateKey(new Date()).replace(/-/g, '')}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const created: unknown[] = [];

  await prisma.$transaction(async (tx) => {
    for (const item of preview.eligibleItems) {
      const ref = `PAY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const p = await tx.payout.create({
        data: {
          organizerId: item.organizerId,
          payoutRef: ref,
          batchId,
          amountInr: item.breakdown.netPayableInr,
          grossSalesInr: item.breakdown.eligibleGrossSalesInr,
          commissionInr: item.breakdown.eligibleCommissionInr,
          gstOnCommissionInr: item.breakdown.gstOnCommissionInr,
          refundDeductionInr: item.breakdown.refundClawbacksInr,
          disputeDeductionInr: item.breakdown.disputeHoldInr,
          tdsInr: item.breakdown.tdsInr,
          carryForwardInr: item.breakdown.carryForwardInr,
          periodLabel: params.periodLabel,
          status: 'SCHEDULED',
          transferMode: preview.transferMode,
          idempotencyKey: `eg_pay_${batchId}_${item.organizerId}`,
          approvedByMakerId: params.actor.id,
          approvedByMakerName: params.actor.name,
          breakdownJson: item.breakdown as object,
        },
      });
      created.push(p);
    }

    await writeAuditLog({
      req: params.req,
      tx,
      actor: params.actor,
      action: 'PAYOUT_BATCH_CREATE_MAKER',
      targetType: 'PAYOUT_BATCH',
      targetId: batchId,
      after: { count: created.length, totalPayableInr: preview.totalPayableInr },
      reason: params.reason,
    });
  });

  return {
    status: 201,
    batchId,
    count: created.length,
    totalPayableInr: preview.totalPayableInr,
    payouts: created,
  };
}

export async function approveAndExecutePayoutBatch(params: {
  req: Request;
  actor: AuthUser;
  batchId: string;
  reason: string;
}) {
  const payouts = await prisma.payout.findMany({
    where: { batchId: params.batchId, status: 'SCHEDULED' },
    include: { organizer: true },
  });
  if (payouts.length === 0) {
    return { status: 404, error: 'No SCHEDULED payouts found for this batch ID' };
  }

  // Maker-Checker guard
  if (payouts.some((p) => p.approvedByMakerId === params.actor.id)) {
    return {
      status: 400,
      error: 'Maker-checker rule: Payout batch checker must be a different admin than the maker.',
    };
  }

  const useRazorpayX = isRazorpayXConfigured();
  const results: Array<{ payoutRef: string; status: string; transferMode: string; error?: string }> =
    [];

  for (const p of payouts) {
    let nextStatus: 'PROCESSING' | 'PAID' | 'FAILED' = 'PROCESSING';
    let rzpPayoutId: string | null = null;
    let utr: string | null = null;
    let failureReason: string | null = null;
    const mode = useRazorpayX ? 'RAZORPAYX' : 'MANUAL_BANK_FILE';

    if (useRazorpayX) {
      const gw = await createRazorpayXPayout({
        amountInr: p.amountInr,
        idempotencyKey: p.idempotencyKey || `eg_pay_${p.id}`,
        referenceId: p.payoutRef,
        narration: `EG ${p.periodLabel}`,
      });
      if (!gw.ok) {
        nextStatus = 'FAILED';
        failureReason = gw.error || 'RazorpayX transfer failed';
      } else {
        rzpPayoutId = gw.payoutId ?? null;
        utr = gw.utr ?? null;
        nextStatus = gw.status === 'processed' ? 'PAID' : 'PROCESSING';
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.payout.update({
        where: { id: p.id },
        data: {
          status: nextStatus,
          transferMode: mode,
          razorpayPayoutId: rzpPayoutId,
          utr,
          failureReason,
          approvedByCheckerId: params.actor.id,
          approvedByCheckerName: params.actor.name,
          ...(nextStatus === 'PAID' ? { settledAt: new Date() } : {}),
        },
      });
      if (nextStatus !== 'FAILED') {
        await tx.organizerLedgerEntry.create({
          data: {
            organizerId: p.organizerId,
            entryType: 'PAYOUT_DISBURSEMENT',
            amountInr: -p.amountInr,
            description: `Payout ${p.payoutRef} (${mode}) initiated for ${p.periodLabel}`,
          },
        });
      }
    });

    if (nextStatus !== 'FAILED') {
      await NotificationModel.create({
        userPgId: p.organizer.userId,
        roleScope: 'ORGANIZER',
        type: 'PAYOUT',
        title: `Payout ${nextStatus === 'PAID' ? 'Settled' : 'Initiated'}: ₹${p.amountInr.toLocaleString('en-IN')}`,
        message: `${p.payoutRef} (${p.periodLabel}) via ${mode}${utr ? ` • UTR ${utr}` : ' • Bank statement ready'}.`,
        actionLabel: 'View Statement',
        link: '/organizer/payouts',
      }).catch(() => {});
    }

    results.push({
      payoutRef: p.payoutRef,
      status: nextStatus,
      transferMode: mode,
      ...(failureReason ? { error: failureReason } : {}),
    });
  }

  await writeAuditLog({
    req: params.req,
    actor: params.actor,
    action: 'PAYOUT_BATCH_EXECUTE_CHECKER',
    targetType: 'PAYOUT_BATCH',
    targetId: params.batchId,
    after: { mode: useRazorpayX ? 'RAZORPAYX' : 'MANUAL_BANK_FILE', results },
    reason: params.reason,
  });

  return { status: 200, batchId: params.batchId, results };
}

export async function getFinanceLedgerAndTaxReports(filters: {
  range?: string;
  from?: string;
  to?: string;
}) {
  const window = resolveDateWindow(filters.range || '30d', filters.from, filters.to);
  const [bookings, refunds, payments, payouts, orgs, ledgerEntries] = await Promise.all([
    prisma.booking.findMany({
      where: {
        createdAt: { gte: window.start, lte: window.end },
        status: { in: ['CONFIRMED', 'REFUNDED'] },
      },
      select: {
        id: true,
        bookingCode: true,
        organizerPgId: true,
        subtotalInr: true,
        convenienceFeeInr: true,
        gstInr: true,
        totalInr: true,
        commissionInr: true,
        createdAt: true,
      },
    }),
    prisma.refund.findMany({
      where: { status: 'PROCESSED', processedAt: { gte: window.start, lte: window.end } },
      include: { booking: { select: { bookingCode: true, organizerPgId: true } } },
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: window.start, lte: window.end } },
      select: { id: true, status: true, amountInr: true, reconciliationStatus: true, paidAt: true },
    }),
    prisma.payout.findMany({
      where: { createdAt: { gte: window.start, lte: window.end } },
      include: { organizer: { select: { brandName: true, legalName: true, pan: true, gstin: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.organizerProfile.findMany({
      select: { id: true, userId: true, brandName: true, legalName: true, pan: true, gstin: true },
    }),
    prisma.organizerLedgerEntry.findMany({
      where: { createdAt: { gte: window.start, lte: window.end } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  ]);

  const orgByUserId = new Map(orgs.map((o) => [o.userId, o]));
  const policy = await getActivePayoutPolicy();

  // Tax summaries by Organizer (CA Review — Not Tax Advice)
  const tdsByOrgMap = new Map<
    string,
    {
      organizerName: string;
      legalName: string;
      panMasked: string;
      gstinMasked: string;
      grossSalesInr: number;
      commissionInr: number;
      gstOnCommissionInr: number;
      buyerConvenienceGstInr: number;
      tdsDeductedInr: number;
    }
  >();

  for (const b of bookings) {
    const org = b.organizerPgId ? orgByUserId.get(b.organizerPgId) : undefined;
    const key = org?.id || 'platform';
    const cur = tdsByOrgMap.get(key) || {
      organizerName: org?.brandName || 'Unassigned Organizer',
      legalName: org?.legalName || '—',
      panMasked: maskPan(org?.pan),
      gstinMasked: org?.gstin ? `***${org.gstin.slice(-4)}` : 'Not Provided',
      grossSalesInr: 0,
      commissionInr: 0,
      gstOnCommissionInr: 0,
      buyerConvenienceGstInr: 0,
      tdsDeductedInr: 0,
    };
    cur.grossSalesInr += b.subtotalInr;
    cur.commissionInr += b.commissionInr;
    cur.buyerConvenienceGstInr += b.gstInr;
    cur.gstOnCommissionInr = Math.round((cur.commissionInr * policy.gstOnCommissionPercent) / 100);
    cur.tdsDeductedInr = Math.round((cur.grossSalesInr * policy.tdsPercent) / 100);
    tdsByOrgMap.set(key, cur);
  }

  const capturedGatewayInr = payments
    .filter((p) => p.status === 'CAPTURED' || p.status === 'REFUNDED')
    .reduce((s, p) => s + p.amountInr, 0);
  const ledgerOrdersTotalInr = bookings.reduce((s, b) => s + b.totalInr, 0);
  const refundsProcessedInr = refunds.reduce((s, r) => s + r.amountInr, 0);
  const payoutsPaidInr = payouts
    .filter((p) => p.status === 'PAID')
    .reduce((s, p) => s + p.amountInr, 0);
  const unresolvedMismatches = payments.filter(
    (p) => p.reconciliationStatus !== 'MATCHED' && p.reconciliationStatus !== 'RESOLVED'
  );

  return {
    taxDisclaimer: 'System-generated summary for CA review — not formal tax advice.',
    reconciliation: {
      capturedGatewayInr,
      ledgerOrdersTotalInr,
      gatewayVsLedgerDiffInr: capturedGatewayInr - ledgerOrdersTotalInr,
      refundsProcessedInr,
      payoutsPaidInr,
      unresolvedMismatchCount: unresolvedMismatches.length,
    },
    payouts,
    ledgerEntries,
    taxSummaries: Array.from(tdsByOrgMap.values()).sort((a, b) => b.grossSalesInr - a.grossSalesInr),
  };
}

import crypto from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../config/postgres.js';
import { ADMIN_PERMISSIONS } from '../constants/permissions.js';
import { hasAdminPermission, type AuthUser } from '../middleware/auth.js';
import { maskEmail, maskName } from '../utils/privacy.js';
import { writeAuditLog } from './auditLogService.js';
import {
  createRazorpayRefund,
  fetchRazorpayRefundById,
  isRazorpayConfigured,
} from './razorpayService.js';

export type RefundPolicyCategory =
  | 'EVENT_CANCELLED'
  | 'ORGANIZER_CANCELLED'
  | 'CUSTOMER_WINDOW'
  | 'ADMIN_GOODWILL';

export const REFUND_POLICY_DOCUMENT = {
  EVENT_CANCELLED: {
    label: 'Event Cancelled by Platform',
    rule: '100% refund including ticket price, convenience fee, and GST. Platform reverses commission & absorbs convenience fee; organizer bears net ticket proceeds.',
  },
  ORGANIZER_CANCELLED: {
    label: 'Cancelled by Organizer',
    rule: '100% refund including ticket price, convenience fee, and GST. Commission reversed; organizer bears net ticket proceeds via payout adjustment / negative balance carry-forward.',
  },
  CUSTOMER_WINDOW: {
    label: 'Customer Cancellation Window (24h+ before showtime)',
    rule: 'Up to 100% refundable per organizer policy window; prorated breakup across ticket subtotal, convenience fee, GST, and commission.',
  },
  ADMIN_GOODWILL: {
    label: 'Admin Goodwill / Dispute Prevention',
    rule: 'Partial or full refund approved by finance; fee/commission reversal absorbed by platform when marked goodwill.',
  },
};

export function computeRefundBreakup(params: {
  booking: {
    subtotalInr: number;
    convenienceFeeInr: number;
    gstInr: number;
    discountInr: number;
    totalInr: number;
    commissionInr: number;
    commissionRateApplied: number;
  };
  alreadyRefundedInr: number;
  requestedAmountInr?: number;
  policyCategory?: string;
}) {
  const { booking, alreadyRefundedInr } = params;
  const maxRemainingInr = Math.max(0, booking.totalInr - alreadyRefundedInr);
  const targetAmountInr =
    params.requestedAmountInr !== undefined && params.requestedAmountInr > 0
      ? Math.min(Math.round(params.requestedAmountInr), maxRemainingInr)
      : maxRemainingInr;

  if (booking.totalInr <= 0 || targetAmountInr <= 0) {
    return {
      amountInr: 0,
      maxRemainingInr,
      ticketRefundInr: 0,
      convenienceFeeRefundInr: 0,
      gstReversedInr: 0,
      commissionReversedInr: 0,
      organizerBearInr: 0,
      platformBearInr: 0,
    };
  }

  const ratio = Math.min(1, targetAmountInr / booking.totalInr);
  const convenienceFeeRefundInr = Math.round(booking.convenienceFeeInr * ratio);
  const gstReversedInr = Math.round(booking.gstInr * ratio);
  const ticketRefundInr = Math.max(0, targetAmountInr - convenienceFeeRefundInr - gstReversedInr);

  const baseCommission =
    booking.commissionInr > 0
      ? booking.commissionInr
      : Math.round((booking.subtotalInr * (booking.commissionRateApplied || 8)) / 100);
  const commissionReversedInr = Math.round(baseCommission * ratio);

  const isGoodwill = params.policyCategory === 'ADMIN_GOODWILL';
  const organizerBearInr = isGoodwill
    ? 0
    : Math.max(0, ticketRefundInr - commissionReversedInr);
  const platformBearInr = Math.max(0, targetAmountInr - organizerBearInr - gstReversedInr);

  return {
    amountInr: targetAmountInr,
    maxRemainingInr,
    ticketRefundInr,
    convenienceFeeRefundInr,
    gstReversedInr,
    commissionReversedInr,
    organizerBearInr,
    platformBearInr,
  };
}

async function getHighValueThresholdInr(): Promise<number> {
  try {
    const cfg = await prisma.platformConfig.findUnique({
      where: { key: 'default' },
      select: { highValueRefundThresholdInr: true },
    });
    const val = cfg?.highValueRefundThresholdInr;
    return typeof val === 'number' && val > 0 ? val : 5000;
  } catch {
    return 5000;
  }
}

export async function recordRefundAccountingAndSync(params: {
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
  refund: {
    id: string;
    bookingId: string;
    paymentId: string;
    userId: string | null;
    amountInr: number;
    refundMethod: string;
    ticketRefundInr: number;
    convenienceFeeRefundInr: number;
    gstReversedInr: number;
    commissionReversedInr: number;
    organizerBearInr: number;
    platformBearInr: number;
    razorpayRefundId: string | null;
  };
}) {
  const { tx, refund } = params;
  const booking = await tx.booking.findUnique({
    where: { id: refund.bookingId },
    include: { refunds: true },
  });
  if (!booking) return null;

  const processedSum = booking.refunds
    .filter((r) => r.status === 'PROCESSED' || r.id === refund.id)
    .reduce((s, r) => s + r.amountInr, 0);
  const isFullRefund = processedSum >= booking.totalInr;

  if (isFullRefund) {
    await tx.booking.update({
      where: { id: booking.id },
      data: { status: 'REFUNDED' },
    });
    await tx.payment.update({
      where: { id: refund.paymentId },
      data: { status: 'REFUNDED' },
    });
    await tx.ticket.updateMany({
      where: { bookingId: booking.id },
      data: { status: 'CANCELLED' },
    });
  }

  // Write organizer ledger entries idempotently once per refundId
  if (booking.organizerPgId) {
    const orgProfile = await tx.organizerProfile.findUnique({
      where: { userId: booking.organizerPgId },
      select: { id: true },
    });
    if (orgProfile) {
      const existingLedger = await tx.organizerLedgerEntry.count({
        where: { refundId: refund.id },
      });
      if (existingLedger === 0) {
        const entries: Array<{
          organizerId: string;
          entryType: string;
          refundId: string;
          bookingId: string;
          amountInr: number;
          description: string;
        }> = [];
        if (refund.organizerBearInr > 0) {
          entries.push({
            organizerId: orgProfile.id,
            entryType: 'REFUND_DEBIT',
            refundId: refund.id,
            bookingId: booking.id,
            amountInr: -refund.organizerBearInr,
            description: `Net ticket refund clawback for ${booking.bookingCode} (${refund.refundMethod})`,
          });
        }
        if (refund.commissionReversedInr > 0) {
          entries.push({
            organizerId: orgProfile.id,
            entryType: 'COMMISSION_REVERSAL',
            refundId: refund.id,
            bookingId: booking.id,
            amountInr: refund.commissionReversedInr,
            description: `Platform commission reversed for ${booking.bookingCode}`,
          });
        }
        if (refund.gstReversedInr > 0) {
          entries.push({
            organizerId: orgProfile.id,
            entryType: 'GST_REVERSAL',
            refundId: refund.id,
            bookingId: booking.id,
            amountInr: refund.gstReversedInr,
            description: `GST adjustment reversed for ${booking.bookingCode}`,
          });
        }
        if (entries.length > 0) {
          await tx.organizerLedgerEntry.createMany({ data: entries });
        }
      }
    }
  }

  return booking;
}

export async function notifyRefundStage(params: {
  userId?: string | null;
  organizerUserId?: string | null;
  bookingCode: string;
  eventTitle: string;
  amountInr: number;
  stage: 'INITIATED' | 'PROCESSED' | 'CREDITED' | 'REJECTED' | 'FAILED' | 'SECOND_APPROVAL';
  refundMethod?: string;
  reason?: string;
  organizerBearInr?: number;
}) {
  const ops: Promise<unknown>[] = [];

  if (params.userId) {
    if (params.stage === 'INITIATED') {
      ops.push(
        prisma.notification.create({
          data: {
            userPgId: params.userId,
            roleScope: 'USER',
            type: 'REFUND',
            title: `Refund Initiated: ₹${params.amountInr.toLocaleString('en-IN')}`,
            message: `Your refund for ${params.eventTitle} (${params.bookingCode}) has been sent to Razorpay. Bank credit typically takes 5–7 business days.`,
            actionLabel: 'My Bookings',
            link: '/my-bookings',
          },
        })
      );
    } else if (params.stage === 'PROCESSED' || params.stage === 'CREDITED') {
      ops.push(
        prisma.notification.create({
          data: {
            userPgId: params.userId,
            roleScope: 'USER',
            type: 'REFUND',
            title:
              params.refundMethod === 'GHURU_COINS'
                ? `Ghuru Coins Credited: +${params.amountInr}`
                : `Refund Processed: ₹${params.amountInr.toLocaleString('en-IN')}`,
            message:
              params.refundMethod === 'GHURU_COINS'
                ? `₹${params.amountInr.toLocaleString('en-IN')} credited instantly to your Ghuru Coins wallet for ${params.bookingCode}.`
                : `Your refund of ₹${params.amountInr.toLocaleString('en-IN')} for ${params.eventTitle} (${params.bookingCode}) is processed by Razorpay and will reflect in 5–7 business days.`,
            actionLabel: 'My Bookings',
            link: '/my-bookings',
          },
        })
      );
    } else if (params.stage === 'REJECTED') {
      ops.push(
        prisma.notification.create({
          data: {
            userPgId: params.userId,
            roleScope: 'USER',
            type: 'REFUND',
            title: `Refund Request Declined (${params.bookingCode})`,
            message: `Your refund request for ${params.eventTitle} was declined: ${params.reason || 'Policy exception declined'}.`,
            actionLabel: 'View Booking',
            link: '/my-bookings',
          },
        })
      );
    }
  }

  if (
    params.organizerUserId &&
    (params.stage === 'PROCESSED' || params.stage === 'CREDITED') &&
    (params.organizerBearInr || 0) > 0
  ) {
    ops.push(
      prisma.notification.create({
        data: {
          userPgId: params.organizerUserId,
          roleScope: 'ORGANIZER',
          type: 'REFUND',
          title: `Payout Impact: -₹${(params.organizerBearInr || 0).toLocaleString('en-IN')} (${params.bookingCode})`,
          message: `Refund processed for ${params.eventTitle} (${params.bookingCode}). Organizer net payable adjusted by -₹${(params.organizerBearInr || 0).toLocaleString('en-IN')} (carries forward if current cycle already settled).`,
          actionLabel: 'View Payouts',
          link: '/organizer/refunds-payouts',
        },
      })
    );
  }

  if (params.stage === 'FAILED') {
    ops.push(
      prisma.notification.create({
        data: {
          userPgId: 'ADMIN',
          roleScope: 'ADMIN',
          type: 'SYSTEM',
          title: `Razorpay Refund Failed: ${params.bookingCode}`,
          message: `Refund of ₹${params.amountInr.toLocaleString('en-IN')} failed at Razorpay: ${params.reason || 'Gateway error'}.`,
          actionLabel: 'Retry Refund',
          link: '/admin/refunds?status=FAILED',
        },
      })
    );
  }

  await Promise.allSettled(ops);
}

export interface RefundQueueFilters {
  q?: string;
  status?: string;
  policyCategory?: string;
  reason?: string;
  event?: string;
  organizer?: string;
  minAmount?: number;
  maxAmount?: number;
  minAgeHours?: number;
  sort?: string;
  page?: number;
  limit?: number;
}

export async function queryAdminRefunds(filters: RefundQueueFilters) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 20));
  const threshold = await getHighValueThresholdInr();

  const where: Record<string, unknown> = {};
  if (
    filters.status &&
    ['PENDING', 'APPROVED', 'PROCESSED', 'REJECTED', 'FAILED'].includes(filters.status)
  ) {
    where.status = filters.status;
  }
  if (filters.policyCategory && filters.policyCategory !== 'ALL') {
    where.policyCategory = filters.policyCategory;
  }
  if (filters.minAmount !== undefined && !Number.isNaN(filters.minAmount)) {
    where.amountInr = { ...(where.amountInr as object), gte: filters.minAmount };
  }
  if (filters.maxAmount !== undefined && !Number.isNaN(filters.maxAmount)) {
    where.amountInr = { ...(where.amountInr as object), lte: filters.maxAmount };
  }

  const orderBy =
    filters.sort === 'oldest'
      ? { requestedAt: 'asc' as const }
      : filters.sort === 'amount_desc'
        ? { amountInr: 'desc' as const }
        : { requestedAt: 'desc' as const };

  const [allRefunds, organizers] = await Promise.all([
    prisma.refund.findMany({
      where,
      include: {
        booking: true,
        payment: true,
      },
      orderBy,
    }),
    prisma.organizerProfile.findMany({ select: { userId: true, brandName: true } }),
  ]);

  const orgMap = new Map(organizers.map((o) => [o.userId, o.brandName]));
  const nowMs = Date.now();

  const filtered = allRefunds.filter((r) => {
    const orgName = r.booking.organizerPgId ? orgMap.get(r.booking.organizerPgId) || '' : '';
    const ageHours = Math.max(0, Math.round((nowMs - new Date(r.requestedAt).getTime()) / 3600000));

    if (filters.minAgeHours !== undefined && !Number.isNaN(filters.minAgeHours) && ageHours < filters.minAgeHours) {
      return false;
    }
    if (filters.reason && !r.reason.toLowerCase().includes(filters.reason.toLowerCase())) {
      return false;
    }
    if (filters.event && !r.booking.eventTitle.toLowerCase().includes(filters.event.toLowerCase())) {
      return false;
    }
    if (filters.organizer && !orgName.toLowerCase().includes(filters.organizer.toLowerCase())) {
      return false;
    }
    if (filters.q && filters.q.trim()) {
      const hay = `${r.id} ${r.booking.bookingCode} ${r.booking.eventTitle} ${r.payment.txnRef} ${r.razorpayRefundId || ''} ${r.booking.attendeeName} ${orgName}`.toLowerCase();
      if (!hay.includes(filters.q.trim().toLowerCase())) return false;
    }
    return true;
  });

  const pendingAll = await prisma.refund.findMany({
    where: { status: { in: ['PENDING', 'APPROVED'] } },
    select: { amountInr: true, requiresSecondApproval: true },
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = filtered.slice((page - 1) * limit, page * limit);

  return {
    refunds: paged.map((r) => {
      const ageHours = Math.max(0, Math.round((nowMs - new Date(r.requestedAt).getTime()) / 3600000));
      const slaSeverity = ageHours >= 24 ? 'CRITICAL' : ageHours >= 4 ? 'AGEING' : 'NORMAL';
      const orgBrand = r.booking.organizerPgId ? orgMap.get(r.booking.organizerPgId) || null : null;
      return {
        ...r,
        ageHours,
        slaSeverity,
        organizerBrand: orgBrand,
        highValue: r.amountInr >= threshold,
        booking: {
          ...r.booking,
          attendeeName: maskName(r.booking.attendeeName),
          attendeeEmail: maskEmail(r.booking.attendeeEmail),
        },
      };
    }),
    total,
    page,
    limit,
    totalPages,
    pendingStats: {
      count: pendingAll.length,
      totalInr: pendingAll.reduce((s, p) => s + p.amountInr, 0),
      awaitingSecondApprovalCount: pendingAll.filter((p) => p.requiresSecondApproval).length,
    },
    highValueThresholdInr: threshold,
    razorpayConfigured: isRazorpayConfigured(),
    policyDocument: REFUND_POLICY_DOCUMENT,
  };
}

export async function getRefundDetail(refundId: string) {
  const refund = await prisma.refund.findUnique({
    where: { id: refundId },
    include: {
      booking: { include: { tickets: true, refunds: true } },
      payment: true,
      user: { select: { id: true, name: true, email: true, ghuruCoins: true } },
    },
  });
  if (!refund) return null;

  const [threshold, orgProfile, ledgerEntries, webhooks] = await Promise.all([
    getHighValueThresholdInr(),
    refund.booking.organizerPgId
      ? prisma.organizerProfile.findUnique({
          where: { userId: refund.booking.organizerPgId },
          include: { payouts: { orderBy: { createdAt: 'desc' }, take: 3 } },
        })
      : Promise.resolve(null),
    prisma.organizerLedgerEntry.findMany({
      where: { refundId: refund.id },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.webhookEvent.findMany({
      where: {
        OR: [
          { paymentId: refund.paymentId },
          ...(refund.payment.razorpayPaymentId
            ? [{ razorpayPaymentId: refund.payment.razorpayPaymentId }]
            : []),
        ],
        eventType: { startsWith: 'refund.' },
      },
      orderBy: { receivedAt: 'asc' },
    }),
  ]);

  const otherProcessed = refund.booking.refunds
    .filter((r) => r.id !== refund.id && r.status === 'PROCESSED')
    .reduce((s, r) => s + r.amountInr, 0);

  const computedBreakup = computeRefundBreakup({
    booking: refund.booking,
    alreadyRefundedInr: otherProcessed,
    requestedAmountInr: refund.amountInr,
    policyCategory: refund.policyCategory,
  });

  const timeline = [
    {
      key: 'REQUESTED',
      label: 'Refund Requested',
      status: 'DONE',
      timestamp: refund.requestedAt,
      detail: `${refund.policyCategory}: ${refund.reason}`,
    },
    ...(refund.firstApprovedAt
      ? [
          {
            key: 'FIRST_APPROVAL',
            label: 'First Finance Approval (Maker)',
            status: 'DONE',
            timestamp: refund.firstApprovedAt,
            detail: `Approved by ${refund.firstApprovedByName || 'Admin'}`,
          },
        ]
      : []),
    ...(refund.secondApprovedAt
      ? [
          {
            key: 'SECOND_APPROVAL',
            label: 'Second Senior Approval (Checker)',
            status: 'DONE',
            timestamp: refund.secondApprovedAt,
            detail: `Approved by ${refund.secondApprovedByName || 'Senior Admin'}`,
          },
        ]
      : []),
    ...(refund.initiatedAt
      ? [
          {
            key: 'INITIATED',
            label: 'Initiated at Razorpay',
            status: refund.status === 'FAILED' ? 'FAILED' : 'DONE',
            timestamp: refund.initiatedAt,
            detail: refund.razorpayRefundId
              ? `Razorpay Refund ID: ${refund.razorpayRefundId}`
              : 'Submitted to gateway',
          },
        ]
      : []),
    ...(refund.processedAt
      ? [
          {
            key: 'PROCESSED',
            label:
              refund.status === 'REJECTED'
                ? 'Refund Declined'
                : refund.status === 'FAILED'
                  ? 'Gateway Failed'
                  : 'Refund Processed',
            status:
              refund.status === 'PROCESSED'
                ? 'DONE'
                : refund.status === 'FAILED' || refund.status === 'REJECTED'
                  ? 'FAILED'
                  : 'PENDING',
            timestamp: refund.processedAt,
            detail:
              refund.status === 'FAILED'
                ? refund.gatewayFailureReason || 'Gateway error'
                : refund.adminNotes || 'Completed',
          },
        ]
      : []),
    ...(refund.creditedAt
      ? [
          {
            key: 'CREDITED',
            label: 'Credited Confirmation',
            status: 'DONE',
            timestamp: refund.creditedAt,
            detail:
              refund.refundMethod === 'GHURU_COINS'
                ? 'Credited to customer Ghuru Coins wallet'
                : 'Confirmed via Razorpay refund.processed',
          },
        ]
      : []),
  ];

  return {
    refund,
    breakup:
      refund.ticketRefundInr > 0 || refund.status === 'PROCESSED'
        ? {
            amountInr: refund.amountInr,
            maxRemainingInr: computedBreakup.maxRemainingInr,
            ticketRefundInr: refund.ticketRefundInr || computedBreakup.ticketRefundInr,
            convenienceFeeRefundInr:
              refund.convenienceFeeRefundInr || computedBreakup.convenienceFeeRefundInr,
            gstReversedInr: refund.gstReversedInr || computedBreakup.gstReversedInr,
            commissionReversedInr:
              refund.commissionReversedInr || computedBreakup.commissionReversedInr,
            organizerBearInr: refund.organizerBearInr || computedBreakup.organizerBearInr,
            platformBearInr: refund.platformBearInr || computedBreakup.platformBearInr,
          }
        : computedBreakup,
    highValueThresholdInr: threshold,
    requiresSecondApproval: refund.amountInr >= threshold,
    razorpayConfigured: isRazorpayConfigured(),
    organizer: orgProfile
      ? { id: orgProfile.id, brandName: orgProfile.brandName, payouts: orgProfile.payouts }
      : null,
    ledgerEntries,
    webhooks,
    timeline,
    customer: {
      id: refund.userId,
      name: maskName(refund.booking.attendeeName),
      email: maskEmail(refund.booking.attendeeEmail),
      ghuruCoins: refund.user?.ghuruCoins ?? null,
    },
  };
}

export async function executeRefundDecision(params: {
  req: Request;
  actor: AuthUser;
  refundId: string;
  decision: 'APPROVE' | 'REJECT' | 'RETRY';
  adminNotes?: string;
  refundAmountInr?: number;
  refundMethod?: 'ORIGINAL_PAYMENT' | 'GHURU_COINS';
  customerConsentedWallet?: boolean;
  policyCategory?: string;
}) {
  const { req, actor, refundId, decision } = params;

  const existing = await prisma.refund.findUnique({
    where: { id: refundId },
    include: {
      booking: { include: { refunds: true } },
      payment: true,
    },
  });
  if (!existing) return { status: 404, error: 'Refund not found' };

  if (existing.status === 'PROCESSED') {
    return { status: 409, error: 'Refund is already processed; double-refund blocked.' };
  }

  if (decision === 'REJECT') {
    const reason = params.adminNotes?.trim();
    if (!reason) {
      return { status: 400, error: 'A decline reason (adminNotes) is required when rejecting a refund.' };
    }
    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: 'REJECTED',
          processedAt: new Date(),
          adminNotes: reason,
        },
      });
      await writeAuditLog({
        req,
        tx,
        actor,
        action: 'REFUND_REJECT',
        targetType: 'REFUND',
        targetId: refundId,
        before: { status: existing.status },
        after: { status: r.status, adminNotes: r.adminNotes },
        reason,
      });
      return r;
    });
    await notifyRefundStage({
      userId: existing.userId,
      bookingCode: existing.booking.bookingCode,
      eventTitle: existing.booking.eventTitle,
      amountInr: existing.amountInr,
      stage: 'REJECTED',
      reason,
    });
    return { status: 200, refund: updated };
  }

  // APPROVE or RETRY path
  if (decision === 'RETRY' && existing.status !== 'FAILED') {
    return { status: 400, error: 'Only FAILED refunds can be retried.' };
  }

  const method = params.refundMethod || (existing.refundMethod as 'ORIGINAL_PAYMENT' | 'GHURU_COINS') || 'ORIGINAL_PAYMENT';
  if (method === 'GHURU_COINS') {
    const consented = params.customerConsentedWallet ?? existing.customerConsentedWallet;
    if (!consented || !existing.userId) {
      return {
        status: 400,
        error: 'Wallet/Ghuru Coins refund requires explicit customer consent and a registered customer account.',
      };
    }
  }

  const alreadyProcessedOthers = existing.booking.refunds
    .filter((r) => r.id !== existing.id && r.status === 'PROCESSED')
    .reduce((s, r) => s + r.amountInr, 0);

  const policyCat = params.policyCategory || existing.policyCategory || 'CUSTOMER_WINDOW';
  const breakup = computeRefundBreakup({
    booking: existing.booking,
    alreadyRefundedInr: alreadyProcessedOthers,
    requestedAmountInr: params.refundAmountInr ?? existing.amountInr,
    policyCategory: policyCat,
  });

  if (breakup.amountInr <= 0) {
    return { status: 400, error: 'No refundable balance remains on this booking.' };
  }

  const threshold = await getHighValueThresholdInr();
  const isHighValue = breakup.amountInr >= threshold;

  // Maker-checker gate for high-value refunds
  if (isHighValue && !existing.firstApprovedById) {
    const stageOne = await prisma.$transaction(async (tx) => {
      const r = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: 'APPROVED',
          amountInr: breakup.amountInr,
          policyCategory: policyCat,
          refundMethod: method,
          customerConsentedWallet: Boolean(params.customerConsentedWallet),
          ticketRefundInr: breakup.ticketRefundInr,
          convenienceFeeRefundInr: breakup.convenienceFeeRefundInr,
          gstReversedInr: breakup.gstReversedInr,
          commissionReversedInr: breakup.commissionReversedInr,
          organizerBearInr: breakup.organizerBearInr,
          platformBearInr: breakup.platformBearInr,
          requiresSecondApproval: true,
          firstApprovedById: actor.id,
          firstApprovedByName: actor.name,
          firstApprovedAt: new Date(),
          adminNotes: params.adminNotes?.trim() || 'First approval recorded; awaiting second senior checker.',
        },
      });
      await writeAuditLog({
        req,
        tx,
        actor,
        action: 'REFUND_FIRST_APPROVAL',
        targetType: 'REFUND',
        targetId: refundId,
        before: { status: existing.status },
        after: { status: 'APPROVED', amountInr: breakup.amountInr, requiresSecondApproval: true },
        reason: params.adminNotes?.trim() || `High-value refund (≥₹${threshold}) first approval`,
      });
      return r;
    });
    return {
      status: 200,
      stage: 'AWAITING_SECOND_APPROVAL',
      refund: stageOne,
      message: `High-value refund (≥₹${threshold}) recorded first approval. A different admin with APPROVE_HIGH_VALUE_REFUND permission must confirm second approval before Razorpay execution.`,
    };
  }

  if (isHighValue && existing.firstApprovedById) {
    if (!hasAdminPermission(actor, ADMIN_PERMISSIONS.APPROVE_HIGH_VALUE_REFUND)) {
      return {
        status: 403,
        error: 'Second approval requires APPROVE_HIGH_VALUE_REFUND permission.',
      };
    }
    if (existing.firstApprovedById === actor.id) {
      return {
        status: 400,
        error: 'Maker-checker rule: second approval must be performed by a different admin than the first approver.',
      };
    }
  }

  // Wallet / Ghuru Coins execution (no Razorpay API hit)
  if (method === 'GHURU_COINS') {
    const processed = await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: existing.userId! },
        data: { ghuruCoins: { increment: breakup.amountInr } },
        select: { ghuruCoins: true },
      });
      await tx.coinTransaction.create({
        data: {
          userId: existing.userId!,
          delta: breakup.amountInr,
          balanceAfter: updatedUser.ghuruCoins,
          reason: `Consented wallet refund for ${existing.booking.bookingCode}`,
          bookingId: existing.bookingId,
        },
      });
      const r = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: 'PROCESSED',
          amountInr: breakup.amountInr,
          policyCategory: policyCat,
          refundMethod: 'GHURU_COINS',
          customerConsentedWallet: true,
          gatewayStatus: 'processed',
          ticketRefundInr: breakup.ticketRefundInr,
          convenienceFeeRefundInr: breakup.convenienceFeeRefundInr,
          gstReversedInr: breakup.gstReversedInr,
          commissionReversedInr: breakup.commissionReversedInr,
          organizerBearInr: breakup.organizerBearInr,
          platformBearInr: breakup.platformBearInr,
          secondApprovedById: existing.firstApprovedById ? actor.id : null,
          secondApprovedByName: existing.firstApprovedById ? actor.name : null,
          secondApprovedAt: existing.firstApprovedById ? new Date() : null,
          initiatedAt: new Date(),
          processedAt: new Date(),
          creditedAt: new Date(),
          adminNotes: params.adminNotes?.trim() || 'Refunded to consented Ghuru Coins wallet',
        },
      });
      await recordRefundAccountingAndSync({ tx, refund: r });
      await writeAuditLog({
        req,
        tx,
        actor,
        action: 'REFUND_WALLET_CREDIT',
        targetType: 'REFUND',
        targetId: refundId,
        before: { status: existing.status },
        after: { status: r.status, amountInr: r.amountInr, refundMethod: 'GHURU_COINS' },
        reason: params.adminNotes?.trim() || 'Customer consented Ghuru Coins refund',
      });
      return r;
    });

    await notifyRefundStage({
      userId: existing.userId,
      organizerUserId: existing.booking.organizerPgId,
      bookingCode: existing.booking.bookingCode,
      eventTitle: existing.booking.eventTitle,
      amountInr: breakup.amountInr,
      stage: 'CREDITED',
      refundMethod: 'GHURU_COINS',
      organizerBearInr: breakup.organizerBearInr,
    });
    return { status: 200, refund: processed };
  }

  // Real Razorpay Refund API call with idempotency key
  const idempotencyKey =
    decision === 'RETRY'
      ? `eg_ref_${existing.id}_r_${Date.now()}`
      : existing.idempotencyKey || `eg_ref_${existing.id}_v1`;

  // Save breakup & second approval before remote gateway call so idempotency key persists
  await prisma.refund.update({
    where: { id: refundId },
    data: {
      amountInr: breakup.amountInr,
      policyCategory: policyCat,
      idempotencyKey,
      ticketRefundInr: breakup.ticketRefundInr,
      convenienceFeeRefundInr: breakup.convenienceFeeRefundInr,
      gstReversedInr: breakup.gstReversedInr,
      commissionReversedInr: breakup.commissionReversedInr,
      organizerBearInr: breakup.organizerBearInr,
      platformBearInr: breakup.platformBearInr,
      ...(existing.firstApprovedById
        ? {
            secondApprovedById: actor.id,
            secondApprovedByName: actor.name,
            secondApprovedAt: new Date(),
          }
        : {}),
    },
  });

  const gw = await createRazorpayRefund({
    razorpayPaymentId: existing.payment.razorpayPaymentId || existing.payment.txnRef,
    amountInr: breakup.amountInr,
    idempotencyKey,
    notes: {
      bookingCode: existing.booking.bookingCode,
      refundId: existing.id,
    },
  });

  if (!gw.ok || !gw.refund) {
    const failed = await prisma.$transaction(async (tx) => {
      const r = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: 'FAILED',
          gatewayStatus: 'failed',
          gatewayFailureReason: gw.error || 'Razorpay refund API error',
          initiatedAt: new Date(),
          processedAt: new Date(),
        },
      });
      await writeAuditLog({
        req,
        tx,
        actor,
        action: 'REFUND_GATEWAY_FAILED',
        targetType: 'REFUND',
        targetId: refundId,
        before: { status: existing.status },
        after: { status: 'FAILED', error: gw.error },
        reason: params.adminNotes?.trim() || gw.error || 'Razorpay refund call failed',
      });
      return r;
    });
    await notifyRefundStage({
      bookingCode: existing.booking.bookingCode,
      eventTitle: existing.booking.eventTitle,
      amountInr: breakup.amountInr,
      stage: 'FAILED',
      reason: gw.error,
    });
    return { status: gw.configured ? 502 : 503, error: gw.error, refund: failed };
  }

  const isProcessedImmediately = gw.refund.status === 'processed';
  const saved = await prisma.$transaction(async (tx) => {
    const r = await tx.refund.update({
      where: { id: refundId },
      data: {
        razorpayRefundId: gw.refund!.id,
        gatewayStatus: isProcessedImmediately ? 'processed' : 'initiated',
        status: isProcessedImmediately ? 'PROCESSED' : 'APPROVED',
        initiatedAt: new Date(),
        ...(isProcessedImmediately ? { processedAt: new Date(), creditedAt: new Date() } : {}),
        adminNotes: params.adminNotes?.trim() || `Razorpay refund ${gw.refund!.id} (${gw.refund!.status})`,
      },
    });
    if (isProcessedImmediately) {
      await recordRefundAccountingAndSync({ tx, refund: r });
    }
    await writeAuditLog({
      req,
      tx,
      actor,
      action: isProcessedImmediately ? 'REFUND_PROCESS' : 'REFUND_INITIATE_RAZORPAY',
      targetType: 'REFUND',
      targetId: refundId,
      before: { status: existing.status },
      after: {
        status: r.status,
        razorpayRefundId: gw.refund!.id,
        gatewayStatus: r.gatewayStatus,
        amountInr: r.amountInr,
      },
      reason: params.adminNotes?.trim() || 'Razorpay refund executed',
    });
    return r;
  });

  await notifyRefundStage({
    userId: existing.userId,
    organizerUserId: existing.booking.organizerPgId,
    bookingCode: existing.booking.bookingCode,
    eventTitle: existing.booking.eventTitle,
    amountInr: breakup.amountInr,
    stage: isProcessedImmediately ? 'PROCESSED' : 'INITIATED',
    organizerBearInr: breakup.organizerBearInr,
  });

  return { status: 200, refund: saved };
}

export async function syncRefundStatusFromRazorpay(refundId: string) {
  const existing = await prisma.refund.findUnique({ where: { id: refundId } });
  if (!existing || !existing.razorpayRefundId) {
    return { status: 400, error: 'Refund has no Razorpay refund ID to check.' };
  }
  const gw = await fetchRazorpayRefundById(existing.razorpayRefundId);
  if (!gw.ok || !gw.refund) {
    return { status: gw.configured ? 502 : 503, error: gw.error };
  }
  if (gw.refund.status === 'processed' && existing.status !== 'PROCESSED') {
    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: 'PROCESSED',
          gatewayStatus: 'processed',
          processedAt: new Date(),
          creditedAt: new Date(),
        },
      });
      await recordRefundAccountingAndSync({ tx, refund: r });
      return r;
    });
    return { status: 200, refund: updated, gatewayStatus: gw.refund.status };
  }
  return { status: 200, refund: existing, gatewayStatus: gw.refund.status };
}

export async function previewCancelledEventBulkRefund(eventMongoId: string) {
  const event = await prisma.event.findUnique({
    where: { id: eventMongoId },
    select: { title: true, city: true, status: true, organizerPgId: true },
  });
  if (!event) return { status: 404, error: 'Event not found' };

  const bookings = await prisma.booking.findMany({
    where: { eventMongoId },
    include: { payments: true, refunds: true },
    orderBy: { createdAt: 'asc' },
  });

  const eligible: Array<{
    bookingId: string;
    bookingCode: string;
    attendeeName: string;
    amountInr: number;
    paymentId: string;
    razorpayPaymentId: string | null;
    userId: string | null;
  }> = [];
  const excluded: Array<{ bookingCode: string; reason: string; amountInr: number }> = [];

  for (const b of bookings) {
    if (b.status !== 'CONFIRMED') {
      excluded.push({ bookingCode: b.bookingCode, reason: `Booking status is ${b.status}`, amountInr: b.totalInr });
      continue;
    }
    const existingRefund = b.refunds.find((r) => ['PENDING', 'APPROVED', 'PROCESSED'].includes(r.status));
    if (existingRefund) {
      excluded.push({
        bookingCode: b.bookingCode,
        reason: `Refund already ${existingRefund.status}`,
        amountInr: b.totalInr,
      });
      continue;
    }
    const capturedPay = b.payments.find((p) => p.status === 'CAPTURED');
    if (!capturedPay) {
      excluded.push({ bookingCode: b.bookingCode, reason: 'No captured payment found', amountInr: b.totalInr });
      continue;
    }
    eligible.push({
      bookingId: b.id,
      bookingCode: b.bookingCode,
      attendeeName: maskName(b.attendeeName),
      amountInr: b.totalInr,
      paymentId: capturedPay.id,
      razorpayPaymentId: capturedPay.razorpayPaymentId,
      userId: b.userId,
    });
  }

  return {
    status: 200,
    event,
    eligibleCount: eligible.length,
    totalRefundInr: eligible.reduce((s, e) => s + e.amountInr, 0),
    excludedCount: excluded.length,
    excluded,
    previewItems: eligible,
    razorpayConfigured: isRazorpayConfigured(),
  };
}

export async function executeCancelledEventBulkRefund(params: {
  req: Request;
  actor: AuthUser;
  eventMongoId: string;
  reason: string;
}) {
  const preview = await previewCancelledEventBulkRefund(params.eventMongoId);
  if (preview.status !== 200 || !preview.previewItems) return preview;

  const batchId = `bulk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const results: Array<{
    bookingCode: string;
    refundId?: string;
    outcome: string;
    amountInr: number;
    error?: string;
  }> = [];

  for (const item of preview.previewItems) {
    const createdRefund = await prisma.refund.create({
      data: {
        bookingId: item.bookingId,
        paymentId: item.paymentId,
        userId: item.userId,
        amountInr: item.amountInr,
        reason: params.reason,
        policyCategory: 'EVENT_CANCELLED',
        policyEligible: true,
        status: 'PENDING',
        bulkBatchId: batchId,
      },
    });
    const exec = await executeRefundDecision({
      req: params.req,
      actor: params.actor,
      refundId: createdRefund.id,
      decision: 'APPROVE',
      adminNotes: `Bulk cancelled-event refund (${batchId}): ${params.reason}`,
      policyCategory: 'EVENT_CANCELLED',
    });

    results.push({
      bookingCode: item.bookingCode,
      refundId: createdRefund.id,
      amountInr: item.amountInr,
      outcome:
        exec.status === 200
          ? exec.stage || (exec.refund?.status ?? 'PROCESSED')
          : 'FAILED',
      error: exec.error,
    });
  }

  await writeAuditLog({
    req: params.req,
    actor: params.actor,
    action: 'REFUND_BULK_CANCELLED_EVENT',
    targetType: 'EVENT',
    targetId: params.eventMongoId,
    after: { batchId, totalAttempted: results.length, summary: results.map((r) => r.outcome) },
    reason: params.reason,
  });

  return {
    status: 200,
    batchId,
    results,
    succeededCount: results.filter((r) => ['PROCESSED', 'APPROVED', 'AWAITING_SECOND_APPROVAL'].includes(r.outcome)).length,
    failedCount: results.filter((r) => r.outcome === 'FAILED').length,
  };
}

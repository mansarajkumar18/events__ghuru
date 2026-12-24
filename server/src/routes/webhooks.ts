import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';
import {
  mapFailureReasonPlainLanguage,
  verifyRazorpayWebhookSignature,
} from '../services/razorpayService.js';
import {
  notifyRefundStage,
  recordRefundAccountingAndSync,
} from '../services/refundService.js';

const router = Router();

export async function processRazorpayWebhookPayload(params: {
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  signatureVerified: boolean;
}) {
  const payloadObj = params.payload as {
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          status?: string;
          method?: string;
          bank?: string;
          acquirer_data?: { rrn?: string; upi_transaction_id?: string };
          error_code?: string;
          error_description?: string;
          notes?: { bookingCode?: string; paymentId?: string };
        };
      };
      refund?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          status?: string;
          notes?: { refundId?: string; bookingCode?: string };
        };
      };
      dispute?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          reason_code?: string;
          respond_by?: number;
          status?: string;
        };
      };
    };
  };

  const payEntity = payloadObj.payload?.payment?.entity;
  const disputeEntity = payloadObj.payload?.dispute?.entity;
  const refundEntity = payloadObj.payload?.refund?.entity;

  const rzpPaymentId =
    payEntity?.id || disputeEntity?.payment_id || refundEntity?.payment_id || null;
  const rzpOrderId = payEntity?.order_id || null;
  const bookingCode = payEntity?.notes?.bookingCode || null;

  return prisma.$transaction(async (tx) => {
    // Match existing payment by ID, Razorpay payment ID, Razorpay order ID, or booking code
    let payment = payEntity?.notes?.paymentId
      ? await tx.payment.findUnique({
          where: { id: payEntity.notes.paymentId },
          include: { booking: true },
        })
      : null;

    if (!payment && rzpPaymentId) {
      payment = await tx.payment.findFirst({
        where: { OR: [{ razorpayPaymentId: rzpPaymentId }, { txnRef: rzpPaymentId }] },
        include: { booking: true },
      });
    }
    if (!payment && rzpOrderId) {
      payment = await tx.payment.findFirst({
        where: { razorpayOrderId: rzpOrderId },
        include: { booking: true },
      });
    }
    if (!payment && bookingCode) {
      payment = await tx.payment.findFirst({
        where: { booking: { bookingCode } },
        include: { booking: true },
        orderBy: { paidAt: 'desc' },
      });
    }

    let webhookStatus = 'PROCESSED';
    let errorMessage: string | null = null;

    if (!payment) {
      webhookStatus = 'ORPHAN_NO_MATCH';
      errorMessage = 'No matching payment/booking record found for webhook reference.';
    } else if (params.eventType === 'payment.captured') {
      const gatewayInr =
        typeof payEntity?.amount === 'number' ? Math.round(payEntity.amount / 100) : payment.amountInr;
      const utr =
        payEntity?.acquirer_data?.rrn ||
        payEntity?.acquirer_data?.upi_transaction_id ||
        payment.utrReference;

      const amountMismatch = gatewayInr !== payment.booking.totalInr;

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          razorpayPaymentId: rzpPaymentId || payment.razorpayPaymentId,
          razorpayOrderId: rzpOrderId || payment.razorpayOrderId,
          utrReference: utr || null,
          bankCode: payEntity?.bank || payment.bankCode,
          status: 'CAPTURED',
          webhookConfirmedAt: new Date(),
          reconciliationStatus: amountMismatch ? 'AMOUNT_MISMATCH' : 'MATCHED',
          reconciliationNotes: amountMismatch
            ? `Webhook captured ₹${gatewayInr}, booking total ₹${payment.booking.totalInr}`
            : 'Matched via verified Razorpay webhook',
          reconciledAt: new Date(),
        },
      });

      if (payment.booking.status === 'PENDING') {
        await tx.booking.update({
          where: { id: payment.bookingId },
          data: { status: 'CONFIRMED' },
        });
        const existingTickets = await tx.ticket.count({ where: { bookingId: payment.bookingId } });
        if (existingTickets === 0) {
          const ticketCode = `${payment.booking.bookingCode}-T1`;
          await tx.ticket.create({
            data: {
              bookingId: payment.bookingId,
              ticketCode,
              qrPayload: JSON.stringify({
                v: 1,
                bookingCode: payment.booking.bookingCode,
                ticketCode,
                sig: crypto
                  .createHash('sha256')
                  .update(`${ticketCode}:webhook`)
                  .digest('hex')
                  .slice(0, 12),
              }),
              tierName: 'Standard Admission',
              holderName: payment.booking.attendeeName,
              priceInr: payment.booking.subtotalInr,
              status: 'VALID',
            },
          });
        }
      }
    } else if (params.eventType === 'payment.failed') {
      const code = payEntity?.error_code || 'GATEWAY_ERROR';
      const raw = payEntity?.error_description || 'Payment failed at Razorpay';
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          razorpayPaymentId: rzpPaymentId || payment.razorpayPaymentId,
          razorpayOrderId: rzpOrderId || payment.razorpayOrderId,
          bankCode: payEntity?.bank || payment.bankCode,
          status: 'FAILED',
          failureCode: code,
          failureReason: raw,
          plainFailureReason: mapFailureReasonPlainLanguage(code, raw),
          webhookConfirmedAt: new Date(),
          reconciliationStatus: 'MATCHED',
          reconciledAt: new Date(),
        },
      });
    } else if (params.eventType.startsWith('payment.dispute.')) {
      const disputeInr =
        typeof disputeEntity?.amount === 'number'
          ? Math.round(disputeEntity.amount / 100)
          : payment.amountInr;
      const due =
        typeof disputeEntity?.respond_by === 'number'
          ? new Date(disputeEntity.respond_by * 1000)
          : new Date(Date.now() + 5 * 86400000);
      const disputeStatus =
        params.eventType === 'payment.dispute.won'
          ? 'WON'
          : params.eventType === 'payment.dispute.lost'
            ? 'LOST'
            : params.eventType === 'payment.dispute.under_review'
              ? 'UNDER_REVIEW'
              : 'OPEN';

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          disputeStatus,
          disputeReason: disputeEntity?.reason_code || 'Customer chargeback / dispute',
          disputeAmountInr: disputeInr,
          disputeEvidenceDueAt: due,
          reconciliationStatus:
            disputeStatus === 'WON' ? 'RESOLVED' : disputeStatus === 'LOST' ? 'DISPUTED' : 'DISPUTED',
          reconciledAt: new Date(),
        },
      });
    } else if (
      (params.eventType === 'refund.created' ||
        params.eventType === 'refund.processed' ||
        params.eventType === 'refund.failed') &&
      refundEntity
    ) {
      const refundRecord = refundEntity.id
        ? await tx.refund.findFirst({
            where: {
              OR: [
                { razorpayRefundId: refundEntity.id },
                ...(refundEntity.notes?.refundId ? [{ id: refundEntity.notes.refundId }] : []),
                { paymentId: payment.id },
              ],
            },
          })
        : await tx.refund.findFirst({
            where: { paymentId: payment.id },
            orderBy: { requestedAt: 'desc' },
          });

      if (refundRecord) {
        if (params.eventType === 'refund.created') {
          await tx.refund.update({
            where: { id: refundRecord.id },
            data: {
              razorpayRefundId: refundEntity.id || refundRecord.razorpayRefundId,
              gatewayStatus: 'initiated',
              initiatedAt: refundRecord.initiatedAt ?? new Date(),
              status: refundRecord.status === 'PENDING' ? 'APPROVED' : refundRecord.status,
            },
          });
        } else if (params.eventType === 'refund.processed') {
          const updatedRef = await tx.refund.update({
            where: { id: refundRecord.id },
            data: {
              razorpayRefundId: refundEntity.id || refundRecord.razorpayRefundId,
              gatewayStatus: 'processed',
              status: 'PROCESSED',
              processedAt: refundRecord.processedAt ?? new Date(),
              creditedAt: new Date(),
            },
          });
          await recordRefundAccountingAndSync({ tx, refund: updatedRef });
          await notifyRefundStage({
            userId: updatedRef.userId,
            organizerUserId: payment.booking.organizerPgId,
            bookingCode: payment.booking.bookingCode,
            eventTitle: payment.booking.eventTitle,
            amountInr: updatedRef.amountInr,
            stage: 'CREDITED',
            refundMethod: updatedRef.refundMethod,
            organizerBearInr: updatedRef.organizerBearInr,
          });
        } else if (params.eventType === 'refund.failed') {
          const failMsg = 'Refund payout failed at Razorpay/bank rail; safe to retry.';
          const updatedRef = await tx.refund.update({
            where: { id: refundRecord.id },
            data: {
              razorpayRefundId: refundEntity.id || refundRecord.razorpayRefundId,
              gatewayStatus: 'failed',
              gatewayFailureReason: failMsg,
              status: 'FAILED',
              processedAt: new Date(),
            },
          });
          await notifyRefundStage({
            bookingCode: payment.booking.bookingCode,
            eventTitle: payment.booking.eventTitle,
            amountInr: updatedRef.amountInr,
            stage: 'FAILED',
            reason: failMsg,
          });
        }
      }
      if (params.eventType === 'refund.processed') {
        await tx.payment.update({
          where: { id: payment.id },
          data: { webhookConfirmedAt: new Date() },
        });
      }
    }

    const saved = await tx.webhookEvent.upsert({
      where: { eventId: params.eventId },
      update: {
        status: webhookStatus,
        paymentId: payment?.id ?? null,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPaymentId,
        bookingCode: payment?.booking.bookingCode ?? bookingCode,
        signatureVerified: params.signatureVerified,
        payloadJson: params.payload as object,
        errorMessage,
        processedAt: new Date(),
      },
      create: {
        provider: 'RAZORPAY',
        eventId: params.eventId,
        eventType: params.eventType,
        status: webhookStatus,
        paymentId: payment?.id ?? null,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPaymentId,
        bookingCode: payment?.booking.bookingCode ?? bookingCode,
        signatureVerified: params.signatureVerified,
        payloadJson: params.payload as object,
        errorMessage,
        processedAt: new Date(),
      },
    });

    return { webhookEvent: saved, matchedPaymentId: payment?.id ?? null };
  });
}

router.post('/razorpay', async (req, res, next) => {
  try {
    const rawBody =
      (req as unknown as { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body || {});
    const sig = req.header('x-razorpay-signature');
    const check = verifyRazorpayWebhookSignature(rawBody, sig);

    if (check.configured && !check.verified) {
      const failedEventId =
        req.header('x-razorpay-event-id') ||
        `rzp_sigfail_${crypto.createHash('sha256').update(rawBody).update(String(Date.now())).digest('hex').slice(0, 16)}`;
      const bodyPayload = (req.body || {}) as {
        event?: string;
        payload?: { payment?: { entity?: { id?: string; order_id?: string; notes?: { bookingCode?: string } } } };
      };
      const payEnt = bodyPayload.payload?.payment?.entity;

      await prisma.webhookEvent
        .create({
          data: {
            provider: 'RAZORPAY',
            eventId: failedEventId,
            eventType: String(bodyPayload.event || 'signature.verification_failed'),
            status: 'FAILED',
            razorpayPaymentId: payEnt?.id ?? null,
            razorpayOrderId: payEnt?.order_id ?? null,
            bookingCode: payEnt?.notes?.bookingCode ?? null,
            signatureVerified: false,
            payloadJson: (req.body ?? {}) as object,
            errorMessage: 'Invalid Razorpay webhook signature (401 rejected)',
            processedAt: new Date(),
          },
        })
        .catch(() => {});

      await prisma.notification
        .create({
          data: {
            userPgId: 'ALL',
            roleScope: 'ADMIN',
            type: 'SYSTEM',
            priority: 'CRITICAL',
            title: 'Razorpay Webhook Signature Verification Failed',
            message: `Rejected unverified webhook event (${String(bodyPayload.event || 'unknown')}). Inspect Reconciliation immediately.`,
            actionLabel: 'Inspect Webhooks',
            link: '/admin/payments?tab=reconciliation',
          },
        })
        .catch(() => {});

      res.status(401).json({ error: 'Invalid Razorpay webhook signature' });
      return;
    }

    const eventType = String(req.body?.event || '');
    if (!eventType) {
      res.status(400).json({ error: 'Missing Razorpay event type' });
      return;
    }

    const eventId =
      req.header('x-razorpay-event-id') ||
      `rzp_evt_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 20)}`;

    const existing = await prisma.webhookEvent.findUnique({ where: { eventId } });
    if (existing && existing.status === 'PROCESSED') {
      res.json({ ok: true, idempotent: true, webhookEventId: existing.id });
      return;
    }

    const result = await processRazorpayWebhookPayload({
      eventId,
      eventType,
      payload: req.body as Record<string, unknown>,
      signatureVerified: check.verified,
    });

    res.json({ ok: true, idempotent: false, ...result });
  } catch (err) {
    next(err);
  }
});

export default router;

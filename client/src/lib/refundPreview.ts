import { formatDateTimeIst, formatInr } from './format';

export interface RefundPreview {
  eligible: boolean;
  deadlineLabel: string | null;
  estimatedRefundInr: number;
  summary: string;
}

/**
 * Computes a transparent pre-booking/post-booking refund estimate from
 * the event start time, stated refund policy, and ticket/order totals.
 */
export function computeRefundPreview(params: {
  startAt?: string | null;
  refundPolicy?: string | null;
  totalInr: number;
  subtotalInr?: number;
}): RefundPreview {
  const { startAt, refundPolicy, totalInr, subtotalInr } = params;
  const policyText = (refundPolicy || '').toLowerCase();

  if (totalInr <= 0) {
    return {
      eligible: true,
      deadlineLabel: null,
      estimatedRefundInr: 0,
      summary: 'Free pass — cancel anytime from My Bookings so another attendee can claim your spot.',
    };
  }

  if (/non[-\s]?refundable|no\s+refunds?/i.test(policyText)) {
    return {
      eligible: false,
      deadlineLabel: null,
      estimatedRefundInr: 0,
      summary: 'This ticket is marked non-refundable by the organizer.',
    };
  }

  const hoursMatch = policyText.match(/(\d+)\s*(?:hrs?|hours?)/i);
  const cutoffHours = hoursMatch ? Math.max(1, Number(hoursMatch[1])) : 24;
  const refundBase = subtotalInr !== undefined && subtotalInr > 0 ? subtotalInr : totalInr;

  if (startAt) {
    const startMs = new Date(startAt).getTime();
    if (Number.isFinite(startMs)) {
      const deadlineDate = new Date(startMs - cutoffHours * 3600 * 1000);
      const nowMs = Date.now();
      const eligible = nowMs < deadlineDate.getTime();
      const deadlineLabel = formatDateTimeIst(deadlineDate.toISOString());
      return {
        eligible,
        deadlineLabel,
        estimatedRefundInr: eligible ? refundBase : 0,
        summary: eligible
          ? `Cancel before ${deadlineLabel} for an estimated ${formatInr(refundBase)} refund (ticket value; convenience fee may be non-refundable per policy).`
          : `Standard ${cutoffHours}-hour cancellation window closed on ${deadlineLabel}.`,
      };
    }
  }

  return {
    eligible: true,
    deadlineLabel: null,
    estimatedRefundInr: refundBase,
    summary: `Up to ${formatInr(refundBase)} refundable within the organizer's ${cutoffHours}-hour pre-event window.`,
  };
}

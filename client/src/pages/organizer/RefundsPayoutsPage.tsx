import { useEffect, useState } from 'react';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';

interface RefundRow {
  id: string;
  amountInr: number;
  reason: string;
  status: string;
  booking: { bookingCode: string; eventTitle: string; attendeeName: string };
}

interface PayoutRow {
  id: string;
  payoutRef: string;
  amountInr: number;
  periodLabel: string;
  status: string;
  utr?: string | null;
  transferMode?: string;
  settledAt?: string | null;
}

interface PayableBreakdown {
  eligibleGrossSalesInr: number;
  unsettledGrossSalesInr: number;
  eligibleCommissionInr: number;
  gstOnCommissionInr: number;
  tdsInr: number;
  refundClawbacksInr: number;
  disputeHoldInr: number;
  priorPaidOrProcessingInr: number;
  netPayableInr: number;
  carryForwardInr: number;
  policy: {
    settlementBufferDaysAfterEvent: number;
    minimumPayoutThresholdInr: number;
    tdsPercent: number;
    gstOnCommissionPercent: number;
  };
}

export function RefundsPayoutsPage() {
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [payable, setPayable] = useState<PayableBreakdown | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch<{
      refunds: RefundRow[];
      payouts: PayoutRow[];
      payableBreakdown?: PayableBreakdown | null;
      payoutBlockedReason?: string | null;
    }>('/organizer/refunds-payouts').catch(() => ({
      refunds: [],
      payouts: [],
      payableBreakdown: null,
      payoutBlockedReason: null,
    }));
    setRefunds(res.refunds);
    setPayouts(res.payouts);
    setPayable(res.payableBreakdown ?? null);
    setBlockedReason(res.payoutBlockedReason ?? null);
  };

  useEffect(() => {
    load();
  }, []);

  const decideRefund = async (refundId: string, decision: 'APPROVE' | 'REJECT') => {
    await apiFetch(`/organizer/refunds/${refundId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    load();
  };

  return (
    <OrganizerLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Refunds &amp; Payouts</h1>
        <p className="font-body text-body-md text-muted-text">
          Review attendee cancellation requests and track transparent bank settlement calculations.
        </p>
      </div>

      {blockedReason && (
        <div className="p-md rounded-lg bg-error/10 border border-error/30 text-sm text-main-text">
          <strong>Payout Notice:</strong> {blockedReason}
        </div>
      )}

      {payable && (
        <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-sm text-xs">
          <div className="flex flex-wrap justify-between items-center gap-xs">
            <h2 className="font-headline text-title-md text-main-text">
              Transparent Settlement Breakup (Matches Admin Finance)
            </h2>
            <span className="text-muted-text">
              Buffer: Event + {payable.policy.settlementBufferDaysAfterEvent}d • Min Payout{' '}
              {formatInrRaw(payable.policy.minimumPayoutThresholdInr)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-xs">
            <div className="p-sm rounded bg-page-bg">
              <span className="text-muted-text block">Eligible Ticket Sales</span>
              <strong className="text-sm">{formatInrRaw(payable.eligibleGrossSalesInr)}</strong>
            </div>
            <div className="p-sm rounded bg-page-bg">
              <span className="text-muted-text block">Commission</span>
              <strong className="text-sm">-{formatInrRaw(payable.eligibleCommissionInr)}</strong>
            </div>
            <div className="p-sm rounded bg-page-bg">
              <span className="text-muted-text block">GST ({payable.policy.gstOnCommissionPercent}%)</span>
              <strong className="text-sm">-{formatInrRaw(payable.gstOnCommissionInr)}</strong>
            </div>
            <div className="p-sm rounded bg-page-bg">
              <span className="text-muted-text block">TDS ({payable.policy.tdsPercent}%)</span>
              <strong className="text-sm">-{formatInrRaw(payable.tdsInr)}</strong>
            </div>
            <div className="p-sm rounded bg-page-bg">
              <span className="text-muted-text block">Refunds &amp; Disputes</span>
              <strong className="text-sm text-error">
                -{formatInrRaw(payable.refundClawbacksInr + payable.disputeHoldInr)}
              </strong>
            </div>
            <div className="p-sm rounded bg-page-bg">
              <span className="text-muted-text block">Already Settled</span>
              <strong className="text-sm">-{formatInrRaw(payable.priorPaidOrProcessingInr)}</strong>
            </div>
            <div className="p-sm rounded bg-purple-light/50 border border-electric-purple/30">
              <span className="text-electric-purple block font-semibold">Net Payable</span>
              <strong className="text-base text-electric-purple">
                {formatInrRaw(payable.netPayableInr)}
              </strong>
            </div>
          </div>
          {payable.carryForwardInr !== 0 && (
            <p className="text-muted-text">
              Carried-forward balance: {formatInrRaw(payable.carryForwardInr)} (applies automatically in next cycle).
            </p>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        <section className="lg:col-span-7 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md text-main-text">
            Refund Requests ({refunds.length})
          </h2>
          {refunds.length === 0 ? (
            <p className="font-body text-body-md text-muted-text">No pending refund requests.</p>
          ) : (
            refunds.map((r) => (
              <div key={r.id} className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-lg text-main-text">
                    {r.booking.attendeeName} ({r.booking.bookingCode})
                  </span>
                  <StatusPill
                    label={r.status}
                    tone={r.status === 'PROCESSED' ? 'success' : r.status === 'REJECTED' ? 'error' : 'warning'}
                  />
                </div>
                <p className="font-body text-body-md text-muted-text">{r.booking.eventTitle}</p>
                <p className="font-body text-label-md text-main-text">Reason: {r.reason}</p>
                <div className="flex items-center justify-between pt-xs">
                  <span className="font-price text-title-md tabular-nums">
                    {formatInrRaw(r.amountInr)}
                  </span>
                  {r.status === 'PENDING' && (
                    <div className="flex gap-xs">
                      <button
                        type="button"
                        onClick={() => decideRefund(r.id, 'APPROVE')}
                        className="min-h-[40px] px-md rounded-md bg-success text-card-surface font-label text-label-md"
                      >
                        Approve Refund
                      </button>
                      <button
                        type="button"
                        onClick={() => decideRefund(r.id, 'REJECT')}
                        className="min-h-[40px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </section>

        <section className="lg:col-span-5 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md text-main-text">Payout History &amp; Invoices</h2>
          {payouts.map((p) => (
            <div key={p.id} className="p-md rounded-md bg-page-bg border border-border-line flex items-center justify-between">
              <div>
                <p className="font-label text-label-lg text-main-text">{p.payoutRef}</p>
                <p className="font-body text-label-sm text-muted-text">
                  {p.periodLabel} {p.utr ? `• UTR ${p.utr}` : ''}
                </p>
                {p.settledAt && (
                  <p className="font-label text-label-sm text-muted-text">
                    Settled {formatDateTime(p.settledAt)}
                  </p>
                )}
              </div>
              <div className="text-right space-y-micro">
                <p className="font-price text-title-md tabular-nums">{formatInrRaw(p.amountInr)}</p>
                <StatusPill label={p.status} tone={p.status === 'PAID' ? 'success' : 'warning'} />
              </div>
            </div>
          ))}
        </section>
      </div>
    </OrganizerLayout>
  );
}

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
  settledAt?: string | null;
}

export function RefundsPayoutsPage() {
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);

  const load = async () => {
    const res = await apiFetch<{ refunds: RefundRow[]; payouts: PayoutRow[] }>(
      '/organizer/refunds-payouts'
    ).catch(() => ({ refunds: [], payouts: [] }));
    setRefunds(res.refunds);
    setPayouts(res.payouts);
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
          Review attendee cancellation requests and track weekly bank settlements.
        </p>
      </div>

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
                <p className="font-body text-label-sm text-muted-text">{p.periodLabel}</p>
                {p.settledAt && (
                  <p className="font-label text-label-sm text-muted-text">
                    Settled {formatDateTime(p.settledAt)}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="font-price text-title-md tabular-nums">{formatInrRaw(p.amountInr)}</p>
                <StatusPill label={p.status} tone={p.status === 'PAID' ? 'success' : 'purple'} />
              </div>
            </div>
          ))}
        </section>
      </div>
    </OrganizerLayout>
  );
}

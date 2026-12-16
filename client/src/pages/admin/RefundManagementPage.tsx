import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';

interface AdminRefundRow {
  id: string;
  amountInr: number;
  reason: string;
  status: string;
  requestedAt: string;
  booking: { bookingCode: string; eventTitle: string; attendeeName: string };
  payment: { txnRef: string; provider: string };
}

export function RefundManagementPage() {
  const [refunds, setRefunds] = useState<AdminRefundRow[]>([]);

  const load = async () => {
    const res = await apiFetch<{ refunds: AdminRefundRow[] }>('/admin/refunds').catch(() => ({
      refunds: [],
    }));
    setRefunds(res.refunds);
  };

  useEffect(() => {
    load();
  }, []);

  const processRefund = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    await apiFetch(`/admin/refunds/${id}/process`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    load();
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Refund Management</h1>
        <p className="font-body text-body-md text-muted-text">
          Pending Refunds &amp; Policy Exceptions — updates Booking, Payment &amp; Ticket status atomically.
        </p>
      </div>

      <div className="flex flex-col gap-md">
        {refunds.length === 0 ? (
          <div className="bg-card-surface border border-border-line rounded-lg p-lg text-muted-text">
            No refund requests in queue.
          </div>
        ) : (
          refunds.map((r) => (
            <article key={r.id} className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col lg:flex-row lg:items-center justify-between gap-md">
              <div className="flex flex-col gap-micro">
                <div className="flex items-center gap-xs">
                  <span className="font-label text-label-sm uppercase text-electric-purple tabular-nums">
                    {r.booking.bookingCode} • {r.payment.txnRef}
                  </span>
                  <StatusPill
                    label={r.status}
                    tone={r.status === 'PROCESSED' ? 'success' : r.status === 'REJECTED' ? 'error' : 'warning'}
                  />
                </div>
                <h2 className="font-title text-title-md text-main-text">
                  {r.booking.attendeeName} — {r.booking.eventTitle}
                </h2>
                <p className="font-body text-body-md text-muted-text">{r.reason}</p>
                <p className="font-label text-label-sm text-muted-text tabular-nums">
                  Requested {formatDateTime(r.requestedAt)} • {r.payment.provider}
                </p>
              </div>

              <div className="flex items-center gap-sm shrink-0">
                <span className="font-price text-headline-md tabular-nums">
                  {formatInrRaw(r.amountInr)}
                </span>
                {r.status === 'PENDING' && (
                  <div className="flex gap-xs">
                    <button
                      type="button"
                      onClick={() => processRefund(r.id, 'APPROVE')}
                      className="min-h-[44px] px-md rounded-md bg-success text-card-surface font-label text-label-md"
                    >
                      Process Refund
                    </button>
                    <button
                      type="button"
                      onClick={() => processRefund(r.id, 'REJECT')}
                      className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-error font-label text-label-md"
                    >
                      Decline
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))
        )}
      </div>
    </AdminLayout>
  );
}

import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';

interface PaymentRow {
  id: string;
  txnRef: string;
  method: string;
  provider: string;
  amountInr: number;
  status: string;
  paidAt: string;
  booking: {
    bookingCode: string;
    eventTitle: string;
    city: string;
    attendeeName: string;
    status: string;
  };
}

export function PaymentsMonitoringPage() {
  const [payments, setPayments] = useState<PaymentRow[]>([]);

  useEffect(() => {
    apiFetch<{ payments: PaymentRow[] }>('/admin/payments')
      .then((res) => setPayments(res.payments))
      .catch(() => {});
  }, []);

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">
          Bookings &amp; Payments Monitoring
        </h1>
        <p className="font-body text-body-md text-muted-text">
          Live ACID payment ledger from PostgreSQL across UPI, Cards, and NetBanking.
        </p>
      </div>

      <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-border-line bg-page-bg font-label text-label-sm uppercase text-muted-text">
              <th className="p-md">Txn Reference</th>
              <th className="p-md">Booking</th>
              <th className="p-md">Attendee</th>
              <th className="p-md">Method</th>
              <th className="p-md">Amount</th>
              <th className="p-md">Status</th>
              <th className="p-md">Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id} className="border-b border-border-line last:border-b-0">
                <td className="p-md font-label text-label-md text-electric-purple tabular-nums">
                  {p.txnRef}
                </td>
                <td className="p-md">
                  <p className="font-label text-label-md">{p.booking.bookingCode}</p>
                  <p className="font-body text-label-sm text-muted-text">{p.booking.eventTitle}</p>
                </td>
                <td className="p-md font-body text-body-md">{p.booking.attendeeName}</td>
                <td className="p-md font-label text-label-sm">{p.provider} ({p.method})</td>
                <td className="p-md font-price text-price-md tabular-nums">{formatInrRaw(p.amountInr)}</td>
                <td className="p-md">
                  <StatusPill
                    label={p.status}
                    tone={p.status === 'CAPTURED' ? 'success' : p.status === 'REFUNDED' ? 'purple' : 'warning'}
                  />
                </td>
                <td className="p-md font-label text-label-sm text-muted-text tabular-nums">
                  {formatDateTime(p.paidAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </AdminLayout>
  );
}

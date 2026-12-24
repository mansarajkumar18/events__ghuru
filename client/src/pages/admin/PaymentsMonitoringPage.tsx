import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { useAuth } from '../../context/AuthContext';
import { PaymentDetailDrawer } from '../../components/admin/payments/PaymentDetailDrawer';

interface PaymentRow {
  id: string;
  txnRef: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  utrReference: string | null;
  method: string;
  provider: string;
  bankCode: string | null;
  amountInr: number;
  status: string;
  isSimulated?: boolean;
  isDemo?: boolean;
  failureCode: string | null;
  plainFailureReason: string | null;
  reconciliationStatus: string;
  disputeStatus: string;
  disputeEvidenceDueAt: string | null;
  paidAt: string;
  refundedInr: number;
  booking: {
    id: string;
    bookingCode: string;
    eventTitle: string;
    category: string;
    city: string;
    organizerBrand: string | null;
    attendeeName: string;
    attendeeEmail: string;
    status: string;
    totalInr: number;
  };
}

interface TotalsRow {
  orders: number;
  gmvInr: number;
  feesInr: number;
  commissionInr: number;
  convenienceFeeInr: number;
  gstInr: number;
  refundsInr: number;
  netRevenueInr: number;
  attemptedCount: number;
  paymentSuccessRatePct: number;
}

interface PaymentsResponse {
  payments: PaymentRow[];
  totalsRow: TotalsRow;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  filtersMeta: { cities: string[]; categories: string[] };
}

interface ReconciliationResponse {
  razorpayConfigured: boolean;
  webhookSecretConfigured: boolean;
  summary: {
    totalChecked: number;
    unresolvedCount: number;
    matchedCount: number;
    paidAtRazorpayOrderPending: number;
    webhookMissed: number;
    amountMismatch: number;
    duplicatePayment: number;
    disputed: number;
    scanUpdates: number;
  };
  mismatches: Array<{
    id: string;
    txnRef: string;
    razorpayPaymentId: string | null;
    amountInr: number;
    status: string;
    reconciliationStatus: string;
    reconciliationNotes: string | null;
    paidAt: string;
    booking: { bookingCode: string; eventTitle: string; attendeeName: string; totalInr: number };
  }>;
  disputes: Array<{
    id: string;
    txnRef: string;
    disputeStatus: string;
    disputeReason: string | null;
    disputeAmountInr: number | null;
    disputeEvidenceDueAt: string | null;
    booking: { bookingCode: string; eventTitle: string };
  }>;
  webhookIssues: Array<{
    id: string;
    eventId: string;
    eventType: string;
    status: string;
    bookingCode: string | null;
    errorMessage: string | null;
    receivedAt: string;
  }>;
}

interface FailureAnalyticsResponse {
  summary: {
    totalFailed: number;
    failedInr: number;
    retriedCount: number;
    retrySuccessCount: number;
    retrySuccessRatePct: number;
  };
  byMethod: Array<{ method: string; totalAttempts: number; failedCount: number; failedInr: number; failureRatePct: number }>;
  byBank: Array<{ bank: string; failedCount: number; failedInr: number }>;
  byReason: Array<{ code: string; plainReason: string; failedCount: number; failedInr: number }>;
}

export function PaymentsMonitoringPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = (searchParams.get('tab') as 'ledger' | 'reconciliation' | 'failures') || 'ledger';
  const q = searchParams.get('q') || '';
  const status = searchParams.get('status') || 'ALL';
  const method = searchParams.get('method') || 'ALL';
  const city = searchParams.get('city') || 'All';
  const category = searchParams.get('category') || 'All';
  const range = searchParams.get('range') || '30d';
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const minAmount = searchParams.get('minAmount') || '';
  const maxAmount = searchParams.get('maxAmount') || '';
  const failureReason = searchParams.get('failureReason') || '';
  const reconciliationStatus = searchParams.get('reconciliationStatus') || 'ALL';
  const sort = searchParams.get('sort') || 'paidAt_desc';
  const page = Number(searchParams.get('page') || '1') || 1;

  const perms = user?.permissions || [];
  const hasPerm = (p: string) => perms.includes('*') || perms.includes(p);
  const canExport = hasPerm('EXPORT_REPORTS');
  const canReconcile = hasPerm('RECONCILE_PAYMENTS');

  const [ledger, setLedger] = useState<PaymentsResponse | null>(null);
  const [recon, setRecon] = useState<ReconciliationResponse | null>(null);
  const [failures, setFailures] = useState<FailureAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [actionMsg, setActionMsg] = useState('');

  const setFilter = (key: string, val: string) => {
    const next = new URLSearchParams(searchParams);
    if (!val || val === 'ALL' || val === 'All' || (key === 'tab' && val === 'ledger')) {
      next.delete(key);
    } else {
      next.set(key, val);
    }
    if (key !== 'page' && key !== 'tab') next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const buildFilterQuery = () => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (status !== 'ALL') qs.set('status', status);
    if (method !== 'ALL') qs.set('method', method);
    if (city !== 'All') qs.set('city', city);
    if (category !== 'All') qs.set('category', category);
    if (range) qs.set('range', range);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (minAmount) qs.set('minAmount', minAmount);
    if (maxAmount) qs.set('maxAmount', maxAmount);
    if (failureReason) qs.set('failureReason', failureReason);
    if (reconciliationStatus !== 'ALL') qs.set('reconciliationStatus', reconciliationStatus);
    if (sort) qs.set('sort', sort);
    qs.set('page', String(page));
    return qs.toString();
  };

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = buildFilterQuery();
      if (tab === 'reconciliation') {
        const res = await apiFetch<ReconciliationResponse>('/admin/payments/reconciliation');
        setRecon(res);
      } else if (tab === 'failures') {
        const res = await apiFetch<FailureAnalyticsResponse>(`/admin/payments/failures?${qs}`);
        setFailures(res);
      } else {
        const res = await apiFetch<PaymentsResponse>(`/admin/payments?${qs}`);
        setLedger(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payment monitoring data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [tab, q, status, method, city, category, range, from, to, minAmount, maxAmount, failureReason, reconciliationStatus, sort, page]);

  const handleExportCsv = async () => {
    try {
      const token = getStoredToken();
      const res = await fetch(getApiUrl(`/api/admin/payments/export?${buildFilterQuery()}`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'event-ghuru-payments.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleRunScan = async () => {
    setBusyAction(true);
    setActionMsg('');
    try {
      const res = await apiFetch<ReconciliationResponse>('/admin/payments/reconciliation/scan', {
        method: 'POST',
      });
      setRecon(res);
      setActionMsg(
        `Scan complete: ${res.summary.unresolvedCount} unresolved mismatch(es) (${res.summary.scanUpdates} record(s) updated).`
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Reconciliation scan failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleReplayWebhook = async (webhookId: string) => {
    setBusyAction(true);
    setActionMsg('');
    try {
      await apiFetch(`/admin/payments/webhooks/${webhookId}/replay`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Replayed from Reconciliation tab' }),
      });
      setActionMsg('Webhook replayed idempotently.');
      await loadData();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Replay failed');
    } finally {
      setBusyAction(false);
    }
  };

  const statusTone = (st: string) =>
    st === 'CAPTURED' || st === 'MATCHED' || st === 'RESOLVED' || st === 'WON'
      ? 'success'
      : st === 'REFUNDED'
        ? 'purple'
        : st === 'FAILED' || st === 'LOST' || st === 'DISPUTED' || st === 'DUPLICATE_PAYMENT' || st === 'AMOUNT_MISMATCH'
          ? 'error'
          : 'warning';

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-s">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Bookings &amp; Payments Monitoring
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Razorpay gateway ledger, reconciliation mismatches, webhook recovery, and failure diagnostics.
          </p>
        </div>

        <div className="flex items-center gap-xs flex-wrap">
          <Link
            to="/admin/payouts"
            className="px-s py-micro rounded-pill bg-deep-navy text-white text-xs font-label uppercase"
          >
            Organizer Payouts &amp; Tax Ledgers
          </Link>
          {canExport && tab === 'ledger' && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-s py-micro rounded-pill border border-border-line bg-card-surface text-xs font-label uppercase hover:bg-page-bg"
            >
              Export Masked CSV
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-xs border-b border-border-line pb-xs">
        {(
          [
            ['ledger', 'Transactions Ledger'],
            ['reconciliation', 'Reconciliation & Disputes'],
            ['failures', 'Failed Payments Analytics'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter('tab', k)}
            className={`px-m py-micro rounded-pill font-label text-label-sm ${
              tab === k
                ? 'bg-electric-purple text-white'
                : 'bg-card-surface border border-border-line text-muted-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {actionMsg && (
        <div className="p-s rounded-lg bg-purple-light text-electric-purple text-xs font-medium">
          {actionMsg}
        </div>
      )}

      {/* Filter Bar (Ledger & Failures) */}
      {tab !== 'reconciliation' && (
        <section className="bg-card-surface border border-border-line rounded-lg p-md space-y-s">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-s">
            <input
              value={q}
              onChange={(e) => setFilter('q', e.target.value)}
              placeholder="Search order, Razorpay ID, UTR, user, organizer, event..."
              aria-label="Search payments"
              className="lg:col-span-2 h-10 px-s rounded border border-border-line bg-page-bg text-sm"
            />
            <select
              value={range}
              onChange={(e) => setFilter('range', e.target.value)}
              aria-label="Date range"
              className="h-10 px-s rounded border border-border-line bg-page-bg text-sm"
            >
              <option value="today">Today (IST)</option>
              <option value="yesterday">Yesterday</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="this_month">This month</option>
              <option value="last_month">Last month</option>
              <option value="custom">Custom range</option>
            </select>
            <select
              value={status}
              onChange={(e) => setFilter('status', e.target.value)}
              aria-label="Filter by status"
              className="h-10 px-s rounded border border-border-line bg-page-bg text-sm"
            >
              <option value="ALL">All Statuses</option>
              <option value="CAPTURED">Captured</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
              <option value="REFUNDED">Refunded</option>
            </select>
            <select
              value={method}
              onChange={(e) => setFilter('method', e.target.value)}
              aria-label="Filter by payment method"
              className="h-10 px-s rounded border border-border-line bg-page-bg text-sm"
            >
              <option value="ALL">All Methods</option>
              <option value="UPI">UPI</option>
              <option value="CARD">Card</option>
              <option value="NETBANKING">NetBanking</option>
              <option value="WALLET">Wallet</option>
            </select>
            <select
              value={sort}
              onChange={(e) => setFilter('sort', e.target.value)}
              aria-label="Sort transactions"
              className="h-10 px-s rounded border border-border-line bg-page-bg text-sm"
            >
              <option value="paidAt_desc">Newest First</option>
              <option value="paidAt_asc">Oldest First</option>
              <option value="amount_desc">Highest Amount</option>
              <option value="amount_asc">Lowest Amount</option>
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-s text-xs">
            <select
              value={city}
              onChange={(e) => setFilter('city', e.target.value)}
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            >
              <option value="All">All Cities</option>
              {(ledger?.filtersMeta.cities || ['Chennai', 'Bengaluru', 'Mumbai']).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={category}
              onChange={(e) => setFilter('category', e.target.value)}
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            >
              <option value="All">All Categories</option>
              {(ledger?.filtersMeta.categories || ['Concerts', 'Comedy', 'Sports', 'Food Festivals']).map(
                (c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                )
              )}
            </select>
            <input
              type="number"
              value={minAmount}
              onChange={(e) => setFilter('minAmount', e.target.value)}
              placeholder="Min ₹"
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            />
            <input
              type="number"
              value={maxAmount}
              onChange={(e) => setFilter('maxAmount', e.target.value)}
              placeholder="Max ₹"
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            />
            <input
              value={failureReason}
              onChange={(e) => setFilter('failureReason', e.target.value)}
              placeholder="Failure reason..."
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            />
            <select
              value={reconciliationStatus}
              onChange={(e) => setFilter('reconciliationStatus', e.target.value)}
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            >
              <option value="ALL">All Recon States</option>
              <option value="MISMATCH">Unresolved Mismatches Only</option>
              <option value="MATCHED">Matched</option>
              <option value="WEBHOOK_MISSED">Webhook Missed</option>
              <option value="PAID_AT_RAZORPAY_ORDER_PENDING">Paid at RZP / Order Pending</option>
              <option value="AMOUNT_MISMATCH">Amount Mismatch</option>
              <option value="DUPLICATE_PAYMENT">Duplicate Payment</option>
              <option value="DISPUTED">Disputed</option>
            </select>
          </div>

          {range === 'custom' && (
            <div className="flex flex-wrap gap-s items-center text-xs">
              <label>
                From:{' '}
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFilter('from', e.target.value)}
                  className="h-8 px-xs rounded border border-border-line"
                />
              </label>
              <label>
                To:{' '}
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setFilter('to', e.target.value)}
                  className="h-8 px-xs rounded border border-border-line"
                />
              </label>
            </div>
          )}
        </section>
      )}

      {loading ? (
        <div className="space-y-s animate-pulse">
          <div className="h-20 bg-card-surface border border-border-line rounded-lg" />
          <div className="h-64 bg-card-surface border border-border-line rounded-lg" />
        </div>
      ) : error ? (
        <ErrorRetry message={error} onRetry={loadData} />
      ) : tab === 'ledger' && ledger ? (
        <>
          {/* Totals Row Reconciled with Dashboard */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-s">
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Orders (Success)</p>
              <p className="font-heading text-lg text-main-text tabular-nums">
                {ledger.totalsRow.orders}
              </p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Gross GMV</p>
              <p className="font-heading text-lg text-main-text tabular-nums">
                {formatInrRaw(ledger.totalsRow.gmvInr)}
              </p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Platform Fees</p>
              <p className="font-heading text-lg text-main-text tabular-nums">
                {formatInrRaw(ledger.totalsRow.feesInr)}
              </p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">GST Collected</p>
              <p className="font-heading text-lg text-main-text tabular-nums">
                {formatInrRaw(ledger.totalsRow.gstInr)}
              </p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Refunds Processed</p>
              <p className="font-heading text-lg text-error tabular-nums">
                {formatInrRaw(ledger.totalsRow.refundsInr)}
              </p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Success Rate</p>
              <p className="font-heading text-lg text-electric-purple tabular-nums">
                {ledger.totalsRow.paymentSuccessRatePct}% ({ledger.totalsRow.attemptedCount} txns)
              </p>
            </div>
          </section>

          {ledger.payments.length === 0 ? (
            <EmptyState
              title="No transactions match these filters"
              message="Try widening the date range, clearing search text, or resetting status filters."
            />
          ) : (
            <>
              <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-line bg-page-bg font-label text-label-sm uppercase text-muted-text">
                      <th className="p-md">Txn &amp; Gateway Refs</th>
                      <th className="p-md">Booking &amp; Event</th>
                      <th className="p-md">Customer</th>
                      <th className="p-md">Method</th>
                      <th className="p-md">Amount</th>
                      <th className="p-md">Status &amp; Recon</th>
                      <th className="p-md">Timestamp</th>
                      <th className="p-md text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.payments.map((p) => (
                      <tr key={p.id} className="border-b border-border-line last:border-b-0 hover:bg-page-bg/50">
                        <td className="p-md">
                          <p className="font-label text-label-md text-electric-purple tabular-nums">
                            {p.txnRef}
                          </p>
                          <p className="text-xs text-muted-text tabular-nums">
                            {p.razorpayPaymentId || p.razorpayOrderId || p.utrReference || 'No gateway ID'}
                          </p>
                        </td>
                        <td className="p-md">
                          <p className="font-label text-label-md">{p.booking.bookingCode}</p>
                          <p className="font-body text-label-sm text-muted-text">
                            {p.booking.eventTitle} ({p.booking.city})
                          </p>
                        </td>
                        <td className="p-md font-body text-xs">
                          <p className="font-medium text-main-text">{p.booking.attendeeName}</p>
                          <p className="text-muted-text">{p.booking.attendeeEmail}</p>
                        </td>
                        <td className="p-md font-label text-label-sm">
                          {p.provider} ({p.method})
                        </td>
                        <td className="p-md font-price text-price-md tabular-nums">
                          {formatInrRaw(p.amountInr)}
                          {p.refundedInr > 0 && (
                            <span className="block text-xs text-error">
                              -{formatInrRaw(p.refundedInr)} ref
                            </span>
                          )}
                        </td>
                        <td className="p-md space-y-micro">
                          <div className="flex flex-wrap gap-micro">
                            <StatusPill label={p.status} tone={statusTone(p.status)} />
                            {(p.isSimulated ||
                              p.razorpayPaymentId?.startsWith('pay_sandbox_') ||
                              p.provider.toLowerCase().includes('simulated')) && (
                              <StatusPill label="TEST / SIMULATED" tone="warning" />
                            )}
                          </div>
                          {p.reconciliationStatus !== 'MATCHED' && (
                            <div>
                              <StatusPill
                                label={p.reconciliationStatus}
                                tone={statusTone(p.reconciliationStatus)}
                              />
                            </div>
                          )}
                        </td>
                        <td className="p-md font-label text-label-sm text-muted-text tabular-nums">
                          {formatDateTime(p.paidAt)}
                        </td>
                        <td className="p-md text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPaymentId(p.id)}
                            className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                          >
                            Details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              {ledger.totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-muted-text">
                  <span>
                    Page {ledger.page} of {ledger.totalPages} ({ledger.total} total)
                  </span>
                  <div className="flex gap-xs">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setFilter('page', String(page - 1))}
                      className="px-s py-micro rounded border border-border-line bg-card-surface disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= ledger.totalPages}
                      onClick={() => setFilter('page', String(page + 1))}
                      className="px-s py-micro rounded border border-border-line bg-card-surface disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      ) : tab === 'reconciliation' && recon ? (
        <div className="space-y-m">
          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-wrap items-center justify-between gap-s">
            <div className="text-xs space-y-micro">
              <p className="font-semibold text-sm text-main-text">
                Daily Reconciliation &amp; Webhook Health
              </p>
              <p className="text-muted-text">
                Razorpay API Keys: <strong>{recon.razorpayConfigured ? 'Configured' : 'Not configured'}</strong> •{' '}
                Webhook Secret: <strong>{recon.webhookSecretConfigured ? 'Configured' : 'Not configured'}</strong>
              </p>
            </div>
            {canReconcile && (
              <button
                type="button"
                disabled={busyAction}
                onClick={handleRunScan}
                className="px-m py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm disabled:opacity-50"
              >
                {busyAction ? 'Scanning...' : 'Run Reconciliation Scan'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-s">
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Checked / Matched</p>
              <p className="font-heading text-lg">
                {recon.summary.matchedCount} / {recon.summary.totalChecked}
              </p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Unresolved Mismatches</p>
              <p className="font-heading text-lg text-error">{recon.summary.unresolvedCount}</p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Missed Webhooks / Pending Orders</p>
              <p className="font-heading text-lg text-main-text">
                {recon.summary.webhookMissed} / {recon.summary.paidAtRazorpayOrderPending}
              </p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Amount / Duplicate / Disputed</p>
              <p className="font-heading text-lg text-main-text">
                {recon.summary.amountMismatch} / {recon.summary.duplicatePayment} / {recon.summary.disputed}
              </p>
            </div>
          </div>

          {/* Unresolved Mismatches Table */}
          <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
            <div className="p-s border-b border-border-line font-heading text-sm">
              Flagged Mismatches ({recon.mismatches.length})
            </div>
            {recon.mismatches.length === 0 ? (
              <p className="p-m text-sm text-muted-text">All checked payments reconcile cleanly.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-page-bg text-muted-text uppercase font-label">
                  <tr>
                    <th className="p-s">Txn / Booking</th>
                    <th className="p-s">Mismatch</th>
                    <th className="p-s">Amount</th>
                    <th className="p-s">Detail</th>
                    <th className="p-s text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-line">
                  {recon.mismatches.map((m) => (
                    <tr key={m.id}>
                      <td className="p-s">
                        <strong>{m.txnRef}</strong>
                        <span className="block text-muted-text">{m.booking.bookingCode}</span>
                      </td>
                      <td className="p-s">
                        <StatusPill label={m.reconciliationStatus} tone="error" />
                      </td>
                      <td className="p-s">{formatInrRaw(m.amountInr)}</td>
                      <td className="p-s text-muted-text">{m.reconciliationNotes || '—'}</td>
                      <td className="p-s text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedPaymentId(m.id)}
                          className="px-s py-micro rounded-pill bg-deep-navy text-white font-label text-label-sm"
                        >
                          Inspect &amp; Sync
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Failed/Orphan Webhooks */}
          <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
            <div className="p-s border-b border-border-line font-heading text-sm">
              Failed / Unlinked Webhooks ({recon.webhookIssues.length})
            </div>
            {recon.webhookIssues.length === 0 ? (
              <p className="p-m text-sm text-muted-text">No pending or failed webhooks.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-page-bg text-muted-text uppercase font-label">
                  <tr>
                    <th className="p-s">Event ID</th>
                    <th className="p-s">Type &amp; Status</th>
                    <th className="p-s">Error</th>
                    <th className="p-s text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-line">
                  {recon.webhookIssues.map((w) => (
                    <tr key={w.id}>
                      <td className="p-s">
                        <code>{w.eventId}</code>
                        <span className="block text-muted-text">{w.bookingCode || 'Unmatched'}</span>
                      </td>
                      <td className="p-s">
                        {w.eventType} ({w.status})
                      </td>
                      <td className="p-s text-error">{w.errorMessage || '—'}</td>
                      <td className="p-s text-right">
                        {canReconcile && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleReplayWebhook(w.id)}
                            className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                          >
                            Replay
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      ) : tab === 'failures' && failures ? (
        <div className="space-y-m">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-s">
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Failed Attempts</p>
              <p className="font-heading text-lg text-error">{failures.summary.totalFailed}</p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Failed Volume</p>
              <p className="font-heading text-lg">{formatInrRaw(failures.summary.failedInr)}</p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Retried Payments</p>
              <p className="font-heading text-lg">{failures.summary.retriedCount}</p>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text">Retry Recovery Rate</p>
              <p className="font-heading text-lg text-electric-purple">
                {failures.summary.retrySuccessRatePct}% ({failures.summary.retrySuccessCount})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-s text-xs">
            <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
              <h3 className="font-heading text-sm">Failures by Method</h3>
              {failures.byMethod.map((m) => (
                <div key={m.method} className="flex justify-between py-micro border-b border-border-line last:border-0">
                  <span>{m.method}</span>
                  <span>
                    {m.failedCount}/{m.totalAttempts} ({m.failureRatePct}%)
                  </span>
                </div>
              ))}
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
              <h3 className="font-heading text-sm">Failures by Bank / Provider</h3>
              {failures.byBank.map((b) => (
                <div key={b.bank} className="flex justify-between py-micro border-b border-border-line last:border-0">
                  <span>{b.bank}</span>
                  <span>
                    {b.failedCount} ({formatInrRaw(b.failedInr)})
                  </span>
                </div>
              ))}
              {failures.byBank.length === 0 && <p className="text-muted-text">No failures in range.</p>}
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
              <h3 className="font-heading text-sm">Failure Reasons</h3>
              {failures.byReason.map((r) => (
                <div key={r.code} className="py-micro border-b border-border-line last:border-0">
                  <div className="flex justify-between font-semibold">
                    <span>{r.code}</span>
                    <span>{r.failedCount}</span>
                  </div>
                  <p className="text-muted-text">{r.plainReason}</p>
                </div>
              ))}
              {failures.byReason.length === 0 && <p className="text-muted-text">No failures in range.</p>}
            </div>
          </div>
        </div>
      ) : null}

      {selectedPaymentId && (
        <PaymentDetailDrawer
          paymentId={selectedPaymentId}
          canReconcile={canReconcile}
          onClose={() => setSelectedPaymentId(null)}
          onMutated={loadData}
        />
      )}
    </AdminLayout>
  );
}

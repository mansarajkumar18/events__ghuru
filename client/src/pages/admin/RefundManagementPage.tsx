import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { useAuth } from '../../context/AuthContext';
import { RefundDetailModal } from '../../components/admin/refunds/RefundDetailModal';

interface AdminRefundRow {
  id: string;
  amountInr: number;
  reason: string;
  policyCategory: string;
  refundMethod: string;
  status: string;
  gatewayStatus: string | null;
  requiresSecondApproval: boolean;
  highValue: boolean;
  ageHours: number;
  slaSeverity: 'NORMAL' | 'AGEING' | 'CRITICAL';
  organizerBrand: string | null;
  requestedAt: string;
  booking: { bookingCode: string; eventTitle: string; attendeeName: string };
  payment: { txnRef: string; provider: string; method: string };
}

interface RefundsResponse {
  refunds: AdminRefundRow[];
  total: number;
  page: number;
  totalPages: number;
  pendingStats: {
    count: number;
    totalInr: number;
    awaitingSecondApprovalCount: number;
  };
  highValueThresholdInr: number;
  razorpayConfigured: boolean;
}

interface BulkPreviewResponse {
  event: { title: string; city: string; status: string };
  eligibleCount: number;
  totalRefundInr: number;
  excludedCount: number;
  excluded: Array<{ bookingCode: string; reason: string; amountInr: number }>;
  previewItems: Array<{ bookingCode: string; attendeeName: string; amountInr: number }>;
  razorpayConfigured: boolean;
}

export function RefundManagementPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get('q') || '';
  const status = searchParams.get('status') || 'ALL';
  const policyCategory = searchParams.get('policyCategory') || 'ALL';
  const eventFilter = searchParams.get('event') || '';
  const organizerFilter = searchParams.get('organizer') || '';
  const minAmount = searchParams.get('minAmount') || '';
  const sort = searchParams.get('sort') || 'oldest';
  const page = Number(searchParams.get('page') || '1') || 1;

  const [data, setData] = useState<RefundsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedRefundId, setSelectedRefundId] = useState<string | null>(null);
  const [declinePrompt, setDeclinePrompt] = useState<{ id: string; code: string } | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [feedback, setFeedback] = useState('');

  // Cancelled-event bulk refund state
  const [showBulkPanel, setShowBulkPanel] = useState(false);
  const [bulkEventId, setBulkEventId] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkPreview, setBulkPreview] = useState<BulkPreviewResponse | null>(null);
  const [bulkResult, setBulkResult] = useState<{
    batchId: string;
    succeededCount: number;
    failedCount: number;
    results: Array<{ bookingCode: string; outcome: string; amountInr: number; error?: string }>;
  } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const perms = user?.permissions || [];
  const hasPerm = (p: string) => perms.includes('*') || perms.includes(p);

  const setFilter = (key: string, val: string) => {
    const next = new URLSearchParams(searchParams);
    if (!val || val === 'ALL') next.delete(key);
    else next.set(key, val);
    if (key !== 'page') next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (status !== 'ALL') qs.set('status', status);
      if (policyCategory !== 'ALL') qs.set('policyCategory', policyCategory);
      if (eventFilter) qs.set('event', eventFilter);
      if (organizerFilter) qs.set('organizer', organizerFilter);
      if (minAmount) qs.set('minAmount', minAmount);
      if (sort) qs.set('sort', sort);
      qs.set('page', String(page));

      const res = await apiFetch<RefundsResponse>(`/admin/refunds?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load refunds');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [q, status, policyCategory, eventFilter, organizerFilter, minAmount, sort, page]);

  const processRefund = async (id: string, decision: 'APPROVE' | 'REJECT', reasonText?: string) => {
    setFeedback('');
    try {
      const res = await apiFetch<{ message?: string }>(`/admin/refunds/${id}/process`, {
        method: 'POST',
        body: JSON.stringify({ decision, adminNotes: reasonText }),
      });
      setDeclinePrompt(null);
      setDeclineReason('');
      if (res.message) setFeedback(res.message);
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Refund action failed');
    }
  };

  const handleBulkPreview = async () => {
    if (!bulkEventId.trim()) return;
    setBulkBusy(true);
    setBulkResult(null);
    setFeedback('');
    try {
      const res = await apiFetch<BulkPreviewResponse>('/admin/refunds/bulk-cancelled-event/preview', {
        method: 'POST',
        body: JSON.stringify({ eventMongoId: bulkEventId.trim() }),
      });
      setBulkPreview(res);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to preview bulk refund');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkExecute = async () => {
    if (!bulkEventId.trim() || !bulkReason.trim()) {
      setFeedback('Provide an official cancellation reason before executing bulk refund.');
      return;
    }
    setBulkBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch<NonNullable<typeof bulkResult>>(
        '/admin/refunds/bulk-cancelled-event/execute',
        {
          method: 'POST',
          body: JSON.stringify({ eventMongoId: bulkEventId.trim(), reason: bulkReason.trim() }),
        }
      );
      setBulkResult(res);
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Bulk execution failed');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-s">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">Refund Management</h1>
          <p className="font-body text-body-md text-muted-text">
            Razorpay idempotent refunds, maker-checker high-value approvals, ledger reversals, and cancelled-event bulk runs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBulkPanel((v) => !v)}
          className="px-m py-micro rounded-pill bg-deep-navy text-white font-label text-label-sm"
        >
          {showBulkPanel ? 'Hide Bulk Refund Tool' : 'Cancelled-Event Bulk Refund'}
        </button>
      </div>

      {/* Summary Strip */}
      {data && (
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-s">
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">Pending Queue</p>
            <p className="font-heading text-lg">{data.pendingStats.count}</p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">Pending Amount</p>
            <p className="font-heading text-lg text-electric-purple tabular-nums">
              {formatInrRaw(data.pendingStats.totalInr)}
            </p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">
              Awaiting 2nd Approval (≥{formatInrRaw(data.highValueThresholdInr)})
            </p>
            <p className="font-heading text-lg text-vibrant-orange">
              {data.pendingStats.awaitingSecondApprovalCount}
            </p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">Razorpay Refund API</p>
            <p className="font-heading text-sm mt-micro">
              {data.razorpayConfigured ? 'Configured (Live/Test)' : 'Not configured'}
            </p>
          </div>
        </section>
      )}

      {feedback && (
        <div className="p-s rounded-lg bg-purple-light text-electric-purple text-xs font-medium">
          {feedback}
        </div>
      )}

      {/* Cancelled-Event Bulk Refund Drawer/Panel */}
      {showBulkPanel && (
        <section className="bg-card-surface border border-electric-purple/30 rounded-lg p-md space-y-s text-xs">
          <h2 className="font-heading text-base text-main-text">
            Cancelled-Event Bulk Refund Preview &amp; Execution
          </h2>
          <div className="flex flex-wrap gap-xs">
            <input
              value={bulkEventId}
              onChange={(e) => setBulkEventId(e.target.value)}
              placeholder="Paste MongoDB Event ID..."
              className="flex-1 min-w-[240px] h-9 px-xs rounded border border-border-line bg-page-bg"
            />
            <button
              type="button"
              disabled={bulkBusy}
              onClick={handleBulkPreview}
              className="px-m py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
            >
              Preview Eligible Bookings
            </button>
          </div>

          {bulkPreview && (
            <div className="space-y-s p-s rounded bg-page-bg border border-border-line">
              <div className="flex flex-wrap justify-between gap-xs">
                <strong>
                  {bulkPreview.event.title} ({bulkPreview.event.city}) — {bulkPreview.event.status}
                </strong>
                <span>
                  Eligible: <strong>{bulkPreview.eligibleCount}</strong> • Total:{' '}
                  <strong>{formatInrRaw(bulkPreview.totalRefundInr)}</strong> • Excluded:{' '}
                  <strong>{bulkPreview.excludedCount}</strong>
                </span>
              </div>

              {bulkPreview.excluded.length > 0 && (
                <p className="text-muted-text">
                  Exclusions:{' '}
                  {bulkPreview.excluded
                    .slice(0, 5)
                    .map((ex) => `${ex.bookingCode} (${ex.reason})`)
                    .join('; ')}
                </p>
              )}

              {bulkPreview.eligibleCount > 0 && (
                <div className="flex flex-wrap gap-xs pt-xs border-t border-border-line">
                  <input
                    value={bulkReason}
                    onChange={(e) => setBulkReason(e.target.value)}
                    placeholder="Official cancellation reason for audit & customer emails..."
                    className="flex-1 min-w-[240px] h-9 px-xs rounded border border-border-line bg-white"
                  />
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleBulkExecute}
                    className="px-m py-micro rounded-pill bg-error text-white font-label text-label-sm disabled:opacity-50"
                  >
                    {bulkBusy ? 'Running...' : `Execute ${bulkPreview.eligibleCount} Refund(s)`}
                  </button>
                </div>
              )}
            </div>
          )}

          {bulkResult && (
            <div className="p-s rounded bg-page-bg border border-border-line space-y-micro">
              <strong>
                Batch {bulkResult.batchId}: {bulkResult.succeededCount} succeeded, {bulkResult.failedCount} failed
              </strong>
              {bulkResult.results.map((r) => (
                <div key={r.bookingCode}>
                  {r.bookingCode} ({formatInrRaw(r.amountInr)}) → <strong>{r.outcome}</strong>
                  {r.error && <span className="text-error"> — {r.error}</span>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Filters Toolbar */}
      <section className="bg-card-surface border border-border-line rounded-lg p-md grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-s text-sm">
        <input
          value={q}
          onChange={(e) => setFilter('q', e.target.value)}
          placeholder="Search booking, event, txn ref, customer..."
          className="lg:col-span-2 h-10 px-s rounded border border-border-line bg-page-bg"
        />
        <select
          value={status}
          onChange={(e) => setFilter('status', e.target.value)}
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        >
          <option value="ALL">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved / Initiated / 2nd Check</option>
          <option value="PROCESSED">Processed</option>
          <option value="FAILED">Failed (Retry Needed)</option>
          <option value="REJECTED">Rejected</option>
        </select>
        <select
          value={policyCategory}
          onChange={(e) => setFilter('policyCategory', e.target.value)}
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        >
          <option value="ALL">All Policies</option>
          <option value="CUSTOMER_WINDOW">Customer Window</option>
          <option value="EVENT_CANCELLED">Event Cancelled</option>
          <option value="ORGANIZER_CANCELLED">Organizer Cancelled</option>
          <option value="ADMIN_GOODWILL">Admin Goodwill</option>
        </select>
        <input
          value={organizerFilter}
          onChange={(e) => setFilter('organizer', e.target.value)}
          placeholder="Organizer filter..."
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        />
        <select
          value={sort}
          onChange={(e) => setFilter('sort', e.target.value)}
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        >
          <option value="oldest">Oldest First (SLA)</option>
          <option value="newest">Newest First</option>
          <option value="amount_desc">Highest Amount</option>
        </select>
      </section>

      {declinePrompt && (
        <div className="bg-card-surface border border-error/40 rounded-lg p-md space-y-xs text-xs">
          <strong>Decline Refund Request ({declinePrompt.code})</strong>
          <div className="flex flex-wrap gap-xs">
            <input
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="Enter mandatory customer-facing decline reason..."
              className="flex-1 min-w-[240px] h-9 px-xs rounded border border-border-line"
            />
            <button
              type="button"
              onClick={() => {
                if (!declineReason.trim()) return;
                processRefund(declinePrompt.id, 'REJECT', declineReason.trim());
              }}
              className="px-m py-micro rounded-pill bg-error text-white font-label text-label-sm"
            >
              Confirm Decline
            </button>
            <button
              type="button"
              onClick={() => {
                setDeclinePrompt(null);
                setDeclineReason('');
              }}
              className="px-s py-micro rounded-pill border border-border-line"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-md">
        {loading ? (
          <div className="h-32 bg-card-surface border border-border-line rounded-lg animate-pulse" />
        ) : error ? (
          <ErrorRetry message={error} onRetry={load} />
        ) : !data || data.refunds.length === 0 ? (
          <EmptyState
            title="No refund requests match filters"
            message="Queue is clear for the selected criteria."
          />
        ) : (
          data.refunds.map((r) => (
            <article
              key={r.id}
              className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col lg:flex-row lg:items-center justify-between gap-md"
            >
              <div className="flex flex-col gap-micro">
                <div className="flex items-center gap-xs flex-wrap">
                  <span className="font-label text-label-sm uppercase text-electric-purple tabular-nums">
                    {r.booking.bookingCode} • {r.payment.txnRef}
                  </span>
                  <StatusPill
                    label={r.status}
                    tone={
                      r.status === 'PROCESSED'
                        ? 'success'
                        : r.status === 'REJECTED' || r.status === 'FAILED'
                          ? 'error'
                          : 'warning'
                    }
                  />
                  {r.requiresSecondApproval && (
                    <StatusPill label="2nd Approval Needed" tone="purple" />
                  )}
                  {(r.status === 'PENDING' || r.status === 'APPROVED') && (
                    <StatusPill
                      label={`Age ${r.ageHours}h`}
                      tone={
                        r.slaSeverity === 'CRITICAL'
                          ? 'error'
                          : r.slaSeverity === 'AGEING'
                            ? 'warning'
                            : 'neutral'
                      }
                    />
                  )}
                </div>
                <h2 className="font-title text-title-md text-main-text">
                  {r.booking.attendeeName} — {r.booking.eventTitle}
                </h2>
                <p className="font-body text-body-md text-muted-text">{r.reason}</p>
                <p className="font-label text-label-sm text-muted-text tabular-nums">
                  Requested {formatDateTime(r.requestedAt)} • {r.payment.provider} ({r.policyCategory})
                  {r.organizerBrand ? ` • ${r.organizerBrand}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-sm shrink-0 flex-wrap">
                <span className="font-price text-headline-md tabular-nums">
                  {formatInrRaw(r.amountInr)}
                </span>
                <div className="flex gap-xs flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedRefundId(r.id)}
                    className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md"
                  >
                    Inspect &amp; Breakup
                  </button>
                  {r.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={() => processRefund(r.id, 'APPROVE')}
                        className="min-h-[44px] px-md rounded-md bg-success text-card-surface font-label text-label-md"
                      >
                        Process Refund
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeclinePrompt({ id: r.id, code: r.booking.bookingCode });
                          setDeclineReason('');
                        }}
                        className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-error font-label text-label-md"
                      >
                        Decline
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      {selectedRefundId && (
        <RefundDetailModal
          refundId={selectedRefundId}
          currentAdminId={user?.id || ''}
          canApproveHighValue={hasPerm('APPROVE_HIGH_VALUE_REFUND')}
          onClose={() => setSelectedRefundId(null)}
          onMutated={load}
        />
      )}
    </AdminLayout>
  );
}

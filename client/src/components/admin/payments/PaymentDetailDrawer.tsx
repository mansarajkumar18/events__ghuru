import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../lib/api';
import { formatDateTime, formatInrRaw } from '../../../lib/format';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';

interface PaymentDetailPayload {
  payment: {
    id: string;
    txnRef: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    utrReference: string | null;
    method: string;
    provider: string;
    bankCode: string | null;
    amountInr: number;
    status: 'CAPTURED' | 'PENDING' | 'FAILED' | 'REFUNDED';
    isSimulated?: boolean;
    isDemo?: boolean;
    failureCode: string | null;
    failureReason: string | null;
    plainFailureReason: string | null;
    attemptNumber: number;
    retryOfPaymentId: string | null;
    webhookConfirmedAt: string | null;
    reconciliationStatus: string;
    reconciliationNotes: string | null;
    reconciledAt: string | null;
    disputeStatus: string;
    disputeReason: string | null;
    disputeAmountInr: number | null;
    disputeEvidenceDueAt: string | null;
    paidAt: string;
  };
  breakup: {
    ticketSubtotalInr: number;
    discountInr: number;
    convenienceFeeInr: number;
    gstInr: number;
    totalInr: number;
    commissionRateApplied: number;
    commissionInr: number;
    organizerPayableInr: number;
  };
  customer: {
    userId: string | null;
    name: string;
    email: string;
    phone: string;
  };
  organizer: {
    id: string;
    userId: string;
    brandName: string;
    kycStatus: string;
    latestPayout: {
      id: string;
      payoutRef: string;
      status: string;
      periodLabel: string;
      amountInr: number;
    } | null;
  } | null;
  event: {
    id: string;
    title: string;
    city: string;
    venueName: string;
    category: string;
  };
  tickets: Array<{ id: string; ticketCode: string; tierName: string; seatLabel: string | null; status: string }>;
  refunds: Array<{ id: string; amountInr: number; status: string; reason: string; requestedAt: string }>;
  webhooks: Array<{
    id: string;
    eventId: string;
    eventType: string;
    status: string;
    signatureVerified: boolean;
    errorMessage: string | null;
    receivedAt: string;
  }>;
  siblingAttempts: Array<{
    id: string;
    txnRef: string;
    method: string;
    status: string;
    amountInr: number;
    attemptNumber: number;
    paidAt: string;
  }>;
  timeline: Array<{
    key: string;
    label: string;
    status: 'DONE' | 'PENDING' | 'FAILED' | 'WARNING';
    timestamp: string | null;
    detail: string;
  }>;
  razorpayConfigured: boolean;
}

export function PaymentDetailDrawer({
  paymentId,
  canReconcile,
  onClose,
  onMutated,
}: {
  paymentId: string;
  canReconcile: boolean;
  onClose: () => void;
  onMutated: () => void;
}) {
  const [data, setData] = useState<PaymentDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncReason, setSyncReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<PaymentDetailPayload>(`/admin/payments/${paymentId}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payment details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [paymentId]);

  const handleSyncRazorpay = async () => {
    if (!syncReason.trim()) {
      setFeedback('Enter an audit reason before syncing status from Razorpay.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch<{ gatewayStatus?: string; message?: string }>(
        `/admin/payments/${paymentId}/sync-razorpay`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: syncReason.trim() }),
        }
      );
      setSyncReason('');
      setFeedback(res.message || `Synced cleanly from Razorpay (gateway status: ${res.gatewayStatus}).`);
      await load();
      onMutated();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReplayWebhook = async (webhookId: string) => {
    setBusy(true);
    setFeedback('');
    try {
      await apiFetch(`/admin/payments/webhooks/${webhookId}/replay`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Replayed webhook from Transaction Detail drawer' }),
      });
      setFeedback('Webhook replayed idempotently and logged.');
      await load();
      onMutated();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Webhook replay failed');
    } finally {
      setBusy(false);
    }
  };

  const statusTone = (st: string) =>
    st === 'CAPTURED' || st === 'DONE'
      ? 'success'
      : st === 'REFUNDED'
        ? 'purple'
        : st === 'FAILED'
          ? 'error'
          : 'warning';

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/60 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Transaction Details"
    >
      <div className="w-full max-w-3xl bg-card-bg h-full overflow-y-auto shadow-2xl border-l border-border-line flex flex-col">
        <div className="sticky top-0 z-10 bg-deep-navy text-white px-m py-s flex items-center justify-between gap-s">
          <div className="min-w-0">
            <div className="flex items-center gap-xs flex-wrap">
              <h2 className="font-heading text-lg truncate">
                {data?.payment.txnRef || 'Transaction Inspection'}
              </h2>
              {data && (
                <>
                  <StatusPill label={data.payment.status} tone={statusTone(data.payment.status)} />
                  {(data.payment.isSimulated ||
                    data.payment.razorpayPaymentId?.startsWith('pay_sandbox_') ||
                    data.payment.provider.toLowerCase().includes('simulated')) && (
                    <StatusPill label="TEST / SIMULATED" tone="warning" />
                  )}
                  <StatusPill
                    label={data.payment.reconciliationStatus}
                    tone={
                      data.payment.reconciliationStatus === 'MATCHED' ||
                      data.payment.reconciliationStatus === 'RESOLVED'
                        ? 'success'
                        : 'error'
                    }
                  />
                </>
              )}
            </div>
            {data && (
              <p className="text-xs text-white/75 mt-micro truncate">
                {formatInrRaw(data.payment.amountInr)} • {data.payment.provider} ({data.payment.method}) •{' '}
                {formatDateTime(data.payment.paidAt)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-s py-micro rounded-pill bg-white/10 hover:bg-white/20 text-xs font-label uppercase"
          >
            Close
          </button>
        </div>

        <div className="p-m space-y-m flex-1">
          {loading ? (
            <div className="space-y-s animate-pulse">
              <div className="h-24 bg-page-bg rounded-card" />
              <div className="h-48 bg-page-bg rounded-card" />
            </div>
          ) : error ? (
            <ErrorRetry message={error} onRetry={load} />
          ) : data ? (
            <>
              {feedback && (
                <div className="p-s rounded-card bg-purple-light text-electric-purple text-xs font-medium">
                  {feedback}
                </div>
              )}

              {data.payment.disputeStatus !== 'NONE' && (
                <div className="p-s rounded-card bg-error/10 border border-error/40 text-xs space-y-micro">
                  <strong className="text-error">
                    Dispute / Chargeback Alert ({data.payment.disputeStatus})
                  </strong>
                  <p>
                    Reason: {data.payment.disputeReason || 'Chargeback reported'} • Amount:{' '}
                    {formatInrRaw(data.payment.disputeAmountInr ?? data.payment.amountInr)}
                  </p>
                  {data.payment.disputeEvidenceDueAt && (
                    <p className="font-semibold text-error">
                      Evidence submission deadline: {formatDateTime(data.payment.disputeEvidenceDueAt)}
                    </p>
                  )}
                </div>
              )}

              {data.payment.status === 'FAILED' && (
                <div className="p-s rounded-card bg-error/10 border border-error/30 text-xs space-y-micro">
                  <strong className="text-error">Plain-Language Failure Diagnosis</strong>
                  <p className="text-main-text font-medium">{data.payment.plainFailureReason}</p>
                  <p className="text-muted-text">
                    Gateway Code: {data.payment.failureCode || '—'} • Raw: {data.payment.failureReason || '—'}
                  </p>
                </div>
              )}

              {/* Chronological Timeline */}
              <div className="p-s rounded-card border border-border-line space-y-xs">
                <h3 className="font-heading text-base text-main-text">Transaction Lifecycle Timeline</h3>
                <div className="space-y-xs">
                  {data.timeline.map((step) => (
                    <div
                      key={step.key}
                      className="flex items-start justify-between gap-s p-xs rounded bg-page-bg text-xs"
                    >
                      <div className="space-y-micro">
                        <div className="flex items-center gap-xs">
                          <StatusPill label={step.status} tone={statusTone(step.status)} />
                          <strong className="text-main-text">{step.label}</strong>
                        </div>
                        <p className="text-muted-text">{step.detail}</p>
                      </div>
                      <span className="text-muted-text whitespace-nowrap">
                        {step.timestamp ? formatDateTime(step.timestamp) : 'Pending'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Financial Breakup */}
              <div className="p-s rounded-card border border-border-line space-y-xs text-xs">
                <h3 className="font-heading text-base text-main-text">Amount & Fee Breakup</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-xs">
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Tickets Subtotal</span>
                    <strong className="text-sm">{formatInrRaw(data.breakup.ticketSubtotalInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Convenience Fee</span>
                    <strong className="text-sm">{formatInrRaw(data.breakup.convenienceFeeInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">GST Collected</span>
                    <strong className="text-sm">{formatInrRaw(data.breakup.gstInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Promo Discount</span>
                    <strong className="text-sm">-{formatInrRaw(data.breakup.discountInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Total Charged</span>
                    <strong className="text-sm text-electric-purple">
                      {formatInrRaw(data.breakup.totalInr)}
                    </strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">
                      Commission ({data.breakup.commissionRateApplied}%)
                    </span>
                    <strong className="text-sm">{formatInrRaw(data.breakup.commissionInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg sm:col-span-2">
                    <span className="text-muted-text block">Net Organizer Payable</span>
                    <strong className="text-sm text-main-text">
                      {formatInrRaw(data.breakup.organizerPayableInr)}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Entities & Raw Gateway References */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-s text-xs">
                <div className="p-s rounded-card border border-border-line space-y-micro">
                  <h4 className="font-heading text-sm text-main-text">Linked Entities</h4>
                  <p>
                    Customer: <strong>{data.customer.name}</strong> ({data.customer.email})
                    {data.customer.userId && (
                      <>
                        {' '}
                        •{' '}
                        <Link
                          to={`/admin/users?q=${encodeURIComponent(data.customer.userId)}`}
                          className="text-electric-purple underline"
                        >
                          Open User 360
                        </Link>
                      </>
                    )}
                  </p>
                  <p>
                    Event: <strong>{data.event.title}</strong> ({data.event.city}) •{' '}
                    <Link
                      to={`/admin/approvals?q=${encodeURIComponent(data.event.title)}`}
                      className="text-electric-purple underline"
                    >
                      Inspect Event
                    </Link>
                  </p>
                  {data.organizer && (
                    <p>
                      Organizer: <strong>{data.organizer.brandName}</strong> •{' '}
                      <Link
                        to={`/admin/organizers?q=${encodeURIComponent(data.organizer.brandName)}`}
                        className="text-electric-purple underline"
                      >
                        Open Organizer 360
                      </Link>
                    </p>
                  )}
                </div>

                <div className="p-s rounded-card border border-border-line space-y-micro">
                  <h4 className="font-heading text-sm text-main-text">Raw Gateway References (Support)</h4>
                  <p>Internal Payment ID: <code>{data.payment.id}</code></p>
                  <p>Txn Reference: <code>{data.payment.txnRef}</code></p>
                  <p>Razorpay Order ID: <code>{data.payment.razorpayOrderId || '—'}</code></p>
                  <p>Razorpay Payment ID: <code>{data.payment.razorpayPaymentId || '—'}</code></p>
                  <p>UTR / RRN Ref: <code>{data.payment.utrReference || '—'}</code></p>
                </div>
              </div>

              {/* Webhooks & Safe Gateway Sync */}
              <div className="p-s rounded-card border border-border-line space-y-xs text-xs">
                <div className="flex flex-wrap items-center justify-between gap-xs">
                  <h3 className="font-heading text-sm text-main-text">
                    Webhooks & Gateway Reconciliation
                  </h3>
                  <span className="text-muted-text">
                    Razorpay API: {data.razorpayConfigured ? 'Configured' : 'Not configured'}
                  </span>
                </div>

                {data.webhooks.length === 0 ? (
                  <p className="text-muted-text">No webhook delivery records matched to this payment.</p>
                ) : (
                  <div className="space-y-micro">
                    {data.webhooks.map((w) => (
                      <div
                        key={w.id}
                        className="flex flex-wrap items-center justify-between gap-xs p-xs rounded bg-page-bg"
                      >
                        <div>
                          <code>{w.eventId}</code> • <strong>{w.eventType}</strong> •{' '}
                          <StatusPill
                            label={w.status}
                            tone={w.status === 'PROCESSED' ? 'success' : 'error'}
                          />
                          {w.errorMessage && <p className="text-error mt-micro">{w.errorMessage}</p>}
                        </div>
                        {canReconcile && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReplayWebhook(w.id)}
                            className="px-xs py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm disabled:opacity-50"
                          >
                            Replay Webhook
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canReconcile && (
                  <div className="flex flex-wrap gap-xs pt-xs border-t border-border-line">
                    <input
                      value={syncReason}
                      onChange={(e) => setSyncReason(e.target.value)}
                      placeholder="Audit reason to sync live status from Razorpay..."
                      className="flex-1 min-w-[220px] h-9 px-xs rounded border border-border-line bg-white"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSyncRazorpay}
                      className="px-s py-micro rounded-pill bg-deep-navy text-white font-label text-label-sm disabled:opacity-50"
                    >
                      Sync Status from Razorpay
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

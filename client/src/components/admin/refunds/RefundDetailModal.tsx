import { useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';
import { formatDateTime, formatInrRaw } from '../../../lib/format';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';

interface RefundDetailPayload {
  refund: {
    id: string;
    bookingId: string;
    paymentId: string;
    amountInr: number;
    reason: string;
    policyCategory: string;
    policyEligible: boolean;
    refundMethod: string;
    customerConsentedWallet: boolean;
    status: 'PENDING' | 'APPROVED' | 'PROCESSED' | 'REJECTED' | 'FAILED';
    adminNotes: string | null;
    razorpayRefundId: string | null;
    idempotencyKey: string | null;
    gatewayStatus: string | null;
    gatewayFailureReason: string | null;
    requiresSecondApproval: boolean;
    firstApprovedById: string | null;
    firstApprovedByName: string | null;
    firstApprovedAt: string | null;
    secondApprovedById: string | null;
    secondApprovedByName: string | null;
    secondApprovedAt: string | null;
    requestedAt: string;
    booking: {
      bookingCode: string;
      eventTitle: string;
      city: string;
      totalInr: number;
      subtotalInr: number;
      convenienceFeeInr: number;
      gstInr: number;
      commissionInr: number;
      status: string;
      tickets: Array<{ id: string; ticketCode: string; tierName: string; status: string }>;
    };
    payment: {
      txnRef: string;
      razorpayPaymentId: string | null;
      provider: string;
      method: string;
      amountInr: number;
      status: string;
    };
  };
  breakup: {
    amountInr: number;
    maxRemainingInr: number;
    ticketRefundInr: number;
    convenienceFeeRefundInr: number;
    gstReversedInr: number;
    commissionReversedInr: number;
    organizerBearInr: number;
    platformBearInr: number;
  };
  highValueThresholdInr: number;
  requiresSecondApproval: boolean;
  razorpayConfigured: boolean;
  organizer: {
    id: string;
    brandName: string;
    payouts: Array<{ id: string; payoutRef: string; amountInr: number; status: string }>;
  } | null;
  ledgerEntries: Array<{
    id: string;
    entryType: string;
    amountInr: number;
    description: string;
    createdAt: string;
  }>;
  webhooks: Array<{
    id: string;
    eventId: string;
    eventType: string;
    status: string;
    receivedAt: string;
  }>;
  timeline: Array<{
    key: string;
    label: string;
    status: string;
    timestamp: string;
    detail: string;
  }>;
  customer: {
    id: string | null;
    name: string;
    email: string;
    ghuruCoins: number | null;
  };
}

export function RefundDetailModal({
  refundId,
  currentAdminId,
  canApproveHighValue,
  onClose,
  onMutated,
}: {
  refundId: string;
  currentAdminId: string;
  canApproveHighValue: boolean;
  onClose: () => void;
  onMutated: () => void;
}) {
  const [data, setData] = useState<RefundDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [amountInput, setAmountInput] = useState('');
  const [policyCat, setPolicyCat] = useState('CUSTOMER_WINDOW');
  const [refundMethod, setRefundMethod] = useState<'ORIGINAL_PAYMENT' | 'GHURU_COINS'>(
    'ORIGINAL_PAYMENT'
  );
  const [walletConsent, setWalletConsent] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<RefundDetailPayload>(`/admin/refunds/${refundId}`);
      setData(res);
      setAmountInput(String(res.refund.amountInr));
      setPolicyCat(res.refund.policyCategory || 'CUSTOMER_WINDOW');
      setRefundMethod(
        res.refund.refundMethod === 'GHURU_COINS' ? 'GHURU_COINS' : 'ORIGINAL_PAYMENT'
      );
      setWalletConsent(res.refund.customerConsentedWallet);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load refund detail');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refundId]);

  const handleDecision = async (decision: 'APPROVE' | 'REJECT' | 'RETRY') => {
    if (decision === 'REJECT' && !notes.trim()) {
      setFeedback('Enter a decline reason before rejecting this refund.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const endpoint =
        decision === 'RETRY'
          ? `/admin/refunds/${refundId}/retry`
          : `/admin/refunds/${refundId}/process`;
      const res = await apiFetch<{ message?: string; stage?: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          adminNotes: notes.trim() || undefined,
          refundAmountInr: amountInput ? Number(amountInput) : undefined,
          refundMethod,
          customerConsentedWallet: walletConsent,
          policyCategory: policyCat,
        }),
      });
      setNotes('');
      setFeedback(res.message || `Refund action (${decision}) completed.`);
      await load();
      onMutated();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Refund action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncRazorpay = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch<{ gatewayStatus?: string }>(`/admin/refunds/${refundId}/sync-status`, {
        method: 'POST',
      });
      setFeedback(`Razorpay refund status: ${res.gatewayStatus || 'checked'}.`);
      await load();
      onMutated();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/60 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Refund Detail and Execution"
    >
      <div className="w-full max-w-3xl bg-card-bg h-full overflow-y-auto shadow-2xl border-l border-border-line flex flex-col">
        <div className="sticky top-0 z-10 bg-deep-navy text-white px-m py-s flex items-center justify-between gap-s">
          <div className="min-w-0">
            <div className="flex items-center gap-xs flex-wrap">
              <h2 className="font-heading text-lg truncate">
                Refund {data?.refund.booking.bookingCode || refundId}
              </h2>
              {data && (
                <StatusPill
                  label={data.refund.status}
                  tone={
                    data.refund.status === 'PROCESSED'
                      ? 'success'
                      : data.refund.status === 'REJECTED' || data.refund.status === 'FAILED'
                        ? 'error'
                        : 'warning'
                  }
                />
              )}
            </div>
            {data && (
              <p className="text-xs text-white/75 mt-micro">
                {data.refund.booking.eventTitle} • {formatInrRaw(data.refund.amountInr)} • Razorpay:{' '}
                {data.razorpayConfigured ? 'Configured' : 'Not configured'}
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

        <div className="p-m space-y-m flex-1 text-xs">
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
                <div className="p-s rounded-card bg-purple-light text-electric-purple font-medium">
                  {feedback}
                </div>
              )}

              {data.requiresSecondApproval && data.refund.status !== 'PROCESSED' && (
                <div className="p-s rounded-card bg-warning/15 border border-warning/40 space-y-micro">
                  <strong>
                    Maker-Checker Control Active (Amount ≥ {formatInrRaw(data.highValueThresholdInr)})
                  </strong>
                  {data.refund.firstApprovedById ? (
                    <p>
                      First approval completed by <strong>{data.refund.firstApprovedByName}</strong>. A
                      different admin with <code>APPROVE_HIGH_VALUE_REFUND</code> must confirm second
                      approval to release funds.
                    </p>
                  ) : (
                    <p>
                      First approval will lock the refund breakup and queue it for a second senior
                      admin&apos;s approval before Razorpay executes.
                    </p>
                  )}
                </div>
              )}

              {/* Original Payment, Customer & Tickets */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-s">
                <div className="p-s rounded-card border border-border-line space-y-micro">
                  <h3 className="font-heading text-sm text-main-text">Original Payment &amp; Customer</h3>
                  <p>
                    Customer: <strong>{data.customer.name}</strong> ({data.customer.email})
                  </p>
                  <p>
                    Txn Ref: <code>{data.refund.payment.txnRef}</code> •{' '}
                    {data.refund.payment.razorpayPaymentId || 'No Razorpay Pay ID'}
                  </p>
                  <p>
                    Paid: {formatInrRaw(data.refund.payment.amountInr)} via {data.refund.payment.provider} (
                    {data.refund.payment.method})
                  </p>
                  <p>
                    Tickets: {data.refund.booking.tickets.map((t) => `${t.ticketCode} (${t.status})`).join(', ')}
                  </p>
                </div>

                <div className="p-s rounded-card border border-border-line space-y-micro">
                  <h3 className="font-heading text-sm text-main-text">Policy &amp; Gateway Refs</h3>
                  <p>Policy Category: <strong>{data.refund.policyCategory}</strong></p>
                  <p>Eligible: {data.refund.policyEligible ? 'Yes (Policy Eligible)' : 'Exception'}</p>
                  <p>Razorpay Refund ID: <code>{data.refund.razorpayRefundId || 'Not yet created'}</code></p>
                  <p>Idempotency Key: <code>{data.refund.idempotencyKey || 'Assigned on approve'}</code></p>
                  {data.refund.gatewayFailureReason && (
                    <p className="text-error">Failure: {data.refund.gatewayFailureReason}</p>
                  )}
                </div>
              </div>

              {/* Amount & Liability Breakup */}
              <div className="p-s rounded-card border border-border-line space-y-xs">
                <h3 className="font-heading text-sm text-main-text">
                  Policy Breakup &amp; Accounting Impact
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-xs">
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Customer Receives</span>
                    <strong className="text-sm text-electric-purple">
                      {formatInrRaw(data.breakup.amountInr)}
                    </strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Ticket + Conv Fee + GST</span>
                    <strong className="text-sm">
                      {formatInrRaw(data.breakup.ticketRefundInr)} +{' '}
                      {formatInrRaw(data.breakup.convenienceFeeRefundInr)} +{' '}
                      {formatInrRaw(data.breakup.gstReversedInr)}
                    </strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Commission Reversed</span>
                    <strong className="text-sm">{formatInrRaw(data.breakup.commissionReversedInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Organizer Bears (Payout Debit)</span>
                    <strong className="text-sm text-error">
                      -{formatInrRaw(data.breakup.organizerBearInr)}
                    </strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Platform Bears (Fees/Goodwill)</span>
                    <strong className="text-sm">{formatInrRaw(data.breakup.platformBearInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg">
                    <span className="text-muted-text block">Remaining Refundable</span>
                    <strong className="text-sm">{formatInrRaw(data.breakup.maxRemainingInr)}</strong>
                  </div>
                </div>
              </div>

              {/* Execution & Maker-Checker Controls */}
              {data.refund.status !== 'PROCESSED' && data.refund.status !== 'REJECTED' && (
                <div className="p-s rounded-card border border-electric-purple/30 bg-page-bg space-y-s">
                  <h3 className="font-heading text-sm text-main-text">Execute / Decide Refund</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-xs">
                    <label>
                      <span className="block text-muted-text mb-micro">Refund Amount (₹, partial supported)</span>
                      <input
                        type="number"
                        min={1}
                        max={data.breakup.maxRemainingInr || data.refund.amountInr}
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        className="w-full h-9 px-xs rounded border border-border-line bg-white"
                      />
                    </label>
                    <label>
                      <span className="block text-muted-text mb-micro">Policy Classification</span>
                      <select
                        value={policyCat}
                        onChange={(e) => setPolicyCat(e.target.value)}
                        className="w-full h-9 px-xs rounded border border-border-line bg-white"
                      >
                        <option value="CUSTOMER_WINDOW">Customer Window</option>
                        <option value="EVENT_CANCELLED">Event Cancelled</option>
                        <option value="ORGANIZER_CANCELLED">Organizer Cancelled</option>
                        <option value="ADMIN_GOODWILL">Admin Goodwill</option>
                      </select>
                    </label>
                    <label>
                      <span className="block text-muted-text mb-micro">Destination</span>
                      <select
                        value={refundMethod}
                        onChange={(e) =>
                          setRefundMethod(
                            e.target.value === 'GHURU_COINS' ? 'GHURU_COINS' : 'ORIGINAL_PAYMENT'
                          )
                        }
                        className="w-full h-9 px-xs rounded border border-border-line bg-white"
                      >
                        <option value="ORIGINAL_PAYMENT">Original Method (Razorpay)</option>
                        <option value="GHURU_COINS" disabled={!data.customer.id}>
                          Ghuru Coins Wallet (Consent Required)
                        </option>
                      </select>
                    </label>
                  </div>

                  {refundMethod === 'GHURU_COINS' && (
                    <label className="flex items-center gap-xs font-medium text-main-text">
                      <input
                        type="checkbox"
                        checked={walletConsent}
                        onChange={(e) => setWalletConsent(e.target.checked)}
                      />
                      Customer explicitly consented to receiving Ghuru Coins instead of original bank refund
                    </label>
                  )}

                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Audit note / decline reason (required when declining)..."
                    className="w-full h-9 px-xs rounded border border-border-line bg-white"
                  />

                  <div className="flex flex-wrap gap-xs">
                    {data.refund.status === 'FAILED' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecision('RETRY')}
                        className="px-m py-micro rounded-pill bg-vibrant-orange text-white font-label text-label-sm disabled:opacity-50"
                      >
                        Retry Razorpay Refund
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          busy ||
                          Boolean(
                            data.refund.firstApprovedById &&
                              (data.refund.firstApprovedById === currentAdminId || !canApproveHighValue)
                          )
                        }
                        onClick={() => handleDecision('APPROVE')}
                        className="px-m py-micro rounded-pill bg-success text-white font-label text-label-sm disabled:opacity-50"
                      >
                        {data.refund.firstApprovedById
                          ? 'Confirm 2nd Approval & Execute'
                          : data.requiresSecondApproval
                            ? 'Record 1st Approval (Maker)'
                            : 'Approve & Execute Refund'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecision('REJECT')}
                      className="px-m py-micro rounded-pill border border-error text-error font-label text-label-sm disabled:opacity-50"
                    >
                      Decline Refund
                    </button>

                    {data.refund.razorpayRefundId && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSyncRazorpay}
                        className="px-m py-micro rounded-pill bg-deep-navy text-white font-label text-label-sm disabled:opacity-50"
                      >
                        Sync Razorpay Status
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Status Timeline & Accounting Ledger */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-s">
                <div className="p-s rounded-card border border-border-line space-y-xs">
                  <h3 className="font-heading text-sm text-main-text">Refund Timeline</h3>
                  {data.timeline.map((step) => (
                    <div key={step.key} className="p-xs rounded bg-page-bg">
                      <div className="flex justify-between">
                        <strong>{step.label}</strong>
                        <span className="text-muted-text">{formatDateTime(step.timestamp)}</span>
                      </div>
                      <p className="text-muted-text mt-micro">{step.detail}</p>
                    </div>
                  ))}
                </div>

                <div className="p-s rounded-card border border-border-line space-y-xs">
                  <h3 className="font-heading text-sm text-main-text">
                    Organizer Accounting Ledger ({data.ledgerEntries.length})
                  </h3>
                  {data.ledgerEntries.length === 0 ? (
                    <p className="text-muted-text">
                      Ledger entries (clawback, commission &amp; GST reversal) write once processed.
                    </p>
                  ) : (
                    data.ledgerEntries.map((le) => (
                      <div key={le.id} className="p-xs rounded bg-page-bg">
                        <div className="flex justify-between font-semibold">
                          <span>{le.entryType}</span>
                          <span className={le.amountInr < 0 ? 'text-error' : 'text-success'}>
                            {le.amountInr < 0 ? '-' : '+'}
                            {formatInrRaw(Math.abs(le.amountInr))}
                          </span>
                        </div>
                        <p className="text-muted-text">{le.description}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

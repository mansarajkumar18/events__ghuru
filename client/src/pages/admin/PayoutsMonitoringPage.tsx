import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { useAuth } from '../../context/AuthContext';

interface PayoutPreviewResp {
  policy: {
    settlementBufferDaysAfterEvent: number;
    minimumPayoutThresholdInr: number;
    tdsPercent: number;
    gstOnCommissionPercent: number;
  };
  razorpayXConfigured: boolean;
  transferMode: 'RAZORPAYX' | 'MANUAL_BANK_FILE';
  eligibleItems: Array<{
    organizerId: string;
    brandName: string;
    legalName: string;
    bankName: string | null;
    bankAccountLast4: string;
    ifsc: string | null;
    breakdown: {
      eligibleGrossSalesInr: number;
      eligibleCommissionInr: number;
      gstOnCommissionInr: number;
      tdsInr: number;
      refundClawbacksInr: number;
      disputeHoldInr: number;
      netPayableInr: number;
    };
  }>;
  excludedItems: Array<{ organizerId: string; brandName: string; reason: string; rawBalanceInr: number }>;
  totalPayableInr: number;
}

interface FinanceReportResp {
  razorpayXConfigured: boolean;
  taxDisclaimer: string;
  reconciliation: {
    capturedGatewayInr: number;
    ledgerOrdersTotalInr: number;
    gatewayVsLedgerDiffInr: number;
    refundsProcessedInr: number;
    payoutsPaidInr: number;
    unresolvedMismatchCount: number;
  };
  payouts: Array<{
    id: string;
    payoutRef: string;
    batchId: string | null;
    amountInr: number;
    grossSalesInr: number;
    commissionInr: number;
    gstOnCommissionInr: number;
    tdsInr: number;
    refundDeductionInr: number;
    periodLabel: string;
    status: string;
    transferMode: string;
    utr: string | null;
    holdReason: string | null;
    failureReason: string | null;
    approvedByMakerName: string | null;
    approvedByCheckerName: string | null;
    createdAt: string;
    organizer: { brandName: string; legalName: string };
  }>;
  ledgerEntries: Array<{
    id: string;
    entryType: string;
    amountInr: number;
    description: string;
    createdAt: string;
  }>;
  taxSummaries: Array<{
    organizerName: string;
    legalName: string;
    panMasked: string;
    gstinMasked: string;
    grossSalesInr: number;
    commissionInr: number;
    gstOnCommissionInr: number;
    buyerConvenienceGstInr: number;
    tdsDeductedInr: number;
  }>;
}

export function PayoutsMonitoringPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') as 'runs' | 'preview' | 'ledger' | 'tax') || 'runs';
  const statusFilter = searchParams.get('status') || 'ALL';

  const perms = user?.permissions || [];
  const hasPerm = (p: string) =>
    user?.adminSubRole === 'SUPER_ADMIN' || perms.includes('*') || perms.includes(p);

  const [report, setReport] = useState<FinanceReportResp | null>(null);
  const [preview, setPreview] = useState<PayoutPreviewResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [periodLabel, setPeriodLabel] = useState(`Cycle ${new Date().toISOString().slice(0, 10)}`);
  const [runReason, setRunReason] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});

  const setTab = (t: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', t);
    setSearchParams(next, { replace: true });
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [rep, prev] = await Promise.all([
        apiFetch<FinanceReportResp>('/admin/payouts'),
        hasPerm('MANAGE_PAYOUTS')
          ? apiFetch<PayoutPreviewResp>('/admin/payouts/preview').catch(() => null)
          : Promise.resolve(null),
      ]);
      setReport(rep);
      setPreview(prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payouts & reconciliation');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreateBatch = async () => {
    if (!runReason.trim()) {
      setFeedback('Enter a mandatory reason before creating a payout run.');
      return;
    }
    setFeedback('');
    try {
      const res = await apiFetch<{ batchId: string; count: number; totalPayableInr: number }>(
        '/admin/payouts/batch/create',
        {
          method: 'POST',
          body: JSON.stringify({ periodLabel, reason: runReason.trim() }),
        }
      );
      setRunReason('');
      setFeedback(
        `Maker batch ${res.batchId} created (${res.count} payout(s), ${formatInrRaw(
          res.totalPayableInr
        )}). A different checker must approve & execute.`
      );
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Batch creation failed');
    }
  };

  const handleExecuteBatch = async (batchId: string) => {
    if (!actionReason.trim()) {
      setFeedback('Enter an audit reason in the action bar before executing this batch.');
      return;
    }
    setFeedback('');
    try {
      await apiFetch(`/admin/payouts/batch/${batchId}/execute`, {
        method: 'POST',
        body: JSON.stringify({ reason: actionReason.trim() }),
      });
      setActionReason('');
      setFeedback(`Batch ${batchId} approved and processed.`);
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Batch execution failed');
    }
  };

  const downloadFile = async (url: string, filename: string) => {
    const token = getStoredToken();
    const res = await fetch(getApiUrl(url), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) return;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);
  };

  const filteredPayouts = (report?.payouts || []).filter((p) =>
    statusFilter === 'ALL' ? true : p.status === statusFilter
  );

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-s">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Organizer Payouts &amp; Finance Reconciliation
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Settlement runs, maker-checker approval, UTR tracking, holds/disputes, and GST/TDS CA summaries.
          </p>
        </div>
        {hasPerm('EXPORT_REPORTS') && (
          <button
            type="button"
            onClick={() => downloadFile('/api/admin/payouts/tax-export', 'event-ghuru-gst-tds-summary.csv')}
            className="px-s py-micro rounded-pill border border-border-line bg-card-surface text-xs font-label uppercase"
          >
            Export GST &amp; TDS CSV
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-xs border-b border-border-line pb-xs">
        {(
          [
            ['runs', 'Payout Runs & UTR'],
            ['preview', 'Preview Next Payout Run'],
            ['ledger', 'Ledger & Daily Reconciliation'],
            ['tax', 'GST & TDS (CA Summary)'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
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

      {feedback && (
        <div className="p-s rounded-lg bg-purple-light text-electric-purple text-xs font-medium">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="h-48 bg-card-surface border border-border-line rounded-lg animate-pulse" />
      ) : error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : report ? (
        <>
          {tab === 'runs' && (
            <div className="space-y-m text-xs">
              <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-wrap gap-s items-center justify-between">
                <div className="flex gap-xs flex-wrap items-center">
                  <span>Transfer Rail:</span>
                  <StatusPill
                    label={report.razorpayXConfigured ? 'RazorpayX Live' : 'Manual Bank Transfer CSV'}
                    tone={report.razorpayXConfigured ? 'success' : 'warning'}
                  />
                </div>
                <input
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Audit reason for hold / release / UTR / retry..."
                  className="h-9 px-xs rounded border border-border-line bg-page-bg min-w-[260px]"
                />
              </div>

              {filteredPayouts.length === 0 ? (
                <EmptyState title="No payouts recorded" message="Preview and schedule a payout run to begin." />
              ) : (
                <div className="bg-card-surface border border-border-line rounded-lg divide-y divide-border-line">
                  {filteredPayouts.map((p) => (
                    <div key={p.id} className="p-md space-y-xs">
                      <div className="flex flex-wrap justify-between items-center gap-xs">
                        <div>
                          <strong className="text-electric-purple">{p.payoutRef}</strong> •{' '}
                          <strong>{p.organizer?.brandName}</strong> ({p.periodLabel}) • Mode: {p.transferMode}
                        </div>
                        <div className="flex items-center gap-xs">
                          <span className="font-price text-base font-bold">
                            {formatInrRaw(p.amountInr)}
                          </span>
                          <StatusPill
                            label={p.status}
                            tone={
                              p.status === 'PAID'
                                ? 'success'
                                : p.status === 'FAILED' || p.status === 'ON_HOLD'
                                  ? 'error'
                                  : 'warning'
                            }
                          />
                        </div>
                      </div>
                      <p className="text-muted-text">
                        Gross {formatInrRaw(p.grossSalesInr)} − Comm {formatInrRaw(p.commissionInr)} − GST{' '}
                        {formatInrRaw(p.gstOnCommissionInr)} − TDS {formatInrRaw(p.tdsInr)} − Refunds{' '}
                        {formatInrRaw(p.refundDeductionInr)}
                        {p.utr && ` • UTR: ${p.utr}`}
                        {p.holdReason && ` • Hold: ${p.holdReason}`}
                      </p>

                      <div className="flex flex-wrap gap-xs pt-xs">
                        {p.status === 'SCHEDULED' && p.batchId && hasPerm('APPROVE_PAYOUT_RUN') && (
                          <button
                            type="button"
                            onClick={() => handleExecuteBatch(p.batchId!)}
                            className="px-s py-micro rounded-pill bg-success text-white font-label"
                          >
                            Approve &amp; Execute Batch ({p.batchId})
                          </button>
                        )}
                        {p.batchId && p.transferMode === 'MANUAL_BANK_FILE' && hasPerm('APPROVE_PAYOUT_RUN') && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadFile(
                                `/api/admin/payouts/batch/${p.batchId}/bank-file`,
                                `bank-transfer-${p.batchId}.csv`
                              )
                            }
                            className="px-s py-micro rounded-pill border border-border-line bg-page-bg"
                          >
                            Download Bank Transfer CSV
                          </button>
                        )}
                        {p.status === 'PROCESSING' && hasPerm('APPROVE_PAYOUT_RUN') && (
                          <div className="flex gap-xs">
                            <input
                              value={utrInputs[p.id] || ''}
                              onChange={(e) =>
                                setUtrInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              placeholder="Enter Bank UTR..."
                              className="h-8 px-xs rounded border border-border-line"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/admin/payouts/${p.id}/confirm-utr`, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    utr: utrInputs[p.id] || '',
                                    reason: actionReason || 'Confirmed UTR bank credit',
                                  }),
                                });
                                load();
                              }}
                              className="px-s py-micro rounded-pill bg-deep-navy text-white font-label"
                            >
                              Confirm UTR Paid
                            </button>
                          </div>
                        )}
                        {p.status === 'FAILED' && hasPerm('APPROVE_PAYOUT_RUN') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/admin/payouts/${p.id}/retry`, {
                                method: 'POST',
                                body: JSON.stringify({ reason: actionReason || 'Safe payout retry' }),
                              });
                              load();
                            }}
                            className="px-s py-micro rounded-pill bg-vibrant-orange text-white font-label"
                          >
                            Retry Failed Payout
                          </button>
                        )}
                        {p.status === 'ON_HOLD' && hasPerm('APPROVE_PAYOUT_RUN') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/admin/payouts/${p.id}/release`, {
                                method: 'POST',
                                body: JSON.stringify({ reason: actionReason || 'Hold released' }),
                              });
                              load();
                            }}
                            className="px-s py-micro rounded-pill bg-electric-purple text-white font-label"
                          >
                            Release Hold
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'preview' && preview && (
            <div className="space-y-m text-xs">
              <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-wrap justify-between items-center gap-s">
                <div>
                  <strong>
                    Policy: Event + {preview.policy.settlementBufferDaysAfterEvent}d buffer • Min{' '}
                    {formatInrRaw(preview.policy.minimumPayoutThresholdInr)} • TDS{' '}
                    {preview.policy.tdsPercent}%
                  </strong>
                  <p className="text-muted-text">
                    Eligible Total: {formatInrRaw(preview.totalPayableInr)} across{' '}
                    {preview.eligibleItems.length} organizer(s) ({preview.excludedItems.length} excluded)
                  </p>
                </div>
                <div className="flex flex-wrap gap-xs">
                  <input
                    value={periodLabel}
                    onChange={(e) => setPeriodLabel(e.target.value)}
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    value={runReason}
                    onChange={(e) => setRunReason(e.target.value)}
                    placeholder="Maker run reason..."
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <button
                    type="button"
                    onClick={handleCreateBatch}
                    className="px-m py-micro rounded-pill bg-electric-purple text-white font-label"
                  >
                    Create Maker Batch
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Eligible Organizers ({preview.eligibleItems.length})</h3>
                  {preview.eligibleItems.map((e) => (
                    <div key={e.organizerId} className="p-s rounded bg-page-bg flex justify-between">
                      <div>
                        <strong>{e.brandName}</strong> ({e.bankName || '—'} {e.bankAccountLast4})
                        <span className="block text-muted-text">
                          Gross {formatInrRaw(e.breakdown.eligibleGrossSalesInr)} • TDS{' '}
                          {formatInrRaw(e.breakdown.tdsInr)}
                        </span>
                      </div>
                      <strong className="text-success">{formatInrRaw(e.breakdown.netPayableInr)}</strong>
                    </div>
                  ))}
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Exclusions ({preview.excludedItems.length})</h3>
                  {preview.excludedItems.map((ex) => (
                    <div key={ex.organizerId} className="p-s rounded bg-page-bg flex justify-between">
                      <div>
                        <strong>{ex.brandName}</strong>
                        <span className="block text-error">{ex.reason}</span>
                      </div>
                      <span>{formatInrRaw(ex.rawBalanceInr)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'ledger' && (
            <div className="space-y-m text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-s">
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Captured Gateway</p>
                  <p className="font-heading text-lg">{formatInrRaw(report.reconciliation.capturedGatewayInr)}</p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Ledger Orders</p>
                  <p className="font-heading text-lg">{formatInrRaw(report.reconciliation.ledgerOrdersTotalInr)}</p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Gateway vs Ledger Diff</p>
                  <p className="font-heading text-lg text-electric-purple">
                    {formatInrRaw(report.reconciliation.gatewayVsLedgerDiffInr)}
                  </p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Unresolved Mismatches</p>
                  <p className="font-heading text-lg text-error">
                    {report.reconciliation.unresolvedMismatchCount}
                  </p>
                </div>
              </div>

              <div className="bg-card-surface border border-border-line rounded-lg divide-y divide-border-line">
                {report.ledgerEntries.map((le) => (
                  <div key={le.id} className="p-s flex justify-between items-center">
                    <div>
                      <strong>{le.entryType}</strong> • {le.description}
                      <span className="block text-muted-text">{formatDateTime(le.createdAt)}</span>
                    </div>
                    <strong className={le.amountInr < 0 ? 'text-error' : 'text-success'}>
                      {le.amountInr < 0 ? '-' : '+'}
                      {formatInrRaw(Math.abs(le.amountInr))}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'tax' && (
            <div className="space-y-s text-xs">
              <div className="p-s rounded bg-warning/15 border border-warning/40">
                <strong>Disclaimer:</strong> {report.taxDisclaimer}
              </div>
              <div className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-page-bg text-muted-text uppercase font-label border-b border-border-line">
                    <tr>
                      <th className="p-s">Organizer &amp; PAN</th>
                      <th className="p-s">Gross Sales</th>
                      <th className="p-s">Commission</th>
                      <th className="p-s">GST on Comm</th>
                      <th className="p-s">Buyer Conv GST</th>
                      <th className="p-s">TDS u/s 194-O</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-line">
                    {report.taxSummaries.map((t) => (
                      <tr key={t.organizerName}>
                        <td className="p-s">
                          <strong>{t.organizerName}</strong>
                          <span className="block text-muted-text">
                            {t.panMasked} • {t.gstinMasked}
                          </span>
                        </td>
                        <td className="p-s">{formatInrRaw(t.grossSalesInr)}</td>
                        <td className="p-s">{formatInrRaw(t.commissionInr)}</td>
                        <td className="p-s">{formatInrRaw(t.gstOnCommissionInr)}</td>
                        <td className="p-s">{formatInrRaw(t.buyerConvenienceGstInr)}</td>
                        <td className="p-s">{formatInrRaw(t.tdsDeductedInr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : null}
    </AdminLayout>
  );
}

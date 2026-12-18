import { useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';
import { formatDateTime } from '../../../lib/format';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';

interface ModerationCasePayload {
  report: {
    _id: string;
    targetType: string;
    targetId: string;
    targetTitle: string;
    organizerName: string;
    city: string;
    category: string;
    reason: string;
    details: string;
    reporterName: string;
    severity: string;
    status: string;
    actionTaken: string;
    resolutionNote?: string;
    appealStatus: string;
    appealMessage?: string;
    appealedAt?: string;
    appealResolutionNote?: string;
    createdAt: string;
  };
  groupedReports: Array<{
    _id: string;
    reporterName: string;
    reason: string;
    severity: string;
    status: string;
    createdAt: string;
  }>;
  duplicateCount: number;
  reporterHistory: {
    total: number;
    dismissed: number;
    falseReportRatePct: number;
    repeatFalseReporter: boolean;
  };
  targetContent: Record<string, unknown> | null;
  context: {
    confirmedBookingsCount?: number;
    organizerProfile?: { id: string; brandName: string; kycStatus: string; status: string } | null;
  };
  priorStrikes: Array<{
    _id: string;
    severity: string;
    reason: string;
    issuedByName: string;
    appealStatus: string;
    createdAt: string;
  }>;
  strikePolicy: Array<{ level: string; label: string; rule: string }>;
}

export function ModerationCaseModal({
  reportId,
  onClose,
  onMutated,
}: {
  reportId: string;
  onClose: () => void;
  onMutated: () => void;
}) {
  const [data, setData] = useState<ModerationCasePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [hideReply, setHideReply] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<ModerationCasePayload>(`/admin/moderation/${reportId}`);
      setData(res);
      if (typeof res.targetContent?.organizerReplyHidden === 'boolean') {
        setHideReply(res.targetContent.organizerReplyHidden);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect moderation case');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [reportId]);

  const handleAction = async (action: string) => {
    if (!reason.trim()) {
      setFeedback('Enter a mandatory moderation reason before executing this action.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch<{ confirmedHoldersNotified?: number }>(
        `/admin/moderation/${reportId}/action`,
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            reason: reason.trim(),
            hideOrganizerReply: hideReply,
          }),
        }
      );
      setReason('');
      setFeedback(
        res.confirmedHoldersNotified
          ? `Action ${action} applied. Notified ${res.confirmedHoldersNotified} paid ticket holder(s) safely without cancelling valid tickets.`
          : `Action ${action} applied, audit-logged, and affected party notified.`
      );
      await load();
      onMutated();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAppealDecision = async (decision: 'APPROVE_RESTORE' | 'REJECT_APPEAL') => {
    if (!reason.trim()) {
      setFeedback('Enter a reason for the appeal decision.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      await apiFetch(`/admin/moderation/${reportId}/appeal-decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason: reason.trim() }),
      });
      setReason('');
      setFeedback(
        decision === 'APPROVE_RESTORE'
          ? 'Appeal approved and content restored.'
          : 'Appeal rejected.'
      );
      await load();
      onMutated();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Appeal decision failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/60 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Moderation Case Detail"
    >
      <div className="w-full max-w-3xl bg-card-bg h-full overflow-y-auto shadow-2xl border-l border-border-line flex flex-col">
        <div className="sticky top-0 z-10 bg-deep-navy text-white px-m py-s flex items-center justify-between gap-s">
          <div className="min-w-0">
            <div className="flex items-center gap-xs flex-wrap">
              <h2 className="font-heading text-lg truncate">
                {data?.report.targetTitle || 'Moderation Case'}
              </h2>
              {data && (
                <>
                  <StatusPill label={data.report.targetType} tone="purple" />
                  <StatusPill
                    label={data.report.severity}
                    tone={data.report.severity === 'HIGH' ? 'error' : 'warning'}
                  />
                  <StatusPill
                    label={data.report.status}
                    tone={
                      data.report.status === 'OPEN'
                        ? 'warning'
                        : data.report.status === 'APPEALED'
                          ? 'purple'
                          : 'success'
                    }
                  />
                </>
              )}
            </div>
            {data && (
              <p className="text-xs text-white/75 mt-micro">
                {data.duplicateCount} grouped report(s) • Reporter: {data.report.reporterName} (
                {data.reporterHistory.dismissed}/{data.reporterHistory.total} dismissed)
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

              {data.reporterHistory.repeatFalseReporter && (
                <div className="p-s rounded-card bg-warning/15 border border-warning/40">
                  <strong>Repeat False Reporter Alert:</strong> This reporter has{' '}
                  {data.reporterHistory.falseReportRatePct}% dismissed reports (
                  {data.reporterHistory.dismissed}/{data.reporterHistory.total}). Verify evidence carefully.
                </div>
              )}

              {/* Reported Content as Published */}
              <div className="p-s rounded-card border border-border-line space-y-xs">
                <h3 className="font-heading text-sm text-main-text">
                  Published Target Content &amp; Context
                </h3>
                {data.targetContent ? (
                  <div className="space-y-micro bg-page-bg p-s rounded">
                    {Object.entries(data.targetContent).map(([k, v]) =>
                      k === 'coverImage' && typeof v === 'string' ? (
                        <div key={k} className="my-xs">
                          <img
                            src={v}
                            alt="Reported asset"
                            className="max-h-40 rounded border border-border-line object-cover"
                          />
                        </div>
                      ) : (
                        <div key={k}>
                          <span className="text-muted-text uppercase font-label">{k}:</span>{' '}
                          <span className="text-main-text">
                            {Array.isArray(v) ? v.join(', ') : String(v ?? '—')}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p className="text-muted-text">{data.report.details || 'Snapshot unavailable.'}</p>
                )}

                {data.context.confirmedBookingsCount !== undefined && (
                  <p className="text-main-text font-medium pt-micro">
                    Confirmed Paid Bookings on Event: {data.context.confirmedBookingsCount} (Hiding event
                    notifies holders cleanly without cancelling paid tickets.)
                  </p>
                )}
              </div>

              {/* Appeal Section if active */}
              {data.report.appealStatus !== 'NONE' && (
                <div className="p-s rounded-card border border-electric-purple/40 bg-purple-light/30 space-y-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-heading text-sm text-main-text">Submitted Appeal</h3>
                    <StatusPill label={`Appeal: ${data.report.appealStatus}`} tone="purple" />
                  </div>
                  <p className="text-main-text">{data.report.appealMessage}</p>
                  {data.report.appealStatus === 'PENDING' && (
                    <div className="flex flex-wrap gap-xs pt-xs">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAppealDecision('APPROVE_RESTORE')}
                        className="px-s py-micro rounded-pill bg-success text-white font-label text-label-sm"
                      >
                        Approve Appeal &amp; Restore Content
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAppealDecision('REJECT_APPEAL')}
                        className="px-s py-micro rounded-pill border border-error text-error font-label text-label-sm"
                      >
                        Reject Appeal
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Grouped Duplicate Reports */}
              <div className="p-s rounded-card border border-border-line space-y-xs">
                <h3 className="font-heading text-sm text-main-text">
                  Grouped Reports on This Target ({data.groupedReports.length})
                </h3>
                {data.groupedReports.map((g) => (
                  <div key={g._id} className="p-xs rounded bg-page-bg flex justify-between gap-xs">
                    <div>
                      <strong>{g.reporterName}</strong>: {g.reason}
                    </div>
                    <span className="text-muted-text whitespace-nowrap">
                      {g.status} • {formatDateTime(g.createdAt)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Prior Strikes & Escalation Policy */}
              <div className="p-s rounded-card border border-border-line space-y-xs">
                <h3 className="font-heading text-sm text-main-text">
                  Strike History ({data.priorStrikes.length}) &amp; Escalation Policy
                </h3>
                {data.priorStrikes.map((s) => (
                  <div key={s._id} className="p-xs rounded bg-error/5 border border-error/20">
                    <strong>{s.severity}</strong> — {s.reason} ({s.issuedByName},{' '}
                    {formatDateTime(s.createdAt)})
                  </div>
                ))}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-micro pt-xs text-muted-text">
                  {data.strikePolicy.map((p) => (
                    <div key={p.level} className="p-micro rounded bg-page-bg">
                      <strong>{p.label}:</strong> {p.rule}
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Controls */}
              <div className="p-s rounded-card border border-border-line bg-page-bg space-y-s">
                <h3 className="font-heading text-sm text-main-text">Moderation Decision &amp; Controls</h3>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Mandatory reason (audited & sent to affected organizer/user)..."
                  className="w-full h-9 px-xs rounded border border-border-line bg-white"
                />
                {data.report.targetType === 'REVIEW' && (
                  <label className="flex items-center gap-xs text-main-text">
                    <input
                      type="checkbox"
                      checked={hideReply}
                      onChange={(e) => setHideReply(e.target.checked)}
                    />
                    Also hide organizer reply on this review
                  </label>
                )}
                <div className="flex flex-wrap gap-xs">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('APPROVE_CONTENT')}
                    className="px-s py-micro rounded-pill bg-success text-white font-label text-label-sm"
                  >
                    Approve Content (Dismiss)
                  </button>
                  {data.report.targetType === 'REVIEW' && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAction('HIDE_REVIEW')}
                        className="px-s py-micro rounded-pill bg-vibrant-orange text-white font-label text-label-sm"
                      >
                        Hide Review &amp; Recalc Rating
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAction('RESTORE_REVIEW')}
                        className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                      >
                        Restore Review
                      </button>
                    </>
                  )}
                  {(data.report.targetType === 'EVENT' || data.report.targetType === 'IMAGE') && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAction('UNPUBLISH_EVENT')}
                        className="px-s py-micro rounded-pill bg-vibrant-orange text-white font-label text-label-sm"
                      >
                        Unpublish / Pause Sales
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAction('REMOVE_IMAGE')}
                        className="px-s py-micro rounded-pill bg-deep-navy text-white font-label text-label-sm"
                      >
                        Remove / Flag Image
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAction('RESTORE_EVENT')}
                        className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                      >
                        Restore Live Event
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('WARN')}
                    className="px-s py-micro rounded-pill border border-border-line bg-white font-label text-label-sm"
                  >
                    Send Warning
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('ISSUE_STRIKE')}
                    className="px-s py-micro rounded-pill border border-error text-error font-label text-label-sm"
                  >
                    Issue Strike (Escalates)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('SUSPEND')}
                    className="px-s py-micro rounded-pill bg-error text-white font-label text-label-sm"
                  >
                    Suspend Account
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('ESCALATE')}
                    className="px-s py-micro rounded-pill border border-electric-purple text-electric-purple font-label text-label-sm"
                  >
                    Escalate
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

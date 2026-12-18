import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { ModerationCaseModal } from '../../components/admin/moderation/ModerationCaseModal';

interface ReportDoc {
  _id: string;
  targetType: string;
  targetId: string;
  targetTitle: string;
  organizerName: string;
  city?: string;
  category?: string;
  reason: string;
  details: string;
  reporterName: string;
  severity: string;
  status: string;
  appealStatus?: string;
  ageHours: number;
  slaSeverity: 'NORMAL' | 'AGEING' | 'CRITICAL';
  duplicateCount: number;
  reporterHistory: {
    total: number;
    dismissed: number;
    falseReportRatePct: number;
    repeatFalseReporter: boolean;
  };
}

interface ReviewModRow {
  _id: string;
  eventTitle: string;
  userName: string;
  rating: number;
  comment: string;
  moderationStatus: 'PUBLISHED' | 'FLAGGED' | 'REMOVED';
  autoFlagReasons?: string[];
  organizerReply?: string;
  organizerReplyHidden?: boolean;
}

interface ModerationQueueResponse {
  reports: ReportDoc[];
  reviews: ReviewModRow[];
  total: number;
  page: number;
  totalPages: number;
  counts: {
    open: number;
    escalated: number;
    appealed: number;
    flaggedReviews: number;
  };
}

export function EventModerationPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get('q') || '';
  const targetType = searchParams.get('targetType') || 'ALL';
  const severity = searchParams.get('severity') || 'ALL';
  const status = searchParams.get('status') || 'ALL';
  const city = searchParams.get('city') || 'All';
  const sort = searchParams.get('sort') || 'oldest';
  const page = Number(searchParams.get('page') || '1') || 1;

  const [data, setData] = useState<ModerationQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const setFilter = (key: string, val: string) => {
    const next = new URLSearchParams(searchParams);
    if (!val || val === 'ALL' || val === 'All') next.delete(key);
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
      if (targetType !== 'ALL') qs.set('targetType', targetType);
      if (severity !== 'ALL') qs.set('severity', severity);
      if (status !== 'ALL') qs.set('status', status);
      if (city !== 'All') qs.set('city', city);
      if (sort) qs.set('sort', sort);
      qs.set('page', String(page));

      const res = await apiFetch<ModerationQueueResponse>(`/admin/moderation?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load moderation queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [q, targetType, severity, status, city, sort, page]);

  const resolve = async (id: string, nextStatus: 'RESOLVED' | 'DISMISSED') => {
    try {
      await apiFetch(`/admin/moderation/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus }),
      });
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to resolve report');
    }
  };

  const moderateReview = async (
    reviewId: string,
    action: 'HIDE' | 'RESTORE' | 'TOGGLE_REPLY'
  ) => {
    setFeedback('');
    try {
      const res = await apiFetch<{ ratingAvg?: number; ratingCount?: number }>(
        `/admin/reviews/${reviewId}/moderate`,
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            reason: `Review ${action.toLowerCase()} by Trust & Safety moderator`,
          }),
        }
      );
      setFeedback(
        `Review updated (${action}). Event rating recalculated: ${res.ratingAvg ?? '—'} ★ (${res.ratingCount ?? 0} published).`
      );
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Review moderation failed');
    }
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">
          Trust &amp; Safety Moderation
        </h1>
        <p className="font-body text-body-md text-muted-text">
          Review reported events, reviews, organizers, users, and images with strike escalation &amp; appeals.
        </p>
      </div>

      {/* Queue Counts Strip */}
      {data && (
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-s">
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">Open Reports</p>
            <p className="font-heading text-lg">{data.counts.open}</p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">Escalated</p>
            <p className="font-heading text-lg text-error">{data.counts.escalated}</p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">Appeals Pending</p>
            <p className="font-heading text-lg text-electric-purple">{data.counts.appealed}</p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-s">
            <p className="text-xs text-muted-text uppercase font-label">Auto-Flagged Reviews</p>
            <p className="font-heading text-lg text-vibrant-orange">{data.counts.flaggedReviews}</p>
          </div>
        </section>
      )}

      {feedback && (
        <div className="p-s rounded-lg bg-purple-light text-electric-purple text-xs font-medium">
          {feedback}
        </div>
      )}

      {/* Filters Toolbar */}
      <section className="bg-card-surface border border-border-line rounded-lg p-md grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-s text-sm">
        <input
          value={q}
          onChange={(e) => setFilter('q', e.target.value)}
          placeholder="Search target, organizer, reason, reporter..."
          className="lg:col-span-2 h-10 px-s rounded border border-border-line bg-page-bg"
        />
        <select
          value={targetType}
          onChange={(e) => setFilter('targetType', e.target.value)}
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        >
          <option value="ALL">All Types</option>
          <option value="EVENT">Event</option>
          <option value="REVIEW">Review</option>
          <option value="ORGANIZER">Organizer</option>
          <option value="USER">User</option>
          <option value="IMAGE">Image</option>
        </select>
        <select
          value={severity}
          onChange={(e) => setFilter('severity', e.target.value)}
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        >
          <option value="ALL">All Severities</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
        <select
          value={status}
          onChange={(e) => setFilter('status', e.target.value)}
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        >
          <option value="ALL">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="ESCALATED">Escalated</option>
          <option value="APPEALED">Appealed</option>
          <option value="RESOLVED">Resolved</option>
          <option value="DISMISSED">Dismissed</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setFilter('sort', e.target.value)}
          className="h-10 px-s rounded border border-border-line bg-page-bg"
        >
          <option value="oldest">Oldest First (SLA)</option>
          <option value="severity">Highest Severity</option>
          <option value="newest">Newest First</option>
        </select>
      </section>

      <section className="flex flex-col gap-md">
        <h2 className="font-headline text-title-md text-main-text">Reported Content &amp; Flags</h2>
        {loading ? (
          <div className="h-32 bg-card-surface border border-border-line rounded-lg animate-pulse" />
        ) : error ? (
          <ErrorRetry message={error} onRetry={load} />
        ) : !data || data.reports.length === 0 ? (
          <EmptyState title="No moderation reports" message="Trust & Safety queue is clear for these filters." />
        ) : (
          data.reports.map((rep) => (
            <article
              key={rep._id}
              className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col lg:flex-row lg:items-center justify-between gap-md"
            >
              <div className="flex flex-col gap-micro">
                <div className="flex items-center gap-xs flex-wrap">
                  <StatusPill label={rep.targetType} tone="purple" />
                  <StatusPill
                    label={rep.severity}
                    tone={rep.severity === 'HIGH' ? 'error' : 'warning'}
                  />
                  <StatusPill
                    label={rep.status}
                    tone={rep.status === 'OPEN' ? 'warning' : rep.status === 'APPEALED' ? 'purple' : 'success'}
                  />
                  {rep.duplicateCount > 1 && (
                    <StatusPill label={`${rep.duplicateCount} grouped reports`} tone="neutral" />
                  )}
                  {rep.status === 'OPEN' && (
                    <StatusPill
                      label={`Age ${rep.ageHours}h`}
                      tone={
                        rep.slaSeverity === 'CRITICAL'
                          ? 'error'
                          : rep.slaSeverity === 'AGEING'
                            ? 'warning'
                            : 'neutral'
                      }
                    />
                  )}
                  {rep.reporterHistory.repeatFalseReporter && (
                    <StatusPill label="Repeat False Reporter" tone="error" />
                  )}
                </div>
                <h3 className="font-title text-title-md text-main-text">{rep.targetTitle}</h3>
                <p className="font-body text-body-md text-main-text">{rep.reason}</p>
                <p className="font-body text-label-md text-muted-text">
                  {rep.details} • Reporter: {rep.reporterName} ({rep.reporterHistory.dismissed}/
                  {rep.reporterHistory.total} dismissed)
                </p>
              </div>
              <div className="flex gap-xs shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSelectedReportId(rep._id)}
                  className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md"
                >
                  Inspect Case
                </button>
                {rep.status === 'OPEN' && (
                  <>
                    <button
                      type="button"
                      onClick={() => resolve(rep._id, 'RESOLVED')}
                      className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md"
                    >
                      Resolve Flag
                    </button>
                    <button
                      type="button"
                      onClick={() => resolve(rep._id, 'DISMISSED')}
                      className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line font-label text-label-md"
                    >
                      Dismiss
                    </button>
                  </>
                )}
              </div>
            </article>
          ))
        )}
      </section>

      {/* Review Moderation Queue */}
      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
        <h2 className="font-headline text-title-md text-main-text">Review Moderation Queue</h2>
        {(data?.reviews || []).map((rev) => (
          <div
            key={rev._id}
            className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col sm:flex-row sm:items-center justify-between gap-sm"
          >
            <div className="space-y-micro">
              <div className="flex items-center gap-xs flex-wrap">
                <p className="font-label text-label-lg">
                  {rev.userName} • {rev.eventTitle}
                </p>
                <StatusPill label={`${rev.rating} ★`} tone="success" />
                <StatusPill
                  label={rev.moderationStatus}
                  tone={
                    rev.moderationStatus === 'PUBLISHED'
                      ? 'success'
                      : rev.moderationStatus === 'FLAGGED'
                        ? 'warning'
                        : 'error'
                  }
                />
              </div>
              <p className="font-body text-body-md text-muted-text">{rev.comment}</p>
              {rev.autoFlagReasons && rev.autoFlagReasons.length > 0 && (
                <p className="text-xs text-error">Auto-flagged: {rev.autoFlagReasons.join('; ')}</p>
              )}
              {rev.organizerReply && (
                <p className="text-xs text-muted-text">
                  Organizer Reply ({rev.organizerReplyHidden ? 'Hidden' : 'Visible'}):{' '}
                  {rev.organizerReply}
                </p>
              )}
            </div>
            <div className="flex gap-xs shrink-0 flex-wrap">
              {rev.moderationStatus !== 'REMOVED' ? (
                <button
                  type="button"
                  onClick={() => moderateReview(rev._id, 'HIDE')}
                  className="px-s py-micro rounded-pill bg-vibrant-orange text-white font-label text-label-sm"
                >
                  Hide Review
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => moderateReview(rev._id, 'RESTORE')}
                  className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                >
                  Restore Review
                </button>
              )}
              {rev.organizerReply && (
                <button
                  type="button"
                  onClick={() => moderateReview(rev._id, 'TOGGLE_REPLY')}
                  className="px-s py-micro rounded-pill border border-border-line bg-card-surface text-xs"
                >
                  {rev.organizerReplyHidden ? 'Show Reply' : 'Hide Reply'}
                </button>
              )}
            </div>
          </div>
        ))}
      </section>

      {selectedReportId && (
        <ModerationCaseModal
          reportId={selectedReportId}
          onClose={() => setSelectedReportId(null)}
          onMutated={load}
        />
      )}
    </AdminLayout>
  );
}

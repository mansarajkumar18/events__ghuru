import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { formatDateTime, formatInr } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventInspectionDrawer } from '../../components/admin/approvals/EventInspectionDrawer';

interface QueueEvent extends EventDoc {
  submittedAt?: string;
  ageHours: number;
  slaSeverity: 'NORMAL' | 'AGEING' | 'CRITICAL';
  risk: { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH'; requiresSeniorPermission: boolean };
  checklistSummary: { passedCount: number; totalCount: number };
  hasDiff: boolean;
}

interface ApprovalQueueResponse {
  events: QueueEvent[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: Record<string, number>;
}

const STATUS_TABS = [
  { id: 'PENDING_APPROVAL', label: 'Pending' },
  { id: 'CHANGES_REQUESTED', label: 'Changes Requested' },
  { id: 'SCHEDULED', label: 'Scheduled' },
  { id: 'LIVE', label: 'Live' },
  { id: 'REJECTED', label: 'Rejected' },
  { id: 'ALL', label: 'All' },
];

export function EventApprovalQueuePage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const status = searchParams.get('status') || 'PENDING_APPROVAL';
  const q = searchParams.get('q') || '';
  const city = searchParams.get('city') || 'All';
  const category = searchParams.get('category') || 'All';
  const riskLevel = searchParams.get('riskLevel') || '';
  const sort = searchParams.get('sort') || 'oldest';
  const submittedFrom = searchParams.get('submittedFrom') || '';
  const submittedTo = searchParams.get('submittedTo') || '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  const [data, setData] = useState<ApprovalQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState('');
  const [inspectingId, setInspectingId] = useState<string | null>(null);

  const canApproveHighRisk =
    user?.adminSubRole === 'SUPER_ADMIN' ||
    Boolean(user?.permissions?.includes('*')) ||
    Boolean(user?.permissions?.includes('APPROVE_HIGH_RISK_EVENTS'));

  const updateParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === 'All') next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in patch)) next.set('page', '1');
    setSearchParams(next);
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        status,
        sort,
        page: String(page),
        limit: '15',
      });
      if (q) qs.set('q', q);
      if (city && city !== 'All') qs.set('city', city);
      if (category && category !== 'All') qs.set('category', category);
      if (riskLevel) qs.set('riskLevel', riskLevel);
      if (submittedFrom) qs.set('submittedFrom', submittedFrom);
      if (submittedTo) qs.set('submittedTo', submittedTo);

      const res = await apiFetch<ApprovalQueueResponse>(`/admin/approvals?${qs.toString()}`);
      setData(res);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approval queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [searchParams.toString()]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runBulk = async (decision: 'APPROVE' | 'REJECT') => {
    if (selectedIds.length === 0 || bulkBusy) return;
    if (decision === 'REJECT' && !bulkReason.trim()) {
      setBulkFeedback('Please enter a reason before bulk rejecting.');
      return;
    }
    setBulkBusy(true);
    setBulkFeedback('');
    try {
      const res = await apiFetch<{ results: Array<{ eventId: string; ok: boolean; error?: string }> }>(
        '/admin/approvals/bulk-decision',
        {
          method: 'POST',
          body: JSON.stringify({
            eventIds: selectedIds,
            decision,
            reason: bulkReason.trim() || 'Bulk approved via Event Approval Queue',
          }),
        }
      );
      const okCount = res.results.filter((r) => r.ok).length;
      const failMsgs = res.results.filter((r) => !r.ok).map((r) => r.error);
      setBulkFeedback(
        `${okCount}/${res.results.length} processed.${failMsgs.length ? ` Skipped: ${failMsgs[0]}` : ''}`
      );
      setBulkReason('');
      load();
    } catch (err) {
      setBulkFeedback(err instanceof Error ? err.message : 'Bulk action failed');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Event Approval Queue</h1>
        <p className="font-body text-body-md text-muted-text">
          Inspect full customer previews, system auto-checklists, explainable risk scores, and submission diffs.
        </p>
      </div>

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-xs">
        {STATUS_TABS.map((t) => {
          const count = data?.counts?.[t.id] ?? 0;
          const active = status === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => updateParam({ status: t.id })}
              className={`min-h-[40px] px-md rounded-full font-label text-label-md inline-flex items-center gap-xs transition ${
                active
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-card-surface border border-border-line text-main-text hover:border-electric-purple'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`px-xs py-[1px] rounded-full text-label-sm tabular-nums ${
                  active ? 'bg-electric-purple text-card-surface' : 'bg-page-bg text-muted-text'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters & Sorting */}
      <section className="bg-card-surface border border-border-line rounded-lg p-md grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-xs">
        <input
          type="search"
          value={q}
          onChange={(e) => updateParam({ q: e.target.value })}
          placeholder="Search title, venue, organizer..."
          className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg lg:col-span-2"
        />
        <select
          value={city}
          onChange={(e) => updateParam({ city: e.target.value })}
          className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
        >
          <option value="All">All Cities</option>
          {['Chennai', 'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'Pune'].map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => updateParam({ category: e.target.value })}
          className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
        >
          <option value="All">All Categories</option>
          {['Concerts', 'Comedy', 'Food Festivals', 'Sports', 'Workshops', 'Tech & Meetups', 'Arts & Culture'].map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
        <select
          value={riskLevel}
          onChange={(e) => updateParam({ riskLevel: e.target.value })}
          className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
        >
          <option value="">All Risk Levels</option>
          <option value="HIGH">High Risk</option>
          <option value="MEDIUM">Medium Risk</option>
          <option value="LOW">Low Risk</option>
        </select>
        <select
          value={sort}
          onChange={(e) => updateParam({ sort: e.target.value })}
          className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
        >
          <option value="oldest">Oldest First (SLA)</option>
          <option value="newest">Newest First</option>
          <option value="risk_desc">Highest Risk</option>
          <option value="event_date">Event Date</option>
        </select>
      </section>

      {/* Bulk Toolbar */}
      {selectedIds.length > 0 && (
        <section className="bg-purple-light/60 border border-electric-purple/30 rounded-lg p-md flex flex-wrap items-center justify-between gap-sm">
          <span className="font-label text-label-lg text-main-text tabular-nums">
            {selectedIds.length} event(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-xs">
            <input
              type="text"
              value={bulkReason}
              onChange={(e) => setBulkReason(e.target.value)}
              placeholder="Reason for bulk action..."
              className="h-[40px] px-sm rounded-md border border-border-line bg-card-surface"
            />
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk('APPROVE')}
              className="min-h-[40px] px-md rounded-md bg-success text-card-surface font-label text-label-md disabled:opacity-50"
            >
              Bulk Approve
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk('REJECT')}
              className="min-h-[40px] px-md rounded-md bg-card-surface border border-error text-error font-label text-label-md disabled:opacity-50"
            >
              Bulk Reject
            </button>
          </div>
        </section>
      )}

      {bulkFeedback && (
        <p className="p-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md">
          {bulkFeedback}
        </p>
      )}

      {error && <ErrorRetry message={error} onRetry={load} />}

      {loading ? (
        <div className="flex flex-col gap-md">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 bg-card-surface border border-border-line rounded-lg animate-pulse" />
          ))}
        </div>
      ) : !data?.events?.length ? (
        <EmptyState
          icon="fact_check"
          title="No events match these filters"
          message="Try switching the status tab or clearing your search and risk filters."
          ctaLabel="View Pending"
          onAction={() => setSearchParams({ status: 'PENDING_APPROVAL' })}
        />
      ) : (
        <div className="flex flex-col gap-md">
          {data.events.map((ev) => (
            <article
              key={ev._id}
              className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col lg:flex-row lg:items-center justify-between gap-md shadow-[0_8px_30px_rgba(11,16,38,0.04)]"
            >
              <div className="flex items-start gap-md min-w-0">
                <input
                  type="checkbox"
                  aria-label={`Select ${ev.title}`}
                  checked={selectedIds.includes(ev._id)}
                  onChange={() => toggleSelect(ev._id)}
                  className="mt-2 rounded text-electric-purple shrink-0"
                />
                <img
                  src={ev.coverImage}
                  alt={ev.title}
                  className="w-28 h-20 rounded-md object-cover shrink-0 hidden sm:block"
                />
                <div className="flex flex-col gap-micro min-w-0">
                  <div className="flex flex-wrap items-center gap-xs">
                    <StatusPill
                      label={ev.status.replace(/_/g, ' ')}
                      tone={
                        ev.status === 'LIVE'
                          ? 'success'
                          : ev.status === 'REJECTED'
                            ? 'error'
                            : 'warning'
                      }
                    />
                    <StatusPill
                      label={`${ev.slaSeverity} (${ev.ageHours}h)`}
                      tone={
                        ev.slaSeverity === 'CRITICAL'
                          ? 'error'
                          : ev.slaSeverity === 'AGEING'
                            ? 'warning'
                            : 'neutral'
                      }
                    />
                    <StatusPill
                      label={`Risk ${ev.risk.level} (${ev.risk.score})`}
                      tone={
                        ev.risk.level === 'HIGH'
                          ? 'error'
                          : ev.risk.level === 'MEDIUM'
                            ? 'warning'
                            : 'success'
                      }
                    />
                    {ev.hasDiff && <StatusPill label="Resubmitted Diff" tone="purple" />}
                  </div>

                  <h2 className="font-title text-title-md text-main-text truncate">{ev.title}</h2>
                  <p className="font-body text-body-md text-muted-text">
                    {ev.organizerName} • {ev.venueName}, {ev.city} • From {formatInr(ev.minPriceInr)}
                  </p>
                  <p className="font-label text-label-sm text-muted-text tabular-nums">
                    Auto-Checklist: {ev.checklistSummary.passedCount}/{ev.checklistSummary.totalCount} passed •
                    Submitted {formatDateTime(ev.submittedAt)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-xs shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectingId(ev._id)}
                  className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md hover:bg-navy-surface"
                >
                  Inspect &amp; Decide
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between pt-sm">
          <span className="font-label text-label-md text-muted-text tabular-nums">
            Page {data.page} of {data.totalPages} ({data.total} total)
          </span>
          <div className="flex gap-xs">
            <button
              type="button"
              disabled={data.page <= 1}
              onClick={() => updateParam({ page: String(data.page - 1) })}
              className="min-h-[40px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={data.page >= data.totalPages}
              onClick={() => updateParam({ page: String(data.page + 1) })}
              className="min-h-[40px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {inspectingId && (
        <EventInspectionDrawer
          eventId={inspectingId}
          canApproveHighRisk={canApproveHighRisk}
          onClose={() => setInspectingId(null)}
          onDecided={() => {
            setInspectingId(null);
            load();
          }}
        />
      )}
    </AdminLayout>
  );
}

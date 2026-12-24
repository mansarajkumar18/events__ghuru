import { useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';
import { formatDateTime, formatInrRaw } from '../../../lib/format';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';
import type { EventDoc } from '../../../types';

interface ChecklistItem {
  key: string;
  label: string;
  passed: boolean;
  severity: 'BLOCKER' | 'WARN';
  evidence: string;
}

interface RiskFactor {
  code: string;
  label: string;
  points: number;
  detail: string;
}

interface InspectionPayload {
  event: EventDoc & {
    refundPolicy?: string;
    termsAndConditions?: string;
    submittedAt?: string;
    publishAt?: string | null;
    internalNotes?: Array<{ authorName: string; note: string; createdAt: string }>;
    requestedChangesChecklist?: Array<{ item: string; note: string }>;
  };
  organizer: {
    kycStatus: string;
    brandName: string;
    gstinPresent: boolean;
    panPresent: boolean;
    pastEventsCount: number;
    liveEventsCount: number;
    avgRating: number | null;
    totalBookings: number;
    refundsCount: number;
    refundRatePct: number;
    openReportsCount: number;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
  };
  checklist: ChecklistItem[];
  risk: {
    score: number;
    level: 'LOW' | 'MEDIUM' | 'HIGH';
    requiresSeniorPermission: boolean;
    factors: RiskFactor[];
  };
  diff: Array<{ field: string; label: string; before: string; after: string }>;
}

const REASON_TEMPLATES = [
  'All checks verified and compliant with Event Ghuru guidelines.',
  'Organizer KYC is pending or rejected — please complete verification first.',
  'Description contains prohibited phone numbers or external payment links.',
  'Venue address or refund/cancellation policy is incomplete.',
  'Potential duplicate event submission detected.',
];

export function EventInspectionDrawer({
  eventId,
  canApproveHighRisk,
  onClose,
  onDecided,
}: {
  eventId: string;
  canApproveHighRisk: boolean;
  onClose: () => void;
  onDecided: () => void;
}) {
  const [data, setData] = useState<InspectionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'preview' | 'checklist' | 'organizer' | 'diff'>('preview');

  const [reason, setReason] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [publishAt, setPublishAt] = useState('');
  const [featured, setFeatured] = useState(false);
  const [changeItems, setChangeItems] = useState<Array<{ item: string; note: string }>>([]);
  const [newChangeItem, setNewChangeItem] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<InspectionPayload>(`/admin/approvals/${eventId}`);
      setData(res);
      setFeatured(Boolean(res.event.featured));
      if (res.diff.length > 0) {
        setTab('diff');
      }
      // Pre-populate change suggestions from failed checklist items
      const failed = res.checklist
        .filter((c) => !c.passed)
        .map((c) => ({ item: c.label, note: c.evidence }));
      setChangeItems(failed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load event inspection');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [eventId]);

  const submitDecision = async (decision: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES') => {
    if (submitting) return;
    setActionError('');
    if ((decision === 'REJECT' || decision === 'REQUEST_CHANGES') && !reason.trim()) {
      setActionError(`Please select or enter a reason before choosing ${decision.replace('_', ' ')}.`);
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch(`/admin/approvals/${eventId}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: reason.trim(),
          internalNote: internalNote.trim() || undefined,
          publishAt: publishAt || undefined,
          featured,
          requestedChangesChecklist: decision === 'REQUEST_CHANGES' ? changeItems : undefined,
        }),
      });
      onDecided();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Decision failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/70 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Event Approval Inspection"
    >
      <div className="bg-card-surface w-full max-w-4xl h-full overflow-y-auto p-md md:p-lg flex flex-col gap-md shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-sm pb-sm border-b border-border-line sticky top-0 bg-card-surface z-10">
          <div>
            <span className="font-label text-label-sm uppercase text-electric-purple">
              Event Inspection &amp; Risk Review
            </span>
            <h2 className="font-headline text-headline-md text-main-text">
              {data?.event.title || 'Loading event...'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspection"
            className="w-10 h-10 rounded-full bg-page-bg border border-border-line inline-flex items-center justify-center shrink-0"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {loading ? (
          <div className="flex flex-col gap-sm">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-lg bg-page-bg animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <ErrorRetry message={error} onRetry={load} />
        ) : (
          data && (
            <>
              {/* Top Summary Pills & Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <div className="flex flex-wrap items-center gap-xs">
                  <StatusPill
                    label={data.event.status.replace(/_/g, ' ')}
                    tone={
                      data.event.status === 'LIVE'
                        ? 'success'
                        : data.event.status === 'REJECTED'
                          ? 'error'
                          : 'warning'
                    }
                  />
                  <StatusPill
                    label={`Risk: ${data.risk.level} (${data.risk.score}/100)`}
                    tone={
                      data.risk.level === 'HIGH'
                        ? 'error'
                        : data.risk.level === 'MEDIUM'
                          ? 'warning'
                          : 'success'
                    }
                  />
                  <StatusPill
                    label={`${data.checklist.filter((c) => c.passed).length}/${data.checklist.length} Checks Passed`}
                    tone="purple"
                  />
                </div>

                <div className="flex flex-wrap gap-micro">
                  {(['preview', 'checklist', 'organizer', 'diff'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTab(t)}
                      className={`min-h-[36px] px-sm rounded-full font-label text-label-sm capitalize ${
                        tab === t
                          ? 'bg-deep-navy text-card-surface'
                          : 'bg-page-bg border border-border-line text-muted-text'
                      }`}
                    >
                      {t === 'diff' ? `Changes Diff (${data.diff.length})` : t}
                    </button>
                  ))}
                </div>
              </div>

              {/* TAB 1: CUSTOMER PREVIEW */}
              {tab === 'preview' && (
                <div className="flex flex-col gap-md">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-md">
                    <img
                      src={data.event.coverImage}
                      alt={data.event.title}
                      className="md:col-span-5 aspect-[16/10] w-full rounded-lg object-cover border border-border-line"
                    />
                    <div className="md:col-span-7 flex flex-col gap-xs">
                      <span className="font-label text-label-sm uppercase text-electric-purple">
                        {data.event.category} • {data.event.city}
                      </span>
                      <p className="font-body text-body-md text-main-text">
                        {data.event.subtitle || 'No subtitle'}
                      </p>
                      <p className="font-label text-label-md text-main-text tabular-nums">
                        Date: {data.event.dateDisplay}
                      </p>
                      <p className="font-body text-body-md text-muted-text">
                        Venue: {data.event.venueName} — {data.event.address || 'No address'}
                      </p>
                      <p className="font-label text-label-sm text-electric-purple tabular-nums">
                        Map Coordinates: {data.event.lat}, {data.event.lng}
                      </p>
                    </div>
                  </div>

                  {data.event.galleryImages && data.event.galleryImages.length > 0 && (
                    <div className="flex gap-xs overflow-x-auto pb-xs">
                      {data.event.galleryImages.map((img, i) => (
                        <img
                          key={i}
                          src={img}
                          alt={`Gallery ${i + 1}`}
                          className="w-28 h-20 rounded-md object-cover border border-border-line shrink-0"
                        />
                      ))}
                    </div>
                  )}

                  <div className="p-md rounded-md bg-page-bg border border-border-line">
                    <h3 className="font-headline text-label-lg text-main-text mb-xs">
                      Event Description (Customer View)
                    </h3>
                    <p className="font-body text-body-md text-main-text whitespace-pre-line">
                      {data.event.description}
                    </p>
                  </div>

                  <div className="p-md rounded-md bg-page-bg border border-border-line overflow-x-auto">
                    <h3 className="font-headline text-label-lg text-main-text mb-xs">
                      Ticket Tiers &amp; Capacity
                    </h3>
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-border-line text-label-sm uppercase text-muted-text font-label">
                          <th className="py-xs pr-sm">Tier</th>
                          <th className="py-xs pr-sm">Price</th>
                          <th className="py-xs pr-sm">Capacity</th>
                          <th className="py-xs">Sold</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.event.ticketTiers.map((t) => (
                          <tr key={t.tierId} className="border-b border-border-line last:border-b-0">
                            <td className="py-xs pr-sm font-label text-label-md">{t.name}</td>
                            <td className="py-xs pr-sm font-price tabular-nums">
                              {formatInrRaw(t.priceInr)}
                            </td>
                            <td className="py-xs pr-sm font-price tabular-nums">{t.capacity}</td>
                            <td className="py-xs font-price tabular-nums">{t.sold}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
                    <div className="p-sm rounded-md bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm uppercase text-muted-text">
                        Refund &amp; Cancellation Policy
                      </span>
                      <p className="font-body text-label-md text-main-text mt-micro">
                        {data.event.refundPolicy || 'Not specified'}
                      </p>
                    </div>
                    <div className="p-sm rounded-md bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm uppercase text-muted-text">
                        Terms &amp; Conditions
                      </span>
                      <p className="font-body text-label-md text-main-text mt-micro">
                        {data.event.termsAndConditions || 'Standard platform terms'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: AUTO CHECKLIST & RISK SCORE */}
              {tab === 'checklist' && (
                <div className="flex flex-col gap-md">
                  <div className="p-md rounded-lg bg-page-bg border border-border-line flex flex-col gap-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="font-headline text-title-md text-main-text">
                        Explainable Risk Score: {data.risk.score}/100 ({data.risk.level})
                      </h3>
                      {data.risk.requiresSeniorPermission && (
                        <StatusPill label="Senior Approval Required" tone="error" />
                      )}
                    </div>
                    {data.risk.factors.length === 0 ? (
                      <p className="font-body text-label-md text-success">
                        Zero risk signals detected.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-xs pt-xs">
                        {data.risk.factors.map((f) => (
                          <div
                            key={f.code}
                            className="p-xs px-sm rounded bg-card-surface border border-border-line flex items-center justify-between gap-sm"
                          >
                            <div>
                              <p className="font-label text-label-md text-main-text">{f.label}</p>
                              <p className="font-body text-label-sm text-muted-text">{f.detail}</p>
                            </div>
                            <span className="font-price text-label-lg text-error tabular-nums shrink-0">
                              +{f.points}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-xs">
                    <h3 className="font-headline text-title-md text-main-text">
                      System-Verified Auto Checklist
                    </h3>
                    {data.checklist.map((item) => (
                      <div
                        key={item.key}
                        className={`p-sm rounded-md border flex items-start justify-between gap-sm ${
                          item.passed
                            ? 'bg-success/5 border-success/25'
                            : item.severity === 'BLOCKER'
                              ? 'bg-error/10 border-error/30'
                              : 'bg-warning/10 border-warning/30'
                        }`}
                      >
                        <div className="flex items-start gap-xs">
                          <span
                            className={`material-symbols-outlined text-[20px] mt-0.5 ${
                              item.passed ? 'text-success' : 'text-error'
                            }`}
                          >
                            {item.passed ? 'check_circle' : 'cancel'}
                          </span>
                          <div>
                            <p className="font-label text-label-md text-main-text">{item.label}</p>
                            <p className="font-body text-label-sm text-muted-text">{item.evidence}</p>
                          </div>
                        </div>
                        <StatusPill
                          label={item.passed ? 'Pass' : item.severity}
                          tone={item.passed ? 'success' : item.severity === 'BLOCKER' ? 'error' : 'warning'}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 3: ORGANIZER HISTORY */}
              {tab === 'organizer' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
                  <div className="p-md rounded-md bg-page-bg border border-border-line">
                    <span className="font-label text-label-sm uppercase text-muted-text">
                      Organizer Entity &amp; KYC
                    </span>
                    <p className="font-title text-title-md text-main-text mt-micro">
                      {data.organizer.brandName}
                    </p>
                    <p className="font-body text-label-md text-muted-text mt-micro">
                      Contact: {data.organizer.contactName} ({data.organizer.contactEmail} •{' '}
                      {data.organizer.contactPhone})
                    </p>
                    <div className="mt-xs flex flex-wrap gap-xs">
                      <StatusPill
                        label={`KYC ${data.organizer.kycStatus}`}
                        tone={data.organizer.kycStatus === 'VERIFIED' ? 'success' : 'warning'}
                      />
                      <StatusPill
                        label={data.organizer.gstinPresent ? 'GSTIN on file' : 'No GSTIN'}
                        tone={data.organizer.gstinPresent ? 'purple' : 'neutral'}
                      />
                      <StatusPill
                        label={data.organizer.panPresent ? 'PAN on file' : 'No PAN'}
                        tone={data.organizer.panPresent ? 'purple' : 'neutral'}
                      />
                    </div>
                  </div>

                  <div className="p-md rounded-md bg-page-bg border border-border-line grid grid-cols-2 gap-sm">
                    <div>
                      <span className="font-label text-label-sm uppercase text-muted-text">
                        Past Events / Live
                      </span>
                      <p className="font-price text-title-md tabular-nums">
                        {data.organizer.pastEventsCount} / {data.organizer.liveEventsCount}
                      </p>
                    </div>
                    <div>
                      <span className="font-label text-label-sm uppercase text-muted-text">
                        Avg Rating
                      </span>
                      <p className="font-price text-title-md tabular-nums">
                        {data.organizer.avgRating !== null ? `${data.organizer.avgRating} ★` : 'N/A'}
                      </p>
                    </div>
                    <div>
                      <span className="font-label text-label-sm uppercase text-muted-text">
                        Bookings / Refunds
                      </span>
                      <p className="font-price text-title-md tabular-nums">
                        {data.organizer.totalBookings} / {data.organizer.refundsCount} (
                        {data.organizer.refundRatePct}%)
                      </p>
                    </div>
                    <div>
                      <span className="font-label text-label-sm uppercase text-muted-text">
                        Open Reports
                      </span>
                      <p className="font-price text-title-md tabular-nums">
                        {data.organizer.openReportsCount}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: CHANGES DIFF */}
              {tab === 'diff' && (
                <div className="flex flex-col gap-sm">
                  {data.diff.length === 0 ? (
                    <p className="font-body text-body-md text-muted-text p-md bg-page-bg rounded-md">
                      No previous snapshot diff — this is an initial submission.
                    </p>
                  ) : (
                    data.diff.map((d) => (
                      <div
                        key={d.field}
                        className="p-sm rounded-md bg-page-bg border border-border-line grid grid-cols-1 md:grid-cols-3 gap-sm"
                      >
                        <span className="font-label text-label-md text-main-text">{d.label}</span>
                        <div className="text-label-md text-error bg-error/10 p-xs rounded break-words">
                          <span className="font-label text-label-sm uppercase block">Before</span>
                          {d.before}
                        </div>
                        <div className="text-label-md text-success bg-success/10 p-xs rounded break-words">
                          <span className="font-label text-label-sm uppercase block">After</span>
                          {d.after}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* DECISION SECTION */}
              <section className="border-t border-border-line pt-md mt-auto flex flex-col gap-sm">
                <h3 className="font-headline text-title-md text-main-text">
                  Moderation Decision
                </h3>

                {actionError && (
                  <p className="p-sm rounded-md bg-error/15 text-error font-label text-label-md">
                    {actionError}
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm uppercase text-muted-text">
                      Reason Template
                    </span>
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) setReason(e.target.value);
                      }}
                      className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-body text-label-md"
                    >
                      <option value="">Insert template reason...</option>
                      {REASON_TEMPLATES.map((tpl) => (
                        <option key={tpl} value={tpl}>
                          {tpl}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm uppercase text-muted-text">
                      Optional Schedule Publish (IST)
                    </span>
                    <input
                      type="datetime-local"
                      value={publishAt}
                      onChange={(e) => setPublishAt(e.target.value)}
                      className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-body text-label-md"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-md text-main-text">
                    Decision Reason (Sent to Organizer; required for Reject / Request Changes)
                  </span>
                  <textarea
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Explain clearly what is approved, or what must be fixed..."
                    className="p-sm rounded-md border border-border-line"
                  />
                </label>

                {/* Request Changes Checklist Items */}
                <div className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                  <span className="font-label text-label-sm uppercase text-muted-text">
                    Request Changes Checklist ({changeItems.length} item(s))
                  </span>
                  <div className="flex gap-xs">
                    <input
                      type="text"
                      value={newChangeItem}
                      onChange={(e) => setNewChangeItem(e.target.value)}
                      placeholder="Add checklist action item for organizer..."
                      className="flex-1 h-[40px] px-sm rounded-md border border-border-line bg-card-surface"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newChangeItem.trim()) return;
                        setChangeItems((prev) => [
                          ...prev,
                          { item: newChangeItem.trim(), note: '' },
                        ]);
                        setNewChangeItem('');
                      }}
                      className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
                    >
                      Add
                    </button>
                  </div>
                  {changeItems.map((ci, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-xs text-label-md">
                      <span>• {ci.item}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setChangeItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-error font-label text-label-sm"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-sm items-center">
                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm uppercase text-muted-text">
                      Internal Admin Note (Hidden from organizer)
                    </span>
                    <input
                      type="text"
                      value={internalNote}
                      onChange={(e) => setInternalNote(e.target.value)}
                      placeholder="Internal compliance or risk note..."
                      className="h-[44px] px-sm rounded-md border border-border-line"
                    />
                  </label>

                  <label className="inline-flex items-center gap-xs font-label text-label-md cursor-pointer pt-md">
                    <input
                      type="checkbox"
                      checked={featured}
                      onChange={(e) => setFeatured(e.target.checked)}
                      className="rounded text-electric-purple"
                    />
                    Feature on Homepage spotlight
                  </label>
                </div>

                {data.event.internalNotes && data.event.internalNotes.length > 0 && (
                  <div className="p-xs px-sm rounded bg-page-bg border border-border-line text-label-sm text-muted-text">
                    Latest internal note: {data.event.internalNotes[data.event.internalNotes.length - 1].note} (
                    {formatDateTime(data.event.internalNotes[data.event.internalNotes.length - 1].createdAt)})
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-xs pt-xs">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitDecision('REJECT')}
                    className="min-h-[44px] px-md rounded-md bg-page-bg border border-error text-error font-label text-label-md disabled:opacity-50"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitDecision('REQUEST_CHANGES')}
                    className="min-h-[44px] px-md rounded-md bg-warning/20 text-main-text font-label text-label-md disabled:opacity-50"
                  >
                    Request Changes
                  </button>
                  <button
                    type="button"
                    disabled={
                      submitting ||
                      data.event.status === 'LIVE' ||
                      (data.risk.requiresSeniorPermission && !canApproveHighRisk)
                    }
                    title={
                      data.risk.requiresSeniorPermission && !canApproveHighRisk
                        ? 'Requires APPROVE_HIGH_RISK_EVENTS permission'
                        : undefined
                    }
                    onClick={() => submitDecision('APPROVE')}
                    className="min-h-[44px] px-lg rounded-md bg-success text-card-surface font-label text-label-md disabled:opacity-50"
                  >
                    {submitting
                      ? 'Saving...'
                      : data.event.status === 'LIVE'
                        ? 'Already Live'
                        : publishAt
                          ? 'Approve & Schedule'
                          : 'Approve & Go Live'}
                  </button>
                </div>
              </section>
            </>
          )
        )}
      </div>
    </div>
  );
}

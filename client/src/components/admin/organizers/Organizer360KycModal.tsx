import { useEffect, useState } from 'react';
import { apiFetch, getApiUrl, getStoredToken } from '../../../lib/api';
import { formatDateTime, formatInrRaw } from '../../../lib/format';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';

interface KycDocumentRow {
  id: string;
  docType: string;
  label: string;
  documentNumber: string | null;
  fileName: string;
  mimeType: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REUPLOAD_REQUIRED';
  rejectionReason: string | null;
  expiresAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  previousVersionJson?: {
    documentNumber?: string | null;
    fileName?: string;
    status?: string;
    rejectionReason?: string | null;
    updatedAt?: string;
  } | null;
  updatedAt: string;
  secureViewToken: string;
}

interface Organizer360Payload {
  profile: {
    id: string;
    userId: string;
    brandName: string;
    legalName: string;
    city: string;
    categoryFocus: string | null;
    businessType: string;
    address: string | null;
    pan: string;
    gstin: string;
    bankName: string | null;
    bankHolderName: string | null;
    bankAccountLast4: string;
    ifsc: string | null;
    bankVerified: boolean;
    pennyDropStatus: string;
    payoutHoldUntil: string | null;
    bankChangeAlert: boolean;
    kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
    kycNotes: string | null;
    kycExpiresAt: string | null;
    status: 'ACTIVE' | 'SUSPENDED';
    suspendedReason: string | null;
    featuredBadge: boolean;
    commissionRate: number;
    submittedAt: string;
    previousKycSnapshot?: Record<string, unknown> | null;
    user: {
      id: string;
      name: string;
      email: string;
      phone: string;
      city: string;
      createdAt: string;
    };
  };
  metrics: {
    totalSalesInr: number;
    totalCommissionInr: number;
    ordersCount: number;
    refundsCount: number;
    refundsInr: number;
    avgRating: number | null;
    openReportCount: number;
  };
  score: {
    score: number;
    grade: 'A' | 'B' | 'C' | 'D';
    factors: Array<{ code: string; label: string; points: number; maxPoints: number; detail: string }>;
  };
  events: Array<{
    _id: string;
    title: string;
    city: string;
    category: string;
    status: string;
    minPriceInr: number;
    dateDisplay: string;
    ratingAvg?: number;
  }>;
  refunds: Array<{
    id: string;
    amountInr: number;
    status: string;
    reason: string;
    requestedAt: string;
    booking: { bookingCode: string; eventTitle: string };
  }>;
  reports: Array<{
    _id: string;
    targetTitle: string;
    reason: string;
    status: string;
    createdAt: string;
  }>;
  payouts: Array<{
    id: string;
    amountInr: number;
    status: string;
    utr: string | null;
    periodLabel: string;
    createdAt: string;
  }>;
  notes: Array<{
    id: string;
    authorName: string;
    note: string;
    createdAt: string;
  }>;
  documents: KycDocumentRow[];
}

interface RevealedPii {
  pan: string | null;
  gstin: string | null;
  bankAccountNumber: string | null;
  ifsc: string | null;
  email: string | null;
  phone: string | null;
}

export function Organizer360KycModal({
  orgId,
  canRevealPii,
  canManageCommission,
  canSuspend,
  onClose,
  onMutated,
}: {
  orgId: string;
  canRevealPii: boolean;
  canManageCommission: boolean;
  canSuspend: boolean;
  onClose: () => void;
  onMutated: () => void;
}) {
  const [data, setData] = useState<Organizer360Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'kyc' | 'overview' | 'financials' | 'controls'>('kyc');

  // KYC document workbench state
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [docPreviewUrl, setDocPreviewUrl] = useState<string>('');
  const [docPreviewMime, setDocPreviewMime] = useState<string>('');
  const [docPreviewLoading, setDocPreviewLoading] = useState(false);
  const [docPreviewError, setDocPreviewError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [docReason, setDocReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState('');

  // Reveal PII state
  const [revealReason, setRevealReason] = useState('');
  const [revealedPii, setRevealedPii] = useState<RevealedPii | null>(null);

  // Controls state
  const [suspendReason, setSuspendReason] = useState('');
  const [commissionInput, setCommissionInput] = useState('');
  const [commissionReason, setCommissionReason] = useState('');
  const [noteInput, setNoteInput] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<Organizer360Payload>(`/admin/organizers/${orgId}`);
      setData(res);
      setCommissionInput(String(res.profile.commissionRate));
      if (res.documents.length > 0 && !selectedDocId) {
        setSelectedDocId(res.documents[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Organizer 360');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [orgId]);

  const activeDoc = data?.documents.find((d) => d.id === selectedDocId) || data?.documents[0] || null;

  useEffect(() => {
    if (!activeDoc || tab !== 'kyc') return;
    let revoked = false;
    let objectUrl = '';

    const loadPreview = async () => {
      setDocPreviewLoading(true);
      setDocPreviewError('');
      try {
        const token = getStoredToken();
        const res = await fetch(
          getApiUrl(
            `/api/admin/organizers/${orgId}/documents/${activeDoc.id}/view?token=${encodeURIComponent(
              activeDoc.secureViewToken
            )}`
          ),
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `Document preview failed (${res.status})`);
        }
        const blob = await res.blob();
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setDocPreviewMime(blob.type || activeDoc.mimeType);
        setDocPreviewUrl(objectUrl);
      } catch (err) {
        if (!revoked) {
          setDocPreviewError(err instanceof Error ? err.message : 'Could not load document preview');
        }
      } finally {
        if (!revoked) setDocPreviewLoading(false);
      }
    };

    loadPreview();
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeDoc?.id, activeDoc?.secureViewToken, tab, orgId]);

  const handleDownloadDoc = async (doc: KycDocumentRow) => {
    setActionFeedback('');
    try {
      const token = getStoredToken();
      const res = await fetch(
        getApiUrl(
          `/api/admin/organizers/${orgId}/documents/${doc.id}/view?token=${encodeURIComponent(
            doc.secureViewToken
          )}&download=true`
        ),
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Download failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName || `${doc.docType}.svg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setActionFeedback('Document downloaded (access audit-logged).');
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Could not download document');
    }
  };

  const handleDocDecision = async (decision: 'APPROVED' | 'REJECTED' | 'REUPLOAD_REQUIRED') => {
    if (!activeDoc) return;
    if ((decision === 'REJECTED' || decision === 'REUPLOAD_REQUIRED') && !docReason.trim()) {
      setActionFeedback('Enter a specific reason before rejecting or requesting re-upload.');
      return;
    }
    setActionBusy(true);
    setActionFeedback('');
    try {
      await apiFetch(`/admin/organizers/${orgId}/documents/${activeDoc.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: docReason.trim() || `${activeDoc.label} approved in KYC workbench`,
        }),
      });
      setDocReason('');
      setActionFeedback(`${activeDoc.label} marked ${decision}.`);
      await load();
      onMutated();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Document decision failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevealPii = async () => {
    if (!revealReason.trim()) {
      setActionFeedback('Provide an audit reason to reveal organizer PII & bank details.');
      return;
    }
    setActionBusy(true);
    setActionFeedback('');
    try {
      const res = await apiFetch<RevealedPii>(`/admin/organizers/${orgId}/reveal-pii`, {
        method: 'POST',
        body: JSON.stringify({ reason: revealReason.trim() }),
      });
      setRevealedPii(res);
      setRevealReason('');
      setActionFeedback('PII revealed and logged to Admin Audit Trail.');
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Reveal PII failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSuspendToggle = async () => {
    if (!data) return;
    const nextStatus = data.profile.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    if (!suspendReason.trim()) {
      setActionFeedback('Enter a reason before changing organizer account status.');
      return;
    }
    setActionBusy(true);
    setActionFeedback('');
    try {
      await apiFetch(`/admin/organizers/${orgId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, reason: suspendReason.trim() }),
      });
      setSuspendReason('');
      setActionFeedback(`Organizer status updated to ${nextStatus}.`);
      await load();
      onMutated();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCommissionUpdate = async () => {
    const rate = Number(commissionInput);
    if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
      setActionFeedback('Commission rate must be between 0% and 50%.');
      return;
    }
    if (!commissionReason.trim()) {
      setActionFeedback('Provide an approval reason to update commission rate.');
      return;
    }
    setActionBusy(true);
    setActionFeedback('');
    try {
      await apiFetch(`/admin/organizers/${orgId}/commission`, {
        method: 'PATCH',
        body: JSON.stringify({ commissionRate: rate, reason: commissionReason.trim() }),
      });
      setCommissionReason('');
      setActionFeedback(`Custom commission updated to ${rate}%.`);
      await load();
      onMutated();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Commission update failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleBadgeToggle = async () => {
    if (!data) return;
    setActionBusy(true);
    setActionFeedback('');
    try {
      await apiFetch(`/admin/organizers/${orgId}/badge`, {
        method: 'PATCH',
        body: JSON.stringify({
          featuredBadge: !data.profile.featuredBadge,
          reason: `Toggled verified/featured badge from Organizer 360`,
        }),
      });
      setActionFeedback(
        !data.profile.featuredBadge ? 'Featured/Verified badge enabled.' : 'Featured/Verified badge removed.'
      );
      await load();
      onMutated();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Badge update failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddNote = async () => {
    if (!noteInput.trim()) return;
    setActionBusy(true);
    try {
      await apiFetch(`/admin/organizers/${orgId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ note: noteInput.trim() }),
      });
      setNoteInput('');
      await load();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Failed to save note');
    } finally {
      setActionBusy(false);
    }
  };

  const docTone = (status: string) =>
    status === 'APPROVED' ? 'success' : status === 'PENDING' ? 'warning' : 'error';

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/60 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Organizer 360 and KYC Workbench"
    >
      <div className="w-full max-w-5xl bg-card-bg h-full overflow-y-auto shadow-2xl border-l border-border-line flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-deep-navy text-white px-m py-s flex items-center justify-between gap-s">
          <div className="min-w-0">
            <div className="flex items-center gap-xs flex-wrap">
              <h2 className="font-heading text-lg truncate">
                {data?.profile.brandName || 'Organizer 360 & KYC Workbench'}
              </h2>
              {data && (
                <>
                  <StatusPill
                    label={`KYC: ${data.profile.kycStatus}`}
                    tone={docTone(data.profile.kycStatus)}
                  />
                  <StatusPill
                    label={data.profile.status}
                    tone={data.profile.status === 'ACTIVE' ? 'success' : 'error'}
                  />
                  {data.profile.featuredBadge && <StatusPill label="Verified Partner" tone="purple" />}
                </>
              )}
            </div>
            {data && (
              <p className="text-xs text-white/75 mt-micro truncate">
                {data.profile.legalName} • {data.profile.city} • Score {data.score.score}/100 (Grade{' '}
                {data.score.grade})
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

        {/* Sub-nav */}
        <div className="px-m py-xs bg-page-bg border-b border-border-line flex gap-xs overflow-x-auto">
          {(
            [
              ['kyc', 'KYC Workbench'],
              ['overview', 'Organizer 360 & Score'],
              ['financials', 'Events, Payouts & Reports'],
              ['controls', 'Controls & Notes'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-s py-micro rounded-pill font-label text-label-sm whitespace-nowrap ${
                tab === key
                  ? 'bg-electric-purple text-white'
                  : 'bg-card-bg border border-border-line text-muted-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-m space-y-m flex-1">
          {loading ? (
            <div className="space-y-s animate-pulse">
              <div className="h-20 bg-page-bg rounded-card" />
              <div className="h-64 bg-page-bg rounded-card" />
            </div>
          ) : error ? (
            <ErrorRetry message={error} onRetry={load} />
          ) : data ? (
            <>
              {actionFeedback && (
                <div className="p-s rounded-card bg-purple-light text-electric-purple text-xs font-medium">
                  {actionFeedback}
                </div>
              )}

              {(data.profile.bankChangeAlert ||
                (data.profile.payoutHoldUntil &&
                  new Date(data.profile.payoutHoldUntil).getTime() > Date.now())) && (
                <div className="p-s rounded-card bg-error/10 border border-error/30 text-xs text-main-text">
                  <strong>Fraud / Bank Change Hold:</strong> Payouts are held until{' '}
                  {data.profile.payoutHoldUntil
                    ? formatDateTime(data.profile.payoutHoldUntil)
                    : 'KYC re-verification completes'}{' '}
                  because payout bank details were changed.
                </div>
              )}

              {tab === 'kyc' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-m">
                  {/* Left Document Checklist */}
                  <div className="lg:col-span-5 space-y-xs">
                    <div className="p-s rounded-card border border-border-line bg-page-bg">
                      <p className="font-label text-label-sm uppercase text-muted-text">
                        Bank Penny-Drop & Verification
                      </p>
                      <p className="text-xs text-main-text mt-micro">{data.profile.pennyDropStatus}</p>
                      <p className="text-xs text-muted-text mt-micro">
                        Bank: {data.profile.bankName || '—'} • Holder:{' '}
                        {data.profile.bankHolderName || data.profile.legalName} • Acct{' '}
                        {data.profile.bankAccountLast4} • IFSC {data.profile.ifsc || '—'}
                      </p>
                    </div>

                    <div className="space-y-xs">
                      {data.documents.length === 0 ? (
                        <div className="p-s rounded-card border border-border-line text-xs text-muted-text">
                          No KYC documents uploaded yet.
                        </div>
                      ) : (
                        data.documents.map((doc) => {
                          const expiringSoon =
                            doc.expiresAt &&
                            new Date(doc.expiresAt).getTime() - Date.now() < 30 * 86400000;
                          return (
                            <button
                              key={doc.id}
                              type="button"
                              onClick={() => {
                                setSelectedDocId(doc.id);
                                setZoom(1);
                                setRotation(0);
                              }}
                              className={`w-full text-left p-s rounded-card border transition ${
                                activeDoc?.id === doc.id
                                  ? 'border-electric-purple bg-purple-light/40'
                                  : 'border-border-line bg-card-bg hover:bg-page-bg'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-xs">
                                <span className="font-semibold text-sm text-main-text">{doc.label}</span>
                                <StatusPill label={doc.status} tone={docTone(doc.status)} />
                              </div>
                              <p className="text-xs text-muted-text mt-micro">
                                {doc.fileName} {doc.documentNumber ? `• ${doc.documentNumber}` : ''}
                              </p>
                              {expiringSoon && (
                                <p className="text-xs text-error mt-micro font-medium">
                                  Expiring soon: {formatDateTime(doc.expiresAt!)}
                                </p>
                              )}
                              {doc.rejectionReason && (
                                <p className="text-xs text-error mt-micro">Reason: {doc.rejectionReason}</p>
                              )}
                              {doc.previousVersionJson && (
                                <p className="text-xs text-electric-purple mt-micro">
                                  Resubmitted (prev: {doc.previousVersionJson.fileName || 'prior upload'} —{' '}
                                  {doc.previousVersionJson.status || 'UPDATED'})
                                </p>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Right Side-by-Side Document Viewer + Per-Document Decision */}
                  <div className="lg:col-span-7 space-y-s">
                    {activeDoc ? (
                      <div className="border border-border-line rounded-card bg-card-bg p-s space-y-s">
                        <div className="flex flex-wrap items-center justify-between gap-xs">
                          <div>
                            <h3 className="font-heading text-base text-main-text">{activeDoc.label}</h3>
                            <p className="text-xs text-muted-text">
                              Type: {activeDoc.docType} • Token-restricted private view
                            </p>
                          </div>
                          <div className="flex items-center gap-micro flex-wrap">
                            <button
                              type="button"
                              onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                              className="px-xs py-micro rounded border border-border-line text-xs"
                            >
                              - Zoom
                            </button>
                            <span className="text-xs text-muted-text px-micro">{Math.round(zoom * 100)}%</span>
                            <button
                              type="button"
                              onClick={() => setZoom((z) => Math.min(2.25, +(z + 0.25).toFixed(2)))}
                              className="px-xs py-micro rounded border border-border-line text-xs"
                            >
                              + Zoom
                            </button>
                            <button
                              type="button"
                              onClick={() => setRotation((r) => (r + 90) % 360)}
                              className="px-xs py-micro rounded border border-border-line text-xs"
                            >
                              Rotate 90°
                            </button>
                            {canRevealPii && (
                              <button
                                type="button"
                                onClick={() => handleDownloadDoc(activeDoc)}
                                className="px-xs py-micro rounded bg-deep-navy text-white text-xs"
                              >
                                Download (Audited)
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Side-by-side entered metadata */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs p-xs rounded bg-page-bg text-xs">
                          <div>
                            <span className="text-muted-text">Entered Entity:</span>{' '}
                            <strong className="text-main-text">{data.profile.legalName}</strong>
                          </div>
                          <div>
                            <span className="text-muted-text">PAN / GSTIN:</span>{' '}
                            <strong className="text-main-text">
                              {revealedPii?.pan || data.profile.pan} /{' '}
                              {revealedPii?.gstin || data.profile.gstin}
                            </strong>
                          </div>
                          <div>
                            <span className="text-muted-text">Bank Account / IFSC:</span>{' '}
                            <strong className="text-main-text">
                              {revealedPii?.bankAccountNumber || data.profile.bankAccountLast4} •{' '}
                              {data.profile.ifsc || '—'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-muted-text">Account Holder:</span>{' '}
                            <strong className="text-main-text">
                              {data.profile.bankHolderName || data.profile.legalName}
                            </strong>
                          </div>
                        </div>

                        {/* Secure Preview Canvas */}
                        <div className="border border-border-line rounded bg-page-bg h-72 overflow-auto flex items-center justify-center p-s">
                          {docPreviewLoading ? (
                            <p className="text-xs text-muted-text">Loading secure document...</p>
                          ) : docPreviewError ? (
                            <p className="text-xs text-error">{docPreviewError}</p>
                          ) : docPreviewUrl ? (
                            docPreviewMime === 'application/pdf' ? (
                              <iframe
                                src={docPreviewUrl}
                                title={activeDoc.label}
                                className="w-full h-full border-0"
                              />
                            ) : (
                              <img
                                src={docPreviewUrl}
                                alt={activeDoc.label}
                                style={{
                                  transform: `scale(${zoom}) rotate(${rotation}deg)`,
                                  transition: 'transform 150ms ease',
                                }}
                                className="max-h-64 object-contain"
                              />
                            )
                          ) : null}
                        </div>

                        {/* Resubmission comparison if present */}
                        {activeDoc.previousVersionJson && (
                          <div className="p-xs rounded bg-purple-light/40 border border-electric-purple/20 text-xs">
                            <strong>Resubmission Diff:</strong> Prior file{' '}
                            <code>{activeDoc.previousVersionJson.fileName || '—'}</code> (status{' '}
                            {activeDoc.previousVersionJson.status || '—'}, reason:{' '}
                            {activeDoc.previousVersionJson.rejectionReason || 'none'}) → Current{' '}
                            <code>{activeDoc.fileName}</code>
                          </div>
                        )}

                        {/* Per-Document Decision Controls */}
                        <div className="space-y-xs pt-xs border-t border-border-line">
                          <label className="block text-xs font-medium text-main-text">
                            Verification Note / Rejection Reason (sent to organizer if rejected/re-upload)
                            <input
                              value={docReason}
                              onChange={(e) => setDocReason(e.target.value)}
                              placeholder="e.g. Name on cheque does not match legal entity"
                              className="mt-micro w-full h-9 px-xs rounded border border-border-line bg-white text-xs"
                            />
                          </label>
                          <div className="flex flex-wrap gap-xs">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleDocDecision('APPROVED')}
                              className="px-s py-micro rounded-pill bg-success text-white font-label text-label-sm disabled:opacity-50"
                            >
                              Approve Document
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleDocDecision('REUPLOAD_REQUIRED')}
                              className="px-s py-micro rounded-pill bg-vibrant-orange text-white font-label text-label-sm disabled:opacity-50"
                            >
                              Request Re-upload
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleDocDecision('REJECTED')}
                              className="px-s py-micro rounded-pill border border-error text-error font-label text-label-sm disabled:opacity-50"
                            >
                              Reject Document
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-m border border-border-line rounded-card text-sm text-muted-text">
                        Select a KYC document on the left to inspect and verify it.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'overview' && (
                <div className="space-y-m">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-s">
                    <div className="p-s rounded-card border border-border-line bg-page-bg">
                      <p className="text-xs text-muted-text">Gross Sales</p>
                      <p className="font-heading text-lg text-main-text">
                        {formatInrRaw(data.metrics.totalSalesInr)}
                      </p>
                    </div>
                    <div className="p-s rounded-card border border-border-line bg-page-bg">
                      <p className="text-xs text-muted-text">Platform Commission</p>
                      <p className="font-heading text-lg text-main-text">
                        {formatInrRaw(data.metrics.totalCommissionInr)} ({data.profile.commissionRate}%)
                      </p>
                    </div>
                    <div className="p-s rounded-card border border-border-line bg-page-bg">
                      <p className="text-xs text-muted-text">Orders / Refunds</p>
                      <p className="font-heading text-lg text-main-text">
                        {data.metrics.ordersCount} / {data.metrics.refundsCount}
                      </p>
                    </div>
                    <div className="p-s rounded-card border border-border-line bg-page-bg">
                      <p className="text-xs text-muted-text">Avg Rating / Reports</p>
                      <p className="font-heading text-lg text-main-text">
                        {data.metrics.avgRating ?? '—'} ★ / {data.metrics.openReportCount}
                      </p>
                    </div>
                  </div>

                  {/* Explainable Organizer Score */}
                  <div className="p-s rounded-card border border-border-line">
                    <div className="flex items-center justify-between mb-s">
                      <h3 className="font-heading text-base text-main-text">
                        Explainable Organizer Trust Score
                      </h3>
                      <StatusPill
                        label={`${data.score.score}/100 • Grade ${data.score.grade}`}
                        tone={data.score.score >= 70 ? 'success' : 'warning'}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs">
                      {data.score.factors.map((f) => (
                        <div key={f.code} className="p-xs rounded bg-page-bg text-xs">
                          <div className="flex justify-between font-medium text-main-text">
                            <span>{f.label}</span>
                            <span>
                              {f.points}/{f.maxPoints}
                            </span>
                          </div>
                          <p className="text-muted-text mt-micro">{f.detail}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Business & Masked PII */}
                  <div className="p-s rounded-card border border-border-line space-y-xs text-xs">
                    <h3 className="font-heading text-base text-main-text">Business & Contact Profile</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs">
                      <div>Contact Owner: {data.profile.user.name}</div>
                      <div>Email: {revealedPii?.email || data.profile.user.email}</div>
                      <div>Phone: {revealedPii?.phone || data.profile.user.phone}</div>
                      <div>Address: {data.profile.address || data.profile.city}</div>
                      <div>PAN: {revealedPii?.pan || data.profile.pan}</div>
                      <div>GSTIN: {revealedPii?.gstin || data.profile.gstin}</div>
                      <div>
                        Bank: {data.profile.bankName || '—'} ({revealedPii?.bankAccountNumber || data.profile.bankAccountLast4})
                      </div>
                      <div>IFSC: {revealedPii?.ifsc || data.profile.ifsc || '—'}</div>
                    </div>

                    {canRevealPii && !revealedPii && (
                      <div className="flex flex-wrap gap-xs pt-xs border-t border-border-line">
                        <input
                          value={revealReason}
                          onChange={(e) => setRevealReason(e.target.value)}
                          placeholder="Audit reason to reveal unmasked PAN/GSTIN/Bank/Contact..."
                          className="flex-1 min-w-[220px] h-9 px-xs rounded border border-border-line text-xs"
                        />
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleRevealPii}
                          className="px-s py-micro rounded-pill bg-deep-navy text-white font-label text-label-sm"
                        >
                          Reveal Unmasked PII
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'financials' && (
                <div className="space-y-m text-xs">
                  <div>
                    <h3 className="font-heading text-base text-main-text mb-xs">
                      Events ({data.events.length})
                    </h3>
                    <div className="border border-border-line rounded-card overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="bg-page-bg text-muted-text uppercase font-label">
                          <tr>
                            <th className="p-xs">Title</th>
                            <th className="p-xs">City</th>
                            <th className="p-xs">Status</th>
                            <th className="p-xs">Min Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-line">
                          {data.events.map((ev) => (
                            <tr key={ev._id}>
                              <td className="p-xs font-medium text-main-text">{ev.title}</td>
                              <td className="p-xs">{ev.city}</td>
                              <td className="p-xs">{ev.status}</td>
                              <td className="p-xs">{formatInrRaw(ev.minPriceInr)}</td>
                            </tr>
                          ))}
                          {data.events.length === 0 && (
                            <tr>
                              <td colSpan={4} className="p-s text-muted-text">
                                No events created yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-heading text-base text-main-text mb-xs">
                      Payout History ({data.payouts.length})
                    </h3>
                    <div className="border border-border-line rounded-card overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="bg-page-bg text-muted-text uppercase font-label">
                          <tr>
                            <th className="p-xs">Period</th>
                            <th className="p-xs">Amount</th>
                            <th className="p-xs">Status</th>
                            <th className="p-xs">UTR</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-line">
                          {data.payouts.map((p) => (
                            <tr key={p.id}>
                              <td className="p-xs">{p.periodLabel}</td>
                              <td className="p-xs font-medium">{formatInrRaw(p.amountInr)}</td>
                              <td className="p-xs">{p.status}</td>
                              <td className="p-xs">{p.utr || 'Pending'}</td>
                            </tr>
                          ))}
                          {data.payouts.length === 0 && (
                            <tr>
                              <td colSpan={4} className="p-s text-muted-text">
                                No payout batches yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-s">
                    <div className="p-s rounded-card border border-border-line">
                      <h4 className="font-heading text-sm mb-xs">Recent Refunds ({data.refunds.length})</h4>
                      {data.refunds.slice(0, 5).map((r) => (
                        <div key={r.id} className="py-micro border-b border-border-line last:border-0">
                          {r.booking.bookingCode} • {formatInrRaw(r.amountInr)} • {r.status}
                        </div>
                      ))}
                      {data.refunds.length === 0 && <p className="text-muted-text">No refunds.</p>}
                    </div>
                    <div className="p-s rounded-card border border-border-line">
                      <h4 className="font-heading text-sm mb-xs">Moderation Reports ({data.reports.length})</h4>
                      {data.reports.slice(0, 5).map((rep) => (
                        <div key={rep._id} className="py-micro border-b border-border-line last:border-0">
                          {rep.targetTitle} • {rep.status} — {rep.reason}
                        </div>
                      ))}
                      {data.reports.length === 0 && <p className="text-muted-text">No moderation reports.</p>}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'controls' && (
                <div className="space-y-m text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-s">
                    {/* Featured Badge */}
                    <div className="p-s rounded-card border border-border-line space-y-xs">
                      <h3 className="font-heading text-sm text-main-text">Featured / Verified Partner Badge</h3>
                      <p className="text-muted-text">
                        Current: {data.profile.featuredBadge ? 'Enabled' : 'Not featured'}
                      </p>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleBadgeToggle}
                        className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                      >
                        {data.profile.featuredBadge ? 'Remove Featured Badge' : 'Grant Featured Badge'}
                      </button>
                    </div>

                    {/* Custom Commission */}
                    {canManageCommission && (
                      <div className="p-s rounded-card border border-border-line space-y-xs">
                        <h3 className="font-heading text-sm text-main-text">Custom Platform Commission (%)</h3>
                        <div className="flex gap-xs">
                          <input
                            type="number"
                            min={0}
                            max={50}
                            step={0.5}
                            value={commissionInput}
                            onChange={(e) => setCommissionInput(e.target.value)}
                            className="w-24 h-8 px-xs rounded border border-border-line"
                          />
                          <input
                            value={commissionReason}
                            onChange={(e) => setCommissionReason(e.target.value)}
                            placeholder="Approval reason (required)"
                            className="flex-1 h-8 px-xs rounded border border-border-line"
                          />
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleCommissionUpdate}
                            className="px-s py-micro rounded-pill bg-deep-navy text-white font-label text-label-sm"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Suspend / Reactivate */}
                  {canSuspend && (
                    <div className="p-s rounded-card border border-error/30 bg-error/5 space-y-xs">
                      <h3 className="font-heading text-sm text-main-text">
                        {data.profile.status === 'SUSPENDED'
                          ? 'Reactivate Organizer Account'
                          : 'Suspend Organizer Account'}
                      </h3>
                      <p className="text-muted-text">
                        Suspending pauses new ticket sales, event approvals, and payouts while keeping already-paid attendee tickets valid.
                      </p>
                      <div className="flex flex-wrap gap-xs">
                        <input
                          value={suspendReason}
                          onChange={(e) => setSuspendReason(e.target.value)}
                          placeholder="Mandatory reason..."
                          className="flex-1 min-w-[220px] h-9 px-xs rounded border border-border-line bg-white"
                        />
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleSuspendToggle}
                          className="px-s py-micro rounded-pill bg-error text-white font-label text-label-sm"
                        >
                          {data.profile.status === 'SUSPENDED' ? 'Reactivate Organizer' : 'Suspend Organizer'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Internal Notes */}
                  <div className="p-s rounded-card border border-border-line space-y-xs">
                    <h3 className="font-heading text-sm text-main-text">Internal Compliance Notes</h3>
                    <div className="flex gap-xs">
                      <input
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder="Add internal review note (hidden from organizer)..."
                        className="flex-1 h-9 px-xs rounded border border-border-line"
                      />
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleAddNote}
                        className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                      >
                        Add Note
                      </button>
                    </div>
                    <div className="space-y-xs pt-xs">
                      {data.notes.map((n) => (
                        <div key={n.id} className="p-xs rounded bg-page-bg">
                          <div className="flex justify-between text-muted-text">
                            <strong>{n.authorName}</strong>
                            <span>{formatDateTime(n.createdAt)}</span>
                          </div>
                          <p className="text-main-text mt-micro">{n.note}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

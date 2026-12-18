import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { formatInrRaw } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { Organizer360KycModal } from '../../components/admin/organizers/Organizer360KycModal';

interface OrganizerRow {
  id: string;
  userId: string;
  brandName: string;
  legalName: string;
  city: string;
  categoryFocus: string | null;
  kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  kycNotes: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  featuredBadge: boolean;
  commissionRate: number;
  bankName: string | null;
  bankAccountLast4: string;
  bankVerified: boolean;
  bankChangeAlert: boolean;
  payoutHoldUntil: string | null;
  pan: string;
  gstin: string;
  submittedAt: string;
  ageHours: number;
  slaSeverity: 'NORMAL' | 'AGEING' | 'CRITICAL';
  eventsCount: number;
  liveEventsCount: number;
  revenueInr: number;
  avgRating: number | null;
  latestPayoutStatus: string;
  docsSummary: { approved: number; total: number; expiring: number };
  user: {
    id: string;
    name: string;
    email: string;
    phone: string;
    city: string;
  };
}

interface OrganizersResponse {
  organizers: OrganizerRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function OrganizerManagementPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [organizers, setOrganizers] = useState<OrganizerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [rejectReasonPrompt, setRejectReasonPrompt] = useState<{ id: string; brandName: string } | null>(
    null
  );
  const [rejectNote, setRejectNote] = useState('');

  const q = searchParams.get('q') || '';
  const kycStatus = searchParams.get('kycStatus') || 'ALL';
  const status = searchParams.get('status') || 'ALL';
  const city = searchParams.get('city') || 'All';
  const category = searchParams.get('category') || 'All';
  const payoutStatus = searchParams.get('payoutStatus') || 'All';
  const sort = searchParams.get('sort') || 'oldest';
  const page = Number(searchParams.get('page') || '1') || 1;

  const perms = user?.permissions || [];
  const hasPerm = (p: string) => perms.includes('*') || perms.includes(p);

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
      if (kycStatus !== 'ALL') qs.set('kycStatus', kycStatus);
      if (status !== 'ALL') qs.set('status', status);
      if (city !== 'All') qs.set('city', city);
      if (category !== 'All') qs.set('category', category);
      if (payoutStatus !== 'All') qs.set('payoutStatus', payoutStatus);
      if (sort) qs.set('sort', sort);
      qs.set('page', String(page));
      qs.set('limit', '15');

      const data = await apiFetch<OrganizersResponse>(`/admin/organizers?${qs.toString()}`);
      setOrganizers(data.organizers);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load organizers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [q, kycStatus, status, city, category, payoutStatus, sort, page]);

  const updateKyc = async (id: string, nextKycStatus: 'VERIFIED' | 'REJECTED', kycNotes?: string) => {
    try {
      await apiFetch(`/admin/organizers/${id}/kyc`, {
        method: 'PATCH',
        body: JSON.stringify({ kycStatus: nextKycStatus, kycNotes }),
      });
      setRejectReasonPrompt(null);
      setRejectNote('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KYC update failed');
    }
  };

  return (
    <AdminLayout>
      <div className="mb-m">
        <h1 className="font-heading text-2xl text-main-text">Organizer Management & KYC</h1>
        <p className="text-sm text-muted-text mt-micro">
          Verify business KYC documents, inspect bank changes & payouts, and manage organizer standing
        </p>
      </div>
      {/* Filters Toolbar */}
      <div className="bg-card-bg border border-border-line rounded-card p-m mb-m space-y-s">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-s">
          <input
            value={q}
            onChange={(e) => setFilter('q', e.target.value)}
            placeholder="Search brand, legal name, city, ID..."
            aria-label="Search organizers"
            className="lg:col-span-2 h-10 px-s rounded border border-border-line bg-page-bg text-sm text-main-text"
          />
          <select
            value={kycStatus}
            onChange={(e) => setFilter('kycStatus', e.target.value)}
            aria-label="Filter by KYC status"
            className="h-10 px-s rounded border border-border-line bg-page-bg text-sm text-main-text"
          >
            <option value="ALL">All KYC Statuses</option>
            <option value="PENDING">Pending KYC</option>
            <option value="VERIFIED">Verified</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <select
            value={status}
            onChange={(e) => setFilter('status', e.target.value)}
            aria-label="Filter by organizer account status"
            className="h-10 px-s rounded border border-border-line bg-page-bg text-sm text-main-text"
          >
            <option value="ALL">All Account Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
          <select
            value={city}
            onChange={(e) => setFilter('city', e.target.value)}
            aria-label="Filter by city"
            className="h-10 px-s rounded border border-border-line bg-page-bg text-sm text-main-text"
          >
            {['All', 'Chennai', 'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'Pune'].map((c) => (
              <option key={c} value={c}>
                City: {c}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setFilter('sort', e.target.value)}
            aria-label="Sort organizers"
            className="h-10 px-s rounded border border-border-line bg-page-bg text-sm text-main-text"
          >
            <option value="oldest">Oldest KYC First (SLA)</option>
            <option value="newest">Newest Signups</option>
            <option value="revenue_desc">Highest Revenue</option>
            <option value="events_desc">Most Events</option>
            <option value="rating_desc">Highest Rating</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-xs text-xs text-muted-text">
          <div className="flex flex-wrap gap-xs items-center">
            <span>Payout Status:</span>
            {['All', 'PAID', 'PROCESSING', 'HOLD', 'FAILED', 'NONE'].map((ps) => (
              <button
                key={ps}
                type="button"
                onClick={() => setFilter('payoutStatus', ps)}
                className={`px-xs py-micro rounded-pill font-label ${
                  payoutStatus === ps
                    ? 'bg-electric-purple text-white'
                    : 'bg-page-bg border border-border-line text-muted-text'
                }`}
              >
                {ps}
              </button>
            ))}
          </div>
          <span>{total} organizer(s) matched</span>
        </div>
      </div>

      {/* Reject Reason Quick Modal */}
      {rejectReasonPrompt && (
        <div className="bg-card-bg border border-error/40 rounded-card p-m mb-m space-y-xs">
          <p className="text-sm font-semibold text-main-text">
            Reject KYC for {rejectReasonPrompt.brandName}
          </p>
          <div className="flex flex-wrap gap-xs">
            <input
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="Enter mandatory KYC rejection reason..."
              className="flex-1 min-w-[240px] h-9 px-s rounded border border-border-line text-sm"
            />
            <button
              type="button"
              onClick={() => {
                if (!rejectNote.trim()) return;
                updateKyc(rejectReasonPrompt.id, 'REJECTED', rejectNote.trim());
              }}
              className="px-m py-micro rounded-pill bg-error text-white font-label text-label-sm"
            >
              Confirm Reject
            </button>
            <button
              type="button"
              onClick={() => {
                setRejectReasonPrompt(null);
                setRejectNote('');
              }}
              className="px-s py-micro rounded-pill border border-border-line text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-s animate-pulse">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-24 bg-card-bg border border-border-line rounded-card" />
          ))}
        </div>
      ) : error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : organizers.length === 0 ? (
        <EmptyState
          title="No organizers match filters"
          message="Try clearing search or changing KYC/city filters."
        />
      ) : (
        <div className="space-y-s">
          <div className="bg-card-bg border border-border-line rounded-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-page-bg border-b border-border-line font-label text-label-sm uppercase text-muted-text">
                <tr>
                  <th className="p-s">Organizer & SLA</th>
                  <th className="p-s">KYC & Docs</th>
                  <th className="p-s">Bank & Payout</th>
                  <th className="p-s">Events & Revenue</th>
                  <th className="p-s text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-line text-sm">
                {organizers.map((org) => (
                  <tr key={org.id} className="hover:bg-page-bg/60 align-top">
                    <td className="p-s">
                      <div className="flex items-center gap-xs flex-wrap">
                        <span className="font-semibold text-main-text">{org.brandName}</span>
                        {org.featuredBadge && <StatusPill label="Verified Partner" tone="purple" />}
                        {org.status === 'SUSPENDED' && <StatusPill label="SUSPENDED" tone="error" />}
                      </div>
                      <p className="text-xs text-muted-text">
                        {org.legalName} • {org.city}
                      </p>
                      <p className="text-xs text-muted-text">
                        {org.user.name} • {org.user.email}
                      </p>
                      {org.kycStatus === 'PENDING' && (
                        <div className="mt-micro">
                          <StatusPill
                            label={`Pending ${org.ageHours}h`}
                            tone={
                              org.slaSeverity === 'CRITICAL'
                                ? 'error'
                                : org.slaSeverity === 'AGEING'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          />
                        </div>
                      )}
                    </td>

                    <td className="p-s space-y-micro">
                      <StatusPill
                        label={org.kycStatus}
                        tone={
                          org.kycStatus === 'VERIFIED'
                            ? 'success'
                            : org.kycStatus === 'PENDING'
                              ? 'warning'
                              : 'error'
                        }
                      />
                      <p className="text-xs text-muted-text">
                        Docs: {org.docsSummary.approved}/{org.docsSummary.total} approved
                        {org.docsSummary.expiring > 0 && (
                          <span className="text-error font-medium">
                            {' '}
                            • {org.docsSummary.expiring} expiring
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-text">
                        PAN: {org.pan} • GST: {org.gstin}
                      </p>
                    </td>

                    <td className="p-s text-xs space-y-micro">
                      <p className="font-medium text-main-text">
                        {org.bankName || '—'} ({org.bankAccountLast4})
                      </p>
                      <p className="text-muted-text">
                        Payout: {org.latestPayoutStatus} • Comm: {org.commissionRate}%
                      </p>
                      {org.bankChangeAlert && (
                        <StatusPill label="Bank Changed / Hold" tone="error" />
                      )}
                    </td>

                    <td className="p-s text-xs space-y-micro">
                      <p className="font-medium text-main-text">
                        {org.eventsCount} events ({org.liveEventsCount} live)
                      </p>
                      <p className="text-muted-text">Sales: {formatInrRaw(org.revenueInr)}</p>
                      <p className="text-muted-text">
                        Rating: {org.avgRating !== null ? `${org.avgRating} ★` : 'No ratings'}
                      </p>
                    </td>

                    <td className="p-s text-right">
                      <div className="flex flex-wrap justify-end gap-xs">
                        <button
                          type="button"
                          onClick={() => setSelectedOrgId(org.id)}
                          className="px-s py-micro rounded-pill bg-electric-purple text-white font-label text-label-sm"
                        >
                          Open 360 & KYC
                        </button>
                        {org.kycStatus !== 'VERIFIED' && (
                          <button
                            type="button"
                            onClick={() => updateKyc(org.id, 'VERIFIED', 'Verified via quick action')}
                            className="px-s py-micro rounded-pill bg-success text-white font-label text-label-sm"
                          >
                            Verify KYC
                          </button>
                        )}
                        {org.kycStatus !== 'REJECTED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setRejectReasonPrompt({ id: org.id, brandName: org.brandName });
                              setRejectNote('');
                            }}
                            className="px-s py-micro rounded-pill border border-error text-error font-label text-label-sm"
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted-text">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-xs">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setFilter('page', String(page - 1))}
                  className="px-s py-micro rounded border border-border-line bg-card-bg disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setFilter('page', String(page + 1))}
                  className="px-s py-micro rounded border border-border-line bg-card-bg disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedOrgId && (
        <Organizer360KycModal
          orgId={selectedOrgId}
          canRevealPii={hasPerm('REVEAL_PII')}
          canManageCommission={hasPerm('MANAGE_COMMISSION')}
          canSuspend={hasPerm('SUSPEND_ORGANIZER')}
          onClose={() => setSelectedOrgId(null)}
          onMutated={load}
        />
      )}
    </AdminLayout>
  );
}

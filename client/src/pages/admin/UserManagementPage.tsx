import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { formatInrRaw } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { User360Drawer } from '../../components/admin/users/User360Drawer';

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  status: 'ACTIVE' | 'SUSPENDED';
  city: string;
  ghuruCoins: number;
  totalSpendInr: number;
  successfulOrders: number;
  repeatBuyer: boolean;
  flaggedForReview: boolean;
  _count: { bookings: number };
}

interface UsersResponse {
  users: AdminUserRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

interface SavedView {
  id: string;
  name: string;
  queryJson: Record<string, string>;
}

const COMM_TEMPLATES = [
  {
    key: 'EVENT_UPDATE',
    label: 'Important Service Update',
    subject: 'Event Ghuru Service & Ticket Advisory',
    body: 'Check your upcoming bookings in My Bookings for instant QR passes and gate timings.',
  },
  {
    key: 'COINS_REMINDER',
    label: 'Ghuru Coins Reminder',
    subject: 'Use your Ghuru Coins on upcoming events',
    body: 'You have Ghuru Coins waiting in your profile — explore live events in your city!',
  },
];

export function UserManagementPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get('q') || '';
  const city = searchParams.get('city') || 'All';
  const status = searchParams.get('status') || 'All';
  const role = searchParams.get('role') || 'All';
  const hasBookings = searchParams.get('hasBookings') || '';
  const repeatBuyer = searchParams.get('repeatBuyer') || '';
  const flagged = searchParams.get('flagged') || '';
  const minSpend = searchParams.get('minSpend') || '';
  const maxSpend = searchParams.get('maxSpend') || '';
  const sort = searchParams.get('sort') || 'newest';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  const [data, setData] = useState<UsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [newViewName, setNewViewName] = useState('');
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Consented Segment Communication modal
  const [commOpen, setCommOpen] = useState(false);
  const [commTemplate, setCommTemplate] = useState('EVENT_UPDATE');
  const [commSubject, setCommSubject] = useState(COMM_TEMPLATES[0].subject);
  const [commBody, setCommBody] = useState(COMM_TEMPLATES[0].body);
  const [commPreview, setCommPreview] = useState<{
    totalMatched: number;
    eligibleCount: number;
    skippedOptOutCount: number;
  } | null>(null);
  const [commMsg, setCommMsg] = useState('');

  const canExport =
    user?.adminSubRole === 'SUPER_ADMIN' ||
    Boolean(user?.permissions?.includes('*')) ||
    Boolean(user?.permissions?.includes('EXPORT_REPORTS'));
  const canRevealPii =
    user?.adminSubRole === 'SUPER_ADMIN' ||
    Boolean(user?.permissions?.includes('*')) ||
    Boolean(user?.permissions?.includes('REVEAL_PII'));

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
      const qs = new URLSearchParams({ sort, page: String(page), limit: '15' });
      if (q) qs.set('q', q);
      if (city !== 'All') qs.set('city', city);
      if (status !== 'All') qs.set('status', status);
      if (role !== 'All') qs.set('role', role);
      if (hasBookings) qs.set('hasBookings', hasBookings);
      if (repeatBuyer) qs.set('repeatBuyer', repeatBuyer);
      if (flagged) qs.set('flagged', flagged);
      if (minSpend) qs.set('minSpend', minSpend);
      if (maxSpend) qs.set('maxSpend', maxSpend);

      const res = await apiFetch<UsersResponse>(`/admin/users?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  const loadSavedViews = () => {
    apiFetch<{ views: SavedView[] }>('/admin/users/saved-views')
      .then((res) => setSavedViews(res.views))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [searchParams.toString()]);

  useEffect(() => {
    loadSavedViews();
  }, []);

  const toggleStatus = async (u: AdminUserRow) => {
    const nextStatus = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const reason =
      nextStatus === 'SUSPENDED'
        ? window.prompt(`Enter mandatory suspension reason for ${u.name}:`)
        : 'Reactivated by Admin';
    if (nextStatus === 'SUSPENDED' && (!reason || !reason.trim())) return;

    await apiFetch(`/admin/users/${u.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus, reason }),
    });
    load();
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const token = getStoredToken();
      const res = await fetch(getApiUrl(`/api/admin/users/export?${searchParams.toString()}`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'event-ghuru-users-masked.csv';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const saveCurrentView = async () => {
    if (!newViewName.trim()) return;
    const queryJson: Record<string, string> = {};
    searchParams.forEach((v, k) => {
      queryJson[k] = v;
    });
    await apiFetch('/admin/users/saved-views', {
      method: 'POST',
      body: JSON.stringify({ name: newViewName.trim(), queryJson }),
    });
    setNewViewName('');
    loadSavedViews();
  };

  const previewSegmentComm = async () => {
    const res = await apiFetch<{
      totalMatched: number;
      eligibleCount: number;
      skippedOptOutCount: number;
    }>('/admin/users/communicate', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'SEGMENT',
        filter: { q, city, status, role },
        templateKey: commTemplate,
        subject: commSubject,
        body: commBody,
        previewOnly: true,
      }),
    });
    setCommPreview(res);
  };

  const sendSegmentComm = async () => {
    const res = await apiFetch<{ eligibleCount: number; skippedOptOutCount: number }>(
      '/admin/users/communicate',
      {
        method: 'POST',
        body: JSON.stringify({
          mode: 'SEGMENT',
          filter: { q, city, status, role },
          templateKey: commTemplate,
          subject: commSubject,
          body: commBody,
          previewOnly: false,
        }),
      }
    );
    setCommMsg(
      `Sent to ${res.eligibleCount} consented active user(s) (${res.skippedOptOutCount} opted-out/suspended skipped).`
    );
  };

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">User Management</h1>
          <p className="font-body text-body-md text-muted-text">
            Masked PII directory, User 360 inspection, risk signals &amp; consented messaging.
          </p>
        </div>

        <div className="flex flex-wrap gap-xs">
          <button
            type="button"
            onClick={() => {
              setCommOpen(true);
              setCommPreview(null);
              setCommMsg('');
            }}
            className="min-h-[44px] px-md rounded-md bg-purple-light text-electric-purple font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">campaign</span>
            Message Consented Segment
          </button>
          {canExport && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              {exporting ? 'Exporting...' : 'Export Masked CSV'}
            </button>
          )}
        </div>
      </div>

      {/* Filters & Saved Views */}
      <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-xs">
          <input
            type="search"
            value={q}
            onChange={(e) => updateParam({ q: e.target.value })}
            placeholder="Search name, email, phone, user ID..."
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
            value={status}
            onChange={(e) => updateParam({ status: e.target.value })}
            className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
          >
            <option value="All">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
          <select
            value={role}
            onChange={(e) => updateParam({ role: e.target.value })}
            className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
          >
            <option value="All">All Roles</option>
            <option value="USER">Customer (USER)</option>
            <option value="ORGANIZER">Organizer</option>
            <option value="ADMIN">Admin</option>
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-xs">
          <select
            value={hasBookings}
            onChange={(e) => updateParam({ hasBookings: e.target.value })}
            className="h-[40px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-sm"
          >
            <option value="">Any Bookings</option>
            <option value="yes">Has Bookings</option>
            <option value="no">No Bookings</option>
          </select>
          <select
            value={repeatBuyer}
            onChange={(e) => updateParam({ repeatBuyer: e.target.value })}
            className="h-[40px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-sm"
          >
            <option value="">All Buyers</option>
            <option value="true">Repeat Buyers (2+)</option>
          </select>
          <select
            value={flagged}
            onChange={(e) => updateParam({ flagged: e.target.value })}
            className="h-[40px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-sm"
          >
            <option value="">Flagged &amp; Normal</option>
            <option value="true">Flagged Only</option>
          </select>
          <input
            type="number"
            value={minSpend}
            onChange={(e) => updateParam({ minSpend: e.target.value })}
            placeholder="Min ₹ spend"
            className="h-[40px] px-sm rounded-md border border-border-line bg-page-bg text-label-sm tabular-nums"
          />
          <input
            type="number"
            value={maxSpend}
            onChange={(e) => updateParam({ maxSpend: e.target.value })}
            placeholder="Max ₹ spend"
            className="h-[40px] px-sm rounded-md border border-border-line bg-page-bg text-label-sm tabular-nums"
          />
          <select
            value={sort}
            onChange={(e) => updateParam({ sort: e.target.value })}
            className="h-[40px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-sm"
          >
            <option value="newest">Newest Signups</option>
            <option value="spend_desc">Highest Spend</option>
            <option value="orders_desc">Most Orders</option>
            <option value="oldest">Oldest Signups</option>
          </select>
        </div>

        {/* Saved Filter Views */}
        <div className="flex flex-wrap items-center justify-between gap-xs pt-xs border-t border-border-line">
          <div className="flex flex-wrap items-center gap-xs">
            <span className="font-label text-label-sm uppercase text-muted-text">Saved Views:</span>
            {savedViews.map((sv) => (
              <span key={sv.id} className="inline-flex items-center gap-micro bg-purple-light/60 rounded-full px-sm py-micro">
                <button
                  type="button"
                  onClick={() => setSearchParams(sv.queryJson)}
                  className="font-label text-label-sm text-electric-purple"
                >
                  {sv.name}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${sv.name}`}
                  onClick={async () => {
                    await apiFetch(`/admin/users/saved-views/${sv.id}`, { method: 'DELETE' });
                    loadSavedViews();
                  }}
                  className="text-muted-text hover:text-error text-label-sm"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-xs">
            <input
              type="text"
              value={newViewName}
              onChange={(e) => setNewViewName(e.target.value)}
              placeholder="Save current filter name..."
              className="h-[36px] px-sm rounded-md border border-border-line text-label-sm"
            />
            <button
              type="button"
              onClick={saveCurrentView}
              className="min-h-[36px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
            >
              Save View
            </button>
          </div>
        </div>
      </section>

      {error && <ErrorRetry message={error} onRetry={load} />}

      {loading ? (
        <div className="h-64 bg-card-surface border border-border-line rounded-lg animate-pulse" />
      ) : !data?.users?.length ? (
        <EmptyState
          icon="group"
          title="No users match these filters"
          message="Try clearing your search or spend filter."
          ctaLabel="Reset Filters"
          onAction={() => setSearchParams({})}
        />
      ) : (
        <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-line bg-page-bg font-label text-label-sm uppercase text-muted-text">
                <th className="p-md">User (Masked PII)</th>
                <th className="p-md">Role</th>
                <th className="p-md">City</th>
                <th className="p-md">Orders</th>
                <th className="p-md">Spend</th>
                <th className="p-md">Status</th>
                <th className="p-md">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className="border-b border-border-line last:border-b-0">
                  <td className="p-md">
                    <div className="flex items-center gap-xs">
                      <p className="font-label text-label-lg text-main-text">{u.name}</p>
                      {u.repeatBuyer && <StatusPill label="Repeat" tone="purple" />}
                      {u.flaggedForReview && <StatusPill label="Flagged" tone="warning" />}
                    </div>
                    <p className="font-body text-label-sm text-muted-text">
                      {u.email} • {u.phone}
                    </p>
                  </td>
                  <td className="p-md">
                    <StatusPill label={u.role} tone="purple" />
                  </td>
                  <td className="p-md font-body text-body-md">{u.city}</td>
                  <td className="p-md font-price tabular-nums">{u.successfulOrders}</td>
                  <td className="p-md font-price tabular-nums">{formatInrRaw(u.totalSpendInr)}</td>
                  <td className="p-md">
                    <StatusPill
                      label={u.status}
                      tone={u.status === 'ACTIVE' ? 'success' : 'error'}
                    />
                  </td>
                  <td className="p-md">
                    <div className="flex flex-wrap gap-xs">
                      <button
                        type="button"
                        onClick={() => setInspectUserId(u.id)}
                        className="min-h-[36px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
                      >
                        View 360
                      </button>
                      {u.role !== 'ADMIN' && (
                        <button
                          type="button"
                          onClick={() => toggleStatus(u)}
                          className="min-h-[36px] px-sm rounded-md border border-border-line font-label text-label-sm hover:border-electric-purple"
                        >
                          {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="font-label text-label-md text-muted-text tabular-nums">
            Page {data.page} of {data.totalPages} ({data.total} users)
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

      {/* Consented Segment Communication Modal */}
      {commOpen && (
        <div className="fixed inset-0 z-50 bg-deep-navy/70 flex items-center justify-center p-md">
          <div className="bg-card-surface w-full max-w-lg rounded-lg p-lg flex flex-col gap-md shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-md text-main-text">
                Message Consented Users (Filtered Segment)
              </h2>
              <button type="button" onClick={() => setCommOpen(false)}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <p className="font-body text-label-md text-muted-text">
              Strictly honours user opt-out preferences (`marketingOptIn`) and excludes suspended accounts.
            </p>
            <select
              value={commTemplate}
              onChange={(e) => {
                const tpl = COMM_TEMPLATES.find((t) => t.key === e.target.value);
                setCommTemplate(e.target.value);
                if (tpl) {
                  setCommSubject(tpl.subject);
                  setCommBody(tpl.body);
                }
              }}
              className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
            >
              {COMM_TEMPLATES.map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
            <input
              type="text"
              value={commSubject}
              onChange={(e) => setCommSubject(e.target.value)}
              placeholder="Subject..."
              className="h-[44px] px-sm rounded-md border border-border-line"
            />
            <textarea
              rows={3}
              value={commBody}
              onChange={(e) => setCommBody(e.target.value)}
              className="p-sm rounded-md border border-border-line"
            />
            {commPreview && (
              <div className="p-sm rounded bg-purple-light/50 text-label-md">
                Matched: {commPreview.totalMatched} • Consented Eligible:{' '}
                <strong>{commPreview.eligibleCount}</strong> • Opted-out/Suspended Skipped:{' '}
                {commPreview.skippedOptOutCount}
              </div>
            )}
            {commMsg && <p className="font-label text-label-md text-success">{commMsg}</p>}
            <div className="flex justify-end gap-xs">
              <button
                type="button"
                onClick={previewSegmentComm}
                className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line font-label text-label-md"
              >
                Preview Reach
              </button>
              <button
                type="button"
                onClick={sendSegmentComm}
                className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-md"
              >
                Send to Consented Users
              </button>
            </div>
          </div>
        </div>
      )}

      {inspectUserId && (
        <User360Drawer
          userId={inspectUserId}
          canRevealPii={canRevealPii}
          onClose={() => setInspectUserId(null)}
          onMutated={load}
        />
      )}
    </AdminLayout>
  );
}

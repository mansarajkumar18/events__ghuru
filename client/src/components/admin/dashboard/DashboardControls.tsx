import { Link } from 'react-router-dom';
import { formatTimeIst } from '../../../lib/format';

export type RangePreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | 'custom';

export interface DashboardFilterState {
  range: RangePreset;
  from: string;
  to: string;
  compare: boolean;
  city: string;
  category: string;
  organizerId: string;
}

export interface FilterOptions {
  cities: string[];
  categories: string[];
  organizers: Array<{ id: string; userId: string; brandName: string; kycStatus: string }>;
}

const PRESETS: Array<{ id: RangePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7d' },
  { id: '30d', label: 'Last 30d' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' },
];

export function DashboardControls({
  filters,
  options,
  orgSearch,
  onOrgSearchChange,
  onChange,
  onRefresh,
  onExportCsv,
  exporting,
  lastUpdatedAt,
  permissions,
  isSuperAdmin,
}: {
  filters: DashboardFilterState;
  options: FilterOptions;
  orgSearch: string;
  onOrgSearchChange: (val: string) => void;
  onChange: (patch: Partial<DashboardFilterState>) => void;
  onRefresh: () => void;
  onExportCsv: () => void;
  exporting: boolean;
  lastUpdatedAt?: string | null;
  permissions: string[];
  isSuperAdmin: boolean;
}) {
  const can = (perm: string) =>
    isSuperAdmin || permissions.includes('*') || permissions.includes(perm);

  const filteredOrganizers = options.organizers.filter((o) =>
    o.brandName.toLowerCase().includes(orgSearch.trim().toLowerCase())
  );

  return (
    <section className="flex flex-col gap-md">
      {/* Title + Timestamp + Refresh + Quick Actions */}
      <div className="flex flex-wrap items-start justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Platform Control Center
          </h1>
          <p className="font-body text-body-md text-muted-text tabular-nums">
            Last updated {formatTimeIst(lastUpdatedAt)} • Currency INR • Asia/Kolkata
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-xs">
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[44px] px-sm rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-md inline-flex items-center gap-micro hover:border-electric-purple"
          >
            <span className="material-symbols-outlined text-[18px]">refresh</span>
            Refresh
          </button>

          {can('EXPORT_REPORTS') && (
            <button
              type="button"
              disabled={exporting}
              onClick={onExportCsv}
              className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              {exporting ? 'Exporting...' : 'Export CSV'}
            </button>
          )}
        </div>
      </div>

      {/* Global Filter Bar (Persisted in URL) */}
      <div className="bg-card-surface border border-border-line rounded-lg p-sm md:p-md flex flex-col gap-sm shadow-[0_8px_30px_rgba(11,16,38,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-xs">
          <div className="flex flex-wrap gap-micro">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onChange({ range: p.id })}
                className={`min-h-[36px] px-sm rounded-full font-label text-label-sm transition ${
                  filters.range === p.id
                    ? 'bg-deep-navy text-card-surface'
                    : 'bg-page-bg text-main-text border border-border-line hover:border-electric-purple'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-xs font-label text-label-md text-main-text cursor-pointer select-none">
            <input
              type="checkbox"
              checked={filters.compare}
              onChange={(e) => onChange({ compare: e.target.checked })}
              className="rounded text-electric-purple"
            />
            Compare vs previous period
          </label>
        </div>

        {filters.range === 'custom' && (
          <div className="flex flex-wrap items-center gap-xs pt-micro">
            <label className="flex items-center gap-xs font-label text-label-sm text-muted-text">
              From
              <input
                type="date"
                value={filters.from}
                onChange={(e) => onChange({ from: e.target.value })}
                className="h-[40px] px-sm rounded-md border border-border-line text-body-md text-main-text"
              />
            </label>
            <label className="flex items-center gap-xs font-label text-label-sm text-muted-text">
              To
              <input
                type="date"
                value={filters.to}
                onChange={(e) => onChange({ to: e.target.value })}
                className="h-[40px] px-sm rounded-md border border-border-line text-body-md text-main-text"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-xs pt-micro">
          <select
            aria-label="Filter by city"
            value={filters.city}
            onChange={(e) => onChange({ city: e.target.value })}
            className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md text-main-text"
          >
            <option value="All">All Cities</option>
            {options.cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={filters.category}
            onChange={(e) => onChange({ category: e.target.value })}
            className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md text-main-text"
          >
            <option value="All">All Categories</option>
            {options.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <input
            type="search"
            aria-label="Search organizer"
            value={orgSearch}
            onChange={(e) => onOrgSearchChange(e.target.value)}
            placeholder="Search organizer..."
            className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-body text-body-md text-main-text"
          />

          <select
            aria-label="Filter by organizer"
            value={filters.organizerId}
            onChange={(e) => onChange({ organizerId: e.target.value })}
            className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md text-main-text"
          >
            <option value="All">All Organizers</option>
            {filteredOrganizers.map((org) => (
              <option key={org.id} value={org.userId}>
                {org.brandName} ({org.kycStatus})
              </option>
            ))}
          </select>
        </div>

        {/* Permission-Aware Quick Actions */}
        <div className="flex flex-wrap items-center gap-xs pt-xs border-t border-border-line">
          <span className="font-label text-label-sm uppercase text-muted-text mr-xs">
            Quick Actions:
          </span>
          {can('APPROVE_EVENTS') && (
            <Link
              to="/admin/approvals?status=PENDING_APPROVAL"
              className="min-h-[36px] px-sm rounded-md bg-vibrant-orange text-deep-navy font-label text-label-sm inline-flex items-center gap-micro"
            >
              <span className="material-symbols-outlined text-[16px]">fact_check</span>
              Approve Events
            </Link>
          )}
          {can('REVIEW_KYC') && (
            <Link
              to="/admin/organizers?kycStatus=PENDING"
              className="min-h-[36px] px-sm rounded-md bg-purple-light text-electric-purple font-label text-label-sm inline-flex items-center gap-micro"
            >
              <span className="material-symbols-outlined text-[16px]">verified_user</span>
              Review KYC
            </Link>
          )}
          {can('PROCESS_REFUNDS') && (
            <Link
              to="/admin/refunds?status=PENDING"
              className="min-h-[36px] px-sm rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-sm inline-flex items-center gap-micro hover:border-electric-purple"
            >
              <span className="material-symbols-outlined text-[16px]">currency_rupee</span>
              Process Refunds
            </Link>
          )}
          {can('VIEW_PAYMENTS') && (
            <Link
              to="/admin/payments?status=FAILED"
              className="min-h-[36px] px-sm rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-sm inline-flex items-center gap-micro hover:border-electric-purple"
            >
              <span className="material-symbols-outlined text-[16px]">payments</span>
              Failed Payments
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

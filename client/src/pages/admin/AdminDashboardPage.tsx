import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { KpiCard } from '../../components/ui/KpiCard';
import { ErrorRetry } from '../../components/ui/StateViews';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import {
  DashboardControls,
  type DashboardFilterState,
  type FilterOptions,
  type RangePreset,
} from '../../components/admin/dashboard/DashboardControls';
import {
  ActionRequiredQueue,
  type ActionQueueItem,
} from '../../components/admin/dashboard/ActionRequiredQueue';
import {
  LivePulseWidget,
  type LivePulseData,
} from '../../components/admin/dashboard/LivePulseWidget';
import {
  PerformanceCharts,
  type PerformanceData,
} from '../../components/admin/dashboard/PerformanceCharts';
import {
  SystemHealthSection,
  type HealthReport,
} from '../../components/admin/dashboard/SystemHealthSection';
import {
  MarketplaceRadarCard,
  type MarketplaceRadarData,
} from '../../components/admin/dashboard/MarketplaceRadarCard';

interface KpiDelta {
  abs: number;
  pct: number | null;
}

interface DashboardKpiResponse {
  window: { preset: RangePreset; start: string; end: string; granularity: string };
  timezone: string;
  lastUpdatedAt: string;
  commissionPercent: number;
  kpis: {
    grossGmvInr: number;
    refundsInr: number;
    refundsCount: number;
    refundRatePct: number;
    netGmvInr: number;
    grossCommissionInr: number;
    grossConvenienceFeeInr: number;
    netPlatformRevenueInr: number;
    gstCollectedInr: number;
    gstPayableInr: number;
    successfulOrders: number;
    ticketsSold: number;
    aovInr: number;
    attemptedPayments: number;
    succeededPayments: number;
    paymentSuccessRatePct: number | null;
    liveEventsCount: number;
    startingTodayCount: number;
    next7DaysCount: number;
    newUsersCount: number;
    newOrganizersCount: number;
    repeatBuyerPct: number;
    pendingApprovals: number;
    pendingKyc: number;
    pendingRefundsCount: number;
    pendingRefundsInr: number;
    openReports: number;
    payoutsDueInr: number;
  };
  deltas: Record<string, KpiDelta> | null;
}

function formatChange(
  delta: KpiDelta | undefined,
  isCurrency = false
): { text: string; tone: 'success' | 'error' | 'neutral' } {
  if (!delta) return { text: 'Compare disabled', tone: 'neutral' };
  if (delta.pct === null) return { text: 'No previous data', tone: 'neutral' };
  const sign = delta.abs > 0 ? '+' : delta.abs < 0 ? '-' : '';
  const absStr = isCurrency
    ? formatInrRaw(Math.abs(delta.abs))
    : Math.abs(delta.abs).toLocaleString('en-IN');
  return {
    text: `${sign}${absStr} (${delta.pct > 0 ? '+' : ''}${delta.pct}%)`,
    tone: delta.abs < 0 ? 'error' : 'success',
  };
}

export function AdminDashboardPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [orgSearch, setOrgSearch] = useState('');

  const filters: DashboardFilterState = useMemo(() => {
    const r = (searchParams.get('range') || '30d') as RangePreset;
    return {
      range: r,
      from: searchParams.get('from') || '',
      to: searchParams.get('to') || '',
      compare: searchParams.get('compare') !== 'false',
      city: searchParams.get('city') || 'All',
      category: searchParams.get('category') || 'All',
      organizerId: searchParams.get('organizerId') || 'All',
    };
  }, [searchParams]);

  const updateFilters = (patch: Partial<DashboardFilterState>) => {
    const next = { ...filters, ...patch };
    const sp = new URLSearchParams();
    sp.set('range', next.range);
    if (next.range === 'custom' && next.from) sp.set('from', next.from);
    if (next.range === 'custom' && next.to) sp.set('to', next.to);
    sp.set('compare', String(next.compare));
    if (next.city && next.city !== 'All') sp.set('city', next.city);
    if (next.category && next.category !== 'All') sp.set('category', next.category);
    if (next.organizerId && next.organizerId !== 'All') sp.set('organizerId', next.organizerId);
    setSearchParams(sp);
  };

  const queryString = useMemo(() => {
    const sp = new URLSearchParams();
    sp.set('range', filters.range);
    if (filters.range === 'custom' && filters.from) sp.set('from', filters.from);
    if (filters.range === 'custom' && filters.to) sp.set('to', filters.to);
    sp.set('compare', String(filters.compare));
    if (filters.city !== 'All') sp.set('city', filters.city);
    if (filters.category !== 'All') sp.set('category', filters.category);
    if (filters.organizerId !== 'All') sp.set('organizerId', filters.organizerId);
    return sp.toString();
  }, [filters]);

  const [options, setOptions] = useState<FilterOptions>({
    cities: [],
    categories: [],
    organizers: [],
  });

  // Independent widget states
  const [kpiData, setKpiData] = useState<DashboardKpiResponse | null>(null);
  const [kpiLoading, setKpiLoading] = useState(true);
  const [kpiError, setKpiError] = useState('');

  const [queueItems, setQueueItems] = useState<ActionQueueItem[]>([]);
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueError, setQueueError] = useState('');

  const [pulseData, setPulseData] = useState<LivePulseData | null>(null);
  const [pulseLoading, setPulseLoading] = useState(true);
  const [pulseError, setPulseError] = useState('');
  const [pulsePaused, setPulsePaused] = useState(false);

  const [perfData, setPerfData] = useState<PerformanceData | null>(null);
  const [perfLoading, setPerfLoading] = useState(true);
  const [perfError, setPerfError] = useState('');

  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState('');

  const [radar, setRadar] = useState<MarketplaceRadarData | null>(null);
  const [radarLoading, setRadarLoading] = useState(true);
  const [radarError, setRadarError] = useState('');

  const [exporting, setExporting] = useState(false);
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => {
    try {
      return localStorage.getItem('eg_admin_density_v1') === 'compact' ? 'compact' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });

  const toggleDensity = () => {
    setDensity((prev) => {
      const next = prev === 'comfortable' ? 'compact' : 'comfortable';
      try {
        localStorage.setItem('eg_admin_density_v1', next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    apiFetch<FilterOptions>('/admin/dashboard/filters')
      .then(setOptions)
      .catch(() => {});
  }, []);

  const fetchKpis = useCallback(async () => {
    setKpiLoading(true);
    setKpiError('');
    try {
      setKpiData(await apiFetch<DashboardKpiResponse>(`/admin/dashboard?${queryString}`));
    } catch (err) {
      setKpiError(err instanceof Error ? err.message : 'Failed to load KPIs');
    } finally {
      setKpiLoading(false);
    }
  }, [queryString]);

  const fetchQueue = useCallback(async () => {
    setQueueLoading(true);
    setQueueError('');
    try {
      const res = await apiFetch<{ items: ActionQueueItem[] }>(
        `/admin/dashboard/action-queue?${queryString}`
      );
      setQueueItems(res.items);
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Failed to load action queue');
    } finally {
      setQueueLoading(false);
    }
  }, [queryString]);

  const fetchPulse = useCallback(async () => {
    setPulseError('');
    try {
      setPulseData(await apiFetch<LivePulseData>(`/admin/dashboard/live-pulse?${queryString}`));
    } catch (err) {
      setPulseError(err instanceof Error ? err.message : 'Live pulse refresh failed');
    } finally {
      setPulseLoading(false);
    }
  }, [queryString]);

  const fetchPerf = useCallback(async () => {
    setPerfLoading(true);
    setPerfError('');
    try {
      setPerfData(await apiFetch<PerformanceData>(`/admin/dashboard/performance?${queryString}`));
    } catch (err) {
      setPerfError(err instanceof Error ? err.message : 'Failed to load performance charts');
    } finally {
      setPerfLoading(false);
    }
  }, [queryString]);

  const fetchHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError('');
    try {
      setHealth(await apiFetch<HealthReport>('/admin/health'));
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Health probe failed');
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const fetchRadar = useCallback(async () => {
    setRadarLoading(true);
    setRadarError('');
    try {
      setRadar(await apiFetch<MarketplaceRadarData>('/admin/dashboard/radar'));
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'Marketplace Radar load failed');
    } finally {
      setRadarLoading(false);
    }
  }, []);

  const refreshAll = useCallback(() => {
    fetchKpis();
    fetchQueue();
    fetchPulse();
    fetchPerf();
    fetchHealth();
    fetchRadar();
  }, [fetchKpis, fetchQueue, fetchPulse, fetchPerf, fetchHealth, fetchRadar]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // 30s auto-refresh for Live Pulse
  useEffect(() => {
    if (pulsePaused) return;
    const id = setInterval(() => {
      fetchPulse();
    }, 30000);
    return () => clearInterval(id);
  }, [pulsePaused, fetchPulse]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const token = getStoredToken();
      const res = await fetch(getApiUrl(`/api/admin/dashboard/export?${queryString}`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `event-ghuru-dashboard-${filters.range}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const pulseStale = pulseData?.lastUpdatedAt
    ? Date.now() - new Date(pulseData.lastUpdatedAt).getTime() > 90000
    : false;

  const k = kpiData?.kpis;
  const gmvChg = formatChange(kpiData?.deltas?.grossGmvInr, true);
  const netRevChg = formatChange(kpiData?.deltas?.netPlatformRevenueInr, true);
  const ticketChg = formatChange(kpiData?.deltas?.ticketsSold, false);
  const orderChg = formatChange(kpiData?.deltas?.successfulOrders, false);
  const aovChg = formatChange(kpiData?.deltas?.aovInr, true);
  const userChg = formatChange(kpiData?.deltas?.newUsers, false);
  const refundChg = formatChange(kpiData?.deltas?.refundsInr, true);

  const filterLinkSuffix = `${filters.city !== 'All' ? `&city=${encodeURIComponent(filters.city)}` : ''}`;
  const totalQueueCount = queueItems.reduce((sum, item) => sum + (item.count || 0), 0);
  const gridGapClass = density === 'compact' ? 'gap-sm' : 'gap-md';

  return (
    <AdminLayout>
      <div className={density === 'compact' ? 'flex flex-col gap-sm' : 'flex flex-col gap-md'}>
        <DashboardControls
          filters={filters}
          options={options}
          orgSearch={orgSearch}
          onOrgSearchChange={setOrgSearch}
          onChange={updateFilters}
          onRefresh={refreshAll}
          onExportCsv={handleExportCsv}
          exporting={exporting}
          lastUpdatedAt={kpiData?.lastUpdatedAt}
          permissions={user?.permissions || []}
          isSuperAdmin={user?.adminSubRole === 'SUPER_ADMIN'}
        />

        {/* 10-Second Cockpit Status & Density Bar */}
        <div className="bg-card-surface border border-border-line rounded-lg px-md py-sm flex flex-wrap items-center justify-between gap-sm">
          <div className="flex flex-wrap items-center gap-sm">
            <span
              className={`px-sm py-micro rounded-full font-label text-label-sm ${
                totalQueueCount > 0
                  ? 'bg-warning/15 text-main-text border border-warning/40'
                  : 'bg-success/15 text-success border border-success/30'
              }`}
            >
              {totalQueueCount > 0
                ? `${totalQueueCount} action item${totalQueueCount === 1 ? '' : 's'} need attention`
                : 'All queues clear'}
            </span>
            <span className="font-body text-body-sm text-muted-text">
              Press <kbd className="px-xs py-micro rounded border border-border-line bg-page-bg font-label text-label-sm">Ctrl+K</kbd> for quick jump
            </span>
          </div>
          <div className="flex items-center gap-xs">
            <button
              type="button"
              onClick={toggleDensity}
              className="min-h-[40px] px-sm rounded-md border border-border-line bg-page-bg text-main-text font-label text-label-sm inline-flex items-center gap-xs hover:border-electric-purple"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {density === 'compact' ? 'view_agenda' : 'view_headline'}
              </span>
              {density === 'compact' ? 'Compact View' : 'Comfortable View'}
            </button>
            <Link
              to="/admin/analytics"
              className="min-h-[40px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm inline-flex items-center gap-xs"
            >
              Analytics Radar
            </Link>
          </div>
        </div>

        {/* 1. Exception-First: Action Required Queue */}
        <ActionRequiredQueue
          items={queueItems}
          loading={queueLoading}
          error={queueError}
          onRetry={fetchQueue}
        />

        {/* 2. Money Today / Selected Range */}
        {kpiError ? (
          <div className="flex flex-col gap-sm">
            <ErrorRetry message={kpiError} onRetry={fetchKpis} />
            {kpiError.toLowerCase().includes('auth') && (
              <Link
                to="/admin/login"
                className="w-fit min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center"
              >
                Go to Admin 2FA Login
              </Link>
            )}
          </div>
        ) : kpiLoading && !k ? (
          <section className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 ${gridGapClass}`}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-32 bg-card-surface border border-border-line rounded-lg animate-pulse" />
            ))}
          </section>
        ) : (
          k && (
            <section className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 ${gridGapClass}`}>
              <KpiCard
                label="Gross GMV (Incl. Fees & GST)"
                value={formatInrRaw(k.grossGmvInr)}
                subtitle={`Net GMV: ${formatInrRaw(k.netGmvInr)}`}
                delta={gmvChg.text}
                deltaTone={gmvChg.tone}
                series={(perfData?.revenueTrend || []).map((r) => r.gmvInr)}
                to={`/admin/payments?range=${filters.range}${filterLinkSuffix}`}
              />
              <KpiCard
                label="Net Platform Revenue"
                value={formatInrRaw(k.netPlatformRevenueInr)}
                subtitle={`GST Collected ${formatInrRaw(k.gstCollectedInr)} • Payable ${formatInrRaw(k.gstPayableInr)}`}
                delta={netRevChg.text}
                deltaTone={netRevChg.tone}
                stroke="#7C3AED"
                series={(perfData?.revenueTrend || []).map((r) => r.netRevenueInr)}
                to={`/admin/analytics?range=${filters.range}${filterLinkSuffix}`}
              />
              <KpiCard
                label="Tickets Sold & Orders"
                value={`${k.ticketsSold.toLocaleString('en-IN')} / ${k.successfulOrders.toLocaleString('en-IN')}`}
                subtitle={`AOV ${formatInrRaw(k.aovInr)} (${aovChg.text})`}
                delta={`Tickets: ${ticketChg.text}`}
                deltaTone={ticketChg.tone}
                stroke="#FF6B1A"
                series={(perfData?.revenueTrend || []).map((r) => r.orders)}
                to={`/admin/payments?status=CAPTURED&range=${filters.range}${filterLinkSuffix}`}
              />
              <KpiCard
                label="Payment Success Rate"
                value={k.paymentSuccessRatePct !== null ? `${k.paymentSuccessRatePct}%` : 'No attempts'}
                subtitle={`${k.succeededPayments}/${k.attemptedPayments} attempts captured`}
                delta={`Orders: ${orderChg.text}`}
                deltaTone={orderChg.tone}
                to={`/admin/payments?range=${filters.range}${filterLinkSuffix}`}
              />
              <KpiCard
                label="Active / Live Events"
                value={k.liveEventsCount.toLocaleString('en-IN')}
                subtitle={`Today: ${k.startingTodayCount} • Next 7d: ${k.next7DaysCount}`}
                delta={`${k.pendingApprovals} waiting approval`}
                deltaTone={k.pendingApprovals > 0 ? 'neutral' : 'success'}
                to="/admin/approvals?status=LIVE"
              />
              <KpiCard
                label="New Users & Organizers"
                value={`${k.newUsersCount} / ${k.newOrganizersCount}`}
                subtitle={`Repeat buyer rate: ${k.repeatBuyerPct}%`}
                delta={userChg.text}
                deltaTone={userChg.tone}
                to="/admin/users"
              />
              <KpiCard
                label="Pending Queues & Payout Due"
                value={formatInrRaw(k.payoutsDueInr)}
                subtitle={`Approvals ${k.pendingApprovals} • KYC ${k.pendingKyc} • Reports ${k.openReports}`}
                delta={`${k.pendingRefundsCount} refunds (${formatInrRaw(k.pendingRefundsInr)})`}
                deltaTone={k.pendingRefundsCount > 0 ? 'error' : 'neutral'}
                stroke="#F79009"
                to="/admin/refunds?status=PENDING"
              />
              <KpiCard
                label="Refunds Issued"
                value={`${k.refundsCount} (${formatInrRaw(k.refundsInr)})`}
                subtitle={`Refund rate: ${k.refundRatePct}% of orders`}
                delta={refundChg.text}
                deltaTone={refundChg.tone}
                stroke="#F04438"
                series={(perfData?.revenueTrend || []).map((r) => r.refundsInr)}
                to="/admin/refunds?status=PROCESSED"
              />
            </section>
          )
        )}

        {/* 3. Live Pulse */}
        <LivePulseWidget
          data={pulseData}
          loading={pulseLoading}
          error={pulseError}
          paused={pulsePaused}
          stale={pulseStale}
          onTogglePause={() => setPulsePaused((p) => !p)}
          onRetry={fetchPulse}
        />

        {/* 4. Marketplace Radar (Signature #7) */}
        <MarketplaceRadarCard
          data={radar}
          loading={radarLoading}
          error={radarError}
          onRetry={fetchRadar}
        />

        {/* 5. System & Money Health */}
        <SystemHealthSection
          health={health}
          loading={healthLoading}
          error={healthError}
          onRetry={fetchHealth}
        />

        {/* 5. Charts & Performance */}
        <PerformanceCharts
          data={perfData}
          loading={perfLoading}
          error={perfError}
          onRetry={fetchPerf}
        />
      </div>
    </AdminLayout>
  );
}

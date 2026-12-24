import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { StatusPill } from '../../components/ui/StatusPill';
import { useAuth } from '../../context/AuthContext';

interface SegmentRow {
  key: string;
  views: number;
  detail: number;
  checkout: number;
  attempt: number;
  success: number;
  checkin: number;
  overallConversionPct: number;
}

interface ComprehensiveAnalyticsResp {
  funnel: Array<{
    key?: string;
    stage: string;
    count: number;
    pct: number;
    pctLabel?: string;
    pctFromFirst?: number;
    pctFromFirstLabel?: string;
    pctFromPrev?: number | null;
    pctFromPrevLabel?: string;
  }>;
  collectingSince: string | null;
  categoryPerformance: Array<{ category: string; events: number; revenueInr: number }>;
  reconciledSummary: {
    grossGmvInr: number;
    netPlatformRevenueInr: number;
    grossCommissionInr: number;
    grossConvenienceFeeInr: number;
    gstCollectedInr: number;
    refundsInr: number;
    successfulOrders: number;
  };
  deltas: {
    grossGmvInr: { abs: number; pct: number | null };
    netPlatformRevenueInr: { abs: number; pct: number | null };
    successfulOrders: { abs: number; pct: number | null };
    refundsInr: { abs: number; pct: number | null };
  };
  funnelAnalytics: {
    collectingSince: string | null;
    stages: Array<{ stage: string; label: string; count: number; pctFromPrev: number | null }>;
    byCategory: SegmentRow[];
    byCity: SegmentRow[];
    byDevice: SegmentRow[];
    byUtmSource: SegmentRow[];
    byUserType: SegmentRow[];
  };
  revenueAnalytics: {
    granularity: 'day' | 'week' | 'month';
    series: Array<{
      label: string;
      gmvInr: number;
      netRevenueInr: number;
      commissionInr: number;
      gstInr: number;
      refundsInr: number;
      orders: number;
    }>;
    byCity: Array<{ city: string; orders: number; revenueInr: number; sharePct: number; growthPct: number | null }>;
    byCategory: Array<{ category: string; orders: number; revenueInr: number; sharePct: number; growthPct: number | null }>;
    byOrganizer: Array<{ organizerId: string; brandName: string; orders: number; gmvInr: number; refundsCount: number; refundRatePct: number }>;
    byPaymentMethod: Array<{ method: string; attempts: number; orders: number; amountInr: number; successRatePct: number }>;
  };
  customerAnalytics: {
    cohorts: Array<{
      cohortMonth: string;
      signups: number;
      buyers: number;
      repeatBuyers: number;
      realizedRevenueInr: number;
      conversionRatePct: number;
      repeatRatePct: number;
    }>;
    summary: {
      totalUsers: number;
      payingCustomers: number;
      repeatBuyers: number;
      repeatPurchaseRatePct: number;
      avgDaysToSecondBooking: number | null;
      realizedLtvInr: number;
      ltvLabel: string;
      dormancy: { activeUnder30d: number; cooling30To60d: number; dormantOver60d: number };
    };
    topAreas: Array<{ city: string; orders: number; revenueInr: number }>;
    zeroResultSearches: Array<{ query: string; count: number; topCity: string }>;
  };
  eventAnalytics: {
    sellThroughCurve: Array<{ bucket: string; orders: number; revenueInr: number }>;
    priceBands: Array<{ band: string; orders: number; tickets: number; revenueInr: number }>;
    capacityUtilisation: Array<{
      eventId: string;
      title: string;
      city: string;
      category: string;
      sold: number;
      capacity: number;
      utilisationPct: number;
      ratingAvg: number;
    }>;
    checkInStats: { checkedIn: number; noShowOrValid: number; checkInRatePct: number; noShowRatePct: number };
    ratingTrends: Array<{ month: string; count: number; avgRating: number }>;
  };
  marketingAnalytics: {
    coupons: Array<{
      code: string;
      active: boolean;
      usedCountTotal: number;
      periodOrders: number;
      discountCostInr: number;
      attributedGmvInr: number;
    }>;
    utmAttribution: Array<{ source: string; campaign: string; orders: number; gmvInr: number }>;
    banners: Array<{ slot: string; clicks: number; orders: number; gmvInr: number; conversionPct: number }>;
    referrals: { configured: boolean; note: string };
  };
}

export function ReportsAnalyticsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = (searchParams.get('tab') as 'funnel' | 'revenue' | 'customers' | 'events' | 'marketing') || 'funnel';
  const range = searchParams.get('range') || '30d';
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const compare = searchParams.get('compare') !== 'false';
  const city = searchParams.get('city') || 'All';
  const category = searchParams.get('category') || 'All';
  const granularity = (searchParams.get('granularity') as 'day' | 'week' | 'month') || 'day';

  const perms = user?.permissions || [];
  const canExport = perms.includes('*') || perms.includes('EXPORT_REPORTS');

  const [data, setData] = useState<ComprehensiveAnalyticsResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const setFilter = (key: string, val: string) => {
    const next = new URLSearchParams(searchParams);
    if (!val || val === 'All' || (key === 'tab' && val === 'funnel')) next.delete(key);
    else next.set(key, val);
    setSearchParams(next, { replace: true });
  };

  const buildQuery = () => {
    const qs = new URLSearchParams();
    qs.set('range', range);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    qs.set('compare', String(compare));
    if (city !== 'All') qs.set('city', city);
    if (category !== 'All') qs.set('category', category);
    qs.set('granularity', granularity);
    return qs.toString();
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<ComprehensiveAnalyticsResp>(`/admin/analytics?${buildQuery()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [range, from, to, compare, city, category, granularity]);

  const handleExportCsv = async () => {
    try {
      const token = getStoredToken();
      const res = await fetch(getApiUrl(`/api/admin/analytics/export?${buildQuery()}`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'event-ghuru-analytics.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // handled silently if permission fails
    }
  };

  const renderDelta = (pct: number | null) =>
    pct === null ? 'No previous data' : `${pct > 0 ? '+' : ''}${pct}% vs prev`;

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-s">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Reports &amp; Conversion Analytics
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Real tracked conversion funnel, revenue series, cohorts, sell-through, and campaign attribution (Asia/Kolkata).
          </p>
        </div>
        <div className="flex flex-wrap gap-xs">
          <Link
            to="/admin/reports"
            className="px-s py-micro rounded-pill border border-electric-purple/40 bg-electric-purple/10 text-electric-purple text-xs font-label uppercase hover:bg-electric-purple/20"
          >
            Report Builder &amp; Scheduled Exports
          </Link>
          {canExport && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-s py-micro rounded-pill border border-border-line bg-card-surface text-xs font-label uppercase hover:bg-page-bg"
            >
              Export Analytics CSV
            </button>
          )}
        </div>
      </div>

      {/* Global Controls */}
      <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-wrap gap-s items-center text-xs">
        <select
          value={range}
          onChange={(e) => setFilter('range', e.target.value)}
          className="h-9 px-xs rounded border border-border-line bg-page-bg"
        >
          <option value="today">Today (IST)</option>
          <option value="yesterday">Yesterday</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="this_month">This month</option>
          <option value="last_month">Last month</option>
          <option value="custom">Custom</option>
        </select>
        {range === 'custom' && (
          <>
            <input
              type="date"
              value={from}
              onChange={(e) => setFilter('from', e.target.value)}
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            />
            <input
              type="date"
              value={to}
              onChange={(e) => setFilter('to', e.target.value)}
              className="h-9 px-xs rounded border border-border-line bg-page-bg"
            />
          </>
        )}
        <select
          value={city}
          onChange={(e) => setFilter('city', e.target.value)}
          className="h-9 px-xs rounded border border-border-line bg-page-bg"
        >
          {['All', 'Chennai', 'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad'].map((c) => (
            <option key={c} value={c}>
              City: {c}
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setFilter('category', e.target.value)}
          className="h-9 px-xs rounded border border-border-line bg-page-bg"
        >
          {['All', 'Concerts', 'Comedy', 'Sports', 'Food Festivals', 'Workshops', 'Tech & Meetups'].map((c) => (
            <option key={c} value={c}>
              Category: {c}
            </option>
          ))}
        </select>
        <select
          value={granularity}
          onChange={(e) => setFilter('granularity', e.target.value)}
          className="h-9 px-xs rounded border border-border-line bg-page-bg"
        >
          <option value="day">Granularity: Daily</option>
          <option value="week">Granularity: Weekly</option>
          <option value="month">Granularity: Monthly</option>
        </select>
        <label className="flex items-center gap-micro cursor-pointer">
          <input
            type="checkbox"
            checked={compare}
            onChange={(e) => setFilter('compare', String(e.target.checked))}
          />
          Compare vs prev period
        </label>
      </section>

      {/* Tabs */}
      <div className="flex flex-wrap gap-xs border-b border-border-line pb-xs">
        {(
          [
            ['funnel', 'Funnel & Segments'],
            ['revenue', 'Revenue & Performers'],
            ['customers', 'Customers & Cohorts'],
            ['events', 'Events & Sell-Through'],
            ['marketing', 'Marketing & Attribution'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter('tab', k)}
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

      {loading ? (
        <div className="h-48 bg-card-surface border border-border-line rounded-lg animate-pulse" />
      ) : error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : data ? (
        <>
          {/* Reconciled KPI Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-s">
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Gross GMV</p>
              <p className="font-heading text-lg tabular-nums">
                {formatInrRaw(data.reconciledSummary.grossGmvInr)}
              </p>
              {compare && (
                <p className="text-xs text-muted-text">{renderDelta(data.deltas.grossGmvInr.pct)}</p>
              )}
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Net Platform Revenue</p>
              <p className="font-heading text-lg text-electric-purple tabular-nums">
                {formatInrRaw(data.reconciledSummary.netPlatformRevenueInr)}
              </p>
              {compare && (
                <p className="text-xs text-muted-text">
                  {renderDelta(data.deltas.netPlatformRevenueInr.pct)}
                </p>
              )}
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Successful Orders</p>
              <p className="font-heading text-lg tabular-nums">
                {data.reconciledSummary.successfulOrders}
              </p>
              <Link to="/admin/payments" className="text-xs text-electric-purple underline">
                View Ledger
              </Link>
            </div>
            <div className="bg-card-surface border border-border-line rounded-lg p-s">
              <p className="text-xs text-muted-text uppercase font-label">Refunds Processed</p>
              <p className="font-heading text-lg text-error tabular-nums">
                {formatInrRaw(data.reconciledSummary.refundsInr)}
              </p>
              <Link to="/admin/refunds?status=PROCESSED" className="text-xs text-electric-purple underline">
                View Refunds
              </Link>
            </div>
          </section>

          {tab === 'funnel' && (
            <div className="space-y-m">
              <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
                <div className="flex flex-wrap items-center justify-between gap-xs">
                  <h2 className="font-headline text-title-md text-main-text">Booking Conversion Funnel</h2>
                  <span className="text-xs text-muted-text">
                    {data.collectingSince
                      ? `Collecting real tracked events since ${formatDateTime(data.collectingSince)}`
                      : 'Collecting data (no tracked funnel events recorded in range yet)'}
                  </span>
                </div>
                {data.funnel.every((f) => f.count === 0) ? (
                  <EmptyState
                    title="No funnel events recorded yet"
                    message="Real customer views, detail opens, checkouts, and payments appear here automatically."
                  />
                ) : (
                  <div className="flex flex-col gap-sm">
                    {data.funnel.map((f, idx) => {
                      const firstLabel =
                        f.pctFromFirstLabel ||
                        (f.count > 0 && f.pct > 0 && f.pct < 1 ? '<1%' : `${f.pct}%`);
                      const prevLabel =
                        idx > 0 && f.pctFromPrevLabel && f.pctFromPrevLabel !== '—'
                          ? ` • ${f.pctFromPrevLabel} of prev step`
                          : '';
                      return (
                        <div key={f.stage} className="flex flex-col gap-micro">
                          <div className="flex justify-between font-label text-label-md gap-xs">
                            <span>{f.stage}</span>
                            <span className="tabular-nums text-right">
                              {f.count.toLocaleString('en-IN')} ({firstLabel} of first{prevLabel})
                            </span>
                          </div>
                          <div className="w-full h-3 rounded-full bg-page-bg overflow-hidden">
                            <div
                              style={{ width: `${f.count > 0 ? Math.max(2, Math.min(100, f.pct)) : 0}%` }}
                              className="h-full rounded-full bg-gradient-to-r from-electric-purple to-vibrant-orange"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Segmentation Tables */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m text-xs">
                {(
                  [
                    ['By Category', data.funnelAnalytics.byCategory],
                    ['By City', data.funnelAnalytics.byCity],
                    ['By Device', data.funnelAnalytics.byDevice],
                    ['By Traffic Source (UTM) & User Type', [...data.funnelAnalytics.byUtmSource, ...data.funnelAnalytics.byUserType]],
                  ] as const
                ).map(([title, rows]) => (
                  <div key={title} className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs overflow-x-auto">
                    <h3 className="font-heading text-sm text-main-text">{title}</h3>
                    {rows.length === 0 ? (
                      <p className="text-muted-text">No segmented events yet.</p>
                    ) : (
                      <table className="w-full text-left">
                        <thead className="text-muted-text uppercase font-label border-b border-border-line">
                          <tr>
                            <th className="py-micro">Segment</th>
                            <th className="py-micro">Views/Detail</th>
                            <th className="py-micro">Checkout</th>
                            <th className="py-micro">Success</th>
                            <th className="py-micro">Conv %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-line">
                          {rows.map((r) => (
                            <tr key={r.key}>
                              <td className="py-micro font-medium">{r.key}</td>
                              <td className="py-micro tabular-nums">{r.views}/{r.detail}</td>
                              <td className="py-micro tabular-nums">{r.checkout}</td>
                              <td className="py-micro tabular-nums">{r.success}</td>
                              <td className="py-micro tabular-nums">{r.overallConversionPct}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'revenue' && (
            <div className="space-y-m">
              {/* Time-Series Table */}
              <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s overflow-x-auto">
                <h2 className="font-headline text-title-md text-main-text">
                  Revenue Series ({data.revenueAnalytics.granularity})
                </h2>
                {data.revenueAnalytics.series.length === 0 ? (
                  <EmptyState title="No orders in selected range" message="Try widening the date range." />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="text-muted-text uppercase font-label border-b border-border-line">
                      <tr>
                        <th className="p-xs">Period</th>
                        <th className="p-xs">Orders</th>
                        <th className="p-xs">Gross GMV</th>
                        <th className="p-xs">Commission</th>
                        <th className="p-xs">Net Revenue</th>
                        <th className="p-xs">GST</th>
                        <th className="p-xs">Refunds</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-line">
                      {data.revenueAnalytics.series.map((s) => (
                        <tr key={s.label}>
                          <td className="p-xs font-medium">{s.label}</td>
                          <td className="p-xs tabular-nums">{s.orders}</td>
                          <td className="p-xs tabular-nums">{formatInrRaw(s.gmvInr)}</td>
                          <td className="p-xs tabular-nums">{formatInrRaw(s.commissionInr)}</td>
                          <td className="p-xs tabular-nums text-electric-purple">{formatInrRaw(s.netRevenueInr)}</td>
                          <td className="p-xs tabular-nums">{formatInrRaw(s.gstInr)}</td>
                          <td className="p-xs tabular-nums text-error">{formatInrRaw(s.refundsInr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              {/* Category Performance (preserved) */}
              <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
                <h2 className="font-headline text-title-md text-main-text">Category Performance</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
                  {data.categoryPerformance.map((c) => (
                    <div key={c.category} className="p-md rounded-md bg-page-bg border border-border-line">
                      <p className="font-title text-title-md text-main-text">{c.category}</p>
                      <p className="font-body text-label-md text-muted-text tabular-nums">
                        {c.events} order(s)
                      </p>
                      <p className="font-price text-headline-md text-electric-purple mt-xs tabular-nums">
                        {formatInrRaw(c.revenueInr)}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Organizer & City Drill-down */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m text-xs">
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Top &amp; Bottom Organizers</h3>
                  {data.revenueAnalytics.byOrganizer.map((o) => (
                    <div key={o.organizerId} className="flex justify-between py-micro border-b border-border-line last:border-0">
                      <Link
                        to={`/admin/organizers?q=${encodeURIComponent(o.brandName)}`}
                        className="text-electric-purple underline font-medium"
                      >
                        {o.brandName}
                      </Link>
                      <span>
                        {o.orders} orders • {formatInrRaw(o.gmvInr)} • {o.refundRatePct}% ref
                      </span>
                    </div>
                  ))}
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Payment Method Split</h3>
                  {data.revenueAnalytics.byPaymentMethod.map((pm) => (
                    <div key={pm.method} className="flex justify-between py-micro border-b border-border-line last:border-0">
                      <span>{pm.method}</span>
                      <span>
                        {pm.orders}/{pm.attempts} ({pm.successRatePct}%) • {formatInrRaw(pm.amountInr)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'customers' && (
            <div className="space-y-m text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-s">
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Repeat Purchase Rate</p>
                  <p className="font-heading text-lg">{data.customerAnalytics.summary.repeatPurchaseRatePct}%</p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Avg Time to 2nd Booking</p>
                  <p className="font-heading text-lg">
                    {data.customerAnalytics.summary.avgDaysToSecondBooking !== null
                      ? `${data.customerAnalytics.summary.avgDaysToSecondBooking} days`
                      : 'Insufficient repeats'}
                  </p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">
                    {data.customerAnalytics.summary.ltvLabel}
                  </p>
                  <p className="font-heading text-lg text-electric-purple">
                    {formatInrRaw(data.customerAnalytics.summary.realizedLtvInr)}
                  </p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Active / Cooling / Dormant (&gt;60d)</p>
                  <p className="font-heading text-base">
                    {data.customerAnalytics.summary.dormancy.activeUnder30d} /{' '}
                    {data.customerAnalytics.summary.dormancy.cooling30To60d} /{' '}
                    {data.customerAnalytics.summary.dormancy.dormantOver60d}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs overflow-x-auto">
                  <h3 className="font-heading text-sm">Signup Cohorts (IST Month)</h3>
                  <table className="w-full text-left">
                    <thead className="text-muted-text uppercase font-label border-b border-border-line">
                      <tr>
                        <th className="py-micro">Cohort</th>
                        <th className="py-micro">Signups</th>
                        <th className="py-micro">Buyers</th>
                        <th className="py-micro">Repeat</th>
                        <th className="py-micro">Realized GMV</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-line">
                      {data.customerAnalytics.cohorts.map((c) => (
                        <tr key={c.cohortMonth}>
                          <td className="py-micro font-medium">{c.cohortMonth}</td>
                          <td className="py-micro">{c.signups}</td>
                          <td className="py-micro">
                            {c.buyers} ({c.conversionRatePct}%)
                          </td>
                          <td className="py-micro">
                            {c.repeatBuyers} ({c.repeatRatePct}%)
                          </td>
                          <td className="py-micro">{formatInrRaw(c.realizedRevenueInr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Zero-Result Search Demand</h3>
                  {data.customerAnalytics.zeroResultSearches.length === 0 ? (
                    <p className="text-muted-text">No zero-result customer searches logged in range.</p>
                  ) : (
                    data.customerAnalytics.zeroResultSearches.map((z) => (
                      <div key={z.query} className="flex justify-between py-micro border-b border-border-line last:border-0">
                        <span className="font-medium">&ldquo;{z.query}&rdquo; ({z.topCity})</span>
                        <span>{z.count} miss(es)</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'events' && (
            <div className="space-y-m text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-s">
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Check-In Rate</p>
                  <p className="font-heading text-lg text-success">
                    {data.eventAnalytics.checkInStats.checkInRatePct}% ({data.eventAnalytics.checkInStats.checkedIn})
                  </p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">No-Show / Pending Entry</p>
                  <p className="font-heading text-lg text-vibrant-orange">
                    {data.eventAnalytics.checkInStats.noShowRatePct}% ({data.eventAnalytics.checkInStats.noShowOrValid})
                  </p>
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-s">
                  <p className="text-muted-text uppercase font-label">Rating Trend Months</p>
                  <p className="font-heading text-lg">
                    {data.eventAnalytics.ratingTrends[0]?.avgRating ?? '—'} ★
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Sell-Through Lead Curve</h3>
                  {data.eventAnalytics.sellThroughCurve.map((s) => (
                    <div key={s.bucket} className="flex justify-between py-micro border-b border-border-line last:border-0">
                      <span>{s.bucket}</span>
                      <span>
                        {s.orders} order(s) • {formatInrRaw(s.revenueInr)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Price-Band Performance</h3>
                  {data.eventAnalytics.priceBands.map((b) => (
                    <div key={b.band} className="flex justify-between py-micro border-b border-border-line last:border-0">
                      <span>{b.band}</span>
                      <span>
                        {b.tickets} ticket(s) • {formatInrRaw(b.revenueInr)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-card-surface border border-border-line rounded-lg p-md overflow-x-auto">
                <h3 className="font-heading text-sm mb-xs">Live Event Capacity Utilisation</h3>
                <table className="w-full text-left">
                  <thead className="text-muted-text uppercase font-label border-b border-border-line">
                    <tr>
                      <th className="py-micro">Event</th>
                      <th className="py-micro">City / Category</th>
                      <th className="py-micro">Sold / Cap</th>
                      <th className="py-micro">Utilisation</th>
                      <th className="py-micro">Rating</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-line">
                    {data.eventAnalytics.capacityUtilisation.map((e) => (
                      <tr key={e.eventId}>
                        <td className="py-micro font-medium">
                          <Link
                            to={`/admin/approvals?q=${encodeURIComponent(e.title)}`}
                            className="text-electric-purple underline"
                          >
                            {e.title}
                          </Link>
                        </td>
                        <td className="py-micro">
                          {e.city} • {e.category}
                        </td>
                        <td className="py-micro tabular-nums">
                          {e.sold} / {e.capacity}
                        </td>
                        <td className="py-micro tabular-nums">{e.utilisationPct}%</td>
                        <td className="py-micro">{e.ratingAvg} ★</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'marketing' && (
            <div className="space-y-m text-xs">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Coupon Performance</h3>
                  {data.marketingAnalytics.coupons.map((c) => (
                    <div key={c.code} className="flex justify-between py-micro border-b border-border-line last:border-0">
                      <span>
                        <code>{c.code}</code> ({c.usedCountTotal} lifetime)
                      </span>
                      <span>
                        {c.periodOrders} orders • Disc {formatInrRaw(c.discountCostInr)} • GMV{' '}
                        {formatInrRaw(c.attributedGmvInr)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">UTM Campaign Attribution</h3>
                  {data.marketingAnalytics.utmAttribution.map((u, idx) => (
                    <div key={`${u.source}-${idx}`} className="flex justify-between py-micro border-b border-border-line last:border-0">
                      <span>
                        {u.source} / {u.campaign}
                      </span>
                      <span>
                        {u.orders} order(s) • {formatInrRaw(u.gmvInr)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Featured Banner Click → Booking Conversion</h3>
                  {data.marketingAnalytics.banners.length === 0 ? (
                    <p className="text-muted-text">No featured banner slots configured or clicked yet.</p>
                  ) : (
                    data.marketingAnalytics.banners.map((b) => (
                      <div key={b.slot} className="flex justify-between py-micro border-b border-border-line last:border-0">
                        <span>{b.slot}</span>
                        <span>
                          {b.clicks} clicks → {b.orders} orders ({b.conversionPct}%) •{' '}
                          {formatInrRaw(b.gmvInr)}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                  <h3 className="font-heading text-sm">Referral Program Performance</h3>
                  <StatusPill label="Not configured" tone="neutral" />
                  <p className="text-muted-text">{data.marketingAnalytics.referrals.note}</p>
                </div>
              </div>
            </div>
          )}
        </>
      ) : null}
    </AdminLayout>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';
import { formatDateTime, formatInrRaw } from '../../../lib/format';

export interface PerformanceData {
  granularity: 'hour' | 'day' | 'week';
  revenueTrend: Array<{
    label: string;
    gmvInr: number;
    netRevenueInr: number;
    refundsInr: number;
    orders: number;
  }>;
  byCategory: Array<{
    category: string;
    orders: number;
    revenueInr: number;
    sharePct: number;
    growthPct: number | null;
  }>;
  byCity: Array<{
    city: string;
    orders: number;
    revenueInr: number;
    sharePct: number;
    growthPct: number | null;
  }>;
  cityCategoryMatrix: Array<{
    city: string;
    category: string;
    revenueInr: number;
    orders: number;
  }>;
  paymentMethods: Array<{
    method: string;
    attempts: number;
    orders: number;
    amountInr: number;
    successRatePct: number;
  }>;
  funnel: {
    collectingSince: string | null;
    stages: Array<{
      key: string;
      label: string;
      count: number;
      pctFromFirst?: number;
      pctFromFirstLabel?: string;
      pctFromPrev?: number | null;
      pctFromPrevLabel?: string;
    }>;
  };
  topEvents: Array<{
    id: string;
    title: string;
    city: string;
    category: string;
    revenueInr: number;
    ticketsInRange: number;
    sold: number;
    capacity: number;
    sellThroughPct: number;
  }>;
  topOrganizers: Array<{
    organizerPgId: string;
    brandName: string;
    kycStatus: string;
    revenueInr: number;
    tickets: number;
  }>;
  fastestSelling: Array<{
    id: string;
    title: string;
    city: string;
    ticketsInRange: number;
    sellThroughPct: number;
  }>;
  atRiskEvents: Array<{
    id: string;
    title: string;
    city: string;
    sellThroughPct: number;
    refundRatePct: number;
    ratingAvg: number;
    hasOpenReport: boolean;
  }>;
  occupancy: Array<{
    id: string;
    title: string;
    city: string;
    sold: number;
    capacity: number;
    sellThroughPct: number;
  }>;
  userGrowth: {
    newBuyers: number;
    returningBuyers: number;
    kycFunnel: {
      signedUpOrganizers: number;
      submittedKyc: number;
      verifiedKyc: number;
    };
  };
}

export function PerformanceCharts({
  data,
  loading,
  error,
  onRetry,
}: {
  data: PerformanceData | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<'revenueInr' | 'orders' | 'sharePct'>('revenueInr');

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-md">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-56 bg-card-surface border border-border-line rounded-lg animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) return <ErrorRetry message={error} onRetry={onRetry} />;
  if (!data) return null;

  const maxTrend = Math.max(
    1,
    ...data.revenueTrend.map((t) => Math.max(t.gmvInr, t.netRevenueInr, t.refundsInr))
  );
  const hovered = hoveredIdx !== null ? data.revenueTrend[hoveredIdx] : data.revenueTrend[data.revenueTrend.length - 1];

  const sortedCategories = [...data.byCategory].sort((a, b) => b[sortBy] - a[sortBy]);
  const sortedCities = [...data.byCity].sort((a, b) => b[sortBy] - a[sortBy]);

  return (
    <div className="flex flex-col gap-lg">
      {/* 1. Revenue Trend (GMV vs Net Revenue vs Refunds) */}
      <section className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col gap-md shadow-[0_8px_30px_rgba(11,16,38,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h2 className="font-headline text-title-md text-main-text">
              Revenue Trend ({data.granularity}ly)
            </h2>
            <p className="font-body text-label-sm text-muted-text">
              Hover or tap a bar to inspect Gross GMV vs Net Platform Revenue vs Refunds
            </p>
          </div>
          <div className="flex flex-wrap gap-md font-label text-label-sm">
            <span className="inline-flex items-center gap-micro">
              <span className="w-3 h-3 rounded-sm bg-electric-purple" /> GMV
            </span>
            <span className="inline-flex items-center gap-micro">
              <span className="w-3 h-3 rounded-sm bg-success" /> Net Revenue
            </span>
            <span className="inline-flex items-center gap-micro">
              <span className="w-3 h-3 rounded-sm bg-error" /> Refunds
            </span>
          </div>
        </div>

        {data.revenueTrend.length === 0 ? (
          <p className="font-body text-body-md text-muted-text">
            No orders or refunds recorded in the selected date window.
          </p>
        ) : (
          <>
            {hovered && (
              <div className="p-sm rounded-md bg-page-bg border border-border-line flex flex-wrap gap-md font-label text-label-md tabular-nums">
                <span className="text-main-text">{hovered.label}</span>
                <span className="text-electric-purple">GMV: {formatInrRaw(hovered.gmvInr)}</span>
                <span className="text-success">Net Rev: {formatInrRaw(hovered.netRevenueInr)}</span>
                <span className="text-error">Refunds: {formatInrRaw(hovered.refundsInr)}</span>
                <span className="text-muted-text">{hovered.orders} order(s)</span>
              </div>
            )}

            <div className="h-52 flex items-end gap-xs overflow-x-auto pb-xs pt-sm">
              {data.revenueTrend.map((point, idx) => (
                <button
                  key={point.label}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onClick={() => setHoveredIdx(idx)}
                  className="min-w-[40px] flex-1 h-full flex flex-col items-center justify-end gap-micro group"
                >
                  <div className="w-full flex items-end justify-center gap-[2px] h-40">
                    <div
                      style={{ height: `${Math.max(4, Math.round((point.gmvInr / maxTrend) * 100))}%` }}
                      className="w-3 rounded-t-sm bg-electric-purple group-hover:opacity-80"
                    />
                    <div
                      style={{ height: `${Math.max(2, Math.round((point.netRevenueInr / maxTrend) * 100))}%` }}
                      className="w-2.5 rounded-t-sm bg-success group-hover:opacity-80"
                    />
                    {point.refundsInr > 0 && (
                      <div
                        style={{ height: `${Math.max(4, Math.round((point.refundsInr / maxTrend) * 100))}%` }}
                        className="w-2 rounded-t-sm bg-error"
                      />
                    )}
                  </div>
                  <span className="font-label text-[11px] text-muted-text tabular-nums truncate max-w-[60px]">
                    {point.label.slice(5)}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      {/* 2. Category & City Performance + Sort Controls */}
      <div className="flex flex-wrap items-center justify-between gap-xs">
        <h2 className="font-headline text-title-md text-main-text">Category &amp; City Breakdown</h2>
        <div className="inline-flex items-center gap-xs">
          <span className="font-label text-label-sm text-muted-text">Sort by:</span>
          {(['revenueInr', 'orders', 'sharePct'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSortBy(key)}
              className={`min-h-[32px] px-sm rounded-full font-label text-label-sm ${
                sortBy === key
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-card-surface border border-border-line text-muted-text'
              }`}
            >
              {key === 'revenueInr' ? 'Revenue' : key === 'orders' ? 'Orders' : 'Share %'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-md">
        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm overflow-x-auto">
          <h3 className="font-headline text-title-md text-main-text">Sales by Category</h3>
          {sortedCategories.length === 0 ? (
            <p className="font-body text-body-md text-muted-text">No category sales in range.</p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-line text-label-sm uppercase text-muted-text font-label">
                  <th className="py-xs pr-sm">Category</th>
                  <th className="py-xs pr-sm">Orders</th>
                  <th className="py-xs pr-sm">Share</th>
                  <th className="py-xs pr-sm">Growth</th>
                  <th className="py-xs text-right">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {sortedCategories.map((c) => (
                  <tr key={c.category} className="border-b border-border-line last:border-b-0">
                    <td className="py-xs pr-sm font-label text-label-md">{c.category}</td>
                    <td className="py-xs pr-sm font-price tabular-nums">{c.orders}</td>
                    <td className="py-xs pr-sm font-label text-label-sm tabular-nums">{c.sharePct}%</td>
                    <td className="py-xs pr-sm font-label text-label-sm tabular-nums">
                      {c.growthPct === null ? '—' : `${c.growthPct > 0 ? '+' : ''}${c.growthPct}%`}
                    </td>
                    <td className="py-xs text-right font-price tabular-nums">{formatInrRaw(c.revenueInr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm overflow-x-auto">
          <h3 className="font-headline text-title-md text-main-text">Sales by City</h3>
          {sortedCities.length === 0 ? (
            <p className="font-body text-body-md text-muted-text">No city sales in range.</p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-line text-label-sm uppercase text-muted-text font-label">
                  <th className="py-xs pr-sm">City</th>
                  <th className="py-xs pr-sm">Orders</th>
                  <th className="py-xs pr-sm">Share</th>
                  <th className="py-xs pr-sm">Growth</th>
                  <th className="py-xs text-right">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {sortedCities.map((c) => (
                  <tr key={c.city} className="border-b border-border-line last:border-b-0">
                    <td className="py-xs pr-sm font-label text-label-md">{c.city}</td>
                    <td className="py-xs pr-sm font-price tabular-nums">{c.orders}</td>
                    <td className="py-xs pr-sm font-label text-label-sm tabular-nums">{c.sharePct}%</td>
                    <td className="py-xs pr-sm font-label text-label-sm tabular-nums">
                      {c.growthPct === null ? '—' : `${c.growthPct > 0 ? '+' : ''}${c.growthPct}%`}
                    </td>
                    <td className="py-xs text-right font-price tabular-nums">{formatInrRaw(c.revenueInr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {/* 3. Payment Method Split + Real Tracked Booking Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-md">
        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
          <h3 className="font-headline text-title-md text-main-text">Payment Method Split</h3>
          {data.paymentMethods.length === 0 ? (
            <p className="font-body text-body-md text-muted-text">No payment attempts in range.</p>
          ) : (
            <div className="flex flex-col gap-xs">
              {data.paymentMethods.map((m) => (
                <div
                  key={m.method}
                  className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-sm"
                >
                  <div>
                    <p className="font-label text-label-lg text-main-text">{m.method}</p>
                    <p className="font-body text-label-sm text-muted-text tabular-nums">
                      {m.orders}/{m.attempts} succeeded ({m.successRatePct}%)
                    </p>
                  </div>
                  <span className="font-price text-title-md tabular-nums">
                    {formatInrRaw(m.amountInr)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
          <div className="flex flex-wrap items-center justify-between gap-xs">
            <h3 className="font-headline text-title-md text-main-text">
              Booking Funnel (Tracked Events)
            </h3>
            <span className="font-label text-label-sm text-muted-text">
              {data.funnel.collectingSince
                ? `Collecting data since ${formatDateTime(data.funnel.collectingSince)}`
                : 'Tracking initialized — awaiting customer traffic'}
            </span>
          </div>

          <div className="flex flex-col gap-xs">
            {data.funnel.stages.map((st, idx) => {
              const prevCount = idx > 0 ? data.funnel.stages[idx - 1].count : st.count;
              const firstCount = data.funnel.stages[0]?.count || st.count || 0;
              const rawFirstPct = firstCount > 0 ? (st.count / firstCount) * 100 : 0;
              const firstLabel =
                st.pctFromFirstLabel ||
                (st.count <= 0 ? '0%' : rawFirstPct > 0 && rawFirstPct < 1 ? '<1%' : `${Math.round(rawFirstPct)}%`);
              const rawPrevPct = idx > 0 && prevCount > 0 ? (st.count / prevCount) * 100 : 0;
              const prevLabel =
                idx === 0
                  ? null
                  : st.pctFromPrevLabel && st.pctFromPrevLabel !== '—'
                    ? `${st.pctFromPrevLabel} vs prev`
                    : prevCount > 0
                      ? `${rawPrevPct > 0 && rawPrevPct < 1 ? '<1%' : `${Math.round(rawPrevPct)}%`} vs prev`
                      : null;
              const barPct = st.count > 0 ? Math.max(2, Math.min(100, Math.round(rawFirstPct))) : 0;
              return (
                <div key={st.key} className="flex flex-col gap-micro">
                  <div className="flex justify-between font-label text-label-sm gap-xs">
                    <span>{st.label}</span>
                    <span className="tabular-nums text-muted-text text-right">
                      <strong className="text-main-text">{st.count.toLocaleString('en-IN')}</strong>
                      {firstCount > 0 ? ` (${firstLabel} of views)` : ''}
                      {prevLabel ? ` • ${prevLabel}` : ''}
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-page-bg overflow-hidden">
                    <div
                      style={{ width: `${barPct}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-electric-purple to-vibrant-orange"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. Top Events, Top Organizers, Occupancy & At-Risk Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-md">
        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-md text-main-text">Top Events &amp; Sell-Through</h3>
            <Link to="/admin/approvals" className="font-label text-label-sm text-electric-purple hover:underline">
              Manage Events →
            </Link>
          </div>
          {data.topEvents.length === 0 ? (
            <p className="font-body text-body-md text-muted-text">No event bookings in range.</p>
          ) : (
            data.topEvents.map((ev) => (
              <div key={ev.id} className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-micro">
                <div className="flex items-center justify-between gap-sm">
                  <span className="font-label text-label-md text-main-text truncate">{ev.title}</span>
                  <span className="font-price text-label-lg tabular-nums shrink-0">
                    {formatInrRaw(ev.revenueInr)}
                  </span>
                </div>
                <div className="flex justify-between font-label text-label-sm text-muted-text tabular-nums">
                  <span>{ev.city} • {ev.category}</span>
                  <span>
                    {ev.sold}/{ev.capacity} sold ({ev.sellThroughPct}%)
                  </span>
                </div>
              </div>
            ))
          )}
        </section>

        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-md text-main-text">
              Top Organizers &amp; User Funnel
            </h3>
            <Link to="/admin/organizers" className="font-label text-label-sm text-electric-purple hover:underline">
              Organizers →
            </Link>
          </div>
          {data.topOrganizers.map((org) => (
            <div key={org.organizerPgId} className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-sm">
              <div className="flex items-center gap-xs min-w-0">
                <span className="font-label text-label-md text-main-text truncate">{org.brandName}</span>
                <StatusPill
                  label={org.kycStatus}
                  tone={org.kycStatus === 'VERIFIED' ? 'success' : 'warning'}
                />
              </div>
              <span className="font-price text-label-lg tabular-nums shrink-0">
                {formatInrRaw(org.revenueInr)}
              </span>
            </div>
          ))}

          <div className="mt-xs p-sm rounded-md bg-purple-light/40 border border-electric-purple/20 grid grid-cols-2 gap-sm">
            <div>
              <span className="font-label text-label-sm uppercase text-muted-text">Buyers (New / Return)</span>
              <p className="font-price text-title-md text-main-text tabular-nums">
                {data.userGrowth.newBuyers} / {data.userGrowth.returningBuyers}
              </p>
            </div>
            <div>
              <span className="font-label text-label-sm uppercase text-muted-text">
                KYC Funnel (Signup → Sub → Verified)
              </span>
              <p className="font-price text-title-md text-main-text tabular-nums">
                {data.userGrowth.kycFunnel.signedUpOrganizers} → {data.userGrowth.kycFunnel.submittedKyc} →{' '}
                {data.userGrowth.kycFunnel.verifiedKyc}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* 5. At-Risk Events & City x Category Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-md">
        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
          <h3 className="font-headline text-title-md text-main-text">At-Risk Events</h3>
          {data.atRiskEvents.length === 0 ? (
            <p className="font-body text-body-md text-muted-text">
              No at-risk events flagged in the current filter.
            </p>
          ) : (
            data.atRiskEvents.map((ev) => (
              <div key={ev.id} className="p-sm rounded-md bg-warning/10 border border-warning/30 flex items-center justify-between gap-sm">
                <div>
                  <p className="font-label text-label-md text-main-text">{ev.title}</p>
                  <p className="font-body text-label-sm text-muted-text tabular-nums">
                    {ev.city} • Refund rate {ev.refundRatePct}% • Rating {ev.ratingAvg}
                    {ev.hasOpenReport ? ' • Open Moderation Report' : ''}
                  </p>
                </div>
                <StatusPill label={`${ev.sellThroughPct}% sold`} tone="warning" />
              </div>
            ))
          )}
        </section>

        <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
          <h3 className="font-headline text-title-md text-main-text">City × Category Mix</h3>
          {data.cityCategoryMatrix.length === 0 ? (
            <p className="font-body text-body-md text-muted-text">No city × category sales in range.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-xs">
              {data.cityCategoryMatrix.map((cell) => (
                <div
                  key={`${cell.city}-${cell.category}`}
                  className="p-xs px-sm rounded-md bg-purple-light/40 border border-electric-purple/15"
                >
                  <p className="font-label text-label-sm text-electric-purple truncate">
                    {cell.city} • {cell.category}
                  </p>
                  <p className="font-price text-label-lg text-main-text tabular-nums">
                    {formatInrRaw(cell.revenueInr)}
                  </p>
                  <p className="font-body text-[12px] text-muted-text tabular-nums">
                    {cell.orders} order(s)
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

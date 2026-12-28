import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

type RangeKey = '7d' | '30d' | '90d' | 'this_year' | 'custom' | 'all';
type TrendMode = 'daily' | 'weekly' | 'monthly';

interface TrendPoint {
  period: string;
  bookings: number;
  tickets: number;
  grossSubtotalInr: number;
}

interface BucketItem {
  label: string;
  count: number;
  pct: number;
  suppressed?: boolean;
}

interface InsightsSummary {
  rangeLabel: string;
  hasData: boolean;
  overview: {
    totalBookings: number;
    confirmedBookings: number;
    pendingBookings: number;
    cancelledBookings: number;
    refundedBookings: number;
    paidTickets: number;
    totalRemainingCapacity: number;
    grossConfirmedSubtotalInr: number;
    totalBookingValueInr: number;
    confirmedPaymentValueInr: number;
    growthPct: number | null;
    cancellationRatePct: number;
  };
  statusDistribution: Array<{ status: string; label: string; count: number; pct: number }>;
  trends: {
    daily: TrendPoint[];
    weekly: TrendPoint[];
    monthly: TrendPoint[];
  };
  peaks: {
    peakDay: string | null;
    slowDay: string | null;
    peakHourWindow: string | null;
    slowHourWindow: string | null;
  };
  eventPerformance: Array<{
    eventId: string;
    title: string;
    category: string;
    city: string;
    status: string;
    confirmedBookings: number;
    pendingBookings: number;
    cancelledBookings: number;
    refundedBookings: number;
    paidTickets: number;
    grossSubtotalInr: number;
    totalCapacity: number;
    remainingCapacity: number;
    fillPct: number;
    highlight?: 'NEAR_CAPACITY' | 'TOP_PERFORMER' | 'SLOW_ACTIVITY' | null;
  }>;
  categoryTierPerformance: Array<{
    name: string;
    capacity: number;
    sold: number;
    remaining: number;
    fillPct: number;
    revenueInr: number;
  }>;
  audience: {
    minCohortSize: number;
    privacyNote: string;
    repeatBehavior: {
      identifiedBuyers: number;
      oneTimeBuyers: number;
      repeatBuyers: number;
      guestConfirmedBookings: number;
      avgBookingsPerCustomer: number;
      multiCategoryBuyers: number | null;
      repeatRatePct: number | null;
    };
    segments: Array<{
      key: string;
      name: string;
      count: number | null;
      pct: number | null;
      suppressed: boolean;
      overlapping: boolean;
      definition: string;
    }>;
    categoryInterestDetails: Array<{
      category: string;
      confirmedBookings: number;
      uniqueCustomers: number | null;
      repeatCustomers: number | null;
      repeatPct: number | null;
      suppressed: boolean;
    }>;
    cities: BucketItem[];
    categories: BucketItem[];
    leadTimes: BucketItem[];
    acquisitionSources: BucketItem[];
  };
  limitations: string[];
}

interface AiStatusResp {
  configured: boolean;
  provider: string;
  dailyLimit: number;
  remainingToday: number;
}

interface StructuredInsight {
  category: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  explanation: string;
  supportingMetric: string;
  dateRange: string;
  reason: string;
  suggestedAction: string;
  expectedBenefit?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_DATA';
}

interface AiExplainResp {
  ok: true;
  data: {
    summaryHeadline: string;
    insights?: StructuredInsight[];
    keyFindings: string[];
    attentionAreas: string[];
    recommendedActions: string[];
    dataLimitations: string[];
  };
  cacheHit: boolean;
  quota: AiStatusResp;
}

export function AiAudienceInsightsPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [range, setRange] = useState<RangeKey>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [eventId, setEventId] = useState('');
  const [trendMode, setTrendMode] = useState<TrendMode>('daily');

  const [summary, setSummary] = useState<InsightsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [status, setStatus] = useState<AiStatusResp | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiErrorCode, setAiErrorCode] = useState('');
  const [aiResult, setAiResult] = useState<AiExplainResp | null>(null);
  const [dismissedTitles, setDismissedTitles] = useState<string[]>([]);
  const [savedInsights, setSavedInsights] = useState<StructuredInsight[]>(() => {
    try {
      const raw = localStorage.getItem('eg_insights_saved_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const loadSummary = async () => {
    setLoading(true);
    setError('');
    setAiResult(null);
    setAiError('');
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom' && customFrom && customTo) {
        qs.set('from', customFrom);
        qs.set('to', customTo);
      }
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (tierFilter.trim()) qs.set('tierName', tierFilter.trim());
      if (categoryFilter) qs.set('eventCategory', categoryFilter);
      if (eventId) qs.set('eventId', eventId);
      const res = await apiFetch<{ summary: InsightsSummary }>(`/organizer/insights/summary?${qs.toString()}`);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load booking insights.');
      setSummary(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    apiFetch<{ events: EventDoc[] }>('/organizer/dashboard')
      .then((res) => setEvents(res.events || []))
      .catch(() => setEvents([]));
    apiFetch<AiStatusResp>('/organizer/insights/status')
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    if (range === 'custom' && (!customFrom || !customTo)) return;
    loadSummary();
  }, [range, customFrom, customTo, statusFilter, categoryFilter, eventId]);

  const runAiExplain = async () => {
    setAiLoading(true);
    setAiError('');
    setAiErrorCode('');
    setAiResult(null);
    setDismissedTitles([]);
    try {
      const res = await apiFetch<AiExplainResp>('/organizer/insights/explain', {
        method: 'POST',
        body: JSON.stringify({
          range,
          from: range === 'custom' ? customFrom || undefined : undefined,
          to: range === 'custom' ? customTo || undefined : undefined,
          status: statusFilter !== 'ALL' ? statusFilter : undefined,
          tierName: tierFilter.trim() || undefined,
          eventCategory: categoryFilter || undefined,
          eventId: eventId || undefined,
        }),
      });
      setAiResult(res);
      if (res.quota) setStatus(res.quota);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI insights.';
      setAiError(msg);
      if (/not configured/i.test(msg)) setAiErrorCode('AI_PROVIDER_UNCONFIGURED');
    } finally {
      setAiLoading(false);
    }
  };

  const activeTrend = summary ? summary.trends[trendMode] : [];
  const maxTrendBookings = Math.max(1, ...activeTrend.map((t) => t.bookings));
  const unconfigured = status?.configured === false || aiErrorCode === 'AI_PROVIDER_UNCONFIGURED';

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-start justify-between gap-sm">
        <div>
          <span className="font-label text-label-sm uppercase text-electric-purple">
            AI 4 • Privacy-Safe Aggregate Analytics
          </span>
          <h1 className="font-headline text-headline-lg text-main-text">AI Audience &amp; Booking Insights</h1>
          <p className="font-body text-body-md text-muted-text">
            Track verified booking trends, peak periods, category performance, and anonymized audience behavior.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-xs">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as RangeKey)}
            aria-label="Date range"
            className="h-[40px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-sm"
          >
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
            <option value="this_year">This Year</option>
            <option value="custom">Custom Range</option>
            <option value="all">All Time</option>
          </select>
          {range === 'custom' && (
            <>
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} aria-label="From date" className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface text-caption" />
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} aria-label="To date" className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface text-caption" />
            </>
          )}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Booking status"
            className="h-[40px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-sm"
          >
            <option value="ALL">All Statuses</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="PENDING">Pending</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="REFUNDED">Refunded</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Event category filter"
            className="h-[40px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-sm"
          >
            <option value="">All Categories</option>
            <option value="Concerts">Concerts</option>
            <option value="Comedy">Comedy</option>
            <option value="Food Festivals">Food Festivals</option>
            <option value="Sports">Sports</option>
            <option value="Workshops">Workshops</option>
            <option value="Tech & Meetups">Tech &amp; Meetups</option>
            <option value="Arts & Culture">Arts &amp; Culture</option>
          </select>
          <input
            type="text"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            placeholder="Tier filter..."
            aria-label="Ticket category filter"
            className="h-[40px] w-32 px-xs rounded-md border border-border-line bg-card-surface text-caption"
          />
          <select
            value={eventId}
            onChange={(e) => setEventId(e.target.value)}
            aria-label="Filter by event"
            className="h-[40px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-sm max-w-[220px]"
          >
            <option value="">All My Events</option>
            {events.map((ev) => (
              <option key={ev._id} value={ev._id}>{ev.title}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={loadSummary}
            className="h-[40px] px-sm rounded-md bg-card-surface border border-border-line font-label text-label-sm hover:border-electric-purple"
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-sm rounded-md bg-error/10 border border-error/30 text-error font-label text-label-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-xl text-center text-muted-text font-body">Loading verified booking metrics...</div>
      ) : summary && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-xs">
            {[
              { label: 'Total Bookings', value: summary.overview.totalBookings },
              { label: 'Confirmed', value: summary.overview.confirmedBookings, cls: 'text-success' },
              { label: 'Pending', value: summary.overview.pendingBookings, cls: 'text-warning' },
              { label: 'Cancelled', value: summary.overview.cancelledBookings, cls: 'text-error' },
              { label: 'Refunded', value: summary.overview.refundedBookings },
              { label: 'Paid Tickets', value: summary.overview.paidTickets },
              { label: 'Remaining Cap', value: summary.overview.totalRemainingCapacity },
              { label: 'Total Booking Val', value: formatInrRaw(summary.overview.totalBookingValueInr) },
              { label: 'Confirmed Pay Val', value: formatInrRaw(summary.overview.confirmedPaymentValueInr), cls: 'text-electric-purple' },
              { label: 'Gross Subtotal', value: formatInrRaw(summary.overview.grossConfirmedSubtotalInr) },
            ].map((kpi) => (
              <div key={kpi.label} className="p-sm rounded-lg bg-card-surface border border-border-line flex flex-col gap-micro">
                <span className="font-label text-[11px] uppercase text-muted-text">{kpi.label}</span>
                <strong className={`font-headline text-title-md tabular-nums ${kpi.cls || 'text-main-text'}`}>{kpi.value}</strong>
              </div>
            ))}
          </div>

          {/* Booking Status Distribution */}
          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs">
            <h2 className="font-headline text-title-md text-main-text">Booking Status Distribution</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-xs text-caption">
              {summary.statusDistribution.map((s) => (
                <div key={s.status} className="flex flex-col gap-micro">
                  <div className="flex justify-between">
                    <span className="font-label">{s.label}</span>
                    <span className="tabular-nums text-muted-text">{s.count} ({s.pct}%)</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-page-bg overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        s.status === 'CONFIRMED'
                          ? 'bg-success'
                          : s.status === 'PENDING'
                            ? 'bg-warning'
                            : s.status === 'CANCELLED'
                              ? 'bg-error'
                              : 'bg-electric-purple'
                      }`}
                      style={{ width: `${s.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
            {/* Trend Chart + Peaks */}
            <div className="lg:col-span-8 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
              <div className="flex flex-wrap items-center justify-between gap-xs">
                <div className="flex items-center gap-xs">
                  <h2 className="font-headline text-title-md text-main-text">Booking Trend ({summary.rangeLabel})</h2>
                  {summary.overview.growthPct !== null && (
                    <span className={`px-xs py-0.5 rounded-full text-caption font-label ${summary.overview.growthPct >= 0 ? 'bg-success/15 text-success' : 'bg-error/10 text-error'}`}>
                      {summary.overview.growthPct >= 0 ? '+' : ''}{summary.overview.growthPct}% vs prior half
                    </span>
                  )}
                </div>
                <div className="flex gap-micro">
                  {(['daily', 'weekly', 'monthly'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTrendMode(m)}
                      className={`px-xs py-micro rounded font-label text-label-sm capitalize border ${trendMode === m ? 'bg-electric-purple text-card-surface border-electric-purple' : 'bg-page-bg text-main-text border-border-line'}`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {activeTrend.length === 0 ? (
                <p className="font-body text-body-sm text-muted-text py-md">
                  No confirmed bookings in this period yet.
                </p>
              ) : (
                <div className="flex flex-col gap-xs max-h-[280px] overflow-y-auto pr-xs">
                  {activeTrend.map((pt) => (
                    <div key={pt.period} className="grid grid-cols-12 gap-xs items-center text-caption tabular-nums">
                      <span className="col-span-3 sm:col-span-2 text-muted-text">{pt.period}</span>
                      <div className="col-span-6 sm:col-span-7 h-4 rounded-full bg-page-bg overflow-hidden">
                        <div className="h-full rounded-full bg-electric-purple" style={{ width: `${Math.max(4, Math.round((pt.bookings / maxTrendBookings) * 100))}%` }} />
                      </div>
                      <span className="col-span-3 text-right font-label">
                        {pt.bookings} ({formatInrRaw(pt.grossSubtotalInr)})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Peaks & Slow Periods */}
            <div className="lg:col-span-4 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
              <h2 className="font-headline text-title-md text-main-text">Booking Peaks &amp; Slow Windows</h2>
              <div className="flex flex-col gap-xs text-caption">
                <div className="p-xs rounded bg-success/10 border border-success/30">
                  <span className="text-muted-text block">Peak Booking Day</span>
                  <strong>{summary.peaks.peakDay || 'Insufficient data'}</strong>
                </div>
                <div className="p-xs rounded bg-warning/10 border border-warning/30">
                  <span className="text-muted-text block">Slowest Booking Day</span>
                  <strong>{summary.peaks.slowDay || 'Insufficient data'}</strong>
                </div>
                <div className="p-xs rounded bg-purple-light/50 border border-electric-purple/25">
                  <span className="text-muted-text block">Peak Time Window (IST)</span>
                  <strong>{summary.peaks.peakHourWindow || 'Insufficient data'}</strong>
                </div>
                <div className="p-xs rounded bg-page-bg border border-border-line">
                  <span className="text-muted-text block">Cancellation / Refund Rate</span>
                  <strong className="tabular-nums">{summary.overview.cancellationRatePct}%</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Privacy-Safe Audience Insights */}
          <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <div className="flex flex-wrap items-center justify-between gap-xs">
              <h2 className="font-headline text-title-md text-main-text">
                Privacy-Safe Audience Insights
              </h2>
              <span className="px-xs py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm">
                k ≥ {summary.audience.minCohortSize} Cohort Protection • Zero PII
              </span>
            </div>
            <p className="font-body text-caption text-muted-text">{summary.audience.privacyNote}</p>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-xs text-caption">
              <div className="p-xs rounded bg-page-bg border border-border-line">
                <span className="text-muted-text block">Unique Buyers</span>
                <strong className="tabular-nums">{summary.audience.repeatBehavior.identifiedBuyers}</strong>
              </div>
              <div className="p-xs rounded bg-page-bg border border-border-line">
                <span className="text-muted-text block">One-Time / Repeat</span>
                <strong className="tabular-nums">{summary.audience.repeatBehavior.oneTimeBuyers} / {summary.audience.repeatBehavior.repeatBuyers}</strong>
              </div>
              <div className="p-xs rounded bg-page-bg border border-border-line">
                <span className="text-muted-text block">Avg / Customer</span>
                <strong className="tabular-nums">{summary.audience.repeatBehavior.avgBookingsPerCustomer}</strong>
              </div>
              <div className="p-xs rounded bg-page-bg border border-border-line">
                <span className="text-muted-text block">Guest Bookings</span>
                <strong className="tabular-nums">{summary.audience.repeatBehavior.guestConfirmedBookings}</strong>
              </div>
              <div className="p-xs rounded bg-page-bg border border-border-line">
                <span className="text-muted-text block">Repeat Rate</span>
                <strong className="tabular-nums">
                  {summary.audience.repeatBehavior.repeatRatePct !== null
                    ? `${summary.audience.repeatBehavior.repeatRatePct}%`
                    : `Hidden (<${summary.audience.minCohortSize})`}
                </strong>
              </div>
            </div>

            {/* Audience Segments */}
            {summary.audience.segments?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-xs text-caption">
                {summary.audience.segments.map((seg) => (
                  <div key={seg.key} className="p-xs rounded bg-page-bg border border-border-line flex flex-col gap-micro">
                    <div className="flex items-center justify-between gap-micro">
                      <strong className="font-label text-main-text">{seg.name}</strong>
                      {seg.overlapping && (
                        <span className="text-[10px] px-1 rounded bg-purple-light text-electric-purple">Overlap</span>
                      )}
                    </div>
                    <strong className="font-headline text-title-md tabular-nums">
                      {seg.suppressed
                        ? `<${summary.audience.minCohortSize}`
                        : seg.count ?? 0}
                      {seg.pct !== null && !seg.suppressed && (
                        <span className="text-caption font-normal text-muted-text ml-micro">({seg.pct}%)</span>
                      )}
                    </strong>
                    <span className="text-[11px] text-muted-text">{seg.definition}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Category Interests (Unique Customers vs Bookings) */}
            {summary.audience.categoryInterestDetails?.length > 0 && (
              <div className="overflow-x-auto pt-xs">
                <span className="font-label text-label-sm text-muted-text block mb-micro">
                  Event Category Interests (Unique Customers vs. Bookings)
                </span>
                <table className="w-full text-left border-collapse text-caption tabular-nums">
                  <thead>
                    <tr className="border-b border-border-line text-muted-text">
                      <th className="py-xs pr-xs">Category</th>
                      <th className="py-xs pr-xs">Confirmed Bookings</th>
                      <th className="py-xs pr-xs">Unique Customers</th>
                      <th className="py-xs pr-xs">Repeat Buyers</th>
                      <th className="py-xs">Repeat %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.audience.categoryInterestDetails.map((c) => (
                      <tr key={c.category} className="border-b border-border-line/60">
                        <td className="py-xs pr-xs font-label">{c.category}</td>
                        <td className="py-xs pr-xs">{c.confirmedBookings}</td>
                        <td className="py-xs pr-xs">{c.suppressed ? `Suppressed (<${summary.audience.minCohortSize})` : c.uniqueCustomers}</td>
                        <td className="py-xs pr-xs">{c.suppressed ? '—' : c.repeatCustomers}</td>
                        <td className="py-xs">{c.repeatPct !== null ? `${c.repeatPct}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-sm text-caption">
              {[
                { title: 'Top Cities', items: summary.audience.cities },
                { title: 'Lead-Time Pattern', items: summary.audience.leadTimes },
                { title: 'Acquisition Sources', items: summary.audience.acquisitionSources },
              ].map((grp) => (
                <div key={grp.title} className="p-sm rounded bg-page-bg border border-border-line flex flex-col gap-micro">
                  <strong className="font-label text-main-text">{grp.title}</strong>
                  {grp.items.length === 0 ? (
                    <span className="text-muted-text">No verified records yet.</span>
                  ) : (
                    grp.items.map((b) => (
                      <div key={b.label} className="flex justify-between gap-xs">
                        <span className={b.suppressed ? 'text-muted-text italic' : ''}>{b.label}</span>
                        <span className="tabular-nums font-label">{b.count} ({b.pct}%)</span>
                      </div>
                    ))
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Event & Category Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
            <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm overflow-x-auto">
              <h2 className="font-headline text-title-md text-main-text">Event Performance</h2>
              {summary.eventPerformance.length === 0 ? (
                <p className="text-caption text-muted-text">No events found.</p>
              ) : (
                <table className="w-full text-left border-collapse text-caption tabular-nums">
                  <thead>
                    <tr className="border-b border-border-line text-muted-text">
                      <th className="py-xs pr-xs">Event</th>
                      <th className="py-xs pr-xs">Confirmed</th>
                      <th className="py-xs pr-xs">Rem. Cap</th>
                      <th className="py-xs">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.eventPerformance.map((ev) => (
                      <tr key={ev.eventId} className="border-b border-border-line/60">
                        <td className="py-xs pr-xs font-label">
                          <span>{ev.title}</span>
                          {ev.highlight === 'TOP_PERFORMER' && (
                            <span className="ml-micro px-1.5 py-0.5 rounded-full bg-success/15 text-success text-[10px]">Top</span>
                          )}
                          {ev.highlight === 'NEAR_CAPACITY' && (
                            <span className="ml-micro px-1.5 py-0.5 rounded-full bg-electric-purple/15 text-electric-purple text-[10px]">Near Cap</span>
                          )}
                          {ev.highlight === 'SLOW_ACTIVITY' && (
                            <span className="ml-micro px-1.5 py-0.5 rounded-full bg-warning/15 text-warning text-[10px]">Slow</span>
                          )}
                        </td>
                        <td className="py-xs pr-xs">{ev.confirmedBookings}</td>
                        <td className="py-xs pr-xs">{ev.remainingCapacity}</td>
                        <td className="py-xs font-semibold">{formatInrRaw(ev.grossSubtotalInr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm overflow-x-auto">
              <h2 className="font-headline text-title-md text-main-text">Ticket Category Performance</h2>
              {summary.categoryTierPerformance.length === 0 ? (
                <p className="text-caption text-muted-text">No ticket categories found.</p>
              ) : (
                <table className="w-full text-left border-collapse text-caption tabular-nums">
                  <thead>
                    <tr className="border-b border-border-line text-muted-text">
                      <th className="py-xs pr-xs">Tier</th>
                      <th className="py-xs pr-xs">Sold / Cap</th>
                      <th className="py-xs pr-xs">Fill %</th>
                      <th className="py-xs">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.categoryTierPerformance.map((t) => (
                      <tr key={t.name} className="border-b border-border-line/60">
                        <td className="py-xs pr-xs font-label">{t.name}</td>
                        <td className="py-xs pr-xs">{t.sold} / {t.capacity}</td>
                        <td className="py-xs pr-xs">{t.fillPct}%</td>
                        <td className="py-xs font-semibold">{formatInrRaw(t.revenueInr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* AI Insights Narrative */}
          <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <div className="flex flex-wrap items-center justify-between gap-xs">
              <h2 className="font-headline text-title-md text-main-text">AI Insights &amp; Recommended Actions</h2>
              <span className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm tabular-nums">
                {status ? (status.configured ? `${status.remainingToday}/${status.dailyLimit} AI calls left today` : 'Metrics ready • AI key not set') : ''}
              </span>
            </div>

            {unconfigured && (
              <div className="p-sm rounded-md bg-purple-light/60 border border-electric-purple/30 text-caption text-main-text">
                <strong className="text-electric-purple">AI Provider Not Configured:</strong> Set <code>GEMINI_API_KEY</code> (or <code>OPENAI_API_KEY</code>) on the server for narrative explanations. All verified metrics above work without an AI key.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-xs">
              <button
                type="button"
                disabled={aiLoading || unconfigured || !summary.hasData}
                onClick={runAiExplain}
                className="min-h-[42px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition disabled:opacity-50 inline-flex items-center gap-xs"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {aiLoading ? 'progress_activity' : 'auto_awesome'}
                </span>
                {aiLoading ? 'Analyzing anonymized summary...' : 'Generate AI Insights'}
              </button>
              <Link
                to="/organizer/content-studio"
                className="min-h-[42px] px-sm rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-sm inline-flex items-center gap-micro hover:border-electric-purple"
              >
                Promote in AI Content Studio
              </Link>
              <Link
                to="/organizer/pricing-advisor"
                className="min-h-[42px] px-sm rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-sm inline-flex items-center gap-micro hover:border-electric-purple"
              >
                Review in AI Pricing Advisor
              </Link>
            </div>

            {aiError && !unconfigured && (
              <p role="alert" className="font-label text-label-sm text-error">{aiError}</p>
            )}

            {aiResult && (
              <div className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-sm text-body-sm">
                <p className="font-headline text-title-md text-main-text">{aiResult.data.summaryHeadline}</p>

                {Array.isArray(aiResult.data.insights) && aiResult.data.insights.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-xs">
                    {aiResult.data.insights
                      .filter((ins) => !dismissedTitles.includes(ins.title))
                      .map((ins) => (
                        <div key={ins.title} className="p-sm rounded-md bg-card-surface border border-border-line flex flex-col gap-micro text-caption">
                          <div className="flex flex-wrap items-center justify-between gap-micro">
                            <span className="font-label text-[10px] uppercase text-electric-purple">{ins.category.replace(/_/g, ' ')}</span>
                            <div className="flex gap-micro">
                              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-label ${
                                ins.priority === 'HIGH' ? 'bg-error/15 text-error' : ins.priority === 'LOW' ? 'bg-page-bg text-muted-text' : 'bg-warning/15 text-warning'
                              }`}>
                                {ins.priority}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-purple-light text-electric-purple">
                                {ins.confidence.replace(/_/g, ' ')}
                              </span>
                            </div>
                          </div>
                          <strong className="font-body text-body-sm text-main-text">{ins.title}</strong>
                          <p className="text-main-text">{ins.explanation}</p>
                          <p className="text-muted-text"><strong>Evidence:</strong> {ins.supportingMetric}{ins.dateRange ? ` • ${ins.dateRange}` : ''}</p>
                          {ins.reason && <p className="text-muted-text"><strong>Why it matters:</strong> {ins.reason}</p>}
                          {ins.suggestedAction && <p className="text-electric-purple"><strong>Suggested Action (AI):</strong> {ins.suggestedAction}</p>}
                          {ins.expectedBenefit && <p className="text-success"><strong>Expected Benefit (Not Guaranteed):</strong> {ins.expectedBenefit}</p>}
                          <div className="flex gap-xs mt-micro pt-micro border-t border-border-line/60">
                            <button
                              type="button"
                              onClick={() => {
                                setSavedInsights((prev) => {
                                  const next = [ins, ...prev.filter((x) => x.title !== ins.title)].slice(0, 10);
                                  try { localStorage.setItem('eg_insights_saved_v1', JSON.stringify(next)); } catch {}
                                  return next;
                                });
                              }}
                              className="text-electric-purple font-label hover:underline"
                            >
                              Save Insight
                            </button>
                            <button
                              type="button"
                              onClick={() => setDismissedTitles((prev) => [...prev, ins.title])}
                              className="text-muted-text hover:text-error"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {aiResult.data.keyFindings.length > 0 && (
                  <div>
                    <strong className="text-caption uppercase text-muted-text">Key Findings</strong>
                    <ul className="list-disc pl-sm mt-micro text-caption flex flex-col gap-micro">
                      {aiResult.data.keyFindings.map((f, i) => <li key={i}>{f}</li>)}
                    </ul>
                  </div>
                )}
                {aiResult.data.attentionAreas.length > 0 && (
                  <div>
                    <strong className="text-caption uppercase text-warning">Attention Areas</strong>
                    <ul className="list-disc pl-sm mt-micro text-caption flex flex-col gap-micro">
                      {aiResult.data.attentionAreas.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  </div>
                )}
                {aiResult.data.recommendedActions.length > 0 && (
                  <div>
                    <strong className="text-caption uppercase text-electric-purple">Recommended Actions (Optional — Advisory Only)</strong>
                    <ul className="list-disc pl-sm mt-micro text-caption flex flex-col gap-micro">
                      {aiResult.data.recommendedActions.map((r, i) => <li key={i}>{r}</li>)}
                    </ul>
                  </div>
                )}
                {aiResult.data.dataLimitations.length > 0 && (
                  <div>
                    <strong className="text-caption uppercase text-muted-text">Data Limitations</strong>
                    <ul className="list-disc pl-sm mt-micro text-caption text-muted-text flex flex-col gap-micro">
                      {aiResult.data.dataLimitations.map((l, i) => <li key={i}>{l}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {savedInsights.length > 0 && (
              <div className="pt-sm border-t border-border-line flex flex-col gap-xs text-caption">
                <div className="flex justify-between items-center">
                  <strong className="uppercase text-muted-text">Saved Insights ({savedInsights.length})</strong>
                  <button
                    type="button"
                    onClick={() => {
                      setSavedInsights([]);
                      try { localStorage.removeItem('eg_insights_saved_v1'); } catch {}
                    }}
                    className="text-muted-text hover:text-error"
                  >
                    Clear All
                  </button>
                </div>
                {savedInsights.map((s) => (
                  <div key={s.title} className="p-xs rounded bg-page-bg border border-border-line flex justify-between gap-xs">
                    <div>
                      <strong>{s.title}</strong> — <span className="text-muted-text">{s.supportingMetric}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSavedInsights((prev) => {
                          const next = prev.filter((x) => x.title !== s.title);
                          try { localStorage.setItem('eg_insights_saved_v1', JSON.stringify(next)); } catch {}
                          return next;
                        });
                      }}
                      className="text-muted-text hover:text-error"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </OrganizerLayout>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

interface AiStatusResp {
  configured: boolean;
  provider: string;
  model: string | null;
  dailyLimit: number;
  rateLimitPerMinute: number;
  usedToday: number;
  remainingToday: number;
}

interface ForecastScenario {
  key: 'conservative' | 'expected' | 'optimistic';
  label: string;
  bookingPct: number;
  projectedTotalTickets: number;
  projectedAdditionalTickets: number;
  projectedGrossRevenueInr: number;
  estimatedCommissionInr: number;
  gstOnCommissionInr: number;
  tdsInr: number;
  refundDeductionsInr: number;
  estimatedNetPayoutInr: number;
  estimatedNetAfterCostsInr: number | null;
  basisNote: string;
}

interface RevenueForecast {
  scope: 'EVENT' | 'PORTFOLIO';
  eventId: string | null;
  eventTitle: string;
  eventCategory: string | null;
  eventCity: string | null;
  eventStatus: string | null;
  generatedAt: string;
  isFullyBooked: boolean;
  remainingPotential: {
    remainingTickets: number;
    avgRemainingTierPriceInr: number;
    maxAdditionalRevenueInr: number;
    maxPossibleGrossRevenueInr: number;
  };
  bookingTrend: 'ACCELERATING' | 'STEADY' | 'SLOWING' | 'INSUFFICIENT_DATA';
  salesProgress: Array<{
    stage: string;
    label: string;
    daysFromNow: number;
    projectedTotalTickets: number;
    projectedGrossRevenueInr: number;
    sellThroughPct: number;
  }>;
  backtest: {
    sampleCount: number;
    meanAbsoluteErrorTickets: number;
    meanAbsolutePctError: number | null;
    note: string;
  } | null;
  methodology: {
    approach: string;
    description: string;
    mlModelUsed: boolean;
    mlJustification: string;
  };
  demoMode: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  feeRates: {
    commissionPercent: number;
    gstOnCommissionPercent: number;
    tdsPercent: number;
  };
  totalCostInr: number | null;
  breakEvenTickets: number | null;
  actuals: {
    confirmedBookingsCount: number;
    refundedBookingsCount: number;
    pendingBookingsCount: number;
    cancelledBookingsCount: number;
    actualTicketsSold: number;
    totalCapacity: number;
    remainingCapacity: number;
    sellThroughPct: number;
    actualGrossSalesInr: number;
    capturedPaymentsInr: number;
    pendingPipelineInr: number;
    failedPaymentsInr: number;
    commissionInr: number;
    gstOnCommissionInr: number;
    tdsInr: number;
    refundClawbacksInr: number;
    realizedNetRevenueInr: number;
    weightedAvgRealizedTicketPriceInr: number;
  };
  pacing: {
    distinctBookingDays: number;
    elapsedDays: number;
    daysRemaining: number | null;
    avgDailyTickets: number | null;
    recent7DayDailyTickets: number | null;
    historicalCategorySellThroughPct: number | null;
    historicalCategoryEventsCount: number;
  };
  projectionBasis: 'EVENT_VELOCITY' | 'CATEGORY_HISTORY' | 'ORGANIZER_ASSUMPTION' | 'INSUFFICIENT_DATA';
  confidence: 'INSUFFICIENT_DATA' | 'LOW' | 'MEDIUM' | 'HIGH';
  confidenceReason: string;
  scenarios: ForecastScenario[];
  assumptions: string[];
  limitations: string[];
  disclaimer: string;
}

interface RevenueAnalytics {
  metrics: {
    totalTicketsSold: number;
    totalTicketsRemaining: number;
    totalCapacity: number;
    actualRevenueCollectedInr: number;
    grossBookingValueInr: number;
    realizedNetRevenueInr: number;
    expectedFinalGrossRevenueInr: number;
    expectedFinalNetPayoutInr: number;
    expectedRemainingRevenueInr: number;
    estimatedRevenueGrowthPct: number | null;
    ticketSalesProgressPct: number;
    eventCapacityUtilizationPct: number;
    bookingTrend: string;
    isFullyBooked: boolean;
  };
  comparisons: {
    scenarioDeltas: {
      expectedVsConservativeGrossInr: number;
      expectedVsConservativePct: number | null;
      optimisticVsExpectedGrossInr: number;
      optimisticVsExpectedPct: number | null;
      ticketSpreadConservativeToOptimistic: number;
    };
  };
  scenarioExplanations: Array<{
    key: 'conservative' | 'expected' | 'optimistic';
    label: string;
    summary: string;
    influencingFactors: string[];
    missingOrInsufficientData: string[];
    disclaimer: string;
  }>;
  charts: {
    scenarioComparison: Array<{
      key: 'actual' | 'conservative' | 'expected' | 'optimistic';
      label: string;
      seriesType: 'ACTUAL' | 'PREDICTED';
      tickets: number;
      grossRevenueInr: number;
      netPayoutInr: number;
    }>;
    actualVsPredicted: Array<{
      label: string;
      actualInr: number;
      predictedInr: number;
      gapInr: number;
    }>;
    salesTrend: Array<{
      stage: string;
      label: string;
      daysFromNow: number;
      projectedTotalTickets: number;
      projectedGrossRevenueInr: number;
      sellThroughPct: number;
    }>;
    categoryBreakdown: Array<{
      tierName: string;
      ticketsSold: number;
      remainingTickets: number;
      realizedRevenueInr: number;
      sellThroughPct: number;
    }>;
  };
}

interface EventRevenueRow {
  eventId: string;
  title: string;
  category: string;
  city: string;
  status: string;
  hasBookings: boolean;
  confirmedTicketsSold: number;
  totalCapacity: number;
  sellThroughPct: number;
  grossBookingValueInr: number;
  actualCollectedRevenueInr: number;
  refundAdjustmentInr: number;
  incompletePaymentsCount: number;
  bookingConversionPct: number | null;
}

interface AiInsightData {
  executiveSummary: string;
  scenarioCommentary: {
    conservative: string;
    expected: string;
    optimistic: string;
  };
  keyAssumptions: string[];
  confidenceNotes: string[];
  risks: string[];
  recommendedActions: Array<{
    title: string;
    reason: string;
    impactArea: 'PRICING' | 'MARKETING' | 'INVENTORY' | 'COSTS';
  }>;
}

interface ExplainResp {
  ok: true;
  provider: string;
  model: string;
  data: AiInsightData;
  cacheHit: boolean;
  quota: AiStatusResp;
  forecast: RevenueForecast;
}

const CONFIDENCE_STYLES: Record<RevenueForecast['confidence'], string> = {
  HIGH: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  MEDIUM: 'bg-amber-50 text-amber-800 border-amber-200',
  LOW: 'bg-orange-50 text-orange-800 border-orange-200',
  INSUFFICIENT_DATA: 'bg-slate-100 text-slate-700 border-slate-200',
};

const TREND_LABELS: Record<RevenueForecast['bookingTrend'], { label: string; style: string }> = {
  ACCELERATING: { label: 'Accelerating Pace', style: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  STEADY: { label: 'Steady Pace', style: 'bg-blue-50 text-blue-800 border-blue-200' },
  SLOWING: { label: 'Slowing Pace', style: 'bg-orange-50 text-orange-800 border-orange-200' },
  INSUFFICIENT_DATA: { label: 'Limited Trend Data', style: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export function AiRevenuePredictorPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [status, setStatus] = useState<AiStatusResp | null>(null);

  // Controls
  const [selectedEventId, setSelectedEventId] = useState('');
  const [totalCostInput, setTotalCostInput] = useState('');
  const [excludeDemo, setExcludeDemo] = useState<boolean>(true);
  const [conservativePct, setConservativePct] = useState('');
  const [expectedPct, setExpectedPct] = useState('');
  const [optimisticPct, setOptimisticPct] = useState('');

  // Backend data state
  const [forecast, setForecast] = useState<RevenueForecast | null>(null);
  const [analytics, setAnalytics] = useState<RevenueAnalytics | null>(null);
  const [eventRows, setEventRows] = useState<EventRevenueRow[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState('');

  // AI narrative state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiInsight, setAiInsight] = useState<ExplainResp | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<'up' | 'down' | null>(null);

  const buildPayload = useCallback(() => {
    const overrides: Record<string, number> = {};
    if (conservativePct.trim() !== '') overrides.conservativePct = Number(conservativePct);
    if (expectedPct.trim() !== '') overrides.expectedPct = Number(expectedPct);
    if (optimisticPct.trim() !== '') overrides.optimisticPct = Number(optimisticPct);

    return {
      eventId: selectedEventId || undefined,
      totalCostInr: totalCostInput.trim() !== '' ? Number(totalCostInput) : undefined,
      excludeDemo,
      overrides: Object.keys(overrides).length > 0 ? overrides : undefined,
    };
  }, [selectedEventId, totalCostInput, excludeDemo, conservativePct, expectedPct, optimisticPct]);

  const buildQueryString = useCallback(
    (includeOverrides: boolean) => {
      const qs = new URLSearchParams();
      if (selectedEventId) qs.set('eventId', selectedEventId);
      qs.set('excludeDemo', String(excludeDemo));
      if (includeOverrides) {
        if (totalCostInput.trim() !== '') qs.set('totalCostInr', totalCostInput.trim());
        if (conservativePct.trim() !== '') qs.set('conservativePct', conservativePct.trim());
        if (expectedPct.trim() !== '') qs.set('expectedPct', expectedPct.trim());
        if (optimisticPct.trim() !== '') qs.set('optimisticPct', optimisticPct.trim());
      }
      return qs.toString();
    },
    [selectedEventId, excludeDemo, totalCostInput, conservativePct, expectedPct, optimisticPct]
  );

  const loadAllData = useCallback(async () => {
    setLoadingData(true);
    setLoadError('');
    setAiInsight(null);
    setAiError('');
    setFeedbackSent(null);
    try {
      const analyticsQs = buildQueryString(true);
      const dataQs = buildQueryString(false);
      const [fcResp, anResp, dtResp] = await Promise.all([
        apiFetch<{ ok: true; forecast: RevenueForecast }>('/organizer/revenue-predictor/forecast', {
          method: 'POST',
          body: JSON.stringify(buildPayload()),
        }),
        apiFetch<{ ok: true; analytics: RevenueAnalytics }>(
          `/organizer/revenue-predictor/analytics?${analyticsQs}`
        ),
        apiFetch<{ ok: true; data: { events: EventRevenueRow[] } }>(
          `/organizer/revenue-predictor/data?${dataQs}&page=1&limit=20`
        ),
      ]);
      setForecast(fcResp.forecast);
      setAnalytics(anResp.analytics);
      setEventRows(Array.isArray(dtResp.data?.events) ? dtResp.data.events : []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load revenue predictor data.');
      setForecast(null);
      setAnalytics(null);
      setEventRows([]);
    } finally {
      setLoadingData(false);
    }
  }, [buildPayload, buildQueryString]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [dash, st] = await Promise.all([
          apiFetch<{ events: EventDoc[] }>('/organizer/dashboard'),
          apiFetch<AiStatusResp>('/organizer/revenue-predictor/status').catch(() => null),
        ]);
        if (!active) return;
        setEvents(Array.isArray(dash.events) ? dash.events : []);
        if (st) setStatus(st);
      } catch {
        if (!active) return;
        setEvents([]);
      } finally {
        if (active) setLoadingEvents(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!loadingEvents) {
      void loadAllData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingEvents, selectedEventId, excludeDemo]);

  async function handleGenerateAiInsight() {
    setAiLoading(true);
    setAiError('');
    setFeedbackSent(null);
    try {
      const resp = await apiFetch<ExplainResp>('/organizer/revenue-predictor/explain', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setAiInsight(resp);
      setForecast(resp.forecast);
      setStatus(resp.quota);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate AI explanation.');
    } finally {
      setAiLoading(false);
    }
  }

  async function sendFeedback(helpful: boolean) {
    setFeedbackSent(helpful ? 'up' : 'down');
    await apiFetch('/organizer/revenue-predictor/feedback', {
      method: 'POST',
      body: JSON.stringify({ helpful }),
    }).catch(() => {});
  }

  const maxScenarioGross = analytics
    ? Math.max(1, ...analytics.charts.scenarioComparison.map((s) => s.grossRevenueInr))
    : 1;
  const maxAvpValue = analytics
    ? Math.max(1, ...analytics.charts.actualVsPredicted.map((r) => Math.max(r.actualInr, r.predictedInr)))
    : 1;
  const maxCatRev = analytics
    ? Math.max(1, ...analytics.charts.categoryBreakdown.map((c) => c.realizedRevenueInr))
    : 1;

  return (
    <OrganizerLayout>
      <div className="max-w-7xl mx-auto flex flex-col gap-lg pb-xl overflow-x-hidden">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-start md:justify-between gap-md">
          <div>
            <div className="inline-flex items-center gap-xs px-sm py-xxs rounded-full bg-brand-primary/10 text-brand-primary text-xs font-semibold mb-xs">
              <span className="material-symbols-outlined text-[15px]">trending_up</span>
              AI 5 • Revenue Predictor
            </div>
            <h1 className="text-h1 font-extrabold text-text-primary tracking-tight">
              AI Revenue Predictor
            </h1>
            <p className="text-sm text-text-secondary mt-xxs max-w-2xl">
              Verified booking metrics, statistical Conservative / Expected / Optimistic forecasts,
              visual revenue analytics, and grounded AI risk explanations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-xs shrink-0">
            {status && (
              <span
                className={`inline-flex items-center gap-1 px-sm py-1 rounded-full text-xs font-semibold border ${
                  status.configured
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">
                  {status.configured ? 'check_circle' : 'info'}
                </span>
                {status.configured
                  ? `AI Ready • ${status.remainingToday}/${status.dailyLimit} left today`
                  : 'AI Narrative Unconfigured'}
              </span>
            )}
            <Link
              to="/organizer/pricing-advisor"
              className="px-sm py-1.5 rounded-md border border-border-line bg-white text-xs font-semibold text-text-primary hover:bg-bg-soft transition"
            >
              Pricing Advisor
            </Link>
            <Link
              to="/organizer/insights"
              className="px-sm py-1.5 rounded-md border border-border-line bg-white text-xs font-semibold text-text-primary hover:bg-bg-soft transition"
            >
              AI Insights
            </Link>
          </div>
        </header>

        {/* Controls */}
        <section className="rounded-xl border border-border-line bg-white p-md md:p-lg shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-md items-end">
            <div className="lg:col-span-2">
              <label htmlFor="rp-event" className="block text-xs font-semibold text-text-secondary mb-xxs">
                Forecast Scope
              </label>
              <select
                id="rp-event"
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
                disabled={loadingEvents}
                className="w-full h-10 px-sm rounded-md border border-border-line bg-white text-sm text-text-primary"
              >
                <option value="">All My Events (Portfolio)</option>
                {events.map((ev) => {
                  const id = ev._id || (ev as unknown as { id?: string }).id || '';
                  return (
                    <option key={id} value={id}>
                      {ev.title} ({ev.city} • {ev.status})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label htmlFor="rp-cost" className="block text-xs font-semibold text-text-secondary mb-xxs">
                Event Cost (₹, optional)
              </label>
              <input
                id="rp-cost"
                type="number"
                min={0}
                placeholder="e.g. 50000"
                value={totalCostInput}
                onChange={(e) => setTotalCostInput(e.target.value)}
                className="w-full h-10 px-sm rounded-md border border-border-line bg-white text-sm text-text-primary"
              />
            </div>

            <div className="flex items-center h-10">
              <label className="inline-flex items-center gap-xs text-xs font-medium text-text-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={excludeDemo}
                  onChange={(e) => setExcludeDemo(e.target.checked)}
                  className="rounded border-border-line text-brand-primary focus:ring-brand-primary"
                />
                Exclude demo bookings
              </label>
            </div>

            <button
              type="button"
              onClick={() => void loadAllData()}
              disabled={loadingData}
              className="h-10 px-md rounded-md bg-brand-primary text-white text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition cursor-pointer"
            >
              {loadingData ? 'Refreshing...' : 'Refresh Forecast'}
            </button>
          </div>

          <div className="mt-md pt-md border-t border-border-line/70">
            <div className="text-xs font-semibold text-text-secondary mb-xs">
              Optional Target Sell-Through Overrides (%) — leave blank to use verified booking velocity
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-sm max-w-xl">
              <div>
                <label htmlFor="rp-cons" className="block text-[11px] text-text-secondary mb-xxs">
                  Conservative %
                </label>
                <input
                  id="rp-cons"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Auto"
                  value={conservativePct}
                  onChange={(e) => setConservativePct(e.target.value)}
                  className="w-full h-9 px-sm rounded-md border border-border-line text-sm"
                />
              </div>
              <div>
                <label htmlFor="rp-exp" className="block text-[11px] text-text-secondary mb-xxs">
                  Expected %
                </label>
                <input
                  id="rp-exp"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Auto"
                  value={expectedPct}
                  onChange={(e) => setExpectedPct(e.target.value)}
                  className="w-full h-9 px-sm rounded-md border border-border-line text-sm"
                />
              </div>
              <div>
                <label htmlFor="rp-opt" className="block text-[11px] text-text-secondary mb-xxs">
                  Optimistic %
                </label>
                <input
                  id="rp-opt"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Auto"
                  value={optimisticPct}
                  onChange={(e) => setOptimisticPct(e.target.value)}
                  className="w-full h-9 px-sm rounded-md border border-border-line text-sm"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Error State with Retry */}
        {loadError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-md py-sm text-sm text-red-800 flex flex-wrap items-center justify-between gap-sm"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadAllData()}
              className="px-sm py-1 rounded border border-red-300 bg-white text-xs font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {loadingData && !forecast && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-md animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-56 rounded-xl bg-border-line/50" />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loadingEvents && !loadingData && !loadError && events.length === 0 && (
          <section className="rounded-xl border border-border-line bg-white p-xl text-center">
            <span className="material-symbols-outlined text-4xl text-text-secondary">event_busy</span>
            <h2 className="text-base font-bold text-text-primary mt-xs">No events found yet</h2>
            <p className="text-xs text-text-secondary mt-xxs mb-md">
              Create your first event to start tracking verified bookings and revenue forecasts.
            </p>
            <Link
              to="/organizer/create-event"
              className="inline-flex px-md py-2 rounded-md bg-brand-primary text-white text-xs font-semibold hover:opacity-90"
            >
              Create Event
            </Link>
          </section>
        )}

        {/* Main Content */}
        {forecast && analytics && (
          <>
            {/* Confidence, Trend & Sold-Out Banner */}
            <section
              className={`rounded-xl border px-md py-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-sm ${CONFIDENCE_STYLES[forecast.confidence]}`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-xs text-xs font-bold uppercase tracking-wide">
                  <span>Reliability: {forecast.confidence.replace('_', ' ')}</span>
                  <span>•</span>
                  <span>Basis: {forecast.projectionBasis.replace('_', ' ')}</span>
                  <span className={`px-2 py-0.5 rounded border normal-case font-semibold ${TREND_LABELS[forecast.bookingTrend].style}`}>
                    {TREND_LABELS[forecast.bookingTrend].label}
                  </span>
                  {forecast.isFullyBooked && (
                    <span className="px-2 py-0.5 rounded bg-emerald-700 text-white">Sold Out</span>
                  )}
                  {forecast.demoMode.hasDemoRecords && !forecast.demoMode.excludeDemoApplied && (
                    <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950">Includes Demo Data</span>
                  )}
                  {forecast.demoMode.excludeDemoApplied && forecast.demoMode.demoRecordsExcludedCount > 0 && (
                    <span className="px-2 py-0.5 rounded bg-white/80 text-slate-800">
                      {forecast.demoMode.demoRecordsExcludedCount} demo excluded
                    </span>
                  )}
                </div>
                <p className="text-xs mt-xxs opacity-90">{forecast.confidenceReason}</p>
              </div>
              {forecast.breakEvenTickets !== null && (
                <div className="text-xs font-semibold shrink-0 bg-white/70 px-sm py-1 rounded-md border border-current/15">
                  Break-even: {forecast.breakEvenTickets.toLocaleString('en-IN')} tickets
                </div>
              )}
            </section>

            {/* KPI Row */}
            <section>
              <h2 className="text-sm font-bold text-text-primary mb-xs flex items-center gap-xs">
                <span className="material-symbols-outlined text-[18px] text-brand-primary">verified</span>
                Verified Actuals vs. Predicted Outlook — {forecast.eventTitle}
              </h2>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-sm">
                <div className="rounded-xl border border-border-line bg-white p-md">
                  <div className="text-xs text-text-secondary">Actual Revenue Collected</div>
                  <div className="text-xl font-extrabold text-text-primary mt-xxs">
                    {formatInrRaw(analytics.metrics.actualRevenueCollectedInr)}
                  </div>
                  <div className="text-[11px] text-text-secondary mt-xxs">
                    Gross: {formatInrRaw(analytics.metrics.grossBookingValueInr)} • Net: {formatInrRaw(analytics.metrics.realizedNetRevenueInr)}
                  </div>
                </div>
                <div className="rounded-xl border border-brand-primary/30 bg-brand-primary/[0.03] p-md">
                  <div className="text-xs text-brand-primary font-semibold">Predicted Final Gross (Est.)</div>
                  <div className="text-xl font-extrabold text-text-primary mt-xxs">
                    {formatInrRaw(analytics.metrics.expectedFinalGrossRevenueInr)}
                  </div>
                  <div className="text-[11px] text-text-secondary mt-xxs">
                    {analytics.metrics.estimatedRevenueGrowthPct !== null
                      ? `+${analytics.metrics.estimatedRevenueGrowthPct}% est. growth`
                      : `Est. remaining: ${formatInrRaw(analytics.metrics.expectedRemainingRevenueInr)}`}
                  </div>
                </div>
                <div className="rounded-xl border border-border-line bg-white p-md">
                  <div className="text-xs text-text-secondary">Tickets Sold / Remaining</div>
                  <div className="text-xl font-extrabold text-text-primary mt-xxs">
                    {analytics.metrics.totalTicketsSold.toLocaleString('en-IN')}
                    <span className="text-sm font-medium text-text-secondary">
                      {' '}/ {analytics.metrics.totalCapacity.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="text-[11px] text-text-secondary mt-xxs">
                    {analytics.metrics.totalTicketsRemaining.toLocaleString('en-IN')} left • {analytics.metrics.eventCapacityUtilizationPct}% utilized
                  </div>
                </div>
                <div className="rounded-xl border border-border-line bg-white p-md">
                  <div className="text-xs text-text-secondary">Pending Pipeline (Excluded)</div>
                  <div className="text-xl font-extrabold text-text-primary mt-xxs">
                    {formatInrRaw(forecast.actuals.pendingPipelineInr)}
                  </div>
                  <div className="text-[11px] text-text-secondary mt-xxs">
                    Refunds: {formatInrRaw(forecast.actuals.refundClawbacksInr)} • {forecast.pacing.distinctBookingDays} day(s)
                  </div>
                </div>
              </div>
            </section>

            {/* 3 Scenario Cards */}
            <section>
              <div className="flex flex-wrap items-center justify-between gap-xs mb-xs">
                <h2 className="text-sm font-bold text-text-primary flex items-center gap-xs">
                  <span className="material-symbols-outlined text-[18px] text-brand-primary">stacked_line_chart</span>
                  Three Revenue Scenarios (Estimates Only)
                </h2>
                <span className="text-[11px] text-text-secondary">
                  Spread: {analytics.comparisons.scenarioDeltas.ticketSpreadConservativeToOptimistic} tickets • Fees: {forecast.feeRates.commissionPercent}% comm / {forecast.feeRates.gstOnCommissionPercent}% GST / {forecast.feeRates.tdsPercent}% TDS
                </span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-md">
                {forecast.scenarios.map((s) => {
                  const isExpected = s.key === 'expected';
                  const expObj = analytics.scenarioExplanations.find((x) => x.key === s.key);
                  return (
                    <article
                      key={s.key}
                      className={`rounded-xl border p-md md:p-lg flex flex-col gap-sm ${
                        isExpected
                          ? 'border-brand-primary bg-brand-primary/[0.03] shadow-md'
                          : s.key === 'optimistic'
                            ? 'border-emerald-200 bg-emerald-50/30 shadow-sm'
                            : 'border-border-line bg-white shadow-sm'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-xs">
                        <span className="text-sm font-extrabold text-text-primary">{s.label}</span>
                        <span
                          className={`text-[11px] font-bold px-xs py-0.5 rounded-full ${
                            isExpected
                              ? 'bg-brand-primary text-white'
                              : s.key === 'optimistic'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-bg-soft text-text-secondary'
                          }`}
                        >
                          Est. {s.bookingPct}%
                        </span>
                      </div>

                      <div>
                        <div className="text-xs text-text-secondary">Projected Gross Revenue (Estimate)</div>
                        <div className="text-2xl font-extrabold text-text-primary">
                          {formatInrRaw(s.projectedGrossRevenueInr)}
                        </div>
                        <div className="text-xs text-text-secondary mt-xxs">
                          {s.projectedTotalTickets.toLocaleString('en-IN')} tickets (+{s.projectedAdditionalTickets.toLocaleString('en-IN')} est.)
                        </div>
                      </div>

                      <dl className="text-xs border-t border-border-line/70 pt-sm flex flex-col gap-1">
                        <div className="flex justify-between">
                          <dt className="text-text-secondary">Platform Commission</dt>
                          <dd className="font-medium text-text-primary">−{formatInrRaw(s.estimatedCommissionInr)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-text-secondary">GST on Commission</dt>
                          <dd className="font-medium text-text-primary">−{formatInrRaw(s.gstOnCommissionInr)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-text-secondary">TDS</dt>
                          <dd className="font-medium text-text-primary">−{formatInrRaw(s.tdsInr)}</dd>
                        </div>
                        {s.refundDeductionsInr > 0 && (
                          <div className="flex justify-between">
                            <dt className="text-text-secondary">Processed Refunds</dt>
                            <dd className="font-medium text-red-700">−{formatInrRaw(s.refundDeductionsInr)}</dd>
                          </div>
                        )}
                        <div className="flex justify-between pt-1 mt-1 border-t border-border-line/70 font-bold text-sm">
                          <dt className="text-text-primary">Est. Net Payout</dt>
                          <dd className="text-emerald-700">{formatInrRaw(s.estimatedNetPayoutInr)}</dd>
                        </div>
                        {s.estimatedNetAfterCostsInr !== null && (
                          <div className="flex justify-between font-bold text-xs">
                            <dt className="text-text-secondary">Est. Net After Costs</dt>
                            <dd className={s.estimatedNetAfterCostsInr >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                              {formatInrRaw(s.estimatedNetAfterCostsInr)}
                            </dd>
                          </div>
                        )}
                      </dl>

                      <p className="text-[11px] text-text-secondary mt-auto pt-xs border-t border-dashed border-border-line">
                        {expObj?.summary || s.basisNote}
                      </p>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* Visual Analytics Charts (100% Real API Data, Zero Extra Deps) */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-md">
              {/* Scenario Comparison Chart */}
              <div className="rounded-xl border border-border-line bg-white p-md shadow-sm">
                <h3 className="text-sm font-bold text-text-primary mb-xs">Scenario Revenue Comparison</h3>
                <p className="text-[11px] text-text-secondary mb-md">Actual verified gross sales vs. estimated scenario totals</p>
                <div className="flex flex-col gap-sm">
                  {analytics.charts.scenarioComparison.map((row) => {
                    const pct = Math.max(0, Math.min(100, (row.grossRevenueInr / maxScenarioGross) * 100));
                    const barColor =
                      row.seriesType === 'ACTUAL'
                        ? 'bg-slate-700'
                        : row.key === 'expected'
                          ? 'bg-brand-primary'
                          : row.key === 'optimistic'
                            ? 'bg-emerald-600'
                            : 'bg-amber-500';
                    return (
                      <div key={row.key}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-text-primary">
                            {row.label}{' '}
                            <span className="text-[10px] font-normal text-text-secondary">({row.tickets} tickets)</span>
                          </span>
                          <span className="font-bold text-text-primary">{formatInrRaw(row.grossRevenueInr)}</span>
                        </div>
                        <div className="w-full h-3 rounded-full bg-bg-soft overflow-hidden">
                          <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Actual vs Predicted Gap Chart */}
              <div className="rounded-xl border border-border-line bg-white p-md shadow-sm">
                <h3 className="text-sm font-bold text-text-primary mb-xs">Actual vs. Predicted Revenue</h3>
                <p className="text-[11px] text-text-secondary mb-md">Side-by-side gap between verified actuals and each estimate</p>
                <div className="flex flex-col gap-md">
                  {analytics.charts.actualVsPredicted.map((row) => {
                    const actPct = Math.max(0, Math.min(100, (row.actualInr / maxAvpValue) * 100));
                    const predPct = Math.max(0, Math.min(100, (row.predictedInr / maxAvpValue) * 100));
                    return (
                      <div key={row.label}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-text-primary">{row.label}</span>
                          <span className="text-[11px] font-semibold text-emerald-700">
                            Gap: +{formatInrRaw(Math.max(0, row.gapInr))}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 text-[10px] text-text-secondary">
                            <span className="w-12 shrink-0">Actual</span>
                            <div className="flex-1 h-2 rounded-full bg-bg-soft overflow-hidden">
                              <div className="h-full bg-slate-700 rounded-full" style={{ width: `${actPct}%` }} />
                            </div>
                            <span className="w-20 text-right font-medium text-text-primary">{formatInrRaw(row.actualInr)}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-text-secondary">
                            <span className="w-12 shrink-0">Est.</span>
                            <div className="flex-1 h-2 rounded-full bg-bg-soft overflow-hidden">
                              <div className="h-full bg-brand-primary rounded-full" style={{ width: `${predPct}%` }} />
                            </div>
                            <span className="w-20 text-right font-medium text-text-primary">{formatInrRaw(row.predictedInr)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Ticket Sales Trend Timeline */}
              <div className="rounded-xl border border-border-line bg-white p-md shadow-sm">
                <h3 className="text-sm font-bold text-text-primary mb-xs">Ticket Sales Progress (Expected)</h3>
                <p className="text-[11px] text-text-secondary mb-md">Projected cumulative ticket sales milestones to event start</p>
                <div className="flex flex-col gap-sm">
                  {analytics.charts.salesTrend.map((pt) => (
                    <div key={pt.stage}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold text-text-primary">{pt.label}</span>
                        <span className="text-text-secondary">
                          {pt.projectedTotalTickets} tickets • {pt.sellThroughPct}% • {formatInrRaw(pt.projectedGrossRevenueInr)}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-bg-soft overflow-hidden">
                        <div
                          className="h-full rounded-full bg-brand-primary/80"
                          style={{ width: `${Math.max(0, Math.min(100, pt.sellThroughPct))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Ticket-Category Revenue Breakdown */}
              <div className="rounded-xl border border-border-line bg-white p-md shadow-sm">
                <h3 className="text-sm font-bold text-text-primary mb-xs">Ticket-Category Revenue Breakdown</h3>
                <p className="text-[11px] text-text-secondary mb-md">Realized ticket revenue from confirmed ticket records</p>
                {analytics.charts.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-text-secondary">No ticket categories recorded for this scope yet.</p>
                ) : (
                  <div className="flex flex-col gap-sm">
                    {analytics.charts.categoryBreakdown.map((c) => {
                      const revPct = Math.max(0, Math.min(100, (c.realizedRevenueInr / maxCatRev) * 100));
                      return (
                        <div key={c.tierName}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="font-semibold text-text-primary">
                              {c.tierName}{' '}
                              <span className="text-[10px] font-normal text-text-secondary">
                                ({c.ticketsSold} sold, {c.remainingTickets} left)
                              </span>
                            </span>
                            <span className="font-bold text-text-primary">{formatInrRaw(c.realizedRevenueInr)}</span>
                          </div>
                          <div className="w-full h-2.5 rounded-full bg-bg-soft overflow-hidden">
                            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${revPct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Event-Wise Revenue Comparison Table (Portfolio view) */}
            {!selectedEventId && eventRows.length > 0 && (
              <section className="rounded-xl border border-border-line bg-white p-md shadow-sm">
                <h3 className="text-sm font-bold text-text-primary mb-xs">Event-Wise Revenue Comparison</h3>
                <p className="text-[11px] text-text-secondary mb-sm">Verified revenue records for your authorized events</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border-line text-text-secondary">
                        <th className="py-2 pr-3 font-semibold">Event</th>
                        <th className="py-2 px-2 font-semibold">Sold / Cap</th>
                        <th className="py-2 px-2 font-semibold">Gross Booking</th>
                        <th className="py-2 px-2 font-semibold">Collected</th>
                        <th className="py-2 px-2 font-semibold">Refunds</th>
                        <th className="py-2 px-2 font-semibold">Conversion</th>
                      </tr>
                    </thead>
                    <tbody>
                      {eventRows.map((ev) => (
                        <tr key={ev.eventId} className="border-b border-border-line/50 hover:bg-bg-soft/50">
                          <td className="py-2 pr-3 font-semibold text-text-primary">
                            <button
                              type="button"
                              onClick={() => setSelectedEventId(ev.eventId)}
                              className="text-left hover:text-brand-primary underline-offset-2 hover:underline cursor-pointer"
                            >
                              {ev.title}
                            </button>
                            <div className="text-[10px] font-normal text-text-secondary">
                              {ev.city} • {ev.category}
                              {ev.incompletePaymentsCount > 0 ? ` • ${ev.incompletePaymentsCount} incomplete` : ''}
                            </div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap">
                            {ev.confirmedTicketsSold}/{ev.totalCapacity} ({ev.sellThroughPct}%)
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap font-medium">{formatInrRaw(ev.grossBookingValueInr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap font-semibold text-emerald-700">
                            {formatInrRaw(ev.actualCollectedRevenueInr)}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-red-700">
                            {ev.refundAdjustmentInr > 0 ? `−${formatInrRaw(ev.refundAdjustmentInr)}` : '—'}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap">
                            {ev.bookingConversionPct !== null ? `${ev.bookingConversionPct}%` : 'N/A'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Methodology & Backtest Strip */}
            <section className="rounded-xl border border-border-line bg-bg-soft/40 p-md flex flex-col md:flex-row md:items-center md:justify-between gap-sm">
              <div>
                <div className="text-xs font-bold text-text-primary">
                  Methodology: {forecast.methodology.approach.replace(/_/g, ' ')}
                </div>
                <p className="text-xs text-text-secondary mt-xxs">{forecast.methodology.description}</p>
                <p className="text-[11px] text-text-secondary mt-xxs">{forecast.methodology.mlJustification}</p>
              </div>
              {forecast.backtest && (
                <div className="shrink-0 rounded-lg border border-border-line bg-white px-md py-sm text-xs">
                  <div className="font-bold text-text-primary">Historical Backtest</div>
                  <div className="text-text-secondary">
                    MAE: {forecast.backtest.meanAbsoluteErrorTickets} tickets ({forecast.backtest.sampleCount} past event{forecast.backtest.sampleCount > 1 ? 's' : ''})
                  </div>
                </div>
              )}
            </section>

            {/* AI Explanation Panel */}
            <section className="rounded-xl border border-border-line bg-white p-md md:p-lg shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-sm mb-md">
                <div>
                  <h2 className="text-base font-extrabold text-text-primary flex items-center gap-xs">
                    <span className="material-symbols-outlined text-[20px] text-brand-primary">auto_awesome</span>
                    AI Assumptions & Risk Analysis
                  </h2>
                  <p className="text-xs text-text-secondary">
                    Grounded strictly in the verified metrics above—zero customer personal data is sent to the AI.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleGenerateAiInsight()}
                  disabled={aiLoading}
                  className="h-9 px-md rounded-md bg-text-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60 transition cursor-pointer shrink-0"
                >
                  {aiLoading ? 'Analyzing...' : aiInsight ? 'Regenerate Analysis' : 'Generate AI Analysis'}
                </button>
              </div>

              {aiError && (
                <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-md py-sm text-xs text-amber-900 mb-md">
                  {aiError}
                </div>
              )}

              {aiInsight && (
                <div className="flex flex-col gap-md">
                  <div className="rounded-lg bg-bg-soft p-md border border-border-line">
                    <div className="text-xs font-bold text-text-secondary uppercase tracking-wide mb-xxs">
                      Executive Summary ({aiInsight.provider} • {aiInsight.model}
                      {aiInsight.cacheHit ? ' • cached' : ''})
                    </div>
                    <p className="text-sm text-text-primary leading-relaxed">{aiInsight.data.executiveSummary}</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-sm">
                    {(['conservative', 'expected', 'optimistic'] as const).map((k) => (
                      <div key={k} className="rounded-lg border border-border-line p-sm">
                        <div className="text-xs font-bold uppercase text-text-secondary mb-xxs">{k}</div>
                        <p className="text-xs text-text-primary leading-relaxed">
                          {aiInsight.data.scenarioCommentary[k] || '—'}
                        </p>
                      </div>
                    ))}
                  </div>

                  {aiInsight.data.risks.length > 0 && (
                    <div>
                      <div className="text-xs font-bold text-text-primary mb-xxs">Downside Risks</div>
                      <ul className="list-disc pl-5 text-xs text-text-secondary flex flex-col gap-1">
                        {aiInsight.data.risks.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {aiInsight.data.recommendedActions.length > 0 && (
                    <div>
                      <div className="text-xs font-bold text-text-primary mb-xs">Suggested Actions</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
                        {aiInsight.data.recommendedActions.map((act, i) => (
                          <div key={i} className="rounded-lg border border-border-line p-sm bg-bg-soft/40">
                            <div className="flex items-center justify-between gap-xs mb-xxs">
                              <span className="text-xs font-bold text-text-primary">{act.title}</span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary">
                                {act.impactArea}
                              </span>
                            </div>
                            <p className="text-xs text-text-secondary">{act.reason}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-sm pt-sm border-t border-border-line/70 text-xs text-text-secondary">
                    <span>Was this analysis helpful?</span>
                    <button
                      type="button"
                      onClick={() => void sendFeedback(true)}
                      className={`px-2 py-1 rounded border text-xs cursor-pointer ${
                        feedbackSent === 'up'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-border-line hover:bg-bg-soft'
                      }`}
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendFeedback(false)}
                      className={`px-2 py-1 rounded border text-xs cursor-pointer ${
                        feedbackSent === 'down'
                          ? 'border-red-300 bg-red-50 text-red-800'
                          : 'border-border-line hover:bg-bg-soft'
                      }`}
                    >
                      No
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Assumptions & Limitations */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-md">
              <div className="rounded-xl border border-border-line bg-white p-md">
                <h3 className="text-xs font-bold uppercase tracking-wide text-text-primary mb-xs">Forecast Assumptions</h3>
                <ul className="list-disc pl-5 text-xs text-text-secondary flex flex-col gap-1">
                  {forecast.assumptions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-border-line bg-white p-md">
                <h3 className="text-xs font-bold uppercase tracking-wide text-text-primary mb-xs">Data Limitations</h3>
                <ul className="list-disc pl-5 text-xs text-text-secondary flex flex-col gap-1">
                  {forecast.limitations.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            </section>

            <p className="text-[11px] text-text-secondary text-center">{forecast.disclaimer}</p>
          </>
        )}
      </div>
    </OrganizerLayout>
  );
}

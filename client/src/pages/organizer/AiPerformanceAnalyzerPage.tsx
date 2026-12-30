import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

type TabKey = 'OVERVIEW' | 'REPORT' | 'COMPARE' | 'TRENDS';

interface AiStatusResp {
  configured: boolean;
  provider: string;
  model: string | null;
  dailyLimit: number;
  remainingToday: number;
}

interface PerformanceMetrics {
  overview: {
    eventId: string;
    title: string;
    category: string;
    city: string;
    venueName: string;
    dateDisplay: string;
    status: string;
    totalCapacity: number;
  };
  tickets: {
    totalCapacity: number;
    totalBooked: number;
    confirmedSold: number;
    remaining: number;
    cancelledBookings: number;
    refundedBookings: number;
    sellThroughPct: number;
    checkedInCount: number;
    hasCheckInActivity: boolean;
    attendanceRatePct: number | null;
    conversionRatePct: number | null;
    tierBreakdown: Array<{
      tierName: string;
      capacity: number;
      sold: number;
      checkedIn: number;
      revenueInr: number;
      sellThroughPct: number;
    }>;
  };
  revenue: {
    grossBookingValueInr: number;
    actualCollectedRevenueInr: number;
    completedRefundAmountInr: number;
    pendingRefundAmountInr: number;
    totalRefundRequests: number;
    approvedRefundsCount: number;
    completedRefundsCount: number;
    netCollectedRevenueAfterRefundsInr: number;
    commissionInr: number;
    gstOnCommissionInr: number;
    tdsInr: number;
    netRevenueInr: number;
    paymentStatusBreakdown: Array<{ status: string; count: number; amountInr: number }>;
    paymentFailureRatePct: number | null;
    refundRatePct: number | null;
  };
  feedback: {
    hasReviews: boolean;
    totalPublishedReviews: number;
    verifiedReviewsCount: number;
    averageRating: number | null;
    ratingDistribution: Array<{ stars: number; count: number; pct: number }>;
    topTags: Array<{ tag: string; count: number }>;
  };
  comparisons: { hasComparableEvents: boolean; ownEventsCount: number; organizerAvgRating: number | null; note: string };
  anomalies: Array<{ code: string; severity: 'INFO' | 'WARNING' | 'HIGH'; title: string; evidenceMetric: string; detail: string }>;
  limitations: string[];
}

interface ReportRecord {
  id: string;
  eventId: string;
  eventTitle: string;
  analysisStage?: 'PRELIMINARY' | 'FINAL';
  provider: string;
  model: string;
  cacheHit?: boolean;
  createdAt: string;
  analysis: {
    executiveSummary: string;
    ticketAnalysis?: string;
    revenueAnalysis?: string;
    feedbackAnalysis?: string;
    strengths: Array<{ title: string; evidenceMetric: string; explanation: string; isHypothesis?: boolean }>;
    weaknesses: Array<{ title: string; evidenceMetric: string; explanation: string; isHypothesis?: boolean }>;
    futureRecommendations: Array<{ priority: string; area: string; action: string; evidenceReason: string }>;
    disclaimer: string;
  };
}

interface ComparisonResp {
  comparison: {
    baselineEventId: string;
    sameCategory: boolean;
    comparabilityWarnings: string[];
    items: Array<{
      eventId: string;
      title: string;
      category: string;
      status: string;
      confirmedSold: number;
      totalCapacity: number;
      sellThroughPct: number;
      grossBookingValueInr: number;
      actualCollectedRevenueInr: number;
      netRevenueInr: number;
      averageRating: number | null;
      deltasVsBaseline: {
        ticketsSoldDiff: number;
        ticketsSoldPct: number | null;
        sellThroughPctDiff: number;
        netRevenueDiffInr: number;
        netRevenuePct: number | null;
        ratingDiff: number | null;
      } | null;
    }>;
    highlights: {
      strongestByNetRevenue: { title: string; valueInr: number } | null;
      strongestBySellThrough: { title: string; valuePct: number } | null;
      needsAttention: Array<{ eventId: string; title: string; reasons: string[] }>;
    };
  };
}

interface TrendsResp {
  trends: {
    eventsAnalyzedCount: number;
    sufficientForTrend: boolean;
    revenueTrend: string;
    ticketTrend: string;
    ratingTrend: string;
    timeline: Array<{
      eventId: string;
      title: string;
      category: string;
      dateDisplay: string;
      confirmedSold: number;
      sellThroughPct: number;
      netRevenueInr: number;
      averageRating: number | null;
    }>;
    categoryPerformance: Array<{
      category: string;
      eventsCount: number;
      totalTicketsSold: number;
      avgSellThroughPct: number;
      totalNetRevenueInr: number;
      avgRating: number | null;
    }>;
    limitations: string[];
  };
}

const getEventId = (ev: EventDoc) => ev._id || (ev as unknown as { id?: string }).id || '';

export function AiPerformanceAnalyzerPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [excludeDemo, setExcludeDemo] = useState(true);
  const [tab, setTab] = useState<TabKey>('OVERVIEW');
  const [status, setStatus] = useState<AiStatusResp | null>(null);

  const [metrics, setMetrics] = useState<PerformanceMetrics | null>(null);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [activeReport, setActiveReport] = useState<ReportRecord | null>(null);
  const [reviewedRecs, setReviewedRecs] = useState<Record<string, boolean>>({});

  // Compare & Trends
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparison, setComparison] = useState<ComparisonResp['comparison'] | null>(null);
  const [trends, setTrends] = useState<TrendsResp['trends'] | null>(null);

  // Loading & Error
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [loadingCompare, setLoadingCompare] = useState(false);
  const [loadingTrends, setLoadingTrends] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [dash, st, rpts] = await Promise.all([
          apiFetch<{ events: EventDoc[] }>('/organizer/dashboard'),
          apiFetch<AiStatusResp>('/organizer/performance-analyzer/status').catch(() => null),
          apiFetch<{ reports: ReportRecord[] }>('/organizer/performance-analyzer/reports').catch(() => ({ reports: [] })),
        ]);
        if (!active) return;
        const evList = Array.isArray(dash.events) ? dash.events : [];
        setEvents(evList);
        if (evList.length > 0) setSelectedEventId(getEventId(evList[0]));
        if (evList.length >= 2) setCompareIds([getEventId(evList[0]), getEventId(evList[1])]);
        if (st) setStatus(st);
        setReports(rpts.reports || []);
      } catch {
        if (active) setEvents([]);
      } finally {
        if (active) setLoadingEvents(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  const loadMetrics = useCallback(async () => {
    if (!selectedEventId) return;
    setLoadingMetrics(true);
    setErrorMsg('');
    setAiError('');
    try {
      const resp = await apiFetch<{ metrics: PerformanceMetrics }>(
        `/organizer/performance-analyzer/events/${encodeURIComponent(selectedEventId)}/metrics?excludeDemo=${excludeDemo}`
      );
      setMetrics(resp.metrics);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load performance metrics.');
      setMetrics(null);
    } finally {
      setLoadingMetrics(false);
    }
  }, [selectedEventId, excludeDemo]);

  useEffect(() => {
    if (!loadingEvents && selectedEventId) void loadMetrics();
  }, [loadingEvents, selectedEventId, loadMetrics]);

  const loadTrends = useCallback(async () => {
    setLoadingTrends(true);
    setErrorMsg('');
    try {
      const resp = await apiFetch<TrendsResp>(
        `/organizer/performance-analyzer/trends?excludeDemo=${excludeDemo}`
      );
      setTrends(resp.trends);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load historical trends.');
    } finally {
      setLoadingTrends(false);
    }
  }, [excludeDemo]);

  useEffect(() => {
    if (!loadingEvents && tab === 'TRENDS') void loadTrends();
  }, [loadingEvents, tab, loadTrends]);

  async function handleAnalyze(forceRefresh = false) {
    if (!selectedEventId) return;
    setAnalyzing(true);
    setAiError('');
    try {
      const resp = await apiFetch<{ report: ReportRecord; quota: AiStatusResp }>(
        `/organizer/performance-analyzer/events/${encodeURIComponent(selectedEventId)}/analyze`,
        { method: 'POST', body: JSON.stringify({ excludeDemo, forceRefresh }) }
      );
      setActiveReport(resp.report);
      setReports((prev) => [resp.report, ...prev.filter((r) => r.id !== resp.report.id)]);
      setStatus(resp.quota);
      setTab('REPORT');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleCompare() {
    if (compareIds.length < 2) {
      setErrorMsg('Select at least 2 events to compare.');
      return;
    }
    setLoadingCompare(true);
    setErrorMsg('');
    try {
      const resp = await apiFetch<ComparisonResp>('/organizer/performance-analyzer/compare', {
        method: 'POST',
        body: JSON.stringify({ eventIds: compareIds, excludeDemo }),
      });
      setComparison(resp.comparison);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to compare events.');
    } finally {
      setLoadingCompare(false);
    }
  }

  async function handleDeleteReport(id: string) {
    if (!window.confirm('Delete this saved performance report?')) return;
    try {
      await apiFetch(`/organizer/performance-analyzer/reports/${id}`, { method: 'DELETE' });
      setReports((prev) => prev.filter((r) => r.id !== id));
      if (activeReport?.id === id) setActiveReport(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete report.');
    }
  }

  function toggleCompareId(id: string) {
    setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 10)));
  }

  const maxTrendNet = trends
    ? Math.max(1, ...trends.timeline.map((t) => t.netRevenueInr))
    : 1;

  return (
    <OrganizerLayout>
      <div className="max-w-7xl mx-auto flex flex-col gap-lg pb-xl overflow-x-hidden">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-start md:justify-between gap-md">
          <div>
            <div className="inline-flex items-center gap-xs px-sm py-xxs rounded-full bg-brand-primary/10 text-brand-primary text-xs font-semibold mb-xs">
              <span className="material-symbols-outlined text-[15px]">assessment</span>
              AI 7 • Event Performance Analyzer
            </div>
            <h1 className="text-h1 font-extrabold text-text-primary tracking-tight">Event Performance Analyzer</h1>
            <p className="text-sm text-text-secondary mt-xxs max-w-2xl">
              Verified event scorecards, refund-aware net revenue, QR check-in attendance, published reviews,
              own-event comparisons, historical trends, and grounded AI recommendations.
            </p>
          </div>
          {status && (
            <span className={`inline-flex items-center gap-1 px-sm py-1 rounded-full text-xs font-semibold border shrink-0 ${status.configured ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
              {status.configured ? `AI Ready • ${status.remainingToday}/${status.dailyLimit} left` : 'AI Unconfigured'}
            </span>
          )}
        </header>

        {/* Controls */}
        <section className="rounded-xl border border-border-line bg-white p-md shadow-sm flex flex-col sm:flex-row sm:items-end gap-md">
          <div className="flex-1">
            <label htmlFor="pa-event" className="block text-xs font-semibold text-text-secondary mb-xxs">Select Event</label>
            <select
              id="pa-event"
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              disabled={loadingEvents || events.length === 0}
              className="w-full h-10 px-sm rounded-md border border-border-line bg-white text-sm"
            >
              {events.length === 0 && <option value="">No events available</option>}
              {events.map((ev) => {
                const id = getEventId(ev);
                return <option key={id} value={id}>{ev.title} ({ev.city} • {ev.status})</option>;
              })}
            </select>
          </div>
          <label className="inline-flex items-center gap-xs text-xs text-text-primary h-10 cursor-pointer">
            <input type="checkbox" checked={excludeDemo} onChange={(e) => setExcludeDemo(e.target.checked)} />
            Exclude demo records
          </label>
          <button type="button" onClick={() => void loadMetrics()} disabled={loadingMetrics || !selectedEventId} className="h-10 px-md rounded-md border border-border-line text-xs font-semibold hover:bg-bg-soft cursor-pointer">
            Refresh
          </button>
          <button type="button" onClick={() => void handleAnalyze(false)} disabled={analyzing || !selectedEventId} className="h-10 px-md rounded-md bg-brand-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer">
            {analyzing ? 'Analyzing...' : 'Generate AI Report'}
          </button>
        </section>

        {errorMsg && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-md py-sm text-xs text-red-800">{errorMsg}</div>}
        {aiError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-md py-sm text-xs text-amber-900">{aiError}</div>}

        {/* Tabs */}
        <nav className="flex flex-wrap gap-xs border-b border-border-line pb-xs" role="tablist">
          {([
            ['OVERVIEW', 'Overview & Scorecard'],
            ['REPORT', `AI Report (${reports.length})`],
            ['COMPARE', 'Compare Events'],
            ['TRENDS', 'Historical Trends'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => { setTab(key); setErrorMsg(''); }}
              className={`px-md py-2 rounded-t-md text-xs font-bold cursor-pointer ${
                tab === key ? 'bg-brand-primary text-white' : 'bg-bg-soft text-text-secondary hover:text-text-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {!loadingEvents && events.length === 0 && (
          <section className="rounded-xl border border-border-line bg-white p-xl text-center">
            <h2 className="text-base font-bold text-text-primary">No events found</h2>
            <p className="text-xs text-text-secondary mt-xxs mb-md">Create an event to analyze ticket sales, attendance, revenue, and reviews.</p>
            <Link to="/organizer/create-event" className="inline-flex px-md py-2 rounded-md bg-brand-primary text-white text-xs font-semibold">Create Event</Link>
          </section>
        )}

        {/* TAB 1: OVERVIEW */}
        {tab === 'OVERVIEW' && metrics && (
          <>
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-sm">
              <div className="rounded-xl border border-border-line bg-white p-md">
                <div className="text-xs text-text-secondary">Tickets Sold / Capacity</div>
                <div className="text-xl font-extrabold text-text-primary mt-xxs">{metrics.tickets.confirmedSold} / {metrics.tickets.totalCapacity}</div>
                <div className="text-[11px] text-text-secondary">{metrics.tickets.sellThroughPct}% sold • {metrics.tickets.cancelledBookings} cancelled</div>
              </div>
              <div className="rounded-xl border border-border-line bg-white p-md">
                <div className="text-xs text-text-secondary">Attendance (Check-In)</div>
                <div className="text-xl font-extrabold text-text-primary mt-xxs">
                  {metrics.tickets.attendanceRatePct !== null ? `${metrics.tickets.attendanceRatePct}%` : 'No Scans'}
                </div>
                <div className="text-[11px] text-text-secondary">{metrics.tickets.checkedInCount} checked in</div>
              </div>
              <div className="rounded-xl border border-border-line bg-white p-md">
                <div className="text-xs text-text-secondary">Realized Net Revenue</div>
                <div className="text-xl font-extrabold text-emerald-700 mt-xxs">{formatInrRaw(metrics.revenue.netRevenueInr)}</div>
                <div className="text-[11px] text-text-secondary">
                  Collected: {formatInrRaw(metrics.revenue.actualCollectedRevenueInr)} • Gross: {formatInrRaw(metrics.revenue.grossBookingValueInr)}
                </div>
              </div>
              <div className="rounded-xl border border-border-line bg-white p-md">
                <div className="text-xs text-text-secondary">Customer Rating</div>
                <div className="text-xl font-extrabold text-text-primary mt-xxs">
                  {metrics.feedback.averageRating !== null ? `${metrics.feedback.averageRating} / 5` : 'No Reviews'}
                </div>
                <div className="text-[11px] text-text-secondary">{metrics.feedback.totalPublishedReviews} published review(s)</div>
              </div>
            </section>

            {metrics.anomalies.length > 0 && (
              <section className="rounded-xl border border-amber-200 bg-amber-50 p-md flex flex-col gap-xs">
                <div className="text-xs font-bold text-amber-900 uppercase">Detected Performance Alerts</div>
                {metrics.anomalies.map((a) => (
                  <div key={a.code} className="text-xs text-amber-900">
                    <strong>{a.title}</strong> ({a.evidenceMetric}): {a.detail}
                  </div>
                ))}
              </section>
            )}

            <section className="grid grid-cols-1 lg:grid-cols-2 gap-md">
              <div className="rounded-xl border border-border-line bg-white p-md text-xs">
                <h2 className="text-sm font-bold text-text-primary mb-xs">Payment & Refund Breakdown</h2>
                {metrics.revenue.paymentStatusBreakdown.map((p) => (
                  <div key={p.status} className="flex justify-between border-b border-border-line/50 py-1">
                    <span className="font-semibold">{p.status} ({p.count})</span>
                    <span>{formatInrRaw(p.amountInr)}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 text-red-700 font-semibold">
                  <span>Completed Refunds ({metrics.revenue.completedRefundsCount})</span>
                  <span>−{formatInrRaw(metrics.revenue.completedRefundAmountInr)}</span>
                </div>
                <div className="flex justify-between pt-1 text-text-secondary">
                  <span>Pending/Approved Refunds (Not Subtracted)</span>
                  <span>{formatInrRaw(metrics.revenue.pendingRefundAmountInr)}</span>
                </div>
                <div className="flex justify-between pt-2 mt-1 border-t border-border-line font-bold">
                  <span>Net Collected After Refunds</span>
                  <span className="text-emerald-700">{formatInrRaw(metrics.revenue.netCollectedRevenueAfterRefundsInr)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-border-line bg-white p-md text-xs">
                <h2 className="text-sm font-bold text-text-primary mb-xs">Review Star Distribution</h2>
                {!metrics.feedback.hasReviews ? (
                  <p className="text-text-secondary">No published customer reviews yet.</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {metrics.feedback.ratingDistribution.map((r) => (
                      <div key={r.stars} className="flex items-center gap-2">
                        <span className="w-10 font-semibold">{r.stars}★</span>
                        <div className="flex-1 h-2.5 rounded-full bg-bg-soft overflow-hidden">
                          <div className="h-full bg-amber-500 rounded-full" style={{ width: `${r.pct}%` }} />
                        </div>
                        <span className="w-14 text-right text-text-secondary">{r.count} ({r.pct}%)</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-border-line bg-bg-soft/40 p-md text-xs text-text-secondary">
              <div className="font-bold text-text-primary mb-1">Data Notes & Limitations</div>
              <ul className="list-disc pl-5 flex flex-col gap-0.5">
                <li>{metrics.comparisons.note}</li>
                {metrics.limitations.map((l, i) => <li key={i}>{l}</li>)}
              </ul>
            </section>
          </>
        )}

        {/* TAB 2: AI REPORT & HISTORY */}
        {tab === 'REPORT' && (
          <section className="flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <p className="text-xs text-text-secondary">AI reports clearly separate verified database facts from hypotheses.</p>
              <button type="button" onClick={() => void handleAnalyze(true)} disabled={analyzing || !selectedEventId} className="h-9 px-md rounded-md border border-brand-primary text-brand-primary text-xs font-semibold hover:bg-brand-primary/5 cursor-pointer">
                {analyzing ? 'Refreshing...' : 'Force Refresh Analysis'}
              </button>
            </div>

            {activeReport ? (
              <article className="rounded-xl border border-brand-primary/30 bg-white p-md md:p-lg shadow-sm flex flex-col gap-md text-xs">
                <div className="flex flex-wrap items-center justify-between gap-xs">
                  <div className="font-bold text-brand-primary uppercase">
                    {activeReport.analysisStage || 'FINAL'} Report • {activeReport.provider} ({activeReport.model}){activeReport.cacheHit ? ' • cached' : ''}
                  </div>
                  <span className="text-text-secondary">{new Date(activeReport.createdAt).toLocaleString()}</span>
                </div>
                <p className="text-sm text-text-primary leading-relaxed">{activeReport.analysis.executiveSummary}</p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-sm">
                  {activeReport.analysis.ticketAnalysis && (
                    <div className="rounded-lg bg-bg-soft p-sm"><strong className="block mb-1">Ticket Analysis</strong>{activeReport.analysis.ticketAnalysis}</div>
                  )}
                  {activeReport.analysis.revenueAnalysis && (
                    <div className="rounded-lg bg-bg-soft p-sm"><strong className="block mb-1">Revenue Analysis</strong>{activeReport.analysis.revenueAnalysis}</div>
                  )}
                  {activeReport.analysis.feedbackAnalysis && (
                    <div className="rounded-lg bg-bg-soft p-sm"><strong className="block mb-1">Feedback Analysis</strong>{activeReport.analysis.feedbackAnalysis}</div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-sm">
                    <div className="font-bold text-emerald-900 mb-xs">Strengths</div>
                    <ul className="flex flex-col gap-1.5">
                      {activeReport.analysis.strengths.map((s, i) => (
                        <li key={i}>
                          <strong>{s.title}</strong> ({s.evidenceMetric}) {s.isHypothesis && <span className="px-1 rounded bg-white border text-[10px]">Hypothesis</span>}: {s.explanation}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-orange-200 bg-orange-50/40 p-sm">
                    <div className="font-bold text-orange-900 mb-xs">Areas to Improve</div>
                    <ul className="flex flex-col gap-1.5">
                      {activeReport.analysis.weaknesses.map((w, i) => (
                        <li key={i}>
                          <strong>{w.title}</strong> ({w.evidenceMetric}) {w.isHypothesis && <span className="px-1 rounded bg-white border text-[10px]">Hypothesis</span>}: {w.explanation}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {activeReport.analysis.futureRecommendations.length > 0 && (
                  <div>
                    <div className="font-bold text-text-primary mb-xs">Recommendations (Review Checklist)</div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
                      {activeReport.analysis.futureRecommendations.map((rec, i) => {
                        const rKey = `${activeReport.id}-${i}`;
                        const reviewed = Boolean(reviewedRecs[rKey]);
                        return (
                          <div key={rKey} className="rounded-lg border border-border-line p-sm flex flex-col gap-1">
                            <div className="flex items-start justify-between gap-xs">
                              <span className="font-bold text-text-primary">{rec.action}</span>
                              <button type="button" onClick={() => setReviewedRecs((p) => ({ ...p, [rKey]: !p[rKey] }))} className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer shrink-0 ${reviewed ? 'bg-emerald-100 text-emerald-800' : 'bg-bg-soft text-text-secondary'}`}>
                                {reviewed ? 'Reviewed' : 'Mark Reviewed'}
                              </button>
                            </div>
                            <span className="text-[10px] text-text-secondary">{rec.priority} • {rec.area}</span>
                            <p className="text-text-secondary">{rec.evidenceReason}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-text-secondary">{activeReport.analysis.disclaimer}</p>
              </article>
            ) : (
              <p className="text-xs text-text-secondary">No AI report selected yet. Click <strong>Generate AI Report</strong> above.</p>
            )}

            {reports.length > 0 && (
              <div className="rounded-xl border border-border-line bg-white p-md">
                <h3 className="text-xs font-bold uppercase text-text-primary mb-xs">Report History</h3>
                <div className="flex flex-col gap-xs text-xs">
                  {reports.map((r) => (
                    <div key={r.id} className="flex justify-between gap-xs py-1 border-b border-border-line/50 last:border-0">
                      <button type="button" onClick={() => setActiveReport(r)} className="text-brand-primary font-semibold hover:underline cursor-pointer text-left">
                        {r.eventTitle} ({r.analysisStage || 'FINAL'}) — {new Date(r.createdAt).toLocaleString()}
                      </button>
                      <button type="button" onClick={() => void handleDeleteReport(r.id)} className="text-red-700 hover:underline cursor-pointer">Delete</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: COMPARE EVENTS */}
        {tab === 'COMPARE' && (
          <section className="rounded-xl border border-border-line bg-white p-md shadow-sm flex flex-col gap-md text-xs">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="text-base font-extrabold text-text-primary">Compare Your Events</h2>
                <p className="text-text-secondary">Select 2 to 10 authorized events to compare tickets, net revenue, and ratings.</p>
              </div>
              <button type="button" onClick={() => void handleCompare()} disabled={loadingCompare || compareIds.length < 2} className="h-9 px-md rounded-md bg-brand-primary text-white font-semibold disabled:opacity-60 cursor-pointer">
                {loadingCompare ? 'Comparing...' : `Compare (${compareIds.length})`}
              </button>
            </div>
            <div className="flex flex-wrap gap-xs">
              {events.map((ev) => {
                const id = getEventId(ev);
                const active = compareIds.includes(id);
                return (
                  <button key={id} type="button" onClick={() => toggleCompareId(id)} className={`px-sm py-1.5 rounded-full border font-semibold cursor-pointer ${active ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white border-border-line text-text-primary'}`}>
                    {ev.title}
                  </button>
                );
              })}
            </div>
            {comparison && (
              <>
                {comparison.comparabilityWarnings.length > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-sm text-amber-900">
                    {comparison.comparabilityWarnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border-line text-text-secondary">
                        <th className="py-2 pr-2">Event</th>
                        <th className="py-2 px-2">Sold / Cap</th>
                        <th className="py-2 px-2">Net Revenue</th>
                        <th className="py-2 px-2">vs. Baseline</th>
                        <th className="py-2 px-2">Rating</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.items.map((it) => (
                        <tr key={it.eventId} className="border-b border-border-line/50">
                          <td className="py-2 pr-2 font-semibold">{it.title} <span className="text-[10px] text-text-secondary">({it.category})</span></td>
                          <td className="py-2 px-2">{it.confirmedSold}/{it.totalCapacity} ({it.sellThroughPct}%)</td>
                          <td className="py-2 px-2 font-semibold text-emerald-700">{formatInrRaw(it.netRevenueInr)}</td>
                          <td className="py-2 px-2">
                            {it.deltasVsBaseline ? `${it.deltasVsBaseline.netRevenueDiffInr >= 0 ? '+' : ''}${formatInrRaw(it.deltasVsBaseline.netRevenueDiffInr)}` : 'Baseline'}
                          </td>
                          <td className="py-2 px-2">{it.averageRating !== null ? `${it.averageRating}/5` : 'N/A'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {/* TAB 4: HISTORICAL TRENDS */}
        {tab === 'TRENDS' && (
          <section className="rounded-xl border border-border-line bg-white p-md shadow-sm flex flex-col gap-md text-xs">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <h2 className="text-base font-extrabold text-text-primary">Historical Performance Trends</h2>
              <button type="button" onClick={() => void loadTrends()} className="h-8 px-sm rounded border border-border-line font-semibold cursor-pointer">Refresh</button>
            </div>
            {loadingTrends && <p className="text-text-secondary">Loading historical trends...</p>}
            {trends && (
              <>
                <div className="grid grid-cols-3 gap-sm">
                  <div className="rounded-lg border border-border-line p-sm"><div className="text-text-secondary">Revenue Trend</div><div className="text-base font-extrabold mt-0.5">{trends.revenueTrend}</div></div>
                  <div className="rounded-lg border border-border-line p-sm"><div className="text-text-secondary">Ticket Trend</div><div className="text-base font-extrabold mt-0.5">{trends.ticketTrend}</div></div>
                  <div className="rounded-lg border border-border-line p-sm"><div className="text-text-secondary">Rating Trend</div><div className="text-base font-extrabold mt-0.5">{trends.ratingTrend}</div></div>
                </div>
                {trends.timeline.length > 0 && (
                  <div className="flex flex-col gap-xs">
                    {trends.timeline.map((t) => (
                      <div key={t.eventId}>
                        <div className="flex justify-between mb-0.5">
                          <span className="font-semibold">{t.title} ({t.dateDisplay})</span>
                          <span>{formatInrRaw(t.netRevenueInr)} • {t.confirmedSold} tickets</span>
                        </div>
                        <div className="w-full h-2.5 rounded-full bg-bg-soft overflow-hidden">
                          <div className="h-full bg-brand-primary rounded-full" style={{ width: `${Math.max(2, (t.netRevenueInr / maxTrendNet) * 100)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {trends.limitations.length > 0 && (
                  <ul className="list-disc pl-5 text-text-secondary">{trends.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </OrganizerLayout>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

type AdvisorAction = 'PRICE_RECOMMENDATION' | 'TIER_PRICING' | 'PRICING_STRATEGY';

interface TierRow {
  name: string;
  priceInr: number;
  capacity: number;
}

interface ScenarioRow {
  label?: string;
  bookingPct: number;
  ticketsSold: number;
  grossRevenueInr: number;
  estimatedCommissionInr: number;
  gstOnCommissionInr: number;
  tdsInr: number;
  estimatedNetPayoutInr: number;
  estimatedNetAfterCostsInr: number | null;
  categoryBreakdown?: Array<{ name: string; ticketsSold: number; revenueInr: number }>;
}

interface PerformanceResp {
  eventId: string;
  eventTitle: string;
  hasSalesData: boolean;
  totalCapacity: number;
  totalSold: number;
  totalRemaining: number;
  totalRecordedRevenueInr: number;
  rows: Array<{
    name: string;
    priceInr: number;
    capacity: number;
    sold: number;
    remaining: number;
    bookingPct: number;
    revenueInr: number;
  }>;
  bestPerforming: string | null;
  slowMoving: string | null;
}

interface ScenarioResp {
  totalCapacity: number;
  weightedAvgTicketPriceInr: number;
  maxGrossRevenueInr: number;
  totalCostInr: number | null;
  breakEvenTickets: number | null;
  feeRates: { commissionPercent: number; gstOnCommissionPercent: number; tdsPercent: number };
  scenarios: ScenarioRow[];
  disclaimer: string;
}

interface AiStatusResp {
  configured: boolean;
  provider: string;
  model: string | null;
  dailyLimit: number;
  rateLimitPerMinute: number;
  usedToday: number;
  remainingToday: number;
}

interface AdvisorResp {
  ok: true;
  action: AdvisorAction;
  provider: string;
  model: string;
  data: Record<string, unknown>;
  dataBasis: 'HISTORICAL_PLUS_INPUT' | 'INPUT_ONLY';
  historical: {
    pastEventsCount: number;
    confirmedBookingsCount: number;
    avgTicketSubtotalInr: number | null;
    avgEventMinPriceInr: number | null;
    refundRatePct: number | null;
  };
  cacheHit: boolean;
  quota: AiStatusResp;
}

export function AiPricingAdvisorPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [status, setStatus] = useState<AiStatusResp | null>(null);

  // Inputs
  const [manualTitle, setManualTitle] = useState('');
  const [manualCategory, setManualCategory] = useState('Concerts');
  const [manualCity, setManualCity] = useState('Chennai');
  const [eventType, setEventType] = useState('Offline');
  const [durationHours, setDurationHours] = useState('3');
  const [targetAudience, setTargetAudience] = useState('');
  const [expectedAudienceSize, setExpectedAudienceSize] = useState('');
  const [pricingObjective, setPricingObjective] = useState<'affordable' | 'balanced' | 'premium' | 'revenue_focused'>('balanced');
  const [totalCostInput, setTotalCostInput] = useState('');
  const [editedRecPrice, setEditedRecPrice] = useState('');
  const [extraNotes, setExtraNotes] = useState('');
  const [tiers, setTiers] = useState<TierRow[]>([
    { name: 'Early Bird', priceInr: 499, capacity: 50 },
    { name: 'General Admission', priceInr: 799, capacity: 150 },
    { name: 'VIP', priceInr: 1499, capacity: 50 },
  ]);

  // Scenario calculator state
  const [conservativePct, setConservativePct] = useState('35');
  const [expectedPct, setExpectedPct] = useState('65');
  const [optimisticPct, setOptimisticPct] = useState('90');
  const [scenarioData, setScenarioData] = useState<ScenarioResp | null>(null);
  const [performanceData, setPerformanceData] = useState<PerformanceResp | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);
  const [calcError, setCalcError] = useState('');

  // AI recommendation state
  const [action, setAction] = useState<AdvisorAction>('PRICE_RECOMMENDATION');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiErrorCode, setAiErrorCode] = useState('');
  const [aiResult, setAiResult] = useState<AdvisorResp | null>(null);
  const [rejectedFlag, setRejectedFlag] = useState(false);
  const [editableRecTiers, setEditableRecTiers] = useState<Array<{
    name: string;
    recommendedPriceInr: number;
    minPriceInr: number;
    maxPriceInr: number;
    recommendedQuantity: number | null;
    suggestedCapacityPct: number;
    spreadNote: string;
    strategy: string;
    perksHint: string;
    rationale: string;
    risksAndLimitations: string;
    status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  }>>([]);
  const [regenCatIdx, setRegenCatIdx] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    apiFetch<{ events: EventDoc[] }>('/organizer/dashboard')
      .then((res) => {
        const list = res.events || [];
        setEvents(list);
        if (list.length > 0) {
          setSelectedEventId(String(list[0]._id || ''));
        }
      })
      .catch(() => setEvents([]))
      .finally(() => setLoadingEvents(false));

    apiFetch<AiStatusResp>('/organizer/pricing-advisor/status')
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const activeEvent = useMemo(
    () => events.find((e) => String(e._id || '') === selectedEventId) || null,
    [events, selectedEventId]
  );

  // Sync tier rows & load verified category performance when switching event
  useEffect(() => {
    if (!activeEvent) {
      setPerformanceData(null);
      return;
    }
    if (Array.isArray(activeEvent.ticketTiers) && activeEvent.ticketTiers.length > 0) {
      setTiers(
        activeEvent.ticketTiers.map((t) => ({
          name: t.name,
          priceInr: Number(t.priceInr) || 0,
          capacity: Math.max(1, Number(t.capacity) || 1),
        }))
      );
    }
    apiFetch<PerformanceResp>(`/organizer/pricing-advisor/performance/${activeEvent._id}`)
      .then(setPerformanceData)
      .catch(() => setPerformanceData(null));
  }, [selectedEventId, activeEvent]);

  const totalCapacity = tiers.reduce((s, t) => s + (Number(t.capacity) || 0), 0);
  const isLiveEvent = activeEvent?.status === 'LIVE' || activeEvent?.status === 'SCHEDULED';

  const runScenarios = async () => {
    setCalcError('');
    setCalcLoading(true);
    try {
      const res = await apiFetch<ScenarioResp>('/organizer/pricing-advisor/scenarios', {
        method: 'POST',
        body: JSON.stringify({
          tiers: tiers.map((t) => ({
            name: t.name.trim() || 'Tier',
            priceInr: Number(t.priceInr),
            capacity: Number(t.capacity),
          })),
          bookingPcts: [Number(conservativePct), Number(expectedPct), Number(optimisticPct)],
          scenarioLabels: ['Conservative', 'Expected', 'Optimistic'],
          totalCostInr: totalCostInput.trim() === '' ? null : Number(totalCostInput),
        }),
      });
      setScenarioData(res);
    } catch (err) {
      setCalcError(err instanceof Error ? err.message : 'Unable to calculate revenue scenarios.');
    } finally {
      setCalcLoading(false);
    }
  };

  const runAiAdvice = async () => {
    setAiError('');
    setAiErrorCode('');
    setRejectedFlag(false);
    setAiResult(null);
    setAiLoading(true);
    try {
      const res = await apiFetch<AdvisorResp>('/organizer/pricing-advisor/recommend', {
        method: 'POST',
        body: JSON.stringify({
          action,
          eventId: activeEvent ? String(activeEvent._id) : undefined,
          context: {
            title: activeEvent ? activeEvent.title : manualTitle.trim(),
            category: activeEvent ? activeEvent.category : manualCategory,
            city: activeEvent ? activeEvent.city : manualCity.trim(),
            venueName: activeEvent ? activeEvent.venueName : '',
            eventDate: activeEvent ? activeEvent.dateDisplay : '',
            eventType,
            durationHours: Number(durationHours) > 0 ? Number(durationHours) : undefined,
            targetAudience: targetAudience.trim() || undefined,
            expectedAudienceSize: Number(expectedAudienceSize) > 0 ? Number(expectedAudienceSize) : undefined,
            pricingObjective,
            totalCapacity: totalCapacity > 0 ? totalCapacity : undefined,
            totalCostInr: totalCostInput.trim() !== '' && Number(totalCostInput) >= 0 ? Number(totalCostInput) : undefined,
            currentMinPriceInr: tiers.length > 0 ? Math.min(...tiers.map((t) => Math.max(0, Number(t.priceInr) || 0))) : undefined,
            currentTiers: tiers,
            isLiveEvent,
            extraNotes: extraNotes.trim() || undefined,
          },
        }),
      });
      setAiResult(res);
      if (action === 'PRICE_RECOMMENDATION') {
        setEditedRecPrice(String(res.data.recommendedInr ?? ''));
      }
      if (action === 'TIER_PRICING' && Array.isArray(res.data.tiers)) {
        setEditableRecTiers(
          (res.data.tiers as Array<Record<string, unknown>>).map((t) => ({
            name: String(t.name || 'Tier'),
            recommendedPriceInr: Number(t.recommendedPriceInr) || 0,
            minPriceInr: Number(t.minPriceInr) || 0,
            maxPriceInr: Number(t.maxPriceInr) || 0,
            recommendedQuantity: t.recommendedQuantity ? Number(t.recommendedQuantity) : null,
            suggestedCapacityPct: Number(t.suggestedCapacityPct) || 25,
            spreadNote: String(t.spreadNote || ''),
            strategy: String(t.strategy || ''),
            perksHint: String(t.perksHint || ''),
            rationale: String(t.rationale || ''),
            risksAndLimitations: String(t.risksAndLimitations || ''),
            status: 'PENDING',
          }))
        );
        setConfirmOpen(false);
      }
      if (res.quota) setStatus(res.quota);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate pricing recommendations.';
      setAiError(msg);
      if (/not configured/i.test(msg)) setAiErrorCode('AI_PROVIDER_UNCONFIGURED');
    } finally {
      setAiLoading(false);
    }
  };

  const handleRegenerateSingleCategory = async (idx: number) => {
    const target = editableRecTiers[idx];
    if (!target) return;
    setRegenCatIdx(idx);
    setAiError('');
    try {
      const res = await apiFetch<AdvisorResp>('/organizer/pricing-advisor/recommend', {
        method: 'POST',
        body: JSON.stringify({
          action: 'TIER_PRICING',
          eventId: activeEvent ? String(activeEvent._id) : undefined,
          context: {
            title: activeEvent ? activeEvent.title : manualTitle.trim(),
            category: activeEvent ? activeEvent.category : manualCategory,
            city: activeEvent ? activeEvent.city : manualCity.trim(),
            totalCapacity: totalCapacity > 0 ? totalCapacity : undefined,
            totalCostInr: totalCostInput.trim() !== '' && Number(totalCostInput) >= 0 ? Number(totalCostInput) : undefined,
            pricingObjective,
            currentTiers: tiers,
            targetCategoryName: target.name,
            isLiveEvent,
          },
        }),
      });
      const updated = Array.isArray(res.data.tiers) ? (res.data.tiers[0] as Record<string, unknown> | undefined) : undefined;
      if (updated) {
        setEditableRecTiers((prev) =>
          prev.map((row, i) =>
            i === idx
              ? {
                  ...row,
                  recommendedPriceInr: Number(updated.recommendedPriceInr) || row.recommendedPriceInr,
                  minPriceInr: Number(updated.minPriceInr) || row.minPriceInr,
                  maxPriceInr: Number(updated.maxPriceInr) || row.maxPriceInr,
                  recommendedQuantity: updated.recommendedQuantity ? Number(updated.recommendedQuantity) : row.recommendedQuantity,
                  spreadNote: String(updated.spreadNote || row.spreadNote),
                  strategy: String(updated.strategy || row.strategy),
                  perksHint: String(updated.perksHint || row.perksHint),
                  rationale: String(updated.rationale || row.rationale),
                  risksAndLimitations: String(updated.risksAndLimitations || row.risksAndLimitations),
                  status: 'PENDING',
                }
              : row
          )
        );
      }
      if (res.quota) setStatus(res.quota);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to regenerate category suggestion.');
    } finally {
      setRegenCatIdx(null);
    }
  };

  const loadRecommendedTiersIntoCalc = (
    recTiers: Array<{ name: string; recommendedPriceInr: number; suggestedCapacityPct: number; recommendedQuantity?: number | null }>
  ) => {
    const cap = Math.max(10, totalCapacity || 200);
    const nextRows = recTiers.map((rt) => ({
      name: rt.name,
      priceInr: Math.max(0, Math.round(rt.recommendedPriceInr)),
      capacity:
        rt.recommendedQuantity && rt.recommendedQuantity > 0
          ? Math.round(rt.recommendedQuantity)
          : Math.max(1, Math.round((cap * Math.max(1, rt.suggestedCapacityPct)) / 100)),
    }));
    setTiers(nextRows);
    setConfirmOpen(false);
    setNotice('Loaded approved pricing structure into the Revenue Scenario Calculator (live published prices were NOT modified).');
    setTimeout(() => setNotice(''), 4500);
  };

  const unconfigured = status?.configured === false || aiErrorCode === 'AI_PROVIDER_UNCONFIGURED';

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-start justify-between gap-sm">
        <div>
          <span className="font-label text-label-sm uppercase text-electric-purple">
            AI 3 • Pricing Strategy &amp; Revenue Scenarios
          </span>
          <h1 className="font-headline text-headline-lg text-main-text">AI Ticket Pricing Advisor</h1>
          <p className="font-body text-body-md text-muted-text">
            Model deterministic ticket revenue scenarios and request AI pricing guidance without changing live prices automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-xs">
          <span className="px-sm py-xs rounded-full bg-purple-light text-electric-purple font-label text-label-sm tabular-nums">
            {status
              ? status.configured
                ? `${status.remainingToday}/${status.dailyLimit} AI calls left today`
                : 'Calculator ready • AI key not set'
              : 'Loading status...'}
          </span>
          <Link
            to="/organizer/pricing"
            className="min-h-[40px] px-sm rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-md inline-flex items-center gap-micro hover:border-electric-purple"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">sell</span>
            Tickets &amp; Pricing
          </Link>
        </div>
      </div>

      {isLiveEvent && (
        <div className="p-sm rounded-md bg-warning/15 border border-warning/40 text-main-text font-body text-body-sm">
          <strong>Live Event Rule:</strong> Recommendations here are advisory only. Changing a <strong>LIVE</strong> event price by more than 10% in Tickets &amp; Pricing returns it to Admin Approval.
        </div>
      )}

      {notice && (
        <div role="status" className="p-sm rounded-md bg-success/15 text-main-text font-label text-label-md">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        {/* Left: Inputs & Tiers */}
        <div className="lg:col-span-5 flex flex-col gap-md">
          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">1. Event &amp; Cost Inputs</h2>
            {loadingEvents ? (
              <p className="font-body text-body-sm text-muted-text">Loading events...</p>
            ) : (
              <select
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
                aria-label="Select event"
                className="h-[42px] px-sm rounded-md border border-border-line bg-page-bg font-body text-body-sm"
              >
                <option value="">Manual event brief</option>
                {events.map((ev) => (
                  <option key={ev._id} value={ev._id}>
                    {ev.title} ({ev.city})
                  </option>
                ))}
              </select>
            )}

            {!activeEvent && (
              <div className="flex flex-col gap-xs">
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Event name"
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                />
                <div className="grid grid-cols-2 gap-xs">
                  <select
                    value={manualCategory}
                    onChange={(e) => setManualCategory(e.target.value)}
                    className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                  >
                    <option>Concerts</option>
                    <option>Comedy</option>
                    <option>Food Festivals</option>
                    <option>Sports</option>
                    <option>Workshops</option>
                    <option>Tech &amp; Meetups</option>
                    <option>Arts &amp; Culture</option>
                  </select>
                  <input
                    type="text"
                    value={manualCity}
                    onChange={(e) => setManualCity(e.target.value)}
                    placeholder="City"
                    className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-xs">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">Event Type</span>
                <select
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value)}
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                >
                  <option value="Offline">Offline</option>
                  <option value="Online">Online</option>
                  <option value="Hybrid">Hybrid</option>
                </select>
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">Duration (hrs)</span>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={durationHours}
                  onChange={(e) => setDurationHours(e.target.value)}
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-xs">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">Pricing Objective</span>
                <select
                  value={pricingObjective}
                  onChange={(e) => setPricingObjective(e.target.value as typeof pricingObjective)}
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                >
                  <option value="affordable">Affordable</option>
                  <option value="balanced">Balanced</option>
                  <option value="premium">Premium</option>
                  <option value="revenue_focused">Revenue-Focused</option>
                </select>
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">Expected Audience</span>
                <input
                  type="number"
                  min={1}
                  value={expectedAudienceSize}
                  onChange={(e) => setExpectedAudienceSize(e.target.value)}
                  placeholder="e.g., 180"
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm tabular-nums"
                />
              </label>
            </div>
            <input
              type="text"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="Target audience (e.g., students, working professionals)"
              className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
            />
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-sm">Estimated Total Event Cost (₹, optional)</span>
              <input
                type="number"
                min={0}
                value={totalCostInput}
                onChange={(e) => setTotalCostInput(e.target.value)}
                placeholder="Venue + artist + marketing budget"
                className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm tabular-nums"
              />
            </label>
            <textarea
              rows={2}
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              placeholder="Optional pricing notes (e.g., premium seating, food included)..."
              className="p-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
            />
          </div>

          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-md text-main-text">
                2. Ticket Tiers ({totalCapacity} seats)
              </h2>
              <button
                type="button"
                onClick={() => setTiers((prev) => [...prev, { name: `Tier ${prev.length + 1}`, priceInr: 999, capacity: 50 }])}
                className="px-xs py-micro rounded bg-purple-light text-electric-purple font-label text-label-sm"
              >
                + Add Tier
              </button>
            </div>

            <div className="flex flex-col gap-xs">
              {tiers.map((t, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-micro items-center">
                  <input
                    type="text"
                    value={t.name}
                    aria-label={`Tier ${idx + 1} name`}
                    onChange={(e) =>
                      setTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)))
                    }
                    className="col-span-5 h-[36px] px-xs rounded border border-border-line bg-page-bg text-caption"
                  />
                  <input
                    type="number"
                    min={0}
                    value={t.priceInr}
                    aria-label={`Tier ${idx + 1} price`}
                    onChange={(e) =>
                      setTiers((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, priceInr: Number(e.target.value) } : row))
                      )
                    }
                    className="col-span-3 h-[36px] px-xs rounded border border-border-line bg-page-bg text-caption tabular-nums"
                  />
                  <input
                    type="number"
                    min={1}
                    value={t.capacity}
                    aria-label={`Tier ${idx + 1} capacity`}
                    onChange={(e) =>
                      setTiers((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, capacity: Number(e.target.value) } : row))
                      )
                    }
                    className="col-span-3 h-[36px] px-xs rounded border border-border-line bg-page-bg text-caption tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={tiers.length <= 1}
                    aria-label={`Remove ${t.name}`}
                    onClick={() => setTiers((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 h-[36px] text-muted-text hover:text-error disabled:opacity-30"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-micro text-caption">
              <label className="flex flex-col gap-micro">
                <span className="text-muted-text">Conservative %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={conservativePct}
                  onChange={(e) => setConservativePct(e.target.value)}
                  className="h-[34px] px-xs rounded border border-border-line bg-page-bg tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="text-muted-text">Expected %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={expectedPct}
                  onChange={(e) => setExpectedPct(e.target.value)}
                  className="h-[34px] px-xs rounded border border-border-line bg-page-bg tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="text-muted-text">Optimistic %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={optimisticPct}
                  onChange={(e) => setOptimisticPct(e.target.value)}
                  className="h-[34px] px-xs rounded border border-border-line bg-page-bg tabular-nums"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={calcLoading}
              onClick={runScenarios}
              className="min-h-[42px] w-full rounded-md bg-deep-navy text-card-surface font-label text-label-md hover:brightness-110 transition disabled:opacity-50"
            >
              {calcLoading ? 'Calculating...' : 'Calculate Revenue Scenarios'}
            </button>
            {calcError && <p role="alert" className="font-label text-label-sm text-error">{calcError}</p>}
          </div>
        </div>

        {/* Right: Deterministic Scenarios + AI Advisor */}
        <div className="lg:col-span-7 flex flex-col gap-md">
          {/* Deterministic Calculator Output */}
          <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <div className="flex flex-wrap items-center justify-between gap-xs">
              <h2 className="font-headline text-title-md text-main-text">
                Revenue Scenario Analysis (Deterministic Math)
              </h2>
              <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-muted-text">
                No AI Quota Used
              </span>
            </div>

            {!scenarioData ? (
              <p className="font-body text-body-sm text-muted-text">
                Configure your ticket tiers and optional event cost on the left, then click <strong>Calculate Revenue Scenarios</strong> to preview 30% / 50% / 75% / 100% sell-through estimates.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-xs text-caption">
                  <div className="p-xs rounded bg-page-bg border border-border-line">
                    <span className="text-muted-text block">Capacity</span>
                    <strong className="text-main-text tabular-nums">{scenarioData.totalCapacity}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg border border-border-line">
                    <span className="text-muted-text block">Avg Ticket</span>
                    <strong className="text-main-text tabular-nums">{formatInrRaw(scenarioData.weightedAvgTicketPriceInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg border border-border-line">
                    <span className="text-muted-text block">Max Gross</span>
                    <strong className="text-main-text tabular-nums">{formatInrRaw(scenarioData.maxGrossRevenueInr)}</strong>
                  </div>
                  <div className="p-xs rounded bg-page-bg border border-border-line">
                    <span className="text-muted-text block">Break-Even</span>
                    <strong className="text-electric-purple tabular-nums">
                      {scenarioData.breakEvenTickets !== null ? `${scenarioData.breakEvenTickets} tix` : 'Enter cost'}
                    </strong>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-caption tabular-nums">
                    <thead>
                      <tr className="border-b border-border-line text-muted-text">
                        <th className="py-xs pr-xs">Scenario</th>
                        <th className="py-xs pr-xs">Tickets</th>
                        <th className="py-xs pr-xs">Gross</th>
                        <th className="py-xs pr-xs">Fees + Tax</th>
                        <th className="py-xs pr-xs">Est. Net Payout</th>
                        {scenarioData.totalCostInr !== null && <th className="py-xs">Est. Net After Costs</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {scenarioData.scenarios.map((row) => {
                        const totalDeductions = row.estimatedCommissionInr + row.gstOnCommissionInr + row.tdsInr;
                        return (
                          <tr key={`${row.label}-${row.bookingPct}`} className="border-b border-border-line/60">
                            <td className="py-xs pr-xs font-label">{row.label || `${row.bookingPct}%`} ({row.bookingPct}%)</td>
                            <td className="py-xs pr-xs">{row.ticketsSold}</td>
                            <td className="py-xs pr-xs">{formatInrRaw(row.grossRevenueInr)}</td>
                            <td className="py-xs pr-xs text-muted-text">-{formatInrRaw(totalDeductions)}</td>
                            <td className="py-xs pr-xs font-semibold text-main-text">{formatInrRaw(row.estimatedNetPayoutInr)}</td>
                            {scenarioData.totalCostInr !== null && (
                              <td className={`py-xs font-semibold ${(row.estimatedNetAfterCostsInr ?? 0) >= 0 ? 'text-success' : 'text-error'}`}>
                                {formatInrRaw(row.estimatedNetAfterCostsInr ?? 0)}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pure-CSS Visual Comparison Chart */}
                <div className="flex flex-col gap-xs pt-xs">
                  <span className="font-label text-label-sm text-muted-text">Scenario Gross vs. Estimated Net Payout</span>
                  {scenarioData.scenarios.map((row) => {
                    const max = Math.max(1, scenarioData.maxGrossRevenueInr);
                    const grossPct = Math.min(100, Math.round((row.grossRevenueInr / max) * 100));
                    const netPct = Math.min(100, Math.round((row.estimatedNetPayoutInr / max) * 100));
                    return (
                      <div key={`bar-${row.label}-${row.bookingPct}`} className="flex flex-col gap-micro text-caption">
                        <div className="flex justify-between">
                          <span className="font-label">{row.label || `${row.bookingPct}%`} ({row.bookingPct}%)</span>
                          <span className="tabular-nums text-muted-text">
                            Gross {formatInrRaw(row.grossRevenueInr)} • Net {formatInrRaw(row.estimatedNetPayoutInr)}
                          </span>
                        </div>
                        <div className="w-full h-3 rounded-full bg-page-bg overflow-hidden relative">
                          <div className="h-full bg-purple-light rounded-full" style={{ width: `${grossPct}%` }} />
                          <div className="h-full bg-electric-purple rounded-full absolute inset-y-0 left-0" style={{ width: `${netPct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <p className="font-body text-caption text-muted-text">
                  Assumes {scenarioData.feeRates.commissionPercent}% commission, {scenarioData.feeRates.gstOnCommissionPercent}% GST on commission, and {scenarioData.feeRates.tdsPercent}% TDS. {scenarioData.disclaimer}
                </p>
              </>
            )}
          </div>

          {/* Verified Ticket Category Performance */}
          {activeEvent && performanceData && (
            <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
              <div className="flex flex-wrap items-center justify-between gap-xs">
                <h2 className="font-headline text-title-md text-main-text">
                  Verified Ticket Category Performance
                </h2>
                <span className="text-caption text-muted-text tabular-nums">
                  {performanceData.totalSold} / {performanceData.totalCapacity} sold
                </span>
              </div>

              {!performanceData.hasSalesData ? (
                <p className="font-body text-body-sm text-muted-text">
                  No verified ticket sales recorded yet for this event. Performance rankings will appear once bookings occur (no fake statistics shown).
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs text-caption">
                    {performanceData.bestPerforming && (
                      <div className="p-xs rounded bg-success/10 border border-success/30">
                        <span className="text-muted-text block">Best-Performing Category</span>
                        <strong className="text-main-text">{performanceData.bestPerforming}</strong>
                      </div>
                    )}
                    {performanceData.slowMoving && (
                      <div className="p-xs rounded bg-warning/10 border border-warning/30">
                        <span className="text-muted-text block">Slowest-Moving Category</span>
                        <strong className="text-main-text">{performanceData.slowMoving}</strong>
                      </div>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-caption tabular-nums">
                      <thead>
                        <tr className="border-b border-border-line text-muted-text">
                          <th className="py-xs pr-xs">Category</th>
                          <th className="py-xs pr-xs">Sold / Cap</th>
                          <th className="py-xs pr-xs">Remaining</th>
                          <th className="py-xs pr-xs">Fill %</th>
                          <th className="py-xs">Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {performanceData.rows.map((r) => (
                          <tr key={r.name} className="border-b border-border-line/60">
                            <td className="py-xs pr-xs font-label">{r.name}</td>
                            <td className="py-xs pr-xs">{r.sold} / {r.capacity}</td>
                            <td className="py-xs pr-xs">{r.remaining}</td>
                            <td className="py-xs pr-xs">{r.bookingPct}%</td>
                            <td className="py-xs font-semibold">{formatInrRaw(r.revenueInr)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* AI Recommendations Panel */}
          <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <div className="flex flex-wrap items-center justify-between gap-xs">
              <h2 className="font-headline text-title-md text-main-text">
                AI Pricing Guidance
              </h2>
              <div className="flex flex-wrap gap-micro">
                {(
                  [
                    { key: 'PRICE_RECOMMENDATION', label: 'Price Ranges' },
                    { key: 'TIER_PRICING', label: 'Tier Spreads' },
                    { key: 'PRICING_STRATEGY', label: 'Strategies' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      setAction(tab.key);
                      setAiResult(null);
                      setAiError('');
                      setAiErrorCode('');
                      setRejectedFlag(false);
                    }}
                    className={`px-xs py-micro rounded-md font-label text-label-sm border ${
                      action === tab.key
                        ? 'bg-electric-purple text-card-surface border-electric-purple'
                        : 'bg-page-bg text-main-text border-border-line'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {unconfigured && (
              <div className="p-sm rounded-md bg-purple-light/60 border border-electric-purple/30 text-caption text-main-text">
                <strong className="text-electric-purple">AI Provider Not Configured:</strong> Add <code>GEMINI_API_KEY</code> (or <code>OPENAI_API_KEY</code>) in server environment variables to enable AI recommendations. The revenue scenario calculator above works without an AI key.
              </div>
            )}

            <button
              type="button"
              disabled={aiLoading || unconfigured}
              onClick={runAiAdvice}
              className="min-h-[44px] w-full rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition disabled:opacity-50 inline-flex items-center justify-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {aiLoading ? 'progress_activity' : 'auto_awesome'}
              </span>
              {aiLoading ? 'Analyzing pricing...' : aiResult ? 'Regenerate Recommendation' : 'Get AI Recommendation'}
            </button>

            {aiError && !unconfigured && (
              <div role="alert" className="p-sm rounded-md bg-error/10 border border-error/30 flex flex-col gap-xs">
                <p className="font-label text-label-sm text-error">{aiError}</p>
                <button
                  type="button"
                  onClick={runAiAdvice}
                  className="self-start px-xs py-micro rounded bg-card-surface border border-error/40 text-error font-label text-label-sm"
                >
                  Retry
                </button>
              </div>
            )}

            {aiResult && !rejectedFlag && (
              <div className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-sm">
                <div className="flex flex-wrap items-center justify-between gap-xs">
                  <span className="px-xs py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm">
                    {aiResult.dataBasis === 'HISTORICAL_PLUS_INPUT'
                      ? 'Historical + Input Basis'
                      : 'Input-Based Estimate (No Prior Sales Data)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRejectedFlag(true)}
                    className="font-label text-label-sm text-muted-text hover:text-error"
                  >
                    Reject
                  </button>
                </div>

                {action === 'PRICE_RECOMMENDATION' && (() => {
                  const low = Number(aiResult.data.lowInr || 0);
                  const rec = Number(aiResult.data.recommendedInr || 0);
                  const prem = Number(aiResult.data.premiumInr || 0);
                  const currentPrice = tiers.length > 0 ? Math.max(0, Number(tiers[0].priceInr) || 0) : 0;
                  const finalSuggested = Number(editedRecPrice);
                  const validEdited = Number.isFinite(finalSuggested) && finalSuggested >= 0;
                  const diff = validEdited ? Math.round(finalSuggested - currentPrice) : Math.round(rec - currentPrice);
                  const diffPct = currentPrice > 0 ? Math.round((diff / currentPrice) * 100) : null;
                  const triggersApproval = isLiveEvent && diffPct !== null && Math.abs(diffPct) > 10;

                  return (
                    <div className="flex flex-col gap-xs">
                      <div className="grid grid-cols-3 gap-xs text-center">
                        <div className="p-xs rounded bg-card-surface border border-border-line">
                          <span className="text-caption text-muted-text block">Min Suggested</span>
                          <strong className="font-headline text-title-md tabular-nums">{formatInrRaw(low)}</strong>
                        </div>
                        <div className="p-xs rounded bg-purple-light/60 border border-electric-purple/40">
                          <span className="text-caption text-electric-purple block">Recommended</span>
                          <strong className="font-headline text-title-md text-electric-purple tabular-nums">{formatInrRaw(rec)}</strong>
                        </div>
                        <div className="p-xs rounded bg-card-surface border border-border-line">
                          <span className="text-caption text-muted-text block">Max Suggested</span>
                          <strong className="font-headline text-title-md tabular-nums">{formatInrRaw(prem)}</strong>
                        </div>
                      </div>

                      {/* Current vs Suggested comparison + Edit */}
                      <div className="p-xs rounded bg-card-surface border border-border-line flex flex-col gap-micro">
                        <div className="flex flex-wrap items-center justify-between gap-xs text-caption">
                          <span><strong>Current ({tiers[0]?.name || 'Tier 1'}):</strong> {formatInrRaw(currentPrice)}</span>
                          <span className={diff === 0 ? 'text-muted-text' : diff > 0 ? 'text-electric-purple' : 'text-success'}>
                            {diff >= 0 ? '+' : ''}{formatInrRaw(diff)}{diffPct !== null ? ` (${diffPct >= 0 ? '+' : ''}${diffPct}%)` : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-xs">
                          <label className="text-caption text-muted-text">Edit Suggested Price (₹):</label>
                          <input
                            type="number"
                            min={0}
                            value={editedRecPrice}
                            onChange={(e) => setEditedRecPrice(e.target.value)}
                            className="w-28 h-[34px] px-xs rounded border border-border-line bg-page-bg text-caption tabular-nums"
                          />
                          <button
                            type="button"
                            disabled={!validEdited}
                            onClick={() => {
                              setTiers((prev) =>
                                prev.map((row, idx) => (idx === 0 ? { ...row, priceInr: Math.round(finalSuggested) } : row))
                              );
                              setNotice(`Accepted ${formatInrRaw(Math.round(finalSuggested))} into calculator preview for "${tiers[0]?.name || 'Tier 1'}" (live prices NOT changed).`);
                              setTimeout(() => setNotice(''), 4000);
                            }}
                            className="px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm disabled:opacity-50"
                          >
                            Accept into Preview
                          </button>
                        </div>
                        {triggersApproval && (
                          <p className="text-caption text-warning">
                            Note: Applying a &gt;10% price change to a LIVE event in Tickets &amp; Pricing returns it to Admin Approval.
                          </p>
                        )}
                      </div>

                      {Boolean(aiResult.data.pricingStrategy) && (
                        <p className="font-body text-caption text-main-text">
                          <strong>Strategy:</strong> {String(aiResult.data.pricingStrategy)}
                        </p>
                      )}
                      <p className="font-body text-body-sm text-main-text">{String(aiResult.data.rationale || '')}</p>
                      {Array.isArray(aiResult.data.factorsConsidered) && aiResult.data.factorsConsidered.length > 0 && (
                        <div className="flex flex-wrap gap-micro">
                          {(aiResult.data.factorsConsidered as string[]).map((f) => (
                            <span key={f} className="px-xs py-micro rounded bg-card-surface border border-border-line text-caption">
                              {f}
                            </span>
                          ))}
                        </div>
                      )}
                      {Array.isArray(aiResult.data.risksAndLimitations) && aiResult.data.risksAndLimitations.length > 0 && (
                        <div className="text-caption text-muted-text">
                          <strong>Risks &amp; Limitations:</strong>
                          <ul className="list-disc pl-sm mt-micro">
                            {(aiResult.data.risksAndLimitations as string[]).map((r, idx) => <li key={idx}>{r}</li>)}
                          </ul>
                        </div>
                      )}
                      {Array.isArray(aiResult.data.salesImprovementTips) && aiResult.data.salesImprovementTips.length > 0 && (
                        <div className="text-caption text-main-text">
                          <strong>Sales Improvement Tips:</strong>
                          <ul className="list-disc pl-sm mt-micro">
                            {(aiResult.data.salesImprovementTips as string[]).map((tip, idx) => <li key={idx}>{tip}</li>)}
                          </ul>
                        </div>
                      )}
                      {Array.isArray(aiResult.data.assumptions) && aiResult.data.assumptions.length > 0 && (
                        <div className="text-caption text-muted-text">
                          <strong>Assumptions:</strong>
                          <ul className="list-disc pl-sm mt-micro">
                            {(aiResult.data.assumptions as string[]).map((a, idx) => <li key={idx}>{a}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {action === 'TIER_PRICING' && editableRecTiers.length > 0 && (() => {
                  const acceptedRows = editableRecTiers.filter((t) => t.status !== 'REJECTED');
                  const plannedTotalQty = acceptedRows.reduce(
                    (sum, rt) =>
                      sum +
                      (rt.recommendedQuantity && rt.recommendedQuantity > 0
                        ? rt.recommendedQuantity
                        : Math.max(1, Math.round(((totalCapacity || 200) * Math.max(1, rt.suggestedCapacityPct)) / 100))),
                    0
                  );
                  return (
                    <div className="flex flex-col gap-xs">
                      {editableRecTiers.map((t, i) => (
                        <div
                          key={`${t.name}-${i}`}
                          className={`p-xs rounded bg-card-surface border flex flex-col gap-micro ${
                            t.status === 'ACCEPTED'
                              ? 'border-success/60'
                              : t.status === 'REJECTED'
                                ? 'border-border-line opacity-60'
                                : 'border-border-line'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-xs">
                            <div className="flex flex-wrap items-center gap-xs">
                              <strong className="font-body text-body-sm">{t.name}</strong>
                              <span
                                className={`px-xs py-0.5 rounded-full text-[11px] font-label ${
                                  t.status === 'ACCEPTED'
                                    ? 'bg-success/15 text-success'
                                    : t.status === 'REJECTED'
                                      ? 'bg-error/10 text-error'
                                      : 'bg-purple-light text-electric-purple'
                                }`}
                              >
                                {t.status}
                              </span>
                            </div>
                            <span className="text-caption text-muted-text tabular-nums">
                              Range: {formatInrRaw(t.minPriceInr)}–{formatInrRaw(t.maxPriceInr)} • Qty: {t.recommendedQuantity ?? `${t.suggestedCapacityPct}%`}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-xs text-caption">
                            <label className="text-muted-text">Suggested Price (₹):</label>
                            <input
                              type="number"
                              min={0}
                              value={t.recommendedPriceInr}
                              onChange={(e) =>
                                setEditableRecTiers((prev) =>
                                  prev.map((row, idx) =>
                                    idx === i ? { ...row, recommendedPriceInr: Math.max(0, Number(e.target.value) || 0) } : row
                                  )
                                )
                              }
                              className="w-24 h-[32px] px-xs rounded border border-border-line bg-page-bg tabular-nums"
                            />
                            {t.spreadNote && <span className="text-muted-text">({t.spreadNote})</span>}
                          </div>

                          {t.strategy && <p className="text-caption text-main-text"><strong>Strategy:</strong> {t.strategy}</p>}
                          <p className="text-caption text-muted-text">
                            {t.rationale}{t.perksHint ? ` • Benefits: ${t.perksHint}` : ''}
                          </p>
                          {t.risksAndLimitations && (
                            <p className="text-caption text-warning"><strong>Risk:</strong> {t.risksAndLimitations}</p>
                          )}

                          <div className="flex flex-wrap gap-micro mt-micro">
                            <button
                              type="button"
                              onClick={() =>
                                setEditableRecTiers((prev) =>
                                  prev.map((row, idx) => (idx === i ? { ...row, status: 'ACCEPTED' } : row))
                                )
                              }
                              className="px-xs py-0.5 rounded bg-success/15 text-success font-label text-label-sm"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditableRecTiers((prev) =>
                                  prev.map((row, idx) => (idx === i ? { ...row, status: 'REJECTED' } : row))
                                )
                              }
                              className="px-xs py-0.5 rounded bg-page-bg border border-border-line text-muted-text font-label text-label-sm"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={regenCatIdx !== null}
                              onClick={() => handleRegenerateSingleCategory(i)}
                              className="px-xs py-0.5 rounded bg-purple-light text-electric-purple font-label text-label-sm disabled:opacity-50"
                            >
                              {regenCatIdx === i ? 'Regenerating...' : 'Regenerate'}
                            </button>
                          </div>
                        </div>
                      ))}

                      {!confirmOpen ? (
                        <button
                          type="button"
                          disabled={acceptedRows.length === 0}
                          onClick={() => setConfirmOpen(true)}
                          className="self-start px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm disabled:opacity-50"
                        >
                          Review Complete Pricing Structure
                        </button>
                      ) : (
                        <div className="p-sm rounded bg-purple-light/40 border border-electric-purple/40 flex flex-col gap-micro text-caption">
                          <strong>Confirm Pricing Structure Preview</strong>
                          <span>
                            Categories: {acceptedRows.length} • Planned Tickets: {plannedTotalQty}
                            {totalCapacity > 0 && plannedTotalQty > totalCapacity ? ' (exceeds current capacity — adjust in calculator)' : ''}
                          </span>
                          <ul className="list-disc pl-sm">
                            {acceptedRows.map((rt) => (
                              <li key={rt.name}>
                                {rt.name}: <strong>{formatInrRaw(rt.recommendedPriceInr)}</strong>
                              </li>
                            ))}
                          </ul>
                          <div className="flex flex-wrap gap-xs mt-micro">
                            <button
                              type="button"
                              onClick={() => loadRecommendedTiersIntoCalc(acceptedRows)}
                              className="px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm"
                            >
                              Confirm &amp; Load into Calculator
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmOpen(false)}
                              className="px-sm py-micro rounded bg-card-surface border border-border-line text-muted-text font-label text-label-sm"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {action === 'PRICING_STRATEGY' && Array.isArray(aiResult.data.strategies) && (
                  <div className="flex flex-col gap-xs">
                    {(aiResult.data.strategies as Array<{ type: string; headline: string; recommendation: string; tradeoff: string }>).map((s, i) => (
                      <div key={i} className="p-xs rounded bg-card-surface border border-border-line flex flex-col gap-micro">
                        <span className="font-label text-label-sm uppercase text-electric-purple">{s.type}</span>
                        <strong className="font-body text-body-sm">{s.headline}</strong>
                        <p className="text-caption text-main-text">{s.recommendation}</p>
                        {s.tradeoff && <p className="text-caption text-muted-text"><strong>Tradeoff:</strong> {s.tradeoff}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {rejectedFlag && (
              <p className="font-body text-caption text-muted-text">
                Recommendation dismissed. No ticket prices were modified.
              </p>
            )}
          </div>
        </div>
      </div>
    </OrganizerLayout>
  );
}

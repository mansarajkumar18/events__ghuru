import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

type TabKey = 'STRATEGY' | 'CAMPAIGN_PLAN' | 'CALENDAR' | 'CONTENT' | 'PERFORMANCE';
type CalendarViewMode = 'MONTHLY' | 'WEEKLY' | 'DAILY';

interface AiStatusResp {
  configured: boolean;
  provider: string;
  model: string | null;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
}

interface CalendarActivity {
  id: string;
  stage: 'PRE_EVENT' | 'MID_CAMPAIGN' | 'FINAL_COUNTDOWN' | 'POST_EVENT';
  scheduledDate: string;
  dayLabel: string;
  channel: string;
  activityType: string;
  topic: string;
  description: string;
  objective: string;
  ai2SuggestedAction: string;
  status: 'PENDING' | 'COMPLETED';
}

interface SavedCampaign {
  id: string;
  eventId: string | null;
  title: string;
  cadenceSummary: string;
  startDate: string | null;
  endDate: string | null;
  eventDate: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED';
  activities: CalendarActivity[];
}

interface CalendarViews {
  monthly: Record<string, CalendarActivity[]>;
  weekly: Record<string, CalendarActivity[]>;
  daily: Record<string, CalendarActivity[]>;
  statusCounts: { total: number; pending: number; completed: number };
  persistenceMode: string;
}

interface ContentVariation {
  id: string;
  headline: string;
  body: string;
  cta: string;
  hashtags: string[];
}

interface SavedContent {
  id: string;
  eventId: string | null;
  campaignId: string | null;
  activityId: string | null;
  platform: string;
  contentType: string;
  tone: string;
  language: string;
  length: string;
  headline: string;
  body: string;
  cta: string;
  hashtags: string[];
}

interface PerformanceResp {
  scope: 'EVENT' | 'PORTFOLIO';
  eventTitle: string;
  performance: {
    hasBookingData: boolean;
    hasAttributionData: boolean;
    totals: {
      confirmedBookingsCount: number;
      confirmedTicketsSold: number;
      grossRevenueInr: number;
      trackedBookingsCount: number;
      untrackedBookingsCount: number;
      overallConversionPct: number | null;
    };
    channels: Array<{
      source: string;
      confirmedBookingsCount: number;
      shareOfBookingsPct: number;
      grossRevenueInr: number;
      conversionPct: number | null;
    }>;
    topChannel: string | null;
    limitations: string[];
  };
}

const CHANNEL_OPTIONS = ['Instagram', 'WhatsApp', 'Facebook', 'Email', 'Offline'];
const PLATFORMS = [
  ['INSTAGRAM_POST', 'Instagram Post'],
  ['INSTAGRAM_STORY', 'Instagram Story'],
  ['FACEBOOK_POST', 'Facebook Post'],
  ['WHATSAPP', 'WhatsApp'],
  ['EMAIL', 'Email'],
] as const;
const CONTENT_TYPES = [
  ['EVENT_ANNOUNCEMENT', 'Event Announcement'],
  ['EARLY_BIRD', 'Early-Bird Promo'],
  ['BOOKING_REMINDER', 'Booking Reminder'],
  ['LAST_MINUTE_REMINDER', 'Last-Minute Reminder'],
  ['HIGHLIGHT_POST', 'Event Highlight'],
] as const;
const TONES = ['PROFESSIONAL', 'FRIENDLY', 'EXCITING', 'URGENT'] as const;
const LENGTHS = ['SHORT', 'MEDIUM', 'LONG'] as const;

export function AiMarketingAssistantPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [status, setStatus] = useState<AiStatusResp | null>(null);
  const [tab, setTab] = useState<TabKey>('STRATEGY');

  // Shared context
  const [selectedEventId, setSelectedEventId] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [objective, setObjective] = useState('Increase ticket sales');
  const [budgetNotes, setBudgetNotes] = useState('');
  const [selectedChannels, setSelectedChannels] = useState<string[]>(['Instagram', 'WhatsApp', 'Email']);
  const [scheduleDays, setScheduleDays] = useState('14');
  const [excludeDemo, setExcludeDemo] = useState(true);

  // Strategy & Plan
  const [strategyData, setStrategyData] = useState<Record<string, unknown> | null>(null);
  const [campaignPlanData, setCampaignPlanData] = useState<Record<string, unknown> | null>(null);

  // Campaign Calendar (Phase 3 CRUD)
  const [campaigns, setCampaigns] = useState<SavedCampaign[]>([]);
  const [activeCampaign, setActiveCampaign] = useState<SavedCampaign | null>(null);
  const [calendarViews, setCalendarViews] = useState<CalendarViews | null>(null);
  const [viewMode, setViewMode] = useState<CalendarViewMode>('WEEKLY');
  const [newActDate, setNewActDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newActChannel, setNewActChannel] = useState('Instagram');
  const [newActTopic, setNewActTopic] = useState('');

  // Promo Content (Phase 4)
  const [platform, setPlatform] = useState('INSTAGRAM_POST');
  const [contentType, setContentType] = useState('EVENT_ANNOUNCEMENT');
  const [tone, setTone] = useState('FRIENDLY');
  const [length, setLength] = useState('MEDIUM');
  const [language, setLanguage] = useState('English');
  const [linkedCampaignId, setLinkedCampaignId] = useState('');
  const [linkedActivityId, setLinkedActivityId] = useState('');
  const [variations, setVariations] = useState<ContentVariation[]>([]);
  const [savedContents, setSavedContents] = useState<SavedContent[]>([]);

  // Performance
  const [perfData, setPerfData] = useState<PerformanceResp | null>(null);
  const [perfAdvice, setPerfAdvice] = useState<Record<string, unknown> | null>(null);
  const [loadingPerf, setLoadingPerf] = useState(false);

  // Feedback / loading / error
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [dash, st, cmpResp, cntResp] = await Promise.all([
          apiFetch<{ events: EventDoc[] }>('/organizer/dashboard'),
          apiFetch<AiStatusResp>('/organizer/marketing-assistant/status').catch(() => null),
          apiFetch<{ campaigns: SavedCampaign[] }>('/organizer/marketing-assistant/campaigns').catch(() => ({ campaigns: [] })),
          apiFetch<{ items: SavedContent[] }>('/organizer/marketing-assistant/content').catch(() => ({ items: [] })),
        ]);
        if (!active) return;
        setEvents(Array.isArray(dash.events) ? dash.events : []);
        if (st) setStatus(st);
        setCampaigns(cmpResp.campaigns || []);
        setSavedContents(cntResp.items || []);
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

  const loadCampaignDetail = useCallback(async (id: string) => {
    try {
      const resp = await apiFetch<{ campaign: SavedCampaign; views: CalendarViews }>(
        `/organizer/marketing-assistant/campaigns/${id}`
      );
      setActiveCampaign(resp.campaign);
      setCalendarViews(resp.views);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load campaign.');
    }
  }, []);

  const loadPerformance = useCallback(async () => {
    setLoadingPerf(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams();
      if (selectedEventId) qs.set('eventId', selectedEventId);
      qs.set('excludeDemo', String(excludeDemo));
      const resp = await apiFetch<PerformanceResp>(`/organizer/marketing-assistant/performance?${qs.toString()}`);
      setPerfData(resp);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load marketing performance.');
      setPerfData(null);
    } finally {
      setLoadingPerf(false);
    }
  }, [selectedEventId, excludeDemo]);

  useEffect(() => {
    if (!loadingEvents && tab === 'PERFORMANCE') {
      void loadPerformance();
    }
  }, [loadingEvents, tab, loadPerformance]);

  function toggleChannel(ch: string) {
    setSelectedChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
    );
  }

  async function handleGenerateStrategy() {
    setBusy(true);
    setErrorMsg('');
    try {
      const resp = await apiFetch<{ data: Record<string, unknown>; quota: AiStatusResp }>(
        '/organizer/marketing-assistant/strategy',
        {
          method: 'POST',
          body: JSON.stringify({
            eventId: selectedEventId || undefined,
            excludeDemo,
            context: { targetAudience, objective, budgetNotes, preferredChannels: selectedChannels },
          }),
        }
      );
      setStrategyData(resp.data);
      setStatus(resp.quota);
      showNotice('Marketing strategy generated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Strategy generation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateAction(action: 'CAMPAIGN_PLAN' | 'CALENDAR' | 'PERFORMANCE_ADVICE') {
    setBusy(true);
    setErrorMsg('');
    try {
      const resp = await apiFetch<{ data: Record<string, unknown>; quota: AiStatusResp }>(
        '/organizer/marketing-assistant/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            eventId: selectedEventId || undefined,
            excludeDemo,
            context: {
              targetAudience,
              objective,
              budgetNotes,
              preferredChannels: selectedChannels,
              scheduleDays: Math.min(30, Math.max(3, Number(scheduleDays) || 14)),
            },
          }),
        }
      );
      setStatus(resp.quota);
      if (action === 'CAMPAIGN_PLAN') {
        setCampaignPlanData(resp.data);
        showNotice('Campaign plan generated.');
      } else if (action === 'CALENDAR') {
        const items = Array.isArray(resp.data.items)
          ? (resp.data.items as Array<Record<string, unknown>>)
          : [];
        const baseDate = new Date();
        const activities = items.map((it, idx) => ({
          stage: String(it.stage || 'PRE_EVENT'),
          scheduledDate:
            typeof it.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.scheduledDate)
              ? it.scheduledDate
              : new Date(baseDate.getTime() + idx * 86_400_000).toISOString().slice(0, 10),
          dayLabel: String(it.dayLabel || `Day ${idx + 1}`),
          channel: String(it.channel || 'Instagram'),
          activityType: String(it.activityType || 'Announcement'),
          topic: String(it.topic || `Activity ${idx + 1}`),
          description: String(it.description || ''),
          objective: String(it.objective || it.goal || ''),
          ai2SuggestedAction: String(it.ai2SuggestedAction || 'SOCIAL_CAPTION'),
        }));
        const saveResp = await apiFetch<{ campaign: SavedCampaign; views: CalendarViews }>(
          '/organizer/marketing-assistant/campaigns',
          {
            method: 'POST',
            body: JSON.stringify({
              eventId: selectedEventId || undefined,
              title: String(resp.data.calendarTitle || 'AI Campaign Calendar'),
              cadenceSummary: String(resp.data.cadenceSummary || ''),
              activities,
            }),
          }
        );
        setCampaigns((prev) => [saveResp.campaign, ...prev]);
        setActiveCampaign(saveResp.campaign);
        setCalendarViews(saveResp.views);
        showNotice('Campaign calendar generated and saved.');
      } else {
        setPerfAdvice(resp.data);
        showNotice('Performance advice generated.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateManualCampaign() {
    if (!newActTopic.trim()) return;
    setErrorMsg('');
    try {
      if (!activeCampaign) {
        const resp = await apiFetch<{ campaign: SavedCampaign; views: CalendarViews }>(
          '/organizer/marketing-assistant/campaigns',
          {
            method: 'POST',
            body: JSON.stringify({
              eventId: selectedEventId || undefined,
              title: 'My Campaign Calendar',
              activities: [{ scheduledDate: newActDate, channel: newActChannel, topic: newActTopic.trim(), stage: 'PRE_EVENT' }],
            }),
          }
        );
        setCampaigns((prev) => [resp.campaign, ...prev]);
        setActiveCampaign(resp.campaign);
        setCalendarViews(resp.views);
      } else {
        const resp = await apiFetch<{ campaign: SavedCampaign; views: CalendarViews }>(
          `/organizer/marketing-assistant/campaigns/${activeCampaign.id}/activities`,
          {
            method: 'POST',
            body: JSON.stringify({ scheduledDate: newActDate, channel: newActChannel, topic: newActTopic.trim(), stage: 'PRE_EVENT' }),
          }
        );
        setActiveCampaign(resp.campaign);
        setCalendarViews(resp.views);
      }
      setNewActTopic('');
      showNotice('Activity added.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add activity.');
    }
  }

  async function toggleActivityStatus(act: CalendarActivity) {
    if (!activeCampaign) return;
    try {
      const next = act.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
      const resp = await apiFetch<{ campaign: SavedCampaign; views: CalendarViews }>(
        `/organizer/marketing-assistant/campaigns/${activeCampaign.id}/activities/${act.id}`,
        { method: 'PATCH', body: JSON.stringify({ status: next }) }
      );
      setActiveCampaign(resp.campaign);
      setCalendarViews(resp.views);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function deleteActivity(actId: string) {
    if (!activeCampaign) return;
    try {
      const resp = await apiFetch<{ campaign: SavedCampaign; views: CalendarViews }>(
        `/organizer/marketing-assistant/campaigns/${activeCampaign.id}/activities/${actId}`,
        { method: 'DELETE' }
      );
      setActiveCampaign(resp.campaign);
      setCalendarViews(resp.views);
      showNotice('Activity removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove activity.');
    }
  }

  async function handleGeneratePromoContent() {
    setBusy(true);
    setErrorMsg('');
    try {
      const selectedEv = events.find((e) => (e._id || (e as unknown as { id?: string }).id) === selectedEventId);
      const resp = await apiFetch<{ variations: ContentVariation[]; quota: AiStatusResp }>(
        '/organizer/marketing-assistant/content/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            eventId: selectedEventId || undefined,
            eventTitle: selectedEv?.title,
            campaignId: linkedCampaignId || undefined,
            activityId: linkedActivityId || undefined,
            platform,
            contentType,
            tone,
            length,
            language,
            targetAudience,
            objective,
          }),
        }
      );
      setVariations(resp.variations || []);
      setStatus(resp.quota);
      showNotice('Generated promotional content variations.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Content generation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveVariation(v: ContentVariation) {
    setErrorMsg('');
    try {
      const resp = await apiFetch<{ content: SavedContent }>('/organizer/marketing-assistant/content', {
        method: 'POST',
        body: JSON.stringify({
          eventId: selectedEventId || null,
          campaignId: linkedCampaignId || null,
          activityId: linkedActivityId || null,
          platform,
          contentType,
          tone,
          language,
          length,
          headline: v.headline,
          body: v.body,
          cta: v.cta,
          hashtags: v.hashtags,
        }),
      });
      setSavedContents((prev) => [resp.content, ...prev]);
      showNotice('Draft saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save draft.');
    }
  }

  async function handleDeleteSavedContent(id: string) {
    if (!window.confirm('Delete this saved promotional draft?')) return;
    try {
      await apiFetch(`/organizer/marketing-assistant/content/${id}`, { method: 'DELETE' });
      setSavedContents((prev) => prev.filter((c) => c.id !== id));
      showNotice('Draft deleted.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  function copyText(text: string) {
    void navigator.clipboard.writeText(text).then(() => showNotice('Copied to clipboard.'));
  }

  function jumpToContentForActivity(act: CalendarActivity) {
    if (!activeCampaign) return;
    setLinkedCampaignId(activeCampaign.id);
    setLinkedActivityId(act.id);
    const ch = act.channel.toUpperCase();
    if (ch.includes('WHATSAPP')) setPlatform('WHATSAPP');
    else if (ch.includes('EMAIL')) setPlatform('EMAIL');
    else if (ch.includes('FACEBOOK')) setPlatform('FACEBOOK_POST');
    else if (ch.includes('STORY')) setPlatform('INSTAGRAM_STORY');
    else setPlatform('INSTAGRAM_POST');
    setTab('CONTENT');
  }

  const groupedEntries = calendarViews
    ? Object.entries(
        viewMode === 'MONTHLY'
          ? calendarViews.monthly
          : viewMode === 'WEEKLY'
            ? calendarViews.weekly
            : calendarViews.daily
      ).sort(([a], [b]) => a.localeCompare(b))
    : [];

  return (
    <OrganizerLayout>
      <div className="max-w-7xl mx-auto flex flex-col gap-lg pb-xl overflow-x-hidden">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-start md:justify-between gap-md">
          <div>
            <div className="inline-flex items-center gap-xs px-sm py-xxs rounded-full bg-brand-primary/10 text-brand-primary text-xs font-semibold mb-xs">
              <span className="material-symbols-outlined text-[15px]">rocket_launch</span>
              AI 6 • Marketing Assistant
            </div>
            <h1 className="text-h1 font-extrabold text-text-primary tracking-tight">AI Marketing Assistant</h1>
            <p className="text-sm text-text-secondary mt-xxs max-w-2xl">
              End-to-end event marketing: strategy, phased campaign plan, monthly/weekly/daily campaign calendar,
              promotional content drafts, and verified UTM & promo attribution.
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
                {status.configured ? `AI Ready • ${status.remainingToday}/${status.dailyLimit} left` : 'AI Unconfigured'}
              </span>
            )}
            <Link
              to="/organizer/content-studio"
              className="px-sm py-1.5 rounded-md border border-border-line bg-white text-xs font-semibold text-brand-primary hover:bg-bg-soft"
            >
              AI 2 Content Studio →
            </Link>
          </div>
        </header>

        {/* Overview Mini KPIs */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-sm">
          <div className="rounded-xl border border-border-line bg-white p-sm">
            <div className="text-[11px] text-text-secondary">Authorized Events</div>
            <div className="text-xl font-extrabold text-text-primary">{events.length}</div>
          </div>
          <div className="rounded-xl border border-border-line bg-white p-sm">
            <div className="text-[11px] text-text-secondary">Saved Campaigns</div>
            <div className="text-xl font-extrabold text-text-primary">{campaigns.length}</div>
          </div>
          <div className="rounded-xl border border-border-line bg-white p-sm">
            <div className="text-[11px] text-text-secondary">Saved Content Drafts</div>
            <div className="text-xl font-extrabold text-text-primary">{savedContents.length}</div>
          </div>
          <div className="rounded-xl border border-border-line bg-white p-sm">
            <div className="text-[11px] text-text-secondary">Active Calendar Progress</div>
            <div className="text-xl font-extrabold text-emerald-700">
              {calendarViews ? `${calendarViews.statusCounts.completed}/${calendarViews.statusCounts.total}` : '—'}
            </div>
          </div>
        </section>

        {/* Shared Event & Preferences Bar */}
        <section className="rounded-xl border border-border-line bg-white p-md shadow-sm">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-md">
            <div>
              <label htmlFor="ma-event" className="block text-xs font-semibold text-text-secondary mb-xxs">Event</label>
              <select
                id="ma-event"
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
                disabled={loadingEvents}
                className="w-full h-10 px-sm rounded-md border border-border-line bg-white text-sm"
              >
                <option value="">All My Events (Portfolio)</option>
                {events.map((ev) => {
                  const id = ev._id || (ev as unknown as { id?: string }).id || '';
                  return <option key={id} value={id}>{ev.title} ({ev.city})</option>;
                })}
              </select>
            </div>
            <div>
              <label htmlFor="ma-aud" className="block text-xs font-semibold text-text-secondary mb-xxs">Target Audience</label>
              <input
                id="ma-aud"
                type="text"
                placeholder="e.g. College youth, music fans"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                className="w-full h-10 px-sm rounded-md border border-border-line text-sm"
              />
            </div>
            <div>
              <label htmlFor="ma-obj" className="block text-xs font-semibold text-text-secondary mb-xxs">Objective</label>
              <input
                id="ma-obj"
                type="text"
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="w-full h-10 px-sm rounded-md border border-border-line text-sm"
              />
            </div>
            <div>
              <label htmlFor="ma-budget" className="block text-xs font-semibold text-text-secondary mb-xxs">Budget Notes (optional)</label>
              <input
                id="ma-budget"
                type="text"
                placeholder="e.g. Organic + ₹10,000 ads"
                value={budgetNotes}
                onChange={(e) => setBudgetNotes(e.target.value)}
                className="w-full h-10 px-sm rounded-md border border-border-line text-sm"
              />
            </div>
          </div>
          <div className="mt-sm pt-sm border-t border-border-line/70 flex flex-wrap items-center justify-between gap-sm">
            <div className="flex flex-wrap items-center gap-xs">
              <span className="text-xs font-semibold text-text-secondary mr-1">Channels:</span>
              {CHANNEL_OPTIONS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => toggleChannel(ch)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    selectedChannels.includes(ch) ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white text-text-secondary border-border-line'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-xs text-xs text-text-primary cursor-pointer">
              <input type="checkbox" checked={excludeDemo} onChange={(e) => setExcludeDemo(e.target.checked)} />
              Exclude demo records
            </label>
          </div>
        </section>

        {/* Alerts */}
        {errorMsg && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-md py-sm text-xs text-amber-900">{errorMsg}</div>}
        {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-md py-sm text-xs text-emerald-800">{notice}</div>}

        {/* Tabs */}
        <nav className="flex flex-wrap gap-xs border-b border-border-line pb-xs" role="tablist">
          {([
            ['STRATEGY', 'Strategy'],
            ['CAMPAIGN_PLAN', 'Campaign Plan'],
            ['CALENDAR', 'Campaign Calendar'],
            ['CONTENT', 'Promo Content'],
            ['PERFORMANCE', 'Performance'],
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

        {/* TAB 1: STRATEGY */}
        {tab === 'STRATEGY' && (
          <section className="rounded-xl border border-border-line bg-white p-md md:p-lg shadow-sm flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="text-base font-extrabold text-text-primary">Marketing Strategy Engine</h2>
                <p className="text-xs text-text-secondary">Generate event-specific objectives, target audiences, channels, and promo tactics.</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateStrategy()}
                className="h-9 px-md rounded-md bg-brand-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Generating...' : strategyData ? 'Regenerate Strategy' : 'Generate Strategy'}
              </button>
            </div>
            {!strategyData ? (
              <p className="text-xs text-text-secondary">Select an event above and click <strong>Generate Strategy</strong> to create a tailored recommendation.</p>
            ) : (
              <div className="flex flex-col gap-md text-xs">
                <div className="rounded-lg bg-bg-soft p-md border border-border-line">
                  <div className="font-bold text-text-secondary uppercase mb-1">Positioning</div>
                  <p className="text-sm text-text-primary">{String(strategyData.positioningSummary || '')}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                  <div className="rounded-lg border border-border-line p-sm">
                    <div className="font-bold text-text-primary mb-xs">Target Audiences</div>
                    <ul className="flex flex-col gap-2">
                      {((strategyData.targetAudiences as Array<{ segment: string; whyFit: string; bestChannel: string }>) || []).map((a, i) => (
                        <li key={i} className="border-b border-border-line/50 pb-1 last:border-0">
                          <span className="font-bold text-text-primary">{a.segment}</span>{' '}
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-primary/10 text-brand-primary">{a.bestChannel}</span>
                          <div className="text-text-secondary">{a.whyFit}</div>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-border-line p-sm">
                    <div className="font-bold text-text-primary mb-xs">Recommended Channels</div>
                    <ul className="flex flex-col gap-2">
                      {((strategyData.recommendedChannels as Array<{ channel: string; priority: string; approach: string; connected?: boolean }>) || []).map((c, i) => (
                        <li key={i} className="border-b border-border-line/50 pb-1 last:border-0">
                          <span className="font-bold text-text-primary">{c.channel}</span>{' '}
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-soft font-semibold">{c.priority}</span>{' '}
                          {!c.connected && <span className="text-[10px] text-text-secondary">(manual posting)</span>}
                          <div className="text-text-secondary">{c.approach}</div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                {Boolean(strategyData.disclaimer) && <p className="text-[11px] text-text-secondary">{String(strategyData.disclaimer)}</p>}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: CAMPAIGN PLAN */}
        {tab === 'CAMPAIGN_PLAN' && (
          <section className="rounded-xl border border-border-line bg-white p-md md:p-lg shadow-sm flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="text-base font-extrabold text-text-primary">Campaign Plan</h2>
                <p className="text-xs text-text-secondary">Phased promotional timeline with milestones and launch steps.</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateAction('CAMPAIGN_PLAN')}
                className="h-9 px-md rounded-md bg-brand-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Generating...' : campaignPlanData ? 'Regenerate Plan' : 'Generate Plan'}
              </button>
            </div>
            {campaignPlanData && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-md text-xs">
                {((campaignPlanData.phases as Array<{ phaseName: string; timing: string; goal: string; actionSteps: string[] }>) || []).map((p, i) => (
                  <div key={i} className="rounded-lg border border-border-line p-sm">
                    <div className="flex justify-between gap-xs mb-1">
                      <span className="font-bold text-text-primary">{p.phaseName}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary">{p.timing}</span>
                    </div>
                    <p className="text-text-secondary mb-1">{p.goal}</p>
                    <ul className="list-disc pl-4 text-text-secondary">{(p.actionSteps || []).map((s, si) => <li key={si}>{s}</li>)}</ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: CAMPAIGN CALENDAR (PHASE 3) */}
        {tab === 'CALENDAR' && (
          <section className="rounded-xl border border-border-line bg-white p-md md:p-lg shadow-sm flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="text-base font-extrabold text-text-primary">Campaign Calendar</h2>
                <p className="text-xs text-text-secondary">Monthly, weekly, and daily schedule synced with backend CRUD APIs.</p>
              </div>
              <div className="flex flex-wrap items-center gap-xs">
                <input type="number" min={3} max={30} value={scheduleDays} onChange={(e) => setScheduleDays(e.target.value)} className="w-16 h-9 px-2 rounded border border-border-line text-xs" />
                <button type="button" disabled={busy} onClick={() => void handleGenerateAction('CALENDAR')} className="h-9 px-md rounded-md bg-brand-primary text-white text-xs font-semibold cursor-pointer">
                  {busy ? 'Generating...' : 'Generate AI Calendar'}
                </button>
              </div>
            </div>

            {/* Saved campaigns selector + view toggle */}
            <div className="flex flex-wrap items-center justify-between gap-sm border-y border-border-line/70 py-sm">
              <div className="flex flex-wrap items-center gap-xs">
                {campaigns.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void loadCampaignDetail(c.id)}
                    className={`px-sm py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                      activeCampaign?.id === c.id ? 'bg-text-primary text-white border-text-primary' : 'bg-white border-border-line text-text-primary'
                    }`}
                  >
                    {c.title}
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                {(['MONTHLY', 'WEEKLY', 'DAILY'] as const).map((vm) => (
                  <button
                    key={vm}
                    type="button"
                    onClick={() => setViewMode(vm)}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                      viewMode === vm ? 'bg-brand-primary text-white' : 'bg-bg-soft text-text-secondary'
                    }`}
                  >
                    {vm}
                  </button>
                ))}
              </div>
            </div>

            {/* Add Manual Activity */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-xs items-end">
              <input type="date" value={newActDate} onChange={(e) => setNewActDate(e.target.value)} className="h-9 px-2 rounded border border-border-line text-xs" />
              <select value={newActChannel} onChange={(e) => setNewActChannel(e.target.value)} className="h-9 px-2 rounded border border-border-line text-xs">
                {CHANNEL_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input type="text" placeholder="Add manual activity topic..." value={newActTopic} onChange={(e) => setNewActTopic(e.target.value)} className="h-9 px-2 rounded border border-border-line text-xs" />
              <button type="button" onClick={() => void handleCreateManualCampaign()} className="h-9 px-sm rounded border border-brand-primary text-brand-primary text-xs font-semibold hover:bg-brand-primary/5 cursor-pointer">
                + Add Activity
              </button>
            </div>

            {groupedEntries.length === 0 ? (
              <p className="text-xs text-text-secondary">No saved campaign activities yet. Generate an AI calendar or add a manual activity above.</p>
            ) : (
              <div className="flex flex-col gap-md">
                {groupedEntries.map(([bucket, acts]) => (
                  <div key={bucket} className="rounded-lg border border-border-line p-sm">
                    <div className="text-xs font-bold text-text-primary mb-xs">{viewMode === 'WEEKLY' ? `Week of ${bucket}` : bucket}</div>
                    <div className="flex flex-col gap-xs">
                      {acts.map((act) => (
                        <div key={act.id} className="flex flex-wrap items-center justify-between gap-xs p-xs rounded bg-bg-soft/60 text-xs">
                          <div className="flex flex-wrap items-center gap-xs">
                            <button type="button" onClick={() => void toggleActivityStatus(act)} className={`px-2 py-0.5 rounded font-bold text-[10px] cursor-pointer ${act.status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                              {act.status}
                            </button>
                            <span className="font-semibold text-text-primary">{act.topic}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-border-line">{act.channel}</span>
                            <span className="text-[10px] text-text-secondary">{act.scheduledDate} • {act.stage.replace('_', ' ')}</span>
                          </div>
                          <div className="flex items-center gap-xs">
                            <button type="button" onClick={() => jumpToContentForActivity(act)} className="text-brand-primary font-semibold hover:underline cursor-pointer">
                              Generate Content
                            </button>
                            <button type="button" onClick={() => void deleteActivity(act.id)} className="text-red-700 hover:underline cursor-pointer">
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: PROMO CONTENT (PHASE 4) */}
        {tab === 'CONTENT' && (
          <section className="rounded-xl border border-border-line bg-white p-md md:p-lg shadow-sm flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="text-base font-extrabold text-text-primary">Promotional Content Generator</h2>
                <p className="text-xs text-text-secondary">Generate multi-variation drafts, copy, edit, and save them linked to campaign activities.</p>
              </div>
              <button type="button" disabled={busy} onClick={() => void handleGeneratePromoContent()} className="h-9 px-md rounded-md bg-brand-primary text-white text-xs font-semibold cursor-pointer">
                {busy ? 'Generating...' : 'Generate Variations'}
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-xs text-xs">
              <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="h-9 px-2 rounded border border-border-line">
                {PLATFORMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <select value={contentType} onChange={(e) => setContentType(e.target.value)} className="h-9 px-2 rounded border border-border-line">
                {CONTENT_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <select value={tone} onChange={(e) => setTone(e.target.value)} className="h-9 px-2 rounded border border-border-line">
                {TONES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <select value={length} onChange={(e) => setLength(e.target.value)} className="h-9 px-2 rounded border border-border-line">
                {LENGTHS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <input value={language} onChange={(e) => setLanguage(e.target.value)} placeholder="Language" className="h-9 px-2 rounded border border-border-line" />
            </div>

            {variations.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-md">
                {variations.map((v) => (
                  <article key={v.id} className="rounded-lg border border-border-line p-sm flex flex-col gap-xs text-xs">
                    <div className="font-bold text-text-primary">{v.headline}</div>
                    <p className="text-text-secondary whitespace-pre-wrap">{v.body}</p>
                    <div className="font-semibold text-brand-primary">{v.cta}</div>
                    {v.hashtags.length > 0 && <div className="text-[11px] text-text-secondary">{v.hashtags.join(' ')}</div>}
                    <div className="flex gap-xs mt-auto pt-xs border-t border-border-line/60">
                      <button type="button" onClick={() => copyText(`${v.headline}\n\n${v.body}\n\n${v.cta}\n${v.hashtags.join(' ')}`)} className="px-2 py-1 rounded border border-border-line hover:bg-bg-soft cursor-pointer">Copy</button>
                      <button type="button" onClick={() => void handleSaveVariation(v)} className="px-2 py-1 rounded bg-brand-primary text-white cursor-pointer">Save Draft</button>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <div className="pt-md border-t border-border-line/70">
              <h3 className="text-xs font-bold uppercase text-text-primary mb-xs">Saved Promotional Content ({savedContents.length})</h3>
              {savedContents.length === 0 ? (
                <p className="text-xs text-text-secondary">No saved drafts yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
                  {savedContents.map((sc) => (
                    <div key={sc.id} className="rounded-lg border border-border-line p-sm text-xs flex flex-col gap-1">
                      <div className="flex justify-between gap-xs">
                        <span className="font-bold text-text-primary">{sc.headline}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-soft">{sc.platform}</span>
                      </div>
                      <p className="text-text-secondary">{sc.body}</p>
                      <div className="flex gap-xs pt-1">
                        <button type="button" onClick={() => copyText(`${sc.headline}\n\n${sc.body}\n${sc.cta}`)} className="text-brand-primary font-semibold hover:underline cursor-pointer">Copy</button>
                        <button type="button" onClick={() => void handleDeleteSavedContent(sc.id)} className="text-red-700 hover:underline cursor-pointer">Delete</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 5: PERFORMANCE */}
        {tab === 'PERFORMANCE' && (
          <section className="rounded-xl border border-border-line bg-white p-md md:p-lg shadow-sm flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="text-base font-extrabold text-text-primary">Verified Campaign Performance</h2>
                <p className="text-xs text-text-secondary">On-platform UTM, banner slot & promo code attribution.</p>
              </div>
              <div className="flex gap-xs">
                <button type="button" onClick={() => void loadPerformance()} className="h-9 px-sm rounded border border-border-line text-xs font-semibold cursor-pointer">Refresh</button>
                <button type="button" disabled={busy} onClick={() => void handleGenerateAction('PERFORMANCE_ADVICE')} className="h-9 px-md rounded bg-brand-primary text-white text-xs font-semibold cursor-pointer">
                  {busy ? 'Analyzing...' : 'Get AI Advice'}
                </button>
              </div>
            </div>
            {loadingPerf && <p className="text-xs text-text-secondary">Loading verified metrics...</p>}
            {perfData && (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-sm">
                  <div className="rounded-lg border border-border-line p-sm"><div className="text-[11px] text-text-secondary">Confirmed Bookings</div><div className="text-lg font-extrabold">{perfData.performance.totals.confirmedBookingsCount}</div></div>
                  <div className="rounded-lg border border-border-line p-sm"><div className="text-[11px] text-text-secondary">Gross Revenue</div><div className="text-lg font-extrabold text-emerald-700">{formatInrRaw(perfData.performance.totals.grossRevenueInr)}</div></div>
                  <div className="rounded-lg border border-border-line p-sm"><div className="text-[11px] text-text-secondary">Tracked / Untracked</div><div className="text-lg font-extrabold">{perfData.performance.totals.trackedBookingsCount} / {perfData.performance.totals.untrackedBookingsCount}</div></div>
                  <div className="rounded-lg border border-border-line p-sm"><div className="text-[11px] text-text-secondary">Top Channel</div><div className="text-lg font-extrabold">{perfData.performance.topChannel || 'N/A'}</div></div>
                </div>
                {perfAdvice && (
                  <div className="rounded-lg bg-bg-soft p-sm border border-border-line text-xs">
                    <div className="font-bold uppercase text-text-secondary mb-1">AI Performance Advice</div>
                    <p className="text-text-primary">{String(perfAdvice.summary || '')}</p>
                  </div>
                )}
                <ul className="list-disc pl-5 text-[11px] text-text-secondary">
                  {perfData.performance.limitations.map((l, i) => <li key={i}>{l}</li>)}
                </ul>
              </>
            )}
          </section>
        )}
      </div>
    </OrganizerLayout>
  );
}

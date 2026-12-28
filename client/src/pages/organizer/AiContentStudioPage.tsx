import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

type StudioAction =
  | 'SOCIAL_CAPTION'
  | 'TAGLINE'
  | 'HASHTAG'
  | 'WHATSAPP'
  | 'EMAIL_CAMPAIGN'
  | 'FACEBOOK'
  | 'INSTAGRAM'
  | 'POSTER_CONCEPT'
  | 'POSTER_BRIEF';

interface AiStatusResp {
  configured: boolean;
  provider: string;
  model: string | null;
  dailyLimit: number;
  rateLimitPerMinute: number;
  usedToday: number;
  remainingToday: number;
}

interface StudioResponse {
  ok: true;
  action: StudioAction;
  provider: string;
  model: string;
  data: Record<string, unknown>;
  verifyMarkers: string[];
  moderationFlags: string[];
  cacheHit: boolean;
  latencyMs: number;
  quota: AiStatusResp;
}

const ACTION_GROUPS: Array<{
  label: string;
  items: Array<{ key: StudioAction; label: string; icon: string; desc: string }>;
}> = [
  {
    label: 'Social & Taglines',
    items: [
      { key: 'SOCIAL_CAPTION', label: 'Social Captions', icon: 'forum', desc: 'IG, FB, short & long' },
      { key: 'TAGLINE', label: 'Taglines', icon: 'format_quote', desc: '5 punchy hooks' },
      { key: 'HASHTAG', label: 'Hashtags', icon: 'tag', desc: 'Grouped & deduplicated' },
      { key: 'FACEBOOK', label: 'Facebook Post', icon: 'public', desc: 'Community post & CTA' },
      { key: 'INSTAGRAM', label: 'Instagram Pack', icon: 'photo_camera', desc: 'Feed, Reel & Story copy' },
    ],
  },
  {
    label: 'Messaging Copy',
    items: [
      { key: 'WHATSAPP', label: 'WhatsApp Message', icon: 'chat', desc: 'Copy-ready promo text' },
      { key: 'EMAIL_CAMPAIGN', label: 'Email Campaign', icon: 'mail', desc: 'Subjects, preview & body' },
    ],
  },
  {
    label: 'Poster Creative Brief',
    items: [
      { key: 'POSTER_CONCEPT', label: 'Poster Concepts', icon: 'palette', desc: '3–4 visual directions' },
      { key: 'POSTER_BRIEF', label: 'Creative Brief', icon: 'design_services', desc: 'Colors, fonts & prompt' },
    ],
  },
];

export function AiContentStudioPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [action, setAction] = useState<StudioAction>('SOCIAL_CAPTION');
  const [status, setStatus] = useState<AiStatusResp | null>(null);

  // Brief / tuning inputs
  const [manualTitle, setManualTitle] = useState('');
  const [manualCity, setManualCity] = useState('Chennai');
  const [manualCategory, setManualCategory] = useState('Concerts');
  const [manualDescription, setManualDescription] = useState('');
  const [tone, setTone] = useState<'professional' | 'friendly' | 'promotional' | 'formal' | 'urgent_reminder' | 'energetic' | 'warm' | 'concise' | 'luxury'>('professional');
  const [platform, setPlatform] = useState<'all' | 'instagram' | 'facebook'>('all');
  const [targetAudience, setTargetAudience] = useState('');
  const [whatsappType, setWhatsappType] = useState<'invitation' | 'announcement' | 'booking_promo' | 'reminder' | 'early_bird' | 'last_date'>('announcement');
  const [whatsappLength, setWhatsappLength] = useState<'short' | 'detailed' | 'both'>('both');
  const [emailGoal, setEmailGoal] = useState<'invitation' | 'announcement' | 'promotional' | 'booking_announcement' | 'reminder' | 'early_bird' | 'last_date'>('announcement');
  const [instagramFormat, setInstagramFormat] = useState<'feed' | 'reel' | 'story'>('feed');
  const [selectedConcept, setSelectedConcept] = useState('');
  const [visualPreference, setVisualPreference] = useState('');
  const [preferredColors, setPreferredColors] = useState('');
  const [posterPlatform, setPosterPlatform] = useState('Instagram Post (1:1)');
  const [extraNotes, setExtraNotes] = useState('');

  // Result state
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [result, setResult] = useState<StudioResponse | null>(null);
  const [editableText, setEditableText] = useState('');
  const [editableCaptions, setEditableCaptions] = useState<Array<{ style: string; caption: string; hashtags: string[] }>>([]);
  const [editableTaglines, setEditableTaglines] = useState<Array<{ text: string; style: string; bestFor: string }>>([]);
  const [editableHashtags, setEditableHashtags] = useState<string[]>([]);
  const [selectedHashtags, setSelectedHashtags] = useState<string[]>([]);
  const [newHashtag, setNewHashtag] = useState('');
  const [editableWhatsappVars, setEditableWhatsappVars] = useState<Array<{ label: string; length: string; message: string }>>([]);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailViewMode, setEmailViewMode] = useState<'edit' | 'preview'>('edit');
  const [savedPicks, setSavedPicks] = useState<Array<{ id: string; type: string; text: string }>>(() => {
    try {
      const raw = localStorage.getItem('eg_studio_saved_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [copiedMsg, setCopiedMsg] = useState('');

  const savePick = (type: string, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setSavedPicks((prev) => {
      const next = [{ id: `${Date.now()}`, type, text: clean }, ...prev.filter((p) => p.text !== clean)].slice(0, 8);
      try { localStorage.setItem('eg_studio_saved_v1', JSON.stringify(next)); } catch {}
      return next;
    });
    setCopiedMsg(`Saved ${type} draft locally!`);
    setTimeout(() => setCopiedMsg(''), 2000);
  };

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

    apiFetch<AiStatusResp>('/organizer/content-studio/status')
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const activeEvent = useMemo(
    () => events.find((e) => String(e._id || '') === selectedEventId) || null,
    [events, selectedEventId]
  );

  const copyText = async (text: string, label = 'Copied to clipboard!') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(label);
      setTimeout(() => setCopiedMsg(''), 2000);
    } catch {
      setCopiedMsg('Copy unavailable');
      setTimeout(() => setCopiedMsg(''), 2000);
    }
  };

  const handleGenerate = async () => {
    setError('');
    setErrorCode('');
    if (!activeEvent && manualTitle.trim().length < 3 && manualDescription.trim().length < 5) {
      setError('Please select one of your events or enter a brief event title/description first.');
      return;
    }

    setGenerating(true);
    setResult(null);
    setEditableText('');
    try {
      const res = await apiFetch<StudioResponse>('/organizer/content-studio/generate', {
        method: 'POST',
        body: JSON.stringify({
          action,
          eventId: activeEvent ? String(activeEvent._id || '') : undefined,
          context: {
            title: activeEvent ? activeEvent.title : manualTitle.trim(),
            city: activeEvent ? activeEvent.city : manualCity.trim(),
            category: activeEvent ? activeEvent.category : manualCategory,
            description: activeEvent ? activeEvent.description : manualDescription.trim(),
            tone,
            platform: action === 'SOCIAL_CAPTION' ? platform : undefined,
            targetAudience: targetAudience.trim() || undefined,
            whatsappType: action === 'WHATSAPP' ? whatsappType : undefined,
            whatsappLength: action === 'WHATSAPP' ? whatsappLength : undefined,
            emailGoal: action === 'EMAIL_CAMPAIGN' ? emailGoal : undefined,
            instagramFormat: action === 'INSTAGRAM' ? instagramFormat : undefined,
            selectedConcept: action === 'POSTER_BRIEF' ? selectedConcept.trim() || undefined : undefined,
            visualPreference:
              action === 'POSTER_CONCEPT' || action === 'POSTER_BRIEF'
                ? visualPreference.trim() || undefined
                : undefined,
            preferredColors:
              action === 'POSTER_CONCEPT' || action === 'POSTER_BRIEF'
                ? preferredColors.trim() || undefined
                : undefined,
            posterPlatform:
              action === 'POSTER_CONCEPT' || action === 'POSTER_BRIEF'
                ? posterPlatform
                : undefined,
            extraNotes: extraNotes.trim() || undefined,
          },
        }),
      });
      setResult(res);
      if (res.quota) setStatus(res.quota);

      if (action === 'SOCIAL_CAPTION' && Array.isArray(res.data.variations)) {
        setEditableCaptions(res.data.variations as Array<{ style: string; caption: string; hashtags: string[] }>);
      }
      if (action === 'TAGLINE' && Array.isArray(res.data.taglines)) {
        setEditableTaglines(res.data.taglines as Array<{ text: string; style: string; bestFor: string }>);
      }
      if (action === 'HASHTAG' && Array.isArray(res.data.hashtags)) {
        const list = res.data.hashtags as string[];
        setEditableHashtags(list);
        setSelectedHashtags(list);
      }
      if (action === 'WHATSAPP') {
        setEditableText(String(res.data.message || ''));
        setEditableWhatsappVars(
          Array.isArray(res.data.variations)
            ? (res.data.variations as Array<{ label: string; length: string; message: string }>)
            : res.data.message
              ? [{ label: 'Primary', length: 'detailed', message: String(res.data.message) }]
              : []
        );
      }
      if (action === 'EMAIL_CAMPAIGN') {
        setEditableText(String(res.data.bodyText || ''));
        const subjects = Array.isArray(res.data.subjectLines) ? (res.data.subjectLines as string[]) : [];
        setEmailSubject(subjects[0] || '');
        setEmailViewMode('edit');
      }
      if (action === 'FACEBOOK') setEditableText(String(res.data.postBody || ''));
      if (action === 'INSTAGRAM') setEditableText(String(res.data.caption || ''));
      if (action === 'POSTER_BRIEF') setEditableText(String(res.data.imagePrompt || ''));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate promotional content.';
      setError(msg);
      if (/not configured/i.test(msg)) setErrorCode('AI_PROVIDER_UNCONFIGURED');
    } finally {
      setGenerating(false);
    }
  };

  const unconfigured = status?.configured === false || errorCode === 'AI_PROVIDER_UNCONFIGURED';

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-start justify-between gap-sm">
        <div>
          <span className="font-label text-label-sm uppercase text-electric-purple">
            AI 2 • Promotional Copy &amp; Creative Briefs
          </span>
          <h1 className="font-headline text-headline-lg text-main-text">AI Content Studio</h1>
          <p className="font-body text-body-md text-muted-text">
            Generate social captions, taglines, WhatsApp &amp; email copy, and poster creative briefs grounded in your event data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-xs">
          <span className="px-sm py-xs rounded-full bg-purple-light text-electric-purple font-label text-label-sm tabular-nums">
            {status
              ? status.configured
                ? `${status.remainingToday}/${status.dailyLimit} requests left today`
                : 'AI provider not configured'
              : 'Checking status...'}
          </span>
          <Link
            to="/organizer/sell-out"
            className="min-h-[40px] px-sm rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-md inline-flex items-center gap-micro hover:border-electric-purple"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">image</span>
            Open Poster Exporter
          </Link>
        </div>
      </div>

      {unconfigured && (
        <div className="p-md rounded-lg bg-purple-light/60 border border-electric-purple/30 flex flex-col gap-micro">
          <span className="font-label text-label-md text-electric-purple inline-flex items-center gap-micro">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">info</span>
            AI Provider Not Configured
          </span>
          <p className="font-body text-body-sm text-main-text">
            Set <code>GEMINI_API_KEY</code> (or <code>OPENAI_API_KEY</code>) in server environment variables to activate live generation. No mock or fabricated content is returned.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        {/* Left: Controls & Action Menu */}
        <div className="lg:col-span-5 flex flex-col gap-md">
          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">1. Select Event Source</h2>
            {loadingEvents ? (
              <p className="font-body text-body-sm text-muted-text">Loading your events...</p>
            ) : (
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">Your Event</span>
                <select
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="h-[42px] px-sm rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                >
                  <option value="">Manual brief (enter details below)</option>
                  {events.map((ev) => {
                    const id = String(ev._id || '');
                    return (
                      <option key={id} value={id}>
                        {ev.title} ({ev.city})
                      </option>
                    );
                  })}
                </select>
              </label>
            )}

            {activeEvent ? (
              <div className="p-xs rounded-md bg-page-bg border border-border-line text-caption flex flex-col gap-micro">
                <p className="font-label text-main-text">{activeEvent.title}</p>
                <p className="text-muted-text">
                  {activeEvent.category} • {activeEvent.city} • {activeEvent.venueName}
                </p>
                <p className="text-muted-text">
                  {activeEvent.dateDisplay} • {activeEvent.minPriceInr === 0 ? 'Free' : `From ${formatInrRaw(activeEvent.minPriceInr)}`}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-xs">
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Event title (e.g., Sunset Indie Acoustic Night)"
                  className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                />
                <div className="grid grid-cols-2 gap-xs">
                  <input
                    type="text"
                    value={manualCity}
                    onChange={(e) => setManualCity(e.target.value)}
                    placeholder="City"
                    className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                  />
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
                </div>
                <textarea
                  rows={2}
                  value={manualDescription}
                  onChange={(e) => setManualDescription(e.target.value)}
                  placeholder="Short event description..."
                  className="p-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                />
              </div>
            )}
          </div>

          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">2. Choose Content Type</h2>
            {ACTION_GROUPS.map((g) => (
              <div key={g.label} className="flex flex-col gap-micro">
                <span className="font-label text-label-sm uppercase text-muted-text">{g.label}</span>
                <div className="grid grid-cols-2 gap-xs">
                  {g.items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setAction(item.key);
                        setResult(null);
                        setError('');
                        setErrorCode('');
                        setEditableText('');
                        setEditableCaptions([]);
                        setEditableTaglines([]);
                        setEditableHashtags([]);
                        setSelectedHashtags([]);
                        setEditableWhatsappVars([]);
                        setEmailSubject('');
                      }}
                      className={`p-xs rounded-md border text-left transition flex flex-col gap-micro ${
                        action === item.key
                          ? 'bg-electric-purple text-card-surface border-electric-purple shadow-sm'
                          : 'bg-page-bg text-main-text border-border-line hover:border-electric-purple/60'
                      }`}
                    >
                      <span className="inline-flex items-center gap-micro font-label text-label-sm">
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{item.icon}</span>
                        {item.label}
                      </span>
                      <span className={`text-[11px] ${action === item.key ? 'text-purple-light' : 'text-muted-text'}`}>
                        {item.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs">
            <h2 className="font-headline text-title-md text-main-text">3. Customize Tone &amp; Goal</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">Tone</span>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value as typeof tone)}
                  className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                >
                  <option value="professional">Professional</option>
                  <option value="friendly">Friendly</option>
                  <option value="promotional">Promotional</option>
                  <option value="formal">Formal</option>
                  <option value="urgent_reminder">Urgent Reminder</option>
                  <option value="energetic">Energetic</option>
                  <option value="warm">Warm &amp; Welcoming</option>
                  <option value="concise">Concise</option>
                  <option value="luxury">Premium / Luxury</option>
                </select>
              </label>

              {action === 'SOCIAL_CAPTION' && (
                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-sm">Platform</span>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as typeof platform)}
                    className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                  >
                    <option value="all">All Platforms (IG + FB)</option>
                    <option value="instagram">Instagram</option>
                    <option value="facebook">Facebook</option>
                  </select>
                </label>
              )}

              {action === 'WHATSAPP' && (
                <>
                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm">Message Type</span>
                    <select
                      value={whatsappType}
                      onChange={(e) => setWhatsappType(e.target.value as typeof whatsappType)}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                    >
                      <option value="invitation">Event Invitation</option>
                      <option value="announcement">Event Announcement</option>
                      <option value="booking_promo">Ticket Booking Promo</option>
                      <option value="reminder">Event Reminder</option>
                      <option value="early_bird">Early-Bird Promo</option>
                      <option value="last_date">Last-Date Reminder</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm">Message Length</span>
                    <select
                      value={whatsappLength}
                      onChange={(e) => setWhatsappLength(e.target.value as typeof whatsappLength)}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                    >
                      <option value="both">Short + Detailed</option>
                      <option value="short">Short Only</option>
                      <option value="detailed">Detailed Only</option>
                    </select>
                  </label>
                </>
              )}

              {action === 'EMAIL_CAMPAIGN' && (
                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-sm">Campaign Type</span>
                  <select
                    value={emailGoal}
                    onChange={(e) => setEmailGoal(e.target.value as typeof emailGoal)}
                    className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                  >
                    <option value="invitation">Event Invitation</option>
                    <option value="announcement">Event Announcement</option>
                    <option value="promotional">Promotional Email</option>
                    <option value="booking_announcement">Ticket Booking Announcement</option>
                    <option value="reminder">Event Reminder</option>
                    <option value="early_bird">Early-Bird Campaign</option>
                    <option value="last_date">Last-Date Reminder</option>
                  </select>
                </label>
              )}

              {action === 'INSTAGRAM' && (
                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-sm">Instagram Format</span>
                  <select
                    value={instagramFormat}
                    onChange={(e) => setInstagramFormat(e.target.value as typeof instagramFormat)}
                    className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                  >
                    <option value="feed">Feed Post</option>
                    <option value="reel">Reel</option>
                    <option value="story">Story</option>
                  </select>
                </label>
              )}
            </div>

            <input
              type="text"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="Target audience (optional, e.g., college students, families)"
              className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
            />

            {(action === 'POSTER_CONCEPT' || action === 'POSTER_BRIEF') && (
              <>
                <select
                  value={posterPlatform}
                  onChange={(e) => setPosterPlatform(e.target.value)}
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                >
                  <option value="Instagram Post (1:1)">Instagram Post (1:1)</option>
                  <option value="Instagram Story / WhatsApp Status (9:16)">Story / WhatsApp Status (9:16)</option>
                  <option value="Facebook Banner (16:9)">Facebook Banner (16:9)</option>
                  <option value="Print Poster (A3)">Print Poster (A3)</option>
                </select>
                <input
                  type="text"
                  value={visualPreference}
                  onChange={(e) => setVisualPreference(e.target.value)}
                  placeholder="Preferred theme / mood (e.g., moody neon, warm vintage, minimal)"
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                />
                <input
                  type="text"
                  value={preferredColors}
                  onChange={(e) => setPreferredColors(e.target.value)}
                  placeholder="Preferred colour palette (optional, e.g., deep navy & gold)"
                  className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                />
                {action === 'POSTER_BRIEF' && (
                  <input
                    type="text"
                    value={selectedConcept}
                    onChange={(e) => setSelectedConcept(e.target.value)}
                    placeholder="Selected concept name (optional)"
                    className="h-[38px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                  />
                )}
              </>
            )}

            <textarea
              rows={2}
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              placeholder="Optional extra instructions or highlights..."
              className="p-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
            />

            <button
              type="button"
              disabled={generating || unconfigured}
              onClick={handleGenerate}
              className="min-h-[46px] w-full rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition disabled:opacity-50 inline-flex items-center justify-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {generating ? 'progress_activity' : 'auto_awesome'}
              </span>
              {generating ? 'Generating...' : result ? 'Regenerate Content' : 'Generate Content'}
            </button>
          </div>
        </div>

        {/* Right: Generated Output & Editor */}
        <div className="lg:col-span-7 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md min-h-[420px]">
          <div className="flex flex-wrap items-center justify-between gap-xs border-b border-border-line pb-sm">
            <h2 className="font-headline text-title-md text-main-text">Generated Studio Output</h2>
            {copiedMsg && <span className="font-label text-label-sm text-success">{copiedMsg}</span>}
          </div>

          {error && !unconfigured && (
            <div role="alert" className="p-sm rounded-md bg-error/10 border border-error/30 flex flex-col gap-xs">
              <p className="font-label text-label-sm text-error">{error}</p>
              <button
                type="button"
                onClick={handleGenerate}
                className="self-start px-xs py-micro rounded bg-card-surface border border-error/40 text-error font-label text-label-sm"
              >
                Retry
              </button>
            </div>
          )}

          {generating && (
            <div className="flex flex-col gap-sm animate-pulse" aria-busy="true">
              <div className="h-5 w-1/3 rounded bg-border-line" />
              <div className="h-24 w-full rounded bg-border-line" />
              <div className="h-20 w-full rounded bg-border-line" />
            </div>
          )}

          {!generating && !result && !error && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-xl gap-xs">
              <span className="w-12 h-12 rounded-full bg-purple-light text-electric-purple inline-flex items-center justify-center">
                <span className="material-symbols-outlined text-[24px]" aria-hidden="true">auto_awesome</span>
              </span>
              <p className="font-headline text-title-md text-main-text">Ready to create promotional copy</p>
              <p className="font-body text-body-sm text-muted-text max-w-md">
                Pick an event, choose a content type on the left, and click Generate Content. Copy generation only — nothing is ever auto-sent or published.
              </p>
            </div>
          )}

          {!generating && result && (
            <div className="flex flex-col gap-sm">
              <div className="flex flex-wrap items-center gap-xs">
                <span className="px-xs py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm">
                  AI-Generated Draft {result.cacheHit ? '• Cached' : ''}
                </span>
                <span className="font-label text-label-sm text-muted-text">
                  Review &amp; edit before posting or sharing.
                </span>
              </div>

              {result.verifyMarkers.length > 0 && (
                <div className="p-xs rounded bg-warning/15 border border-warning/40 text-caption text-main-text">
                  <strong>Please verify:</strong> {result.verifyMarkers.join(', ')}
                </div>
              )}

              {result.moderationFlags.length > 0 && (
                <div className="p-xs rounded bg-error/10 border border-error/30 text-caption text-error">
                  <strong>Moderation Warning:</strong> Review before sharing ({result.moderationFlags.join(', ')}).
                </div>
              )}

              {action === 'SOCIAL_CAPTION' && editableCaptions.length > 0 && (
                <div className="flex flex-col gap-sm">
                  {editableCaptions.map((v, i) => {
                    const tags = v.hashtags.map((h) => `#${h}`).join(' ');
                    return (
                      <div key={i} className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                        <div className="flex flex-wrap items-center justify-between gap-xs">
                          <span className="font-label text-label-sm uppercase text-electric-purple">{v.style}</span>
                          <div className="flex gap-micro">
                            <button
                              type="button"
                              onClick={() => savePick(`${v.style} caption`, `${v.caption}\n\n${tags}`.trim())}
                              className="px-xs py-micro rounded bg-purple-light text-electric-purple font-label text-label-sm"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => copyText(`${v.caption}\n\n${tags}`.trim())}
                              className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm"
                            >
                              Copy
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={3}
                          value={v.caption}
                          aria-label={`${v.style} caption`}
                          onChange={(e) =>
                            setEditableCaptions((prev) =>
                              prev.map((item, idx) => (idx === i ? { ...item, caption: e.target.value } : item))
                            )
                          }
                          className="p-xs rounded border border-border-line bg-card-surface font-body text-body-sm"
                        />
                        {tags && <p className="font-label text-label-sm text-muted-text">{tags}</p>}
                      </div>
                    );
                  })}
                </div>
              )}

              {action === 'TAGLINE' && editableTaglines.length > 0 && (
                <ul className="flex flex-col gap-xs">
                  {editableTaglines.map((t, i) => (
                    <li key={i} className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-micro">
                      <div className="flex flex-wrap items-center justify-between gap-xs">
                        <span className="font-label text-label-sm text-muted-text uppercase">{t.style} • {t.bestFor}</span>
                        <div className="flex gap-micro">
                          <button
                            type="button"
                            onClick={() => savePick('Tagline', t.text)}
                            className="px-xs py-micro rounded bg-purple-light text-electric-purple font-label text-label-sm"
                          >
                            Select &amp; Save
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(t.text)}
                            className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm"
                          >
                            Copy
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={t.text}
                        aria-label={`Tagline ${i + 1}`}
                        onChange={(e) =>
                          setEditableTaglines((prev) =>
                            prev.map((item, idx) => (idx === i ? { ...item, text: e.target.value } : item))
                          )
                        }
                        className="h-[38px] px-xs rounded border border-border-line bg-card-surface font-headline text-title-md text-main-text"
                      />
                    </li>
                  ))}
                </ul>
              )}

              {action === 'HASHTAG' && editableHashtags.length > 0 && (
                <div className="flex flex-col gap-sm">
                  <div className="flex flex-wrap gap-micro">
                    {editableHashtags.map((tag) => {
                      const active = selectedHashtags.includes(tag);
                      return (
                        <span
                          key={tag}
                          className={`pl-xs pr-micro py-micro rounded-full border font-label text-label-sm inline-flex items-center gap-micro ${
                            active
                              ? 'bg-electric-purple text-card-surface border-electric-purple'
                              : 'bg-page-bg text-main-text border-border-line'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedHashtags((prev) =>
                                prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
                              )
                            }
                          >
                            #{tag}
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove hashtag ${tag}`}
                            onClick={() => {
                              setEditableHashtags((prev) => prev.filter((x) => x !== tag));
                              setSelectedHashtags((prev) => prev.filter((x) => x !== tag));
                            }}
                            className="opacity-80 hover:opacity-100 leading-none"
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                  <div className="flex gap-micro">
                    <input
                      type="text"
                      value={newHashtag}
                      onChange={(e) => setNewHashtag(e.target.value)}
                      placeholder="Add custom hashtag..."
                      className="flex-1 min-w-0 h-[36px] px-xs rounded border border-border-line bg-page-bg font-body text-body-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newHashtag.replace(/^#+/, '').replace(/\s+/g, '').toLowerCase();
                        if (!clean || editableHashtags.includes(clean)) {
                          setNewHashtag('');
                          return;
                        }
                        setEditableHashtags((prev) => [...prev, clean]);
                        setSelectedHashtags((prev) => [...prev, clean]);
                        setNewHashtag('');
                      }}
                      className="px-sm rounded bg-page-bg border border-border-line font-label text-label-sm"
                    >
                      + Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-xs">
                    <button
                      type="button"
                      onClick={() => copyText(selectedHashtags.map((t) => `#${t}`).join(' '), 'Selected hashtags copied!')}
                      className="px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm"
                    >
                      Copy Selected ({selectedHashtags.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => savePick('Hashtags', selectedHashtags.map((t) => `#${t}`).join(' '))}
                      className="px-sm py-micro rounded bg-purple-light text-electric-purple font-label text-label-sm"
                    >
                      Save Selected
                    </button>
                  </div>
                  <p className="font-body text-caption text-muted-text">
                    AI-generated hashtag suggestions only — no verified popularity or reach data.
                  </p>
                </div>
              )}

              {action === 'WHATSAPP' && (
                <div className="flex flex-col gap-sm">
                  {editableWhatsappVars.map((v, idx) => (
                    <div key={idx} className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                      <div className="flex flex-wrap items-center justify-between gap-xs">
                        <span className="font-label text-label-sm uppercase text-electric-purple">
                          {v.label} ({v.length})
                        </span>
                        <div className="flex gap-micro">
                          <button
                            type="button"
                            onClick={() => savePick(`WhatsApp (${v.length})`, v.message)}
                            className="px-xs py-micro rounded bg-purple-light text-electric-purple font-label text-label-sm"
                          >
                            Save Draft
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(v.message, 'WhatsApp message copied!')}
                            className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm"
                          >
                            Copy
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={v.length === 'short' ? 3 : 6}
                        value={v.message}
                        aria-label={`WhatsApp variation ${idx + 1}`}
                        onChange={(e) =>
                          setEditableWhatsappVars((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, message: e.target.value } : item))
                          )
                        }
                        className="p-xs rounded border border-border-line bg-card-surface font-body text-body-sm"
                      />
                    </div>
                  ))}
                  {Boolean(result.data.shortStatus) && (
                    <div className="p-xs rounded bg-page-bg border border-border-line flex items-center justify-between gap-xs">
                      <span className="font-body text-caption"><strong>Status Line:</strong> {String(result.data.shortStatus)}</span>
                      <button
                        type="button"
                        onClick={() => copyText(String(result.data.shortStatus))}
                        className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  )}
                  <p className="font-body text-caption text-muted-text">
                    Content generation only — Events Ghuru does not send WhatsApp messages automatically.
                  </p>
                </div>
              )}

              {(action === 'FACEBOOK' || action === 'INSTAGRAM') && (
                <div className="flex flex-col gap-xs">
                  {Boolean(result.data.headline) && (
                    <div className="p-xs rounded bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm text-muted-text">Headline</span>
                      <p className="font-body text-body-sm text-main-text">{String(result.data.headline)}</p>
                    </div>
                  )}
                  {Boolean(result.data.hookLine) && (
                    <div className="p-xs rounded bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm text-muted-text">Opening Hook</span>
                      <p className="font-body text-body-sm text-main-text">{String(result.data.hookLine)}</p>
                    </div>
                  )}
                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm text-muted-text">Editable Copy</span>
                    <textarea
                      rows={7}
                      value={editableText}
                      onChange={(e) => setEditableText(e.target.value)}
                      className="p-sm rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                    />
                  </label>
                  {Array.isArray(result.data.storySlides) && result.data.storySlides.length > 0 && (
                    <div className="p-xs rounded bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm text-muted-text">Story / Reel Frame Ideas</span>
                      <ul className="list-disc pl-sm font-body text-caption text-main-text mt-micro">
                        {(result.data.storySlides as string[]).map((s, idx) => <li key={idx}>{s}</li>)}
                      </ul>
                    </div>
                  )}
                  {Array.isArray(result.data.hashtags) && result.data.hashtags.length > 0 && (
                    <p className="font-label text-label-sm text-muted-text">
                      {(result.data.hashtags as string[]).map((h) => `#${h}`).join(' ')}
                    </p>
                  )}
                  {Boolean(result.data.shortStatus) && (
                    <div className="p-xs rounded bg-page-bg border border-border-line flex items-center justify-between gap-xs">
                      <span className="font-body text-caption"><strong>Status Line:</strong> {String(result.data.shortStatus)}</span>
                      <button
                        type="button"
                        onClick={() => copyText(String(result.data.shortStatus))}
                        className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `${editableText}${Array.isArray(result.data.hashtags) ? `\n\n${(result.data.hashtags as string[]).map((h) => `#${h}`).join(' ')}` : ''}`
                      )
                    }
                    className="self-start px-md py-xs rounded-md bg-electric-purple text-card-surface font-label text-label-sm"
                  >
                    Copy Edited Copy
                  </button>
                  <p className="font-body text-caption text-muted-text">
                    Copy-only draft — Events Ghuru does not send WhatsApp messages or social posts automatically.
                  </p>
                </div>
              )}

              {action === 'EMAIL_CAMPAIGN' && (
                <div className="flex flex-col gap-xs">
                  {Array.isArray(result.data.subjectLines) && (
                    <div className="p-xs rounded bg-page-bg border border-border-line flex flex-col gap-micro">
                      <span className="font-label text-label-sm text-muted-text">Subject Line Options (Click to Select)</span>
                      {(result.data.subjectLines as string[]).map((s) => (
                        <div key={s} className="flex items-center justify-between gap-xs text-body-sm">
                          <button
                            type="button"
                            onClick={() => setEmailSubject(s)}
                            className={`text-left hover:text-electric-purple ${emailSubject === s ? 'font-semibold text-electric-purple' : ''}`}
                          >
                            {s}
                          </button>
                          <button type="button" onClick={() => copyText(s, 'Subject copied!')} className="text-caption text-electric-purple hover:underline shrink-0">Copy</button>
                        </div>
                      ))}
                    </div>
                  )}

                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm text-muted-text">Selected Subject Line (Editable)</span>
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                    />
                  </label>

                  {Boolean(result.data.previewText) && (
                    <p className="font-body text-caption text-muted-text"><strong>Preview Text:</strong> {String(result.data.previewText)}</p>
                  )}

                  <div className="flex items-center justify-between gap-xs">
                    <span className="font-label text-label-sm text-muted-text">Email Body</span>
                    <button
                      type="button"
                      onClick={() => setEmailViewMode((m) => (m === 'edit' ? 'preview' : 'edit'))}
                      className="font-label text-label-sm text-electric-purple hover:underline"
                    >
                      {emailViewMode === 'edit' ? 'Preview Email' : 'Edit Body'}
                    </button>
                  </div>

                  {emailViewMode === 'edit' ? (
                    <textarea
                      rows={8}
                      value={editableText}
                      onChange={(e) => setEditableText(e.target.value)}
                      className="p-sm rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                    />
                  ) : (
                    <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-sm">
                      <div className="border-b border-border-line pb-xs">
                        <p className="font-label text-label-sm text-muted-text">Subject</p>
                        <p className="font-headline text-title-md text-main-text">{emailSubject || '(No subject)'}</p>
                      </div>
                      <p className="font-body text-body-sm text-main-text whitespace-pre-line">{editableText}</p>
                      <div className="pt-xs">
                        <span className="inline-block px-md py-xs rounded-md bg-electric-purple text-card-surface font-label text-label-sm">
                          {String(result.data.ctaLabel || 'Book Tickets')} → {String(result.data.ctaUrlPlaceholder || '[BOOKING_LINK]')}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-xs items-center">
                    <button
                      type="button"
                      onClick={() => copyText(emailSubject, 'Subject copied!')}
                      className="px-sm py-xs rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-sm"
                    >
                      Copy Subject
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(editableText, 'Email body copied!')}
                      className="px-sm py-xs rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-sm"
                    >
                      Copy Body
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(`Subject: ${emailSubject}\n\n${editableText}`, 'Full email copied!')}
                      className="px-sm py-xs rounded-md bg-electric-purple text-card-surface font-label text-label-sm"
                    >
                      Copy Full Email
                    </button>
                    <button
                      type="button"
                      onClick={() => savePick('Email Draft', `Subject: ${emailSubject}\n\n${editableText}`)}
                      className="px-sm py-xs rounded-md bg-purple-light text-electric-purple font-label text-label-sm"
                    >
                      Save Draft
                    </button>
                  </div>
                  <p className="font-body text-caption text-muted-text">
                    Content generation only — Events Ghuru does not send emails automatically.
                  </p>
                </div>
              )}

              {action === 'POSTER_CONCEPT' && Array.isArray(result.data.concepts) && (
                <div className="flex flex-col gap-sm">
                  {(result.data.concepts as Array<Record<string, string>>).map((c, i) => (
                    <div key={i} className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-micro">
                      <div className="flex flex-wrap items-center justify-between gap-xs">
                        <div>
                          <h3 className="font-headline text-title-md text-main-text">{c.name}</h3>
                          {c.headline && (
                            <p className="font-label text-label-sm text-electric-purple">Headline: {c.headline}</p>
                          )}
                        </div>
                        <div className="flex gap-micro">
                          <button
                            type="button"
                            onClick={() =>
                              savePick(
                                'Poster Concept',
                                `${c.name}${c.headline ? ` — ${c.headline}` : ''}\n${c.visualTheme}\nPalette: ${c.colorPalette || ''}\nCTA: ${c.ctaText || ''}`
                              )
                            }
                            className="px-xs py-micro rounded bg-card-surface border border-border-line text-main-text font-label text-label-sm"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedConcept(c.name);
                              setAction('POSTER_BRIEF');
                              setResult(null);
                            }}
                            className="px-xs py-micro rounded bg-purple-light text-electric-purple font-label text-label-sm shrink-0"
                          >
                            Turn into Brief
                          </button>
                        </div>
                      </div>
                      <p className="font-body text-body-sm">{c.visualTheme}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-micro text-caption text-muted-text mt-micro">
                        {c.colorPalette && <span><strong>Palette:</strong> {c.colorPalette}</span>}
                        {c.typography && <span><strong>Typography:</strong> {c.typography}</span>}
                        {c.layoutIdea && <span><strong>Layout:</strong> {c.layoutIdea}</span>}
                        {c.backgroundElements && <span><strong>Background:</strong> {c.backgroundElements}</span>}
                        {c.infoPlacement && <span><strong>Info Placement:</strong> {c.infoPlacement}</span>}
                        {c.ctaText && <span><strong>CTA:</strong> {c.ctaText}</span>}
                        {c.designStyle && <span><strong>Style:</strong> {c.designStyle}</span>}
                        {c.mood && <span><strong>Mood:</strong> {c.mood}</span>}
                      </div>
                      {c.targetAudienceFit && (
                        <p className="font-body text-caption text-muted-text"><strong>Audience Fit:</strong> {c.targetAudienceFit}</p>
                      )}
                    </div>
                  ))}
                  <p className="font-body text-caption text-muted-text">
                    Text poster concepts only — no poster image has been generated.
                  </p>
                </div>
              )}

              {action === 'POSTER_BRIEF' && (() => {
                const palette = Array.isArray(result.data.colorPalette)
                  ? (result.data.colorPalette as Array<{ name: string; hex: string; role: string }>)
                  : [];
                const typo = (result.data.typography as Record<string, string> | undefined) || {};
                const promo = (result.data.promotionalText as Record<string, string> | undefined) || {};
                const fullBriefText = [
                  `CREATIVE BRIEF: ${result.data.conceptName || 'Event Poster'}`,
                  result.data.projectOverview ? `Overview: ${result.data.projectOverview}` : '',
                  result.data.eventObjective ? `Objective: ${result.data.eventObjective}` : '',
                  result.data.targetAudience ? `Audience: ${result.data.targetAudience}` : '',
                  result.data.keyMessage ? `Key Message: ${result.data.keyMessage}` : '',
                  result.data.creativeDirection ? `Creative Direction: ${result.data.creativeDirection}` : '',
                  result.data.visualStyle ? `Visual Style: ${result.data.visualStyle}` : '',
                  palette.length ? `Colors: ${palette.map((c) => `${c.name} (${c.hex} - ${c.role})`).join(', ')}` : '',
                  `Typography: Headline=${typo.headline || ''}, Body=${typo.body || ''}, Accent=${typo.accent || ''}`,
                  result.data.requiredContent ? `Required Content: ${result.data.requiredContent}` : '',
                  result.data.layoutConcept ? `Layout: ${result.data.layoutConcept}` : '',
                  result.data.platformSize ? `Platform/Size: ${result.data.platformSize}` : '',
                  result.data.finalExpectations ? `Deliverables: ${result.data.finalExpectations}` : '',
                  `Promo Copy: ${promo.headline || ''} | ${promo.subheadline || ''} | ${promo.keyDetails || ''} | CTA: ${promo.cta || ''}`,
                  `Image Prompt (${result.data.aspectRatio || '1:1'}): ${editableText}`,
                ]
                  .filter(Boolean)
                  .join('\n');
                return (
                  <div className="flex flex-col gap-sm">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs text-caption">
                      {Boolean(result.data.projectOverview) && (
                        <div className="p-xs rounded bg-page-bg border border-border-line"><strong>Overview:</strong> {String(result.data.projectOverview)}</div>
                      )}
                      {Boolean(result.data.eventObjective) && (
                        <div className="p-xs rounded bg-page-bg border border-border-line"><strong>Objective:</strong> {String(result.data.eventObjective)}</div>
                      )}
                      {Boolean(result.data.targetAudience) && (
                        <div className="p-xs rounded bg-page-bg border border-border-line"><strong>Audience:</strong> {String(result.data.targetAudience)}</div>
                      )}
                      {Boolean(result.data.keyMessage) && (
                        <div className="p-xs rounded bg-page-bg border border-border-line"><strong>Key Message:</strong> {String(result.data.keyMessage)}</div>
                      )}
                      {Boolean(result.data.creativeDirection) && (
                        <div className="p-xs rounded bg-page-bg border border-border-line"><strong>Creative Direction:</strong> {String(result.data.creativeDirection)}</div>
                      )}
                      {Boolean(result.data.visualStyle) && (
                        <div className="p-xs rounded bg-page-bg border border-border-line"><strong>Visual Style:</strong> {String(result.data.visualStyle)}</div>
                      )}
                    </div>
                    {palette.length > 0 && (
                      <div className="flex flex-col gap-micro">
                        <span className="font-label text-label-sm text-muted-text">Color Palette</span>
                        <div className="flex flex-wrap gap-xs">
                          {palette.map((c) => (
                            <div key={`${c.name}-${c.hex}`} className="p-xs rounded bg-page-bg border border-border-line flex items-center gap-xs text-caption">
                              <span className="w-5 h-5 rounded-sm border border-border-line shrink-0" style={{ backgroundColor: c.hex }} />
                              <span><strong>{c.name}</strong> ({c.hex}) • {c.role}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="p-xs rounded bg-page-bg border border-border-line text-caption flex flex-col gap-micro">
                      <span className="font-label text-label-sm text-muted-text">Typography</span>
                      <span><strong>Headline:</strong> {typo.headline} • <strong>Body:</strong> {typo.body} • <strong>Accent:</strong> {typo.accent}</span>
                    </div>
                    <div className="p-xs rounded bg-page-bg border border-border-line text-body-sm">
                      <span className="font-label text-label-sm text-muted-text block mb-micro">Layout Concept</span>
                      {String(result.data.layoutConcept || '')}
                    </div>
                    {(Boolean(result.data.requiredContent) || Boolean(result.data.platformSize) || Boolean(result.data.finalExpectations)) && (
                      <div className="p-xs rounded bg-page-bg border border-border-line text-caption flex flex-col gap-micro">
                        {Boolean(result.data.requiredContent) && <span><strong>Required Content:</strong> {String(result.data.requiredContent)}</span>}
                        {Boolean(result.data.platformSize) && <span><strong>Platform &amp; Size:</strong> {String(result.data.platformSize)}</span>}
                        {Boolean(result.data.finalExpectations) && <span><strong>Deliverables:</strong> {String(result.data.finalExpectations)}</span>}
                      </div>
                    )}
                    <div className="p-xs rounded bg-page-bg border border-border-line text-caption flex flex-col gap-micro">
                      <span className="font-label text-label-sm text-muted-text">Promotional Copy</span>
                      <span><strong>Headline:</strong> {promo.headline}</span>
                      <span><strong>Subheadline:</strong> {promo.subheadline}</span>
                      <span><strong>Details:</strong> {promo.keyDetails}</span>
                      <span><strong>CTA:</strong> {promo.cta}</span>
                    </div>
                    <label className="flex flex-col gap-micro">
                      <span className="font-label text-label-sm text-muted-text">
                        AI Image-Generation Prompt (Aspect Ratio: {String(result.data.aspectRatio || '1:1')})
                      </span>
                      <textarea
                        rows={4}
                        value={editableText}
                        onChange={(e) => setEditableText(e.target.value)}
                        className="p-xs rounded-md border border-border-line bg-page-bg font-body text-body-sm"
                      />
                    </label>
                    <p className="font-body text-caption text-muted-text">
                      Prompt for external image-generation tools only — Events Ghuru does not claim to have generated a poster image.
                    </p>
                    <div className="flex flex-wrap gap-xs">
                      <button
                        type="button"
                        onClick={() => copyText(editableText, 'Image prompt copied!')}
                        className="px-sm py-xs rounded-md bg-electric-purple text-card-surface font-label text-label-sm"
                      >
                        Copy Image Prompt
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(fullBriefText, 'Full creative brief copied!')}
                        className="px-sm py-xs rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-sm"
                      >
                        Copy Full Brief
                      </button>
                      <button
                        type="button"
                        onClick={() => savePick('Creative Brief', fullBriefText)}
                        className="px-sm py-xs rounded-md bg-purple-light text-electric-purple font-label text-label-sm"
                      >
                        Save Brief Draft
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {savedPicks.length > 0 && (
            <div className="mt-sm pt-sm border-t border-border-line flex flex-col gap-xs">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Saved Drafts ({savedPicks.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSavedPicks([]);
                    try { localStorage.removeItem('eg_studio_saved_v1'); } catch {}
                  }}
                  className="text-caption text-muted-text hover:text-error"
                >
                  Clear All
                </button>
              </div>
              <ul className="flex flex-col gap-micro">
                {savedPicks.map((pick) => (
                  <li key={pick.id} className="p-xs rounded bg-page-bg border border-border-line flex items-start justify-between gap-xs text-caption">
                    <div className="min-w-0">
                      <span className="font-label text-electric-purple uppercase block">{pick.type}</span>
                      <p className="text-main-text whitespace-pre-line break-words">{pick.text}</p>
                    </div>
                    <div className="flex gap-micro shrink-0">
                      <button type="button" onClick={() => copyText(pick.text)} className="text-electric-purple hover:underline">Copy</button>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedPicks((prev) => {
                            const next = prev.filter((x) => x.id !== pick.id);
                            try { localStorage.setItem('eg_studio_saved_v1', JSON.stringify(next)); } catch {}
                            return next;
                          });
                        }}
                        className="text-muted-text hover:text-error"
                      >
                        ×
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </OrganizerLayout>
  );
}

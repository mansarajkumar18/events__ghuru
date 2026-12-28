import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

export type AiActionKey =
  | 'TITLE'
  | 'CATEGORY'
  | 'DESCRIPTION'
  | 'HIGHLIGHTS'
  | 'TAGS'
  | 'SEO'
  | 'GRAMMAR'
  | 'TAMIL_TO_ENGLISH'
  | 'GUIDANCE';

export type AiTargetField = 'title' | 'subtitle' | 'description' | 'highlightsText' | 'refundPolicy';

export interface AiStatusResp {
  configured: boolean;
  provider: string;
  model: string | null;
  dailyLimit: number;
  rateLimitPerMinute: number;
  usedToday: number;
  remainingToday: number;
}

export interface AiEventFormSnapshot {
  title: string;
  subtitle: string;
  category: string;
  city: string;
  neighborhood: string;
  venueName: string;
  dateDisplay: string;
  description: string;
  highlightsText: string;
  refundPolicy: string;
  tierNames: string[];
  minPriceInr: number;
  hasCoverImage: boolean;
}

interface AiAssistResponse {
  ok: true;
  action: AiActionKey;
  provider: string;
  model: string;
  data: Record<string, unknown>;
  verifyMarkers: string[];
  moderationFlags: string[];
  cacheHit: boolean;
  latencyMs: number;
  quota: AiStatusResp;
}

interface AiEventAssistantDrawerProps {
  open: boolean;
  initialAction?: AiActionKey;
  eventId?: string | null;
  isLiveEvent?: boolean;
  form: AiEventFormSnapshot;
  onClose: () => void;
  onApplyPatch: (patch: Partial<Pick<AiEventFormSnapshot, 'title' | 'subtitle' | 'category' | 'description' | 'highlightsText' | 'refundPolicy'>>, label: string) => void;
}

const GROUPS: Array<{ label: string; actions: Array<{ key: AiActionKey; label: string; icon: string }> }> = [
  {
    label: 'Generate',
    actions: [
      { key: 'TITLE', label: 'Title', icon: 'title' },
      { key: 'CATEGORY', label: 'Category', icon: 'category' },
      { key: 'DESCRIPTION', label: 'Description', icon: 'article' },
      { key: 'HIGHLIGHTS', label: 'Highlights', icon: 'checklist' },
      { key: 'TAGS', label: 'Tags', icon: 'sell' },
      { key: 'SEO', label: 'SEO', icon: 'search' },
    ],
  },
  {
    label: 'Improve',
    actions: [
      { key: 'GRAMMAR', label: 'Grammar', icon: 'spellcheck' },
      { key: 'TAMIL_TO_ENGLISH', label: 'Tamil → EN', icon: 'translate' },
    ],
  },
  {
    label: 'Guide',
    actions: [{ key: 'GUIDANCE', label: 'Readiness', icon: 'tips_and_updates' }],
  },
];

const FIELD_LABELS: Record<AiTargetField, string> = {
  title: 'Event Title',
  subtitle: 'Subtitle / Tagline',
  description: 'Event Description',
  highlightsText: 'Highlights',
  refundPolicy: 'Refund Policy',
};

export function AiEventAssistantDrawer({
  open,
  initialAction = 'TITLE',
  eventId,
  isLiveEvent = false,
  form,
  onClose,
  onApplyPatch,
}: AiEventAssistantDrawerProps) {
  const [action, setAction] = useState<AiActionKey>(initialAction);
  const [tone, setTone] = useState<'professional' | 'energetic' | 'warm' | 'concise'>('professional');
  const [titleStyle, setTitleStyle] = useState<'professional' | 'creative' | 'energetic' | 'short' | 'premium'>('professional');
  const [editableTitle, setEditableTitle] = useState('');
  const [rejectedCategories, setRejectedCategories] = useState<string[]>([]);
  const [eventType, setEventType] = useState('Offline');
  const [targetAudience, setTargetAudience] = useState('');
  const [eventPurpose, setEventPurpose] = useState('');
  const [descVariant, setDescVariant] = useState<'short' | 'detailed' | 'professional' | 'engaging'>('professional');
  const [descDraft, setDescDraft] = useState('');
  const [descMode, setDescMode] = useState<'preview' | 'edit'>('preview');
  const [editableHighlights, setEditableHighlights] = useState<string[]>([]);
  const [newHighlightText, setNewHighlightText] = useState('');
  const [regenHighlightIdx, setRegenHighlightIdx] = useState<number | null>(null);
  const [editableTags, setEditableTags] = useState<string[]>([]);
  const [newTagText, setNewTagText] = useState('');
  const [rewriteStyle, setRewriteStyle] = useState<'grammar_only' | 'professional' | 'simple' | 'engaging' | 'concise' | 'formal'>('grammar_only');
  const [grammarRejected, setGrammarRejected] = useState(false);
  const [roughNotes, setRoughNotes] = useState('');
  const [targetField, setTargetField] = useState<AiTargetField>('description');
  const [customText, setCustomText] = useState('');
  const [status, setStatus] = useState<AiStatusResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [result, setResult] = useState<AiAssistResponse | null>(null);
  const [copiedMsg, setCopiedMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setAction(initialAction);
    setError('');
    setErrorCode('');
    apiFetch<AiStatusResp>('/organizer/ai/status')
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [open, initialAction]);

  // Sync draft text for Grammar / Tamil→EN when switching field or opening
  useEffect(() => {
    if (!open) return;
    if (action === 'GRAMMAR' || action === 'TAMIL_TO_ENGLISH') {
      setCustomText(form[targetField] || '');
    }
  }, [open, action, targetField]);

  // Escape key & scroll lock
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const copyText = async (text: string, label = 'Copied!') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(label);
      setTimeout(() => setCopiedMsg(''), 1800);
    } catch {
      setCopiedMsg('Copy unavailable');
      setTimeout(() => setCopiedMsg(''), 1800);
    }
  };

  const handleGenerate = async () => {
    setError('');
    setErrorCode('');
    if (action === 'TITLE' || action === 'CATEGORY' || action === 'DESCRIPTION' || action === 'HIGHLIGHTS' || action === 'TAGS' || action === 'SEO') {
      const infoLen = [form.title, form.subtitle, form.description, roughNotes, form.venueName, eventPurpose, targetAudience, form.highlightsText]
        .filter(Boolean)
        .join(' ')
        .trim().length;
      if (infoLen < 5) {
        setError('Please enter at least a short event title, idea, purpose, or description (5+ characters) first.');
        return;
      }
    }
    setLoading(true);
    setResult(null);
    setEditableTitle('');
    setRejectedCategories([]);
    setDescMode('preview');
    setGrammarRejected(false);
    try {
      const res = await apiFetch<AiAssistResponse>('/organizer/ai/assist', {
        method: 'POST',
        body: JSON.stringify({
          action,
          eventId: eventId || undefined,
          context: {
            ...form,
            roughNotes: roughNotes.trim(),
            eventType: action === 'DESCRIPTION' ? eventType : undefined,
            targetAudience: action === 'DESCRIPTION' || action === 'HIGHLIGHTS' || action === 'TAGS' ? targetAudience.trim() : undefined,
            eventPurpose: action === 'DESCRIPTION' || action === 'HIGHLIGHTS' ? eventPurpose.trim() : undefined,
            tone,
            titleStyle: action === 'TITLE' ? titleStyle : undefined,
            rewriteStyle: action === 'GRAMMAR' ? rewriteStyle : undefined,
            targetField: action === 'GRAMMAR' || action === 'TAMIL_TO_ENGLISH' ? targetField : undefined,
            text: action === 'GRAMMAR' || action === 'TAMIL_TO_ENGLISH' ? customText : undefined,
          },
        }),
      });
      setResult(res);
      if (action === 'DESCRIPTION') {
        const variants = (res.data.variants as Record<string, string> | undefined) || {};
        setDescVariant('professional');
        setDescDraft(variants.professional || String(res.data.description || ''));
      }
      if (action === 'HIGHLIGHTS' && Array.isArray(res.data.highlights)) {
        setEditableHighlights(res.data.highlights as string[]);
      }
      if (action === 'TAGS' && Array.isArray(res.data.tags)) {
        setEditableTags(res.data.tags as string[]);
      }
      if (res.quota) setStatus(res.quota);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI suggestions.';
      setError(msg);
      if (/not configured/i.test(msg)) setErrorCode('AI_PROVIDER_UNCONFIGURED');
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerateSingleHighlight = async (idx: number) => {
    const target = editableHighlights[idx];
    if (!target) return;
    setRegenHighlightIdx(idx);
    setError('');
    try {
      const res = await apiFetch<AiAssistResponse>('/organizer/ai/assist', {
        method: 'POST',
        body: JSON.stringify({
          action: 'HIGHLIGHTS',
          eventId: eventId || undefined,
          context: {
            ...form,
            roughNotes: roughNotes.trim(),
            targetAudience: targetAudience.trim() || undefined,
            eventPurpose: eventPurpose.trim() || undefined,
            replaceHighlight: target,
            existingHighlights: editableHighlights.filter((_, i) => i !== idx),
          },
        }),
      });
      const replacement = Array.isArray(res.data.highlights) ? String(res.data.highlights[0] || '') : '';
      if (replacement) {
        setEditableHighlights((prev) => prev.map((h, i) => (i === idx ? replacement : h)));
      }
      if (res.quota) setStatus(res.quota);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to regenerate highlight.');
    } finally {
      setRegenHighlightIdx(null);
    }
  };

  const sendFeedback = (helpful: boolean) => {
    apiFetch('/organizer/ai/feedback', {
      method: 'POST',
      body: JSON.stringify({ action, helpful }),
    }).catch(() => {});
    setCopiedMsg(helpful ? 'Thanks for the feedback!' : 'Noted — we will improve.');
    setTimeout(() => setCopiedMsg(''), 1800);
  };

  const unconfigured = status?.configured === false || errorCode === 'AI_PROVIDER_UNCONFIGURED';
  const needsTextInput = action === 'GRAMMAR' || action === 'TAMIL_TO_ENGLISH';
  const supportsTone = action === 'DESCRIPTION';

  return (
    <div className="fixed inset-0 z-50 flex justify-end items-end sm:items-stretch" role="dialog" aria-modal="true" aria-label="AI Event Assistant">
      <div className="fixed inset-0 bg-deep-navy/50" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 w-full sm:max-w-[460px] max-h-[90vh] sm:max-h-screen sm:h-full bg-card-surface border-t sm:border-t-0 sm:border-l border-border-line rounded-t-xl sm:rounded-none shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-md py-sm bg-deep-navy text-card-surface flex items-center justify-between gap-sm shrink-0">
          <div className="flex items-center gap-xs min-w-0">
            <span className="w-8 h-8 rounded-sm bg-electric-purple inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">auto_awesome</span>
            </span>
            <div className="min-w-0">
              <h2 className="font-headline text-title-md leading-tight truncate">AI Event Assistant</h2>
              <p className="font-label text-label-sm text-purple-light truncate">
                {status
                  ? status.configured
                    ? `${status.remainingToday}/${status.dailyLimit} left today`
                    : 'Provider not configured'
                  : 'Events Ghuru Studio'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Event Assistant"
            className="w-9 h-9 rounded-full bg-navy-surface text-card-surface hover:bg-electric-purple/40 inline-flex items-center justify-center shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-md flex flex-col gap-md">
          {isLiveEvent && (
            <div className="p-xs rounded-md bg-warning/15 border border-warning/40 text-main-text font-body text-caption">
              <strong>Live Event Notice:</strong> Applying changes to title, category, or description may trigger Admin re-approval.
            </div>
          )}

          {/* Action groups */}
          <div className="flex flex-col gap-xs">
            {GROUPS.map((g) => (
              <div key={g.label} className="flex flex-col gap-micro">
                <span className="font-label text-label-sm uppercase text-muted-text">{g.label}</span>
                <div className="flex flex-wrap gap-micro">
                  {g.actions.map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      onClick={() => {
                        setAction(a.key);
                        setResult(null);
                        setError('');
                        setErrorCode('');
                        setEditableTitle('');
                        setRejectedCategories([]);
                        setGrammarRejected(false);
                        setEditableHighlights([]);
                        setEditableTags([]);
                      }}
                      className={`min-h-[34px] px-xs rounded-md font-label text-label-sm inline-flex items-center gap-micro border transition ${
                        action === a.key
                          ? 'bg-electric-purple text-card-surface border-electric-purple'
                          : 'bg-page-bg text-main-text border-border-line hover:border-electric-purple/60'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">{a.icon}</span>
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Context controls */}
          {needsTextInput ? (
            <div className="flex flex-col gap-xs">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">Target Field</span>
                <select
                  value={targetField}
                  onChange={(e) => setTargetField(e.target.value as AiTargetField)}
                  className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                >
                  {(Object.keys(FIELD_LABELS) as AiTargetField[]).map((k) => (
                    <option key={k} value={k}>{FIELD_LABELS[k]}</option>
                  ))}
                </select>
              </label>
              {action === 'GRAMMAR' && (
                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-sm">Correction / Rewrite Style</span>
                  <select
                    value={rewriteStyle}
                    onChange={(e) => setRewriteStyle(e.target.value as typeof rewriteStyle)}
                    className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                  >
                    <option value="grammar_only">Grammar &amp; Spelling Only</option>
                    <option value="professional">Professional</option>
                    <option value="simple">Simple &amp; Clear</option>
                    <option value="engaging">Attractive &amp; Engaging</option>
                    <option value="concise">Concise</option>
                    <option value="formal">Formal</option>
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm">
                  {action === 'TAMIL_TO_ENGLISH' ? 'Tamil / Tanglish Draft Text' : 'Text to Proofread'}
                </span>
                <textarea
                  rows={4}
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  placeholder={
                    action === 'TAMIL_TO_ENGLISH'
                      ? 'Paste Tamil or Tanglish event copy here...'
                      : 'Enter or edit text to fix grammar & readability...'
                  }
                  className="p-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                />
              </label>
            </div>
          ) : (
            <div className="flex flex-col gap-xs">
              {action === 'TITLE' && (
                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-sm">Title Style</span>
                  <select
                    value={titleStyle}
                    onChange={(e) => setTitleStyle(e.target.value as typeof titleStyle)}
                    className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                  >
                    <option value="professional">Professional</option>
                    <option value="creative">Creative</option>
                    <option value="energetic">Energetic</option>
                    <option value="short">Short &amp; Punchy</option>
                    <option value="premium">Premium</option>
                  </select>
                </label>
              )}
              {supportsTone && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs">
                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm">Event Type</span>
                    <select
                      value={eventType}
                      onChange={(e) => setEventType(e.target.value)}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                    >
                      <option value="Offline">Offline / In-Person</option>
                      <option value="Online">Online / Virtual</option>
                      <option value="Hybrid">Hybrid</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-micro">
                    <span className="font-label text-label-sm">Default Tone</span>
                    <select
                      value={tone}
                      onChange={(e) => setTone(e.target.value as typeof tone)}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                    >
                      <option value="professional">Professional</option>
                      <option value="energetic">Energetic</option>
                      <option value="warm">Warm &amp; Welcoming</option>
                      <option value="concise">Concise</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-micro sm:col-span-2">
                    <span className="font-label text-label-sm">Target Audience (Optional)</span>
                    <input
                      type="text"
                      value={targetAudience}
                      onChange={(e) => setTargetAudience(e.target.value)}
                      placeholder="e.g., College students, indie music fans, families"
                      className="h-[38px] px-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-micro sm:col-span-2">
                    <span className="font-label text-label-sm">Event Purpose (Optional)</span>
                    <input
                      type="text"
                      value={eventPurpose}
                      onChange={(e) => setEventPurpose(e.target.value)}
                      placeholder="e.g., Album launch, networking meetup, weekend festival"
                      className="h-[38px] px-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                    />
                  </label>
                </div>
              )}
              {action !== 'GUIDANCE' && (
                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-sm">Extra Notes / Rough Idea (Optional)</span>
                  <textarea
                    rows={2}
                    value={roughNotes}
                    onChange={(e) => setRoughNotes(e.target.value)}
                    placeholder="Add key details (artist style, audience, food, seating)..."
                    className="p-xs rounded-md border border-border-line bg-card-surface font-body text-body-sm"
                  />
                </label>
              )}
            </div>
          )}

          {/* Unconfigured honest state */}
          {unconfigured && (
            <div className="p-sm rounded-md bg-purple-light/60 border border-electric-purple/30 flex flex-col gap-micro">
              <span className="font-label text-label-md text-electric-purple inline-flex items-center gap-micro">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">info</span>
                AI Provider Not Configured
              </span>
              <p className="font-body text-caption text-main-text">
                Live AI generation requires <code>GEMINI_API_KEY</code> (or <code>OPENAI_API_KEY</code>) in server environment variables. No fake suggestions are shown — your event form works normally.
              </p>
            </div>
          )}

          {/* Generate CTA */}
          <button
            type="button"
            disabled={loading || unconfigured}
            onClick={handleGenerate}
            className="min-h-[44px] w-full rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition disabled:opacity-50 inline-flex items-center justify-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {loading ? 'progress_activity' : 'auto_awesome'}
            </span>
            {loading ? 'Generating suggestion...' : result ? 'Regenerate Suggestion' : 'Generate Suggestion'}
          </button>

          {/* Error & Retry */}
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

          {/* Loading skeleton */}
          {loading && (
            <div className="flex flex-col gap-xs animate-pulse" aria-busy="true">
              <div className="h-4 w-1/3 rounded bg-border-line" />
              <div className="h-14 w-full rounded bg-border-line" />
              <div className="h-14 w-full rounded bg-border-line" />
            </div>
          )}

          {/* Results */}
          {result && !loading && (
            <div className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-sm">
              <div className="flex items-center justify-between gap-xs">
                <span className="px-xs py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm">
                  AI Suggestion {result.cacheHit ? '• Cached' : ''}
                </span>
                {copiedMsg && (
                  <span className="font-label text-label-sm text-success">{copiedMsg}</span>
                )}
              </div>

              {result.verifyMarkers.length > 0 && (
                <div className="p-xs rounded bg-warning/15 border border-warning/40 text-caption text-main-text">
                  <strong>Please verify:</strong> {result.verifyMarkers.join(', ')}
                </div>
              )}

              {result.moderationFlags.length > 0 && (
                <div className="p-xs rounded bg-error/10 border border-error/30 text-caption text-error">
                  <strong>Moderation Warning:</strong> Review before applying ({result.moderationFlags.join(', ')}).
                </div>
              )}

              {/* Render by action */}
              {action === 'TITLE' && Array.isArray(result.data.titles) && (
                <div className="flex flex-col gap-xs">
                  <ul className="flex flex-col gap-xs">
                    {(result.data.titles as string[]).map((t) => (
                      <li
                        key={t}
                        className={`p-xs rounded bg-card-surface border flex items-center justify-between gap-xs ${
                          editableTitle === t ? 'border-electric-purple' : 'border-border-line'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setEditableTitle(t)}
                          className="text-left font-body text-body-sm text-main-text flex-1 hover:text-electric-purple"
                        >
                          {t}
                        </button>
                        <button
                          type="button"
                          onClick={() => onApplyPatch({ title: t }, 'Title')}
                          className="px-xs py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm shrink-0"
                        >
                          Apply
                        </button>
                      </li>
                    ))}
                  </ul>
                  {editableTitle && (
                    <div className="p-xs rounded bg-card-surface border border-electric-purple/40 flex flex-col gap-micro">
                      <span className="font-label text-label-sm text-electric-purple">
                        Edit Selected Title Before Applying
                      </span>
                      <input
                        type="text"
                        value={editableTitle}
                        onChange={(e) => setEditableTitle(e.target.value)}
                        className="h-[38px] px-xs rounded border border-border-line bg-page-bg font-body text-body-sm"
                      />
                      <div className="flex gap-xs">
                        <button
                          type="button"
                          disabled={editableTitle.trim().length < 3}
                          onClick={() => onApplyPatch({ title: editableTitle.trim() }, 'Title')}
                          className="px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm disabled:opacity-50"
                        >
                          Apply Edited Title
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditableTitle('')}
                          className="px-sm py-micro rounded bg-page-bg border border-border-line text-muted-text font-label text-label-sm"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {action === 'CATEGORY' && (() => {
                const primaryCat = String(result.data.primary || '');
                const primaryConf = Math.round(Number(result.data.confidence || 0) * 100);
                const primaryReason = String(result.data.reason || '');
                const rawAlts = Array.isArray(result.data.alternatives) ? result.data.alternatives : [];
                const alts = rawAlts
                  .map((item) =>
                    typeof item === 'string'
                      ? { category: item, confidence: 50, reason: '' }
                      : {
                          category: String((item as { category?: string }).category || ''),
                          confidence: Math.round(Number((item as { confidence?: number }).confidence || 0.5) * 100),
                          reason: String((item as { reason?: string }).reason || ''),
                        }
                  )
                  .filter((a) => a.category && !rejectedCategories.includes(a.category));
                const showPrimary = primaryCat && !rejectedCategories.includes(primaryCat);
                return (
                  <div className="flex flex-col gap-xs">
                    {showPrimary ? (
                      <div className="p-xs rounded bg-card-surface border border-electric-purple/40 flex flex-col gap-micro">
                        <div className="flex items-start justify-between gap-xs">
                          <div>
                            <p className="font-label text-label-md text-main-text">
                              {primaryCat}{' '}
                              <span className="text-caption text-electric-purple font-normal">
                                (Recommended • {primaryConf}%)
                              </span>
                            </p>
                            {primaryReason && (
                              <p className="font-body text-caption text-muted-text mt-micro">{primaryReason}</p>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-xs mt-micro">
                          <button
                            type="button"
                            onClick={() => onApplyPatch({ category: primaryCat }, 'Category')}
                            className="px-xs py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm"
                          >
                            Select &amp; Apply
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectedCategories((prev) => [...prev, primaryCat])}
                            className="px-xs py-micro rounded bg-page-bg border border-border-line text-muted-text font-label text-label-sm"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="font-body text-caption text-muted-text">
                        Primary suggestion dismissed. Your current category was not changed.
                      </p>
                    )}

                    {alts.map((alt) => (
                      <div
                        key={alt.category}
                        className="p-xs rounded bg-card-surface border border-border-line flex flex-col gap-micro"
                      >
                        <p className="font-label text-label-sm text-main-text">
                          {alt.category}{' '}
                          <span className="text-caption text-muted-text font-normal">
                            (Alternative • {alt.confidence}%)
                          </span>
                        </p>
                        {alt.reason && (
                          <p className="font-body text-caption text-muted-text">{alt.reason}</p>
                        )}
                        <div className="flex gap-xs mt-micro">
                          <button
                            type="button"
                            onClick={() => onApplyPatch({ category: alt.category }, 'Category')}
                            className="px-xs py-micro rounded bg-purple-light text-electric-purple font-label text-label-sm"
                          >
                            Select &amp; Apply
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectedCategories((prev) => [...prev, alt.category])}
                            className="px-xs py-micro rounded bg-page-bg border border-border-line text-muted-text font-label text-label-sm"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {action === 'DESCRIPTION' && (() => {
                const variants = (result.data.variants as Record<string, string> | undefined) || {};
                const variantOptions: Array<{ key: 'short' | 'detailed' | 'professional' | 'engaging'; label: string }> = [
                  { key: 'short', label: 'Short' },
                  { key: 'detailed', label: 'Detailed' },
                  { key: 'professional', label: 'Professional' },
                  { key: 'engaging', label: 'Engaging' },
                ];
                return (
                  <div className="flex flex-col gap-xs">
                    {Boolean(result.data.subtitle) && (
                      <div className="p-xs rounded bg-card-surface border border-border-line">
                        <span className="font-label text-label-sm text-muted-text">Suggested Subtitle</span>
                        <p className="font-body text-body-sm text-main-text mt-micro">{String(result.data.subtitle)}</p>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-micro">
                      {variantOptions.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => {
                            setDescVariant(opt.key);
                            setDescDraft(variants[opt.key] || String(result.data.description || ''));
                            setDescMode('preview');
                          }}
                          className={`px-xs py-micro rounded-md font-label text-label-sm border ${
                            descVariant === opt.key
                              ? 'bg-electric-purple text-card-surface border-electric-purple'
                              : 'bg-card-surface text-main-text border-border-line'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="p-xs rounded bg-card-surface border border-border-line flex flex-col gap-micro">
                      <div className="flex items-center justify-between gap-xs">
                        <span className="font-label text-label-sm text-muted-text">
                          {variantOptions.find((o) => o.key === descVariant)?.label} Description
                        </span>
                        <button
                          type="button"
                          onClick={() => setDescMode((m) => (m === 'preview' ? 'edit' : 'preview'))}
                          className="font-label text-label-sm text-electric-purple hover:underline"
                        >
                          {descMode === 'preview' ? 'Edit' : 'Preview'}
                        </button>
                      </div>
                      {descMode === 'edit' ? (
                        <textarea
                          rows={6}
                          value={descDraft}
                          onChange={(e) => setDescDraft(e.target.value)}
                          className="p-xs rounded border border-border-line bg-page-bg font-body text-body-sm text-main-text"
                        />
                      ) : (
                        <p className="font-body text-body-sm text-main-text whitespace-pre-line">
                          {descDraft || String(result.data.description || '')}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-xs">
                      <button
                        type="button"
                        disabled={(descDraft || '').trim().length < 20}
                        onClick={() =>
                          onApplyPatch(
                            {
                              description: (descDraft || String(result.data.description || '')).trim(),
                              ...(result.data.subtitle ? { subtitle: String(result.data.subtitle) } : {}),
                            },
                            `${variantOptions.find((o) => o.key === descVariant)?.label || ''} Description`
                          )
                        }
                        className="px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm disabled:opacity-50"
                      >
                        Apply to Event Form
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(descDraft || String(result.data.description || ''))}
                        className="px-sm py-micro rounded bg-card-surface border border-border-line text-main-text font-label text-label-sm"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                );
              })()}

              {action === 'HIGHLIGHTS' && editableHighlights.length > 0 && (
                <div className="flex flex-col gap-xs">
                  <ul className="flex flex-col gap-micro">
                    {editableHighlights.map((h, idx) => (
                      <li key={idx} className="p-xs rounded bg-card-surface border border-border-line flex items-center gap-micro">
                        <input
                          type="text"
                          value={h}
                          onChange={(e) =>
                            setEditableHighlights((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                          aria-label={`Highlight ${idx + 1}`}
                          className="flex-1 min-w-0 h-[34px] px-xs rounded border border-border-line/70 bg-page-bg font-body text-body-sm"
                        />
                        <button
                          type="button"
                          disabled={regenHighlightIdx !== null}
                          onClick={() => handleRegenerateSingleHighlight(idx)}
                          title="Regenerate this highlight"
                          aria-label={`Regenerate highlight ${idx + 1}`}
                          className="w-8 h-8 rounded bg-purple-light text-electric-purple hover:bg-electric-purple hover:text-card-surface disabled:opacity-50 inline-flex items-center justify-center shrink-0"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            {regenHighlightIdx === idx ? 'progress_activity' : 'refresh'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditableHighlights((prev) => prev.filter((_, i) => i !== idx))}
                          title="Remove highlight"
                          aria-label={`Remove highlight ${idx + 1}`}
                          className="w-8 h-8 rounded text-muted-text hover:text-error inline-flex items-center justify-center shrink-0"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
                        </button>
                      </li>
                    ))}
                  </ul>

                  <div className="flex gap-micro">
                    <input
                      type="text"
                      value={newHighlightText}
                      onChange={(e) => setNewHighlightText(e.target.value)}
                      placeholder="Add another highlight..."
                      className="flex-1 min-w-0 h-[34px] px-xs rounded border border-border-line bg-card-surface font-body text-body-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newHighlightText.trim();
                        if (!clean) return;
                        setEditableHighlights((prev) => [...prev, clean]);
                        setNewHighlightText('');
                      }}
                      className="px-xs rounded bg-page-bg border border-border-line text-main-text font-label text-label-sm"
                    >
                      + Add
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-xs">
                    <button
                      type="button"
                      disabled={editableHighlights.filter((h) => h.trim()).length === 0}
                      onClick={() =>
                        onApplyPatch(
                          { highlightsText: editableHighlights.map((h) => h.trim()).filter(Boolean).join('\n') },
                          'Highlights'
                        )
                      }
                      className="px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm disabled:opacity-50"
                    >
                      Apply Highlights to Form
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(editableHighlights.map((h) => h.trim()).filter(Boolean).join('\n'))}
                      className="px-sm py-micro rounded bg-card-surface border border-border-line text-main-text font-label text-label-sm"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              )}

              {action === 'TAGS' && editableTags.length > 0 && (
                <div className="flex flex-col gap-xs">
                  <div className="flex flex-wrap gap-micro">
                    {editableTags.map((tag, idx) => (
                      <span
                        key={`${tag}-${idx}`}
                        className="pl-xs pr-micro py-micro rounded-full bg-card-surface border border-border-line font-label text-label-sm inline-flex items-center gap-micro"
                      >
                        <input
                          type="text"
                          value={tag}
                          aria-label={`Tag ${idx + 1}`}
                          onChange={(e) => {
                            const val = e.target.value.replace(/^#+/, '').toLowerCase();
                            setEditableTags((prev) => prev.map((t, i) => (i === idx ? val : t)));
                          }}
                          className="w-24 bg-transparent border-0 p-0 text-label-sm focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() => setEditableTags((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-muted-text hover:text-error leading-none"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-micro">
                    <input
                      type="text"
                      value={newTagText}
                      onChange={(e) => setNewTagText(e.target.value)}
                      placeholder="Add tag (no #)..."
                      className="flex-1 min-w-0 h-[34px] px-xs rounded border border-border-line bg-card-surface font-body text-body-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newTagText.replace(/^#+/, '').replace(/\s+/g, ' ').trim().toLowerCase();
                        if (!clean || editableTags.some((t) => t.trim().toLowerCase() === clean)) {
                          setNewTagText('');
                          return;
                        }
                        setEditableTags((prev) => [...prev, clean]);
                        setNewTagText('');
                      }}
                      className="px-xs rounded bg-page-bg border border-border-line text-main-text font-label text-label-sm"
                    >
                      + Add
                    </button>
                  </div>
                  <p className="font-body text-caption text-muted-text">
                    AI-suggested tags are temporary — copy cleaned tags for promotions or listings.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const unique = Array.from(new Set(editableTags.map((t) => t.trim().toLowerCase()).filter(Boolean)));
                      copyText(unique.join(', '), 'Tags copied!');
                    }}
                    className="self-start px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm"
                  >
                    Copy Validated Tags
                  </button>
                </div>
              )}

              {action === 'SEO' && (() => {
                const groups: Array<{ label: string; items: string[] }> = [
                  { label: 'Primary Keywords', items: Array.isArray(result.data.primaryKeywords) ? (result.data.primaryKeywords as string[]) : [] },
                  { label: 'Secondary Keywords', items: Array.isArray(result.data.secondaryKeywords) ? (result.data.secondaryKeywords as string[]) : [] },
                  { label: 'Long-Tail Keywords', items: Array.isArray(result.data.longTailKeywords) ? (result.data.longTailKeywords as string[]) : [] },
                  { label: 'Event Search Phrases', items: Array.isArray(result.data.eventPhrases) ? (result.data.eventPhrases as string[]) : [] },
                  { label: 'Location Keywords', items: Array.isArray(result.data.locationKeywords) ? (result.data.locationKeywords as string[]) : [] },
                ].filter((g) => g.items.length > 0);
                const fallbackKeywords =
                  groups.length === 0 && Array.isArray(result.data.keywords)
                    ? (result.data.keywords as string[])
                    : [];
                return (
                  <div className="flex flex-col gap-xs">
                    <div className="p-xs rounded bg-card-surface border border-border-line">
                      <span className="font-label text-label-sm text-muted-text">SEO Title</span>
                      <p className="font-body text-body-sm text-main-text">{String(result.data.seoTitle || '')}</p>
                    </div>
                    <div className="p-xs rounded bg-card-surface border border-border-line">
                      <span className="font-label text-label-sm text-muted-text">Meta Description</span>
                      <p className="font-body text-body-sm text-main-text">{String(result.data.seoDescription || '')}</p>
                    </div>
                    {groups.map((g) => (
                      <div key={g.label} className="flex flex-col gap-micro">
                        <span className="font-label text-label-sm text-muted-text">{g.label}</span>
                        <div className="flex flex-wrap gap-micro">
                          {g.items.map((kw) => (
                            <span key={kw} className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm">
                              {kw}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                    {fallbackKeywords.length > 0 && (
                      <div className="flex flex-wrap gap-micro">
                        {fallbackKeywords.map((kw) => (
                          <span key={kw} className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm">
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}
                    {Boolean(result.data.relevanceNote) && (
                      <p className="font-body text-caption text-main-text">
                        <strong>Relevance:</strong> {String(result.data.relevanceNote)}
                      </p>
                    )}
                    <p className="font-body text-caption text-muted-text">
                      AI-generated suggestions only — no verified search volume or ranking data.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          `Title: ${result.data.seoTitle || ''}\nDescription: ${result.data.seoDescription || ''}\nKeywords: ${(result.data.keywords as string[] | undefined)?.join(', ') || ''}`,
                          'SEO pack copied!'
                        )
                      }
                      className="self-start px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm"
                    >
                      Copy SEO Pack
                    </button>
                  </div>
                );
              })()}

              {action === 'GRAMMAR' && (
                grammarRejected ? (
                  <p className="font-body text-caption text-muted-text">
                    Changes rejected. Your original {FIELD_LABELS[targetField]} was kept unchanged.
                  </p>
                ) : (
                  <div className="flex flex-col gap-xs">
                    <div className="grid grid-cols-1 gap-xs">
                      <div className="p-xs rounded bg-card-surface border border-border-line">
                        <span className="font-label text-label-sm text-muted-text">Original ({FIELD_LABELS[targetField]})</span>
                        <p className="font-body text-body-sm text-muted-text whitespace-pre-line mt-micro">{customText}</p>
                      </div>
                      <div className="p-xs rounded bg-card-surface border border-electric-purple/40">
                        <span className="font-label text-label-sm text-electric-purple">Improved Suggestion</span>
                        <p className="font-body text-body-sm text-main-text whitespace-pre-line mt-micro">{String(result.data.corrected)}</p>
                      </div>
                    </div>
                    {Array.isArray(result.data.changesSummary) && result.data.changesSummary.length > 0 && (
                      <ul className="list-disc pl-sm font-body text-caption text-muted-text">
                        {(result.data.changesSummary as string[]).map((c) => <li key={c}>{c}</li>)}
                      </ul>
                    )}
                    <div className="flex flex-wrap gap-xs">
                      <button
                        type="button"
                        onClick={() => onApplyPatch({ [targetField]: String(result.data.corrected) }, FIELD_LABELS[targetField])}
                        className="px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm"
                      >
                        Accept &amp; Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => setGrammarRejected(true)}
                        className="px-sm py-micro rounded bg-page-bg border border-border-line text-muted-text font-label text-label-sm"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )
              )}

              {action === 'TAMIL_TO_ENGLISH' && (
                <div className="flex flex-col gap-xs">
                  <div className="p-xs rounded bg-card-surface border border-border-line">
                    <span className="font-label text-label-sm text-muted-text">English Event Copy</span>
                    <p className="font-body text-body-sm text-main-text whitespace-pre-line mt-micro">{String(result.data.englishText)}</p>
                  </div>
                  {Boolean(result.data.notes) && (
                    <p className="font-body text-caption text-muted-text">{String(result.data.notes)}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => onApplyPatch({ [targetField]: String(result.data.englishText) }, FIELD_LABELS[targetField])}
                    className="self-start px-sm py-micro rounded bg-electric-purple text-card-surface font-label text-label-sm"
                  >
                    Apply to {FIELD_LABELS[targetField]}
                  </button>
                </div>
              )}

              {action === 'GUIDANCE' && (
                <div className="flex flex-col gap-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-md text-main-text">Readiness Score</span>
                    <span className="font-headline text-title-md text-electric-purple tabular-nums">
                      {Number(result.data.score || 0)} / 100
                    </span>
                  </div>
                  {Array.isArray(result.data.checklist) && (
                    <ul className="flex flex-col gap-micro">
                      {(result.data.checklist as Array<{ field: string; status: string; tip: string }>).map((item, idx) => (
                        <li key={`${item.field}-${idx}`} className="p-xs rounded bg-card-surface border border-border-line text-caption">
                          <div className="flex items-center justify-between gap-xs font-label">
                            <span>{item.field}</span>
                            <span className={item.status === 'READY' ? 'text-success' : item.status === 'MISSING' ? 'text-error' : 'text-warning'}>
                              {item.status}
                            </span>
                          </div>
                          <p className="text-muted-text mt-micro">{item.tip}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {Boolean(result.data.nextBestAction) && (
                    <p className="font-body text-caption text-main-text">
                      <strong>Next Step:</strong> {String(result.data.nextBestAction)}
                    </p>
                  )}
                </div>
              )}

              {/* Feedback */}
              <div className="pt-xs border-t border-border-line flex items-center justify-between text-caption text-muted-text">
                <span>Helpful suggestion?</span>
                <div className="flex gap-micro">
                  <button
                    type="button"
                    onClick={() => sendFeedback(true)}
                    aria-label="Helpful"
                    className="w-8 h-8 rounded bg-card-surface border border-border-line hover:border-success inline-flex items-center justify-center"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">thumb_up</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => sendFeedback(false)}
                    aria-label="Not helpful"
                    className="w-8 h-8 rounded bg-card-surface border border-border-line hover:border-error inline-flex items-center justify-center"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">thumb_down</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

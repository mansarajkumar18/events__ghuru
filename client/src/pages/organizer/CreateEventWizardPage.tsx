import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { CITIES } from '../../context/CityContext';
import { ImageUploadCropper } from '../../components/ui/ImageUploadCropper';
import { EventImage } from '../../components/ui/EventImage';
import { StatusPill } from '../../components/ui/StatusPill';
import { formatInrRaw } from '../../lib/format';
import {
  AiEventAssistantDrawer,
  type AiActionKey,
  type AiEventFormSnapshot,
} from '../../components/organizer/AiEventAssistantDrawer';
import type { EventDoc, TicketTier } from '../../types';

const CATEGORIES = [
  'Concerts',
  'Comedy',
  'Food Festivals',
  'Sports',
  'Workshops',
  'Tech & Meetups',
  'Arts & Culture',
];
const DRAFT_KEY = 'eg_organizer_event_draft_v1';

function toLocalDateTimeInput(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateBadge(iso?: string) {
  if (!iso) return 'SAT • 26 DEC';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'SAT • 26 DEC';
  const wk = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short' }).toUpperCase();
  const day = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit' });
  const mon = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short' }).toUpperCase();
  return `${wk} • ${day} ${mon}`;
}

function formatDisplayIst(iso?: string) {
  if (!iso) return 'Sat, 26 Dec 2026 • 7:00 PM IST';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sat, 26 Dec 2026 • 7:00 PM IST';
  const datePart = d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} • ${timePart.toUpperCase()} IST`;
}

export function CreateEventWizardPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editEventId = params.get('edit');

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Concerts');
  const [city, setCity] = useState('Chennai');
  const [neighborhood, setNeighborhood] = useState('');
  const [venueName, setVenueName] = useState('');
  const [address, setAddress] = useState('');
  const [startAtLocal, setStartAtLocal] = useState('');
  const [description, setDescription] = useState('');
  const [refundPolicy, setRefundPolicy] = useState(
    'Free cancellation up to 24 hrs before showtime.'
  );
  const [highlightsText, setHighlightsText] = useState('Instant QR entry\nVerified venue access');
  const [coverImage, setCoverImage] = useState('');
  const [coverAlt, setCoverAlt] = useState('');
  const [tiers, setTiers] = useState<TicketTier[]>([
    {
      tierId: 'tier-1',
      name: 'General Admission',
      description: 'Standard entry pass with instant QR ticket',
      priceInr: 799,
      capacity: 250,
      sold: 0,
      perks: ['Instant QR entry'],
      status: 'AVAILABLE',
    },
  ]);

  const [kycStatus, setKycStatus] = useState<string | null>(null);
  const [existingStatus, setExistingStatus] = useState<string | null>(null);
  const [approvalNote, setApprovalNote] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInitialAction, setAiInitialAction] = useState<AiActionKey>('TITLE');
  const [undoSnapshot, setUndoSnapshot] = useState<{ label: string; prev: Partial<AiEventFormSnapshot> } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(Boolean(editEventId));
  const [error, setError] = useState('');

  // Fetch KYC status once
  useEffect(() => {
    apiFetch<{ organizerProfile: { kycStatus: string } | null }>('/organizer/kyc/documents')
      .then((res) => setKycStatus(res.organizerProfile?.kycStatus ?? 'MISSING'))
      .catch(() => setKycStatus(null));
  }, []);

  // Load existing event for Edit mode OR restore local draft in Create mode
  useEffect(() => {
    if (editEventId) {
      setLoadingEdit(true);
      apiFetch<{ event: EventDoc }>(`/organizer/events/${editEventId}`)
        .then(({ event }) => {
          setTitle(event.title || '');
          setSubtitle(event.subtitle || '');
          setCategory(event.category || 'Concerts');
          setCity(event.city || 'Chennai');
          setNeighborhood(event.neighborhood || '');
          setVenueName(event.venueName || '');
          setAddress(event.address || '');
          setStartAtLocal(toLocalDateTimeInput(event.startAt));
          setDescription(event.description || '');
          setRefundPolicy(event.refundPolicy || 'Free cancellation up to 24 hrs before showtime.');
          setHighlightsText((event.highlights || []).join('\n'));
          setCoverImage(event.coverImage || '');
          setTiers(event.ticketTiers?.length ? event.ticketTiers : tiers);
          setExistingStatus(event.status);
          setApprovalNote(event.approvalNotes || null);
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load event'))
        .finally(() => setLoadingEdit(false));
      return;
    }

    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const d = JSON.parse(saved);
        if (d.title) setTitle(d.title);
        if (d.subtitle) setSubtitle(d.subtitle);
        if (d.category) setCategory(d.category);
        if (d.city) setCity(d.city);
        if (d.neighborhood) setNeighborhood(d.neighborhood);
        if (d.venueName) setVenueName(d.venueName);
        if (d.address) setAddress(d.address);
        if (d.startAtLocal) setStartAtLocal(d.startAtLocal);
        if (d.description) setDescription(d.description);
        if (d.refundPolicy) setRefundPolicy(d.refundPolicy);
        if (d.highlightsText) setHighlightsText(d.highlightsText);
        if (Array.isArray(d.tiers) && d.tiers.length > 0) setTiers(d.tiers);
        setDraftRestored(true);
      }
    } catch {
      // ignore corrupted draft
    }
  }, [editEventId]);

  // Autosave draft locally while creating
  useEffect(() => {
    if (editEventId) return;
    if (!title && !description && !venueName) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            title,
            subtitle,
            category,
            city,
            neighborhood,
            venueName,
            address,
            startAtLocal,
            description,
            refundPolicy,
            highlightsText,
            tiers,
          })
        );
      } catch {
        // ignore storage quota errors
      }
    }, 600);
    return () => clearTimeout(t);
  }, [editEventId, title, subtitle, category, city, neighborhood, venueName, address, startAtLocal, description, refundPolicy, highlightsText, tiers]);

  const clearDraft = () => {
    localStorage.removeItem(DRAFT_KEY);
    setDraftRestored(false);
    setTitle('');
    setSubtitle('');
    setNeighborhood('');
    setVenueName('');
    setAddress('');
    setStartAtLocal('');
    setDescription('');
  };

  const updateTier = (idx: number, patch: Partial<TicketTier>) => {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const addTier = () => {
    setTiers((prev) => [
      ...prev,
      {
        tierId: `tier-${Date.now()}`,
        name: `Tier ${prev.length + 1}`,
        description: 'Event pass with instant QR ticket',
        priceInr: 1499,
        capacity: 100,
        sold: 0,
        perks: ['Instant QR entry'],
        status: 'AVAILABLE',
      },
    ]);
  };

  const removeTier = (idx: number) => {
    if (tiers.length <= 1) return;
    setTiers((prev) => prev.filter((_, i) => i !== idx));
  };

  const minPrice = Math.min(...tiers.map((t) => Math.max(0, Number(t.priceInr) || 0)));
  const paidBlockedByKyc = minPrice > 0 && kycStatus && kycStatus !== 'VERIFIED';

  const openAiAssistant = (actionKey: AiActionKey) => {
    setAiInitialAction(actionKey);
    setAiOpen(true);
  };

  const handleApplyAiPatch = (
    patch: Partial<Pick<AiEventFormSnapshot, 'title' | 'subtitle' | 'category' | 'description' | 'highlightsText' | 'refundPolicy'>>,
    label: string
  ) => {
    const prev: Partial<AiEventFormSnapshot> = {};
    if (patch.title !== undefined) { prev.title = title; setTitle(patch.title); }
    if (patch.subtitle !== undefined) { prev.subtitle = subtitle; setSubtitle(patch.subtitle); }
    if (patch.category !== undefined) { prev.category = category; setCategory(patch.category); }
    if (patch.description !== undefined) { prev.description = description; setDescription(patch.description); }
    if (patch.highlightsText !== undefined) { prev.highlightsText = highlightsText; setHighlightsText(patch.highlightsText); }
    if (patch.refundPolicy !== undefined) { prev.refundPolicy = refundPolicy; setRefundPolicy(patch.refundPolicy); }
    setUndoSnapshot({ label, prev });
  };

  const handleUndoAiPatch = () => {
    if (!undoSnapshot) return;
    const { prev } = undoSnapshot;
    if (prev.title !== undefined) setTitle(prev.title);
    if (prev.subtitle !== undefined) setSubtitle(prev.subtitle);
    if (prev.category !== undefined) setCategory(prev.category);
    if (prev.description !== undefined) setDescription(prev.description);
    if (prev.highlightsText !== undefined) setHighlightsText(prev.highlightsText);
    if (prev.refundPolicy !== undefined) setRefundPolicy(prev.refundPolicy);
    setUndoSnapshot(null);
  };

  const validate = (publishMode: 'SUBMIT' | 'DRAFT') => {
    if (title.trim().length < 3) return 'Event title must be at least 3 characters.';
    if (venueName.trim().length < 2) return 'Venue name is required.';
    if (description.trim().length < 20) return 'Description must be at least 20 characters.';
    if (startAtLocal) {
      const dt = new Date(startAtLocal);
      if (Number.isNaN(dt.getTime())) return 'Enter a valid start date & time.';
      if (publishMode === 'SUBMIT' && dt.getTime() < Date.now()) {
        return 'Event start date/time must be in the future before submitting.';
      }
    }
    for (const t of tiers) {
      if (!t.name.trim()) return 'Every ticket tier needs a name.';
      if (Number(t.priceInr) < 0) return 'Ticket price cannot be negative.';
      if (Number(t.capacity) < Math.max(1, Number(t.sold) || 0)) {
        return `Capacity for "${t.name}" must be at least ${Math.max(1, Number(t.sold) || 0)}.`;
      }
    }
    return '';
  };

  const handlePublish = async (publishMode: 'SUBMIT' | 'DRAFT') => {
    const valErr = validate(publishMode);
    if (valErr) {
      setError(valErr);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const isoStart = startAtLocal ? new Date(startAtLocal).toISOString() : undefined;
      const payload = {
        title: title.trim(),
        subtitle: subtitle.trim(),
        category,
        city,
        neighborhood: neighborhood.trim() || city,
        venueName: venueName.trim(),
        address: address.trim() || `${venueName.trim()}, ${city}`,
        startAt: isoStart,
        dateBadge: formatDateBadge(isoStart),
        dateDisplay: formatDisplayIst(isoStart),
        description: description.trim(),
        refundPolicy: refundPolicy.trim(),
        highlights: highlightsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        coverImage: coverImage || undefined,
        coverAlt: coverAlt || undefined,
        publishMode,
        resubmit: publishMode === 'SUBMIT',
        ticketTiers: tiers.map((t, idx) => ({
          ...t,
          tierId: t.tierId || `tier-${idx + 1}`,
          name: t.name.trim(),
          priceInr: Math.max(0, Number(t.priceInr) || 0),
          capacity: Math.max(1, Number(t.capacity) || 1),
          sold: Math.max(0, Number(t.sold) || 0),
        })),
      };

      if (editEventId) {
        await apiFetch(`/organizer/events/${editEventId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/organizer/events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        localStorage.removeItem(DRAFT_KEY);
      }
      navigate('/organizer/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save event');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            {editEventId ? 'Edit Event' : 'Create Event Wizard'}
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Configure basics, venue, schedule, multiple ticket tiers &amp; refund policy before submitting for Admin Approval.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-xs">
          <button
            type="button"
            onClick={() => openAiAssistant('TITLE')}
            className="min-h-[40px] px-sm rounded-md bg-purple-light border border-electric-purple/30 text-electric-purple font-label text-label-md inline-flex items-center gap-micro hover:bg-electric-purple hover:text-card-surface transition"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">auto_awesome</span>
            AI Event Assistant
          </button>
          {existingStatus && (
            <StatusPill
              label={existingStatus}
              tone={existingStatus === 'LIVE' ? 'success' : existingStatus === 'CHANGES_REQUESTED' ? 'error' : 'warning'}
            />
          )}
        </div>
      </div>

      {undoSnapshot && (
        <div className="p-sm rounded-md bg-purple-light/70 border border-electric-purple/30 flex flex-wrap items-center justify-between gap-xs">
          <span className="font-label text-label-md text-main-text">
            Applied AI suggestion to <strong>{undoSnapshot.label}</strong>.
          </span>
          <div className="flex gap-xs">
            <button
              type="button"
              onClick={handleUndoAiPatch}
              className="font-label text-label-sm underline text-electric-purple"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => setUndoSnapshot(null)}
              className="font-label text-label-sm text-muted-text"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {approvalNote && (
        <div className="p-sm rounded-md bg-warning/15 border border-warning/40 font-body text-label-md text-main-text">
          <strong>Admin Review Feedback:</strong> {approvalNote}
        </div>
      )}

      {draftRestored && !editEventId && (
        <div className="p-sm rounded-md bg-purple-light border border-electric-purple/25 flex flex-wrap items-center justify-between gap-xs">
          <span className="font-label text-label-md text-electric-purple">
            Draft autosaved locally was restored.
          </span>
          <button
            type="button"
            onClick={clearDraft}
            className="font-label text-label-sm underline text-main-text"
          >
            Discard Draft
          </button>
        </div>
      )}

      {paidBlockedByKyc && (
        <div className="p-sm rounded-md bg-warning/10 border border-warning/40 font-body text-label-md text-main-text">
          <strong>KYC Note:</strong> Approved KYC verification is required to submit paid events (&gt;₹0).
          You can still save a draft or submit a ₹0 free community event.
        </div>
      )}

      {error && (
        <div role="alert" className="p-sm rounded-md bg-error/15 text-error font-label text-label-md">
          {error}
        </div>
      )}

      {loadingEdit ? (
        <div className="p-xl text-center text-muted-text font-body">Loading event details...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
          <div className="lg:col-span-8 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
            <h2 className="font-headline text-title-md text-main-text">1. Basics &amp; Media</h2>
            <label className="flex flex-col gap-micro">
              <div className="flex items-center justify-between gap-xs">
                <span className="font-label text-label-md">Event Title *</span>
                <button
                  type="button"
                  onClick={() => openAiAssistant('TITLE')}
                  className="font-label text-label-sm text-electric-purple hover:underline inline-flex items-center gap-micro"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">auto_awesome</span>
                  AI Suggest
                </button>
              </div>
              <input
                required
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Indie Acoustic Evening — Besant Nagar"
                className="h-[46px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Tagline / Subtitle</span>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="2-hour acoustic night with curated artisan food stalls"
                className="h-[46px] px-sm rounded-md border border-border-line"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
              <label className="flex flex-col gap-micro">
                <div className="flex items-center justify-between gap-xs">
                  <span className="font-label text-label-md">Category</span>
                  <button
                    type="button"
                    onClick={() => openAiAssistant('CATEGORY')}
                    className="font-label text-label-sm text-electric-purple hover:underline inline-flex items-center gap-micro"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">auto_awesome</span>
                    AI Suggest
                  </button>
                </div>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="h-[46px] px-sm rounded-md border border-border-line"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">City</span>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="h-[46px] px-sm rounded-md border border-border-line"
                >
                  {CITIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-micro">
              <div className="flex items-center justify-between gap-xs">
                <span className="font-label text-label-md">Full Event Description (min 20 chars) *</span>
                <button
                  type="button"
                  onClick={() => openAiAssistant('DESCRIPTION')}
                  className="font-label text-label-sm text-electric-purple hover:underline inline-flex items-center gap-micro"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">auto_awesome</span>
                  AI Suggest
                </button>
              </div>
              <textarea
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe lineup, gate opening timings, seating, and entry guidelines..."
                className="p-sm rounded-md border border-border-line"
              />
            </label>

            <ImageUploadCropper
              value={coverImage}
              altValue={coverAlt}
              onChange={(url, alt) => {
                setCoverImage(url);
                setCoverAlt(alt);
              }}
            />

            <h2 className="font-headline text-title-md text-main-text border-t border-border-line pt-md">
              2. Schedule &amp; Venue
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">Venue Name *</span>
                <input
                  required
                  type="text"
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  placeholder="Phoenix Marketcity Courtyard"
                  className="h-[46px] px-sm rounded-md border border-border-line"
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">Neighborhood</span>
                <input
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  placeholder="e.g., Velachery"
                  className="h-[46px] px-sm rounded-md border border-border-line"
                />
              </label>
              <label className="flex flex-col gap-micro sm:col-span-2">
                <span className="font-label text-label-md">Full Address</span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street address, landmark, PIN"
                  className="h-[46px] px-sm rounded-md border border-border-line"
                />
              </label>
              <label className="flex flex-col gap-micro sm:col-span-2">
                <span className="font-label text-label-md">Start Date &amp; Time (IST)</span>
                <input
                  type="datetime-local"
                  value={startAtLocal}
                  onChange={(e) => setStartAtLocal(e.target.value)}
                  className="h-[46px] px-sm rounded-md border border-border-line"
                />
                {startAtLocal && (
                  <span className="font-label text-label-sm text-muted-text">
                    Shown to buyers as: {formatDisplayIst(new Date(startAtLocal).toISOString())}
                  </span>
                )}
              </label>
            </div>

            <h2 className="font-headline text-title-md text-main-text border-t border-border-line pt-md flex items-center justify-between">
              <span>3. Ticket Tiers ({tiers.length})</span>
              <button
                type="button"
                onClick={addTier}
                className="min-h-[36px] px-sm rounded-md bg-purple-light text-electric-purple font-label text-label-sm"
              >
                + Add Tier
              </button>
            </h2>
            <div className="flex flex-col gap-sm">
              {tiers.map((t, idx) => (
                <div
                  key={t.tierId}
                  className="p-md rounded-md bg-page-bg border border-border-line grid grid-cols-1 sm:grid-cols-12 gap-xs items-end"
                >
                  <label className="sm:col-span-5 flex flex-col gap-micro">
                    <span className="font-label text-label-sm">Tier Name</span>
                    <input
                      type="text"
                      value={t.name}
                      onChange={(e) => updateTier(idx, { name: e.target.value })}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface"
                    />
                  </label>
                  <label className="sm:col-span-3 flex flex-col gap-micro">
                    <span className="font-label text-label-sm">Price (₹)</span>
                    <input
                      type="number"
                      min={0}
                      value={t.priceInr}
                      onChange={(e) => updateTier(idx, { priceInr: Number(e.target.value) })}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface tabular-nums"
                    />
                  </label>
                  <label className="sm:col-span-3 flex flex-col gap-micro">
                    <span className="font-label text-label-sm">Capacity</span>
                    <input
                      type="number"
                      min={Math.max(1, t.sold || 0)}
                      value={t.capacity}
                      onChange={(e) => updateTier(idx, { capacity: Number(e.target.value) })}
                      className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface tabular-nums"
                    />
                  </label>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      disabled={tiers.length <= 1 || (t.sold || 0) > 0}
                      aria-label={`Remove ${t.name}`}
                      onClick={() => removeTier(idx)}
                      className="h-[40px] w-[40px] rounded-md text-muted-text hover:text-error disabled:opacity-30 inline-flex items-center justify-center"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <h2 className="font-headline text-title-md text-main-text border-t border-border-line pt-md">
              4. Refund Policy &amp; Highlights
            </h2>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Refund &amp; Cancellation Policy</span>
              <textarea
                rows={2}
                value={refundPolicy}
                onChange={(e) => setRefundPolicy(e.target.value)}
                className="p-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <div className="flex items-center justify-between gap-xs">
                <span className="font-label text-label-md">Highlights (one per line)</span>
                <button
                  type="button"
                  onClick={() => openAiAssistant('HIGHLIGHTS')}
                  className="font-label text-label-sm text-electric-purple hover:underline inline-flex items-center gap-micro"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">auto_awesome</span>
                  AI Suggest
                </button>
              </div>
              <textarea
                rows={3}
                value={highlightsText}
                onChange={(e) => setHighlightsText(e.target.value)}
                className="p-sm rounded-md border border-border-line"
              />
            </label>
          </div>

          {/* Checklist Sidebar */}
          <aside className="lg:col-span-4 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md lg:sticky lg:top-24">
            <h2 className="font-headline text-title-md text-main-text">Publish Checklist</h2>
            <ul className="flex flex-col gap-xs text-label-md">
              <li className="flex items-center gap-xs">
                <span className={`material-symbols-outlined text-[18px] ${title.trim().length >= 3 && venueName.trim() ? 'text-success' : 'text-muted-text'}`}>
                  check_circle
                </span>
                Title &amp; venue configured
              </li>
              <li className="flex items-center gap-xs">
                <span className={`material-symbols-outlined text-[18px] ${description.trim().length >= 20 ? 'text-success' : 'text-muted-text'}`}>
                  check_circle
                </span>
                Description ready (20+ chars)
              </li>
              <li className="flex items-center gap-xs">
                <span className={`material-symbols-outlined text-[18px] ${coverImage ? 'text-success' : 'text-muted-text'}`}>
                  check_circle
                </span>
                Cover image ({coverImage ? 'Custom ready' : 'Category default'})
              </li>
              <li className="flex items-center gap-xs">
                <span className="material-symbols-outlined text-[18px] text-success">
                  check_circle
                </span>
                {tiers.length} tier{tiers.length === 1 ? '' : 's'} (from {formatInrRaw(minPrice)})
              </li>
            </ul>

            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="w-full min-h-[44px] rounded-md bg-purple-light text-electric-purple font-label text-label-md"
            >
              Preview as Customer
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handlePublish('SUBMIT')}
              className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition disabled:opacity-60"
            >
              {submitting
                ? 'Saving...'
                : editEventId
                  ? 'Save & Submit Changes'
                  : 'Submit for Approval'}
            </button>
            {!editEventId && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handlePublish('DRAFT')}
                className="w-full min-h-[44px] rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-md"
              >
                Save as Draft
              </button>
            )}
          </aside>
        </div>
      )}

      {/* Customer Preview Modal */}
      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customer preview"
          className="fixed inset-0 z-50 bg-deep-navy/60 flex items-center justify-center p-sm"
        >
          <div className="bg-card-surface border border-border-line rounded-xl max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="relative aspect-[16/10] bg-deep-navy">
              <EventImage
                src={coverImage || '/media/events/concerts.jpg'}
                alt={title || 'Event preview'}
                sizes="512px"
              />
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setPreviewOpen(false)}
                className="absolute top-sm right-sm w-9 h-9 rounded-full bg-deep-navy/80 text-card-surface inline-flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-lg flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-electric-purple">
                {category} • {city}
              </span>
              <h3 className="font-headline text-headline-md text-main-text">
                {title || 'Untitled Event'}
              </h3>
              <p className="font-body text-label-md text-muted-text">
                {startAtLocal ? formatDisplayIst(new Date(startAtLocal).toISOString()) : 'Schedule TBD'} • {venueName || 'Venue TBD'}
              </p>
              <p className="font-body text-body-md text-main-text line-clamp-3 mt-micro">
                {description || 'Your event description will appear here.'}
              </p>
              <div className="border-t border-border-line pt-sm mt-xs flex items-center justify-between">
                <span className="font-price text-title-md text-main-text tabular-nums">
                  {minPrice === 0 ? 'Free' : `From ${formatInrRaw(minPrice)}`}
                </span>
                <span className="font-label text-label-sm text-muted-text">{refundPolicy}</span>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* AI Event Assistant Drawer */}
      <AiEventAssistantDrawer
        open={aiOpen}
        initialAction={aiInitialAction}
        eventId={editEventId}
        isLiveEvent={existingStatus === 'LIVE' || existingStatus === 'SCHEDULED'}
        form={{
          title,
          subtitle,
          category,
          city,
          neighborhood,
          venueName,
          dateDisplay: startAtLocal ? formatDisplayIst(new Date(startAtLocal).toISOString()) : '',
          description,
          highlightsText,
          refundPolicy,
          tierNames: tiers.map((t) => t.name).filter(Boolean),
          minPriceInr: minPrice,
          hasCoverImage: Boolean(coverImage),
        }}
        onClose={() => setAiOpen(false)}
        onApplyPatch={handleApplyAiPatch}
      />
    </OrganizerLayout>
  );
}

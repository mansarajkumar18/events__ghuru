import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { StatusPill } from '../../components/ui/StatusPill';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc, OrganizerProfile } from '../../types';

type TemplateId = 'concert-night' | 'clean-editorial' | 'bold-orange';
type SizeId = 'square' | 'story' | 'banner';

interface PosterTemplate {
  id: TemplateId;
  label: string;
  description: string;
  swatch: string;
}

interface ExportSize {
  id: SizeId;
  label: string;
  width: number;
  height: number;
  ratioLabel: string;
}

const TEMPLATES: PosterTemplate[] = [
  {
    id: 'concert-night',
    label: 'Concert Night',
    description: 'Deep navy & purple glow with crisp white display type.',
    swatch: 'bg-deep-navy',
  },
  {
    id: 'clean-editorial',
    label: 'Clean Editorial',
    description: 'Warm light canvas with high-contrast navy typography.',
    swatch: 'bg-page-bg border border-border-line',
  },
  {
    id: 'bold-orange',
    label: 'Bold Orange CTA',
    description: 'High-energy flame orange framing built for quick scans.',
    swatch: 'bg-flame-orange',
  },
];

const EXPORT_SIZES: ExportSize[] = [
  { id: 'square', label: 'Instagram Post', width: 1080, height: 1080, ratioLabel: '1080 × 1080' },
  { id: 'story', label: 'Story / WhatsApp Status', width: 1080, height: 1920, ratioLabel: '1080 × 1920' },
  { id: 'banner', label: 'Share Banner', width: 1200, height: 630, ratioLabel: '1200 × 630' },
];

interface DashboardResponse {
  organizerProfile: OrganizerProfile | null;
  events: EventDoc[];
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        let rest = words.slice(i).join(' ');
        while (ctx.measureText(`${rest}…`).width > maxWidth && rest.length > 0) {
          rest = rest.slice(0, -1).trimEnd();
        }
        lines.push(`${rest}…`);
        return lines;
      }
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

export function SellOutStudioPage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [organizerProfile, setOrganizerProfile] = useState<OrganizerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedEventId, setSelectedEventId] = useState('');
  const [template, setTemplate] = useState<TemplateId>('concert-night');
  const [sizeId, setSizeId] = useState<SizeId>('square');
  const [tagline, setTagline] = useState('All-in pricing · Instant QR entry');
  const [showKycBadge, setShowKycBadge] = useState(true);
  const [includeCover, setIncludeCover] = useState(true);
  const [coverImg, setCoverImg] = useState<HTMLImageElement | null>(null);
  const [coverFailed, setCoverFailed] = useState(false);

  const [copyFeedback, setCopyFeedback] = useState<'link' | 'caption' | null>(null);
  const [exportError, setExportError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<DashboardResponse>('/organizer/dashboard');
      const list = res.events || [];
      setEvents(list);
      setOrganizerProfile(res.organizerProfile || null);
      if (list.length > 0 && !list.some((e) => e._id === selectedEventId)) {
        setSelectedEventId(list[0]._id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load organizer events.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selectedEvent = useMemo(
    () => events.find((e) => e._id === selectedEventId) || events[0] || null,
    [events, selectedEventId],
  );

  const activeSize = useMemo(
    () => EXPORT_SIZES.find((s) => s.id === sizeId) || EXPORT_SIZES[0],
    [sizeId],
  );

  const shareUrl = useMemo(() => {
    if (!selectedEvent) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://eventsghuru.in';
    return `${origin}/events/${selectedEvent.slug || selectedEvent._id}`;
  }, [selectedEvent]);

  const allInPrice = selectedEvent
    ? selectedEvent.minAllInPriceInr ?? selectedEvent.minPriceInr
    : 0;
  const isVerified = Boolean(
    organizerProfile?.kycStatus === 'VERIFIED' || selectedEvent?.organizerVerified,
  );
  const brandName = organizerProfile?.brandName || selectedEvent?.organizerName || 'Event Ghuru';

  const shareCaption = useMemo(() => {
    if (!selectedEvent) return '';
    const priceLabel = allInPrice > 0 ? `${formatInrRaw(allInPrice)} all-in` : 'Free entry';
    return [
      `${selectedEvent.title}`,
      `${selectedEvent.dateDisplay || selectedEvent.dateBadge} · ${selectedEvent.venueName}, ${selectedEvent.city}`,
      `Tickets from ${priceLabel}`,
      tagline.trim() ? tagline.trim() : '',
      `Book on Event Ghuru: ${shareUrl}`,
    ]
      .filter(Boolean)
      .join('\n');
  }, [selectedEvent, allInPrice, tagline, shareUrl]);

  // Preload cover image with CORS so PNG export stays untainted
  useEffect(() => {
    setCoverImg(null);
    setCoverFailed(false);
    if (!includeCover || !selectedEvent?.coverImage) return;

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        setCoverImg(img);
        setCoverFailed(false);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        setCoverImg(null);
        setCoverFailed(true);
      }
    };
    img.src = selectedEvent.coverImage;
    return () => {
      cancelled = true;
    };
  }, [selectedEvent?.coverImage, includeCover]);

  // Render poster onto HTML5 Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedEvent) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = activeSize;
    canvas.width = width;
    canvas.height = height;

    const isBanner = sizeId === 'banner';
    const isStory = sizeId === 'story';
    const pad = isBanner ? 52 : isStory ? 72 : 68;

    // Theme palette (aligned with design tokens)
    const palette =
      template === 'clean-editorial'
        ? {
            bgStart: '#F8FAFC',
            bgEnd: '#EEF2FF',
            accent: '#5B21B6',
            ctaBg: '#FF5A1F',
            ctaText: '#FFFFFF',
            textPrimary: '#0B1220',
            textMuted: '#475569',
            chipBg: '#FFFFFF',
            chipBorder: '#CBD5E1',
            chipText: '#0B1220',
            badgeBg: '#ECFDF5',
            badgeText: '#047857',
            divider: '#CBD5E1',
          }
        : template === 'bold-orange'
          ? {
              bgStart: '#FF5A1F',
              bgEnd: '#EA580C',
              accent: '#0B1220',
              ctaBg: '#0B1220',
              ctaText: '#FFFFFF',
              textPrimary: '#FFFFFF',
              textMuted: '#FFF1E8',
              chipBg: '#0B1220',
              chipBorder: '#0B1220',
              chipText: '#FFFFFF',
              badgeBg: '#FFFFFF',
              badgeText: '#047857',
              divider: 'rgba(255,255,255,0.32)',
            }
          : {
              bgStart: '#0B1220',
              bgEnd: '#1E1B4B',
              accent: '#8B5CF6',
              ctaBg: '#FF5A1F',
              ctaText: '#FFFFFF',
              textPrimary: '#FFFFFF',
              textMuted: '#CBD5E1',
              chipBg: 'rgba(255,255,255,0.12)',
              chipBorder: 'rgba(255,255,255,0.22)',
              chipText: '#FFFFFF',
              badgeBg: 'rgba(16,185,129,0.2)',
              badgeText: '#A7F3D0',
              divider: 'rgba(255,255,255,0.18)',
            };

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, palette.bgStart);
    bg.addColorStop(1, palette.bgEnd);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Subtle decorative glow circle for Concert Night
    if (template === 'concert-night') {
      const glow = ctx.createRadialGradient(
        width * 0.82,
        height * 0.16,
        20,
        width * 0.82,
        height * 0.16,
        width * 0.55,
      );
      glow.addColorStop(0, 'rgba(139,92,246,0.35)');
      glow.addColorStop(1, 'rgba(139,92,246,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    }

    // Optional cover image region
    let contentX = pad;
    let contentWidth = width - pad * 2;
    let cursorY = pad;

    if (includeCover && coverImg) {
      if (isBanner) {
        const imgW = 430;
        const imgH = height - pad * 2;
        ctx.save();
        roundRectPath(ctx, width - pad - imgW, pad, imgW, imgH, 24);
        ctx.clip();
        drawCoverImage(ctx, coverImg, width - pad - imgW, pad, imgW, imgH);
        ctx.restore();
        contentWidth = width - pad * 3 - imgW;
      } else {
        const imgH = isStory ? 620 : 340;
        ctx.save();
        roundRectPath(ctx, pad, pad, contentWidth, imgH, 28);
        ctx.clip();
        drawCoverImage(ctx, coverImg, pad, pad, contentWidth, imgH);
        ctx.restore();
        cursorY = pad + imgH + (isStory ? 56 : 40);
      }
    } else if (isStory) {
      cursorY = pad + 40;
    }

    // Brand bar + category chip
    const headerY = isBanner || !(includeCover && coverImg) ? cursorY : pad + 26;
    const isOverImage = !isBanner && includeCover && Boolean(coverImg);

    ctx.textBaseline = 'middle';
    const categoryText = (selectedEvent.category || 'LIVE EVENT').toUpperCase();
    ctx.font = `700 ${isBanner ? 20 : 22}px system-ui, -apple-system, sans-serif`;
    const catW = ctx.measureText(categoryText).width + 36;
    const catH = isBanner ? 42 : 46;

    const chipX = isOverImage ? pad + 24 : contentX;
    const chipY = isOverImage ? headerY : cursorY;
    ctx.fillStyle = isOverImage ? 'rgba(11,18,32,0.82)' : palette.chipBg;
    roundRectPath(ctx, chipX, chipY, catW, catH, 999);
    ctx.fill();
    if (!isOverImage) {
      ctx.strokeStyle = palette.chipBorder;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = isOverImage ? '#FFFFFF' : palette.chipText;
    ctx.fillText(categoryText, chipX + 18, chipY + catH / 2);

    // KYC Verified pill beside category if enabled & verified
    if (showKycBadge && isVerified) {
      const badgeLabel = '✓ KYC VERIFIED';
      const badgeW = ctx.measureText(badgeLabel).width + 34;
      const bx = chipX + catW + 14;
      if (bx + badgeW < width - pad) {
        ctx.fillStyle = isOverImage ? '#047857' : palette.badgeBg;
        roundRectPath(ctx, bx, chipY, badgeW, catH, 999);
        ctx.fill();
        ctx.fillStyle = isOverImage ? '#FFFFFF' : palette.badgeText;
        ctx.fillText(badgeLabel, bx + 17, chipY + catH / 2);
      }
    }

    if (!isOverImage) {
      cursorY += catH + (isBanner ? 34 : 36);
    }

    // Event Title
    ctx.textBaseline = 'top';
    const titleSize = isBanner ? 52 : isStory ? 72 : 58;
    ctx.font = `800 ${titleSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = palette.textPrimary;
    const titleLines = wrapLines(ctx, selectedEvent.title, contentWidth, isStory ? 4 : 3);
    const titleLineH = titleSize * 1.12;
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, contentX, cursorY + idx * titleLineH);
    });
    cursorY += titleLines.length * titleLineH + (isBanner ? 18 : 24);

    // Custom tagline
    if (tagline.trim()) {
      ctx.font = `600 ${isBanner ? 24 : isStory ? 32 : 26}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = template === 'clean-editorial' ? palette.accent : palette.textMuted;
      const tagLines = wrapLines(ctx, tagline.trim(), contentWidth, 2);
      tagLines.forEach((line, idx) => {
        ctx.fillText(line, contentX, cursorY + idx * (isBanner ? 32 : 40));
      });
      cursorY += tagLines.length * (isBanner ? 32 : 40) + (isBanner ? 22 : 34);
    }

    // Divider line
    ctx.strokeStyle = palette.divider;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(contentX, cursorY);
    ctx.lineTo(contentX + contentWidth, cursorY);
    ctx.stroke();
    cursorY += isBanner ? 24 : 32;

    // Date & Venue metadata
    const metaSize = isBanner ? 24 : isStory ? 32 : 26;
    ctx.font = `700 ${metaSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = palette.textPrimary;
    const dateText = selectedEvent.dateDisplay || selectedEvent.dateBadge;
    ctx.fillText(dateText, contentX, cursorY);
    cursorY += metaSize * 1.45;

    ctx.font = `500 ${isBanner ? 22 : isStory ? 28 : 24}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = palette.textMuted;
    const venueLines = wrapLines(
      ctx,
      `${selectedEvent.venueName} · ${selectedEvent.city}`,
      contentWidth,
      2,
    );
    venueLines.forEach((line, idx) => {
      ctx.fillText(line, contentX, cursorY + idx * (metaSize * 1.3));
    });

    // Bottom footer anchor: Price CTA pill + Organizer & URL
    const footerH = isBanner ? 84 : isStory ? 130 : 104;
    const footerY = height - pad - footerH;

    // Price CTA pill
    const priceLabel = allInPrice > 0 ? `FROM ${formatInrRaw(allInPrice)} ALL-IN` : 'FREE ENTRY';
    const ctaText = `${priceLabel}  →`;
    ctx.font = `800 ${isBanner ? 24 : isStory ? 30 : 26}px system-ui, -apple-system, sans-serif`;
    const pillW = Math.min(contentWidth, ctx.measureText(ctaText).width + 58);
    const pillH = isBanner ? 64 : isStory ? 84 : 72;
    ctx.fillStyle = palette.ctaBg;
    roundRectPath(ctx, contentX, footerY, pillW, pillH, 16);
    ctx.fill();
    ctx.fillStyle = palette.ctaText;
    ctx.textBaseline = 'middle';
    ctx.fillText(ctaText, contentX + 29, footerY + pillH / 2);

    // Organizer brand & short link below CTA on Story/Square, or neatly beside on wide canvas
    ctx.textBaseline = 'top';
    ctx.font = `600 ${isBanner ? 18 : 21}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = palette.textMuted;
    const shortUrl = shareUrl.replace(/^https?:\/\//, '');
    const footerLineY = footerY + pillH + (isBanner ? 12 : 18);
    ctx.fillText(`Hosted by ${brandName}  ·  ${shortUrl}`, contentX, footerLineY);
  }, [selectedEvent, activeSize, template, sizeId, tagline, showKycBadge, isVerified, includeCover, coverImg, allInPrice, brandName, shareUrl]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedEvent) return;
    setExportError('');
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const safeSlug = (selectedEvent.slug || selectedEvent._id).replace(/[^a-z0-9-_]/gi, '-');
      link.download = `event-ghuru-${safeSlug}-${sizeId}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      setExportError(
        'The cover image blocked PNG export (CORS). Turn off "Include event cover photo" and try downloading again.',
      );
    }
  };

  const handleCopy = async (kind: 'link' | 'caption') => {
    const text = kind === 'link' ? shareUrl : shareCaption;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback(kind);
      window.setTimeout(() => setCopyFeedback(null), 2200);
    } catch {
      setExportError('Unable to access clipboard. Please copy the share link manually.');
    }
  };

  const whatsappHref = selectedEvent
    ? `https://wa.me/?text=${encodeURIComponent(shareCaption)}`
    : '#';

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Sell-Out Studio
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Auto-generate brand-safe event posters in Instagram, Story, and Banner sizes using live event details.
          </p>
        </div>
        <div className="flex flex-wrap gap-xs">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!selectedEvent}
            className="min-h-[44px] px-md rounded-md bg-flame-orange text-card-surface font-label text-label-md inline-flex items-center gap-xs disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              download
            </span>
            Download PNG
          </button>
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className={`min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs ${
              !selectedEvent ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              share
            </span>
            Share on WhatsApp
          </a>
        </div>
      </div>

      {error && <ErrorRetry message={error} onRetry={load} />}
      {exportError && (
        <div
          role="alert"
          className="p-sm rounded-md border border-error/30 bg-error/5 text-error font-body text-body-sm"
        >
          {exportError}
        </div>
      )}

      {loading ? (
        <CardSkeleton count={2} />
      ) : events.length === 0 ? (
        <EmptyState
          icon="auto_awesome"
          title="No events ready for posters yet"
          message="Create your first event to unlock instant social posters, share banners, and WhatsApp promos."
          ctaLabel="Create Event"
          ctaTo="/organizer/create-event"
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-lg items-start">
          {/* Controls Column */}
          <section className="xl:col-span-5 bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col gap-md">
            <div className="flex flex-col gap-xs">
              <label
                htmlFor="studio-event"
                className="font-label text-label-sm uppercase text-muted-text"
              >
                Select Event
              </label>
              <select
                id="studio-event"
                value={selectedEvent?._id || ''}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-main-text font-body text-body-md"
              >
                {events.map((ev) => (
                  <option key={ev._id} value={ev._id}>
                    {ev.title} ({ev.city})
                  </option>
                ))}
              </select>
              {selectedEvent && (
                <div className="flex flex-wrap items-center gap-xs pt-xxs">
                  <StatusPill label={selectedEvent.status} />
                  <span className="font-body text-body-sm text-muted-text">
                    {allInPrice > 0 ? `${formatInrRaw(allInPrice)} all-in` : 'Free entry'}
                  </span>
                </div>
              )}
            </div>

            {/* Template Picker */}
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Poster Template
              </span>
              <div className="grid grid-cols-1 gap-xs">
                {TEMPLATES.map((tpl) => {
                  const active = template === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setTemplate(tpl.id)}
                      className={`min-h-[44px] p-sm rounded-md border text-left flex items-center gap-sm transition-colors ${
                        active
                          ? 'border-electric-purple bg-electric-purple/5'
                          : 'border-border-line bg-card-surface hover:border-electric-purple/50'
                      }`}
                    >
                      <span className={`w-8 h-8 rounded-md shrink-0 ${tpl.swatch}`} aria-hidden="true" />
                      <span className="flex flex-col">
                        <span className="font-label text-label-md text-main-text">
                          {tpl.label}
                        </span>
                        <span className="font-body text-body-sm text-muted-text">
                          {tpl.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Size Picker */}
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Export Size
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-xs">
                {EXPORT_SIZES.map((sz) => {
                  const active = sizeId === sz.id;
                  return (
                    <button
                      key={sz.id}
                      type="button"
                      onClick={() => setSizeId(sz.id)}
                      className={`min-h-[44px] px-sm py-xs rounded-md border text-left flex flex-col justify-center ${
                        active
                          ? 'border-electric-purple bg-electric-purple/10 text-electric-purple'
                          : 'border-border-line bg-card-surface text-main-text hover:border-electric-purple/50'
                      }`}
                    >
                      <span className="font-label text-label-sm">{sz.label}</span>
                      <span className="font-body text-body-sm text-muted-text">
                        {sz.ratioLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tagline & Toggles */}
            <div className="flex flex-col gap-xs">
              <label
                htmlFor="studio-tagline"
                className="font-label text-label-sm uppercase text-muted-text"
              >
                Headline Tagline
              </label>
              <input
                id="studio-tagline"
                type="text"
                maxLength={80}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="e.g., Limited early bird tickets live now"
                className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-main-text font-body text-body-md"
              />
            </div>

            <div className="flex flex-col gap-xs">
              <label className="min-h-[44px] flex items-center gap-xs font-body text-body-md text-main-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCover}
                  onChange={(e) => setIncludeCover(e.target.checked)}
                  className="w-4 h-4 accent-electric-purple"
                />
                Include event cover photo
              </label>
              {coverFailed && includeCover && (
                <p className="font-body text-body-sm text-warning">
                  Cover image could not be loaded with CORS permissions. Showing a clean graphic layout instead.
                </p>
              )}
              <label className="min-h-[44px] flex items-center gap-xs font-body text-body-md text-main-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={showKycBadge}
                  onChange={(e) => setShowKycBadge(e.target.checked)}
                  disabled={!isVerified}
                  className="w-4 h-4 accent-electric-purple disabled:opacity-40"
                />
                <span className={!isVerified ? 'text-muted-text' : ''}>
                  Show KYC Verified badge{' '}
                  {!isVerified && '(verify KYC first)'}
                </span>
              </label>
            </div>

            {/* Share Kit Actions */}
            <div className="pt-sm border-t border-border-line flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Share Kit
              </span>
              <div className="flex flex-wrap gap-xs">
                <button
                  type="button"
                  onClick={() => handleCopy('link')}
                  className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface text-main-text font-label text-label-md inline-flex items-center gap-xs hover:border-electric-purple"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {copyFeedback === 'link' ? 'check' : 'link'}
                  </span>
                  {copyFeedback === 'link' ? 'Link Copied' : 'Copy Share Link'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('caption')}
                  className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface text-main-text font-label text-label-md inline-flex items-center gap-xs hover:border-electric-purple"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {copyFeedback === 'caption' ? 'check' : 'content_copy'}
                  </span>
                  {copyFeedback === 'caption' ? 'Caption Copied' : 'Copy Caption'}
                </button>
              </div>
              {selectedEvent && (
                <Link
                  to={`/events/${selectedEvent.slug || selectedEvent._id}`}
                  className="font-label text-label-sm text-electric-purple hover:underline pt-xxs"
                >
                  Open live event page →
                </Link>
              )}
            </div>
          </section>

          {/* Live Canvas Preview */}
          <section className="xl:col-span-7 bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col gap-sm">
            <div className="flex flex-wrap items-center justify-between gap-xs">
              <h2 className="font-headline text-title-md text-main-text">
                Live Preview
              </h2>
              <span className="font-label text-label-sm text-muted-text">
                {activeSize.label} · {activeSize.ratioLabel}
              </span>
            </div>
            <div className="w-full rounded-md bg-page-bg border border-border-line p-sm md:p-md flex items-center justify-center overflow-hidden">
              <canvas
                ref={canvasRef}
                aria-label={selectedEvent ? `Poster preview for ${selectedEvent.title}` : 'Event poster preview'}
                className={`block rounded-md shadow-md h-auto ${
                  sizeId === 'story' ? 'max-h-[640px] w-auto max-w-full' : 'w-full max-w-[680px]'
                }`}
              />
            </div>
            <p className="font-body text-body-sm text-muted-text">
              Rendered locally in your browser with real event details, IST schedule, and all-in pricing. No external design tool required.
            </p>
          </section>
        </div>
      )}
    </OrganizerLayout>
  );
}

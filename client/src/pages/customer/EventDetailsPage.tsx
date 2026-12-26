import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc, OrganizerPublicSummary, ReviewDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { StatusPill } from '../../components/ui/StatusPill';
import { EventImage } from '../../components/ui/EventImage';
import { EventCard } from '../../components/ui/EventCard';
import { TrustPassportCard, type TrustPassportData } from '../../components/event/TrustPassportCard';
import { SavedSearchAlertBox } from '../../components/discovery/SavedSearchAlertBox';

interface EventDetailResponse {
  event: EventDoc;
  eventStats?: { confirmedOrdersCount: number };
  reviews: ReviewDoc[];
  reviewBreakdown?: Record<number, number>;
  canReview?: boolean;
  isWishlisted?: boolean;
  organizer?: OrganizerPublicSummary;
  trustPassport?: TrustPassportData;
  relatedEvents?: EventDoc[];
}

function upsertMetaTag(selector: string, attrs: Record<string, string>) {
  let el = document.head.querySelector(selector) as HTMLElement | null;
  if (!el) {
    el = document.createElement(selector.startsWith('link') ? 'link' : 'meta');
    document.head.appendChild(el);
  }
  Object.entries(attrs).forEach(([k, v]) => el!.setAttribute(k, v));
}

export function EventDetailsPage() {
  const { idOrSlug } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [event, setEvent] = useState<EventDoc | null>(null);
  const [reviews, setReviews] = useState<ReviewDoc[]>([]);
  const [reviewBreakdown, setReviewBreakdown] = useState<Record<number, number>>({
    5: 0,
    4: 0,
    3: 0,
    2: 0,
    1: 0,
  });
  const [canReview, setCanReview] = useState(false);
  const [wishlisted, setWishlisted] = useState(false);
  const [organizer, setOrganizer] = useState<OrganizerPublicSummary | null>(null);
  const [trustPassport, setTrustPassport] = useState<TrustPassportData | null>(null);
  const [eventOrdersCount, setEventOrdersCount] = useState(0);
  const [relatedEvents, setRelatedEvents] = useState<EventDoc[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);

  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [showPriceAlert, setShowPriceAlert] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [shareToast, setShareToast] = useState('');
  const [followBusy, setFollowBusy] = useState(false);

  // Waitlist state (sold-out events)
  const [waitlistEmail, setWaitlistEmail] = useState(user?.email || '');
  const [waitlistMsg, setWaitlistMsg] = useState('');
  const [waitlistErr, setWaitlistErr] = useState('');

  // Verified inline review form
  const [revRating, setRevRating] = useState(5);
  const [revTitle, setRevTitle] = useState('');
  const [revComment, setRevComment] = useState('');
  const [revBusy, setRevBusy] = useState(false);
  const [revFeedback, setRevFeedback] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const mapBoxRef = useRef<HTMLDivElement>(null);
  const mapInstRef = useRef<L.Map | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [data, wishRes] = await Promise.all([
        apiFetch<EventDetailResponse>(`/events/${idOrSlug}`),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({
              wishlistIds: [] as string[],
            }))
          : Promise.resolve({ wishlistIds: [] as string[] }),
      ]);
      setEvent(data.event);
      setReviews(data.reviews);
      setReviewBreakdown(
        data.reviewBreakdown || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
      );
      setCanReview(Boolean(data.canReview));
      setWishlisted(Boolean(data.isWishlisted || wishRes.wishlistIds.includes(data.event._id)));
      setOrganizer(data.organizer || null);
      setTrustPassport(data.trustPassport || null);
      setEventOrdersCount(data.eventStats?.confirmedOrdersCount ?? 0);
      setRelatedEvents(data.relatedEvents || []);
      setWishlistIds(wishRes.wishlistIds);
      setActivePhotoIdx(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load event');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [idOrSlug, user?.id]);

  useEffect(() => {
    if (user?.email && !waitlistEmail) setWaitlistEmail(user.email);
  }, [user?.email]);

  // Per-event SEO title, OG meta tags, canonical link & Schema.org JSON-LD
  useEffect(() => {
    if (!event) return;
    const prevTitle = document.title;
    const canonicalUrl = `${window.location.origin}/events/${event.slug}`;
    const ogImage = event.coverImage.startsWith('http')
      ? event.coverImage
      : `${window.location.origin}${event.coverImage}`;

    document.title = `${event.title} | ${event.city} • Event Ghuru`;
    upsertMetaTag('meta[name="description"]', {
      name: 'description',
      content: event.subtitle || event.description.slice(0, 155),
    });
    upsertMetaTag('meta[property="og:title"]', { property: 'og:title', content: event.title });
    upsertMetaTag('meta[property="og:description"]', {
      property: 'og:description',
      content: `${event.dateDisplay} at ${event.venueName}, ${event.city}`,
    });
    upsertMetaTag('meta[property="og:image"]', { property: 'og:image', content: ogImage });
    upsertMetaTag('meta[property="og:url"]', { property: 'og:url', content: canonicalUrl });
    upsertMetaTag('link[rel="canonical"]', { rel: 'canonical', href: canonicalUrl });

    const scriptId = 'eg-event-jsonld';
    let scriptEl = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!scriptEl) {
      scriptEl = document.createElement('script');
      scriptEl.id = scriptId;
      scriptEl.type = 'application/ld+json';
      document.head.appendChild(scriptEl);
    }
    const allInLow = event.minAllInPriceInr ?? event.minPriceInr;
    scriptEl.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: event.title,
      description: event.description,
      image: [ogImage],
      startDate: event.startAt || undefined,
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      eventStatus: event.isEnded
        ? 'https://schema.org/EventScheduled'
        : 'https://schema.org/EventScheduled',
      location: {
        '@type': 'Place',
        name: event.venueName,
        address: {
          '@type': 'PostalAddress',
          streetAddress: event.address,
          addressLocality: event.city,
          addressCountry: 'IN',
        },
        geo: {
          '@type': 'GeoCoordinates',
          latitude: event.lat,
          longitude: event.lng,
        },
      },
      organizer: {
        '@type': 'Organization',
        name: organizer?.brandName || event.organizerName,
      },
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'INR',
        lowPrice: allInLow,
        availability: event.isSoldOut
          ? 'https://schema.org/SoldOut'
          : 'https://schema.org/InStock',
        url: canonicalUrl,
      },
    });

    return () => {
      document.title = prevTitle;
      const existing = document.getElementById(scriptId);
      if (existing) existing.remove();
    };
  }, [event?._id, event?.slug, organizer?.brandName]);

  // Real inline Leaflet venue map
  useEffect(() => {
    if (!event || !mapBoxRef.current) return;
    if (!Number.isFinite(event.lat) || !Number.isFinite(event.lng)) return;

    if (mapInstRef.current) {
      mapInstRef.current.remove();
      mapInstRef.current = null;
    }

    const map = L.map(mapBoxRef.current, {
      center: [event.lat, event.lng],
      zoom: 14,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const pinIcon = L.divIcon({
      className: 'eg-detail-pin',
      html: `<div class="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#7C3AED] text-white border-2 border-white px-2.5 py-1 text-xs font-bold shadow-lg">${event.venueName}</div>`,
      iconSize: [0, 0],
      iconAnchor: [40, 14],
    });
    L.marker([event.lat, event.lng], { icon: pinIcon }).addTo(map);
    mapInstRef.current = map;
    setTimeout(() => map.invalidateSize(), 80);

    return () => {
      map.remove();
      mapInstRef.current = null;
    };
  }, [event?._id, event?.lat, event?.lng]);

  const gallery = useMemo(() => {
    if (!event) return [];
    const list = [event.coverImage, ...(event.galleryImages || [])].filter(
      (img) => Boolean(img) && !img.includes('lh3.googleusercontent.com')
    );
    return Array.from(new Set(list));
  }, [event]);

  if (loading) {
    return (
      <div className="max-w-container-max mx-auto p-md">
        <CardSkeleton count={2} />
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="max-w-container-max mx-auto p-md">
        <ErrorRetry message={error || 'Event not found'} onRetry={load} />
      </div>
    );
  }

  const hasSeatMap = event.sessions?.[0]?.hasSeatMap;
  const isEnded = Boolean(event.isEnded || (event.startAt && new Date(event.startAt) <= new Date()));
  const isSoldOut = Boolean(event.isSoldOut || event.availabilityStatus === 'SOLD_OUT');
  const bookingUrl = hasSeatMap ? `/events/${event.slug}/seats` : `/events/${event.slug}/tickets`;
  const startingAllIn = event.minAllInPriceInr ?? event.minPriceInr;
  const remainingTotal =
    event.remainingCapacity ??
    event.ticketTiers.reduce((s, t) => s + Math.max(0, t.capacity - t.sold), 0);

  const feePct = event.convenienceFeePercent ?? 6.5;
  const gstPct = event.gstPercent ?? 18.0;

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/events/${event.slug}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: event.title,
          text: `${event.title} — ${event.dateDisplay} at ${event.venueName}`,
          url: shareUrl,
        });
        setShareToast('Shared!');
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setShareToast('Event link copied!');
      }
    } catch {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setShareToast('Event link copied!');
      } catch {
        setShareToast('Copy link from your address bar');
      }
    }
    setTimeout(() => setShareToast(''), 2500);
  };

  const handleToggleWishlist = async (targetEventId = event._id) => {
    if (!user) {
      const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
      navigate(`/login?reason=wishlist&returnTo=${returnTo}`);
      return;
    }
    const res = await apiFetch<{ saved: boolean }>(`/users/wishlist/${targetEventId}`, {
      method: 'POST',
    });
    if (targetEventId === event._id) {
      setWishlisted(res.saved);
    }
    setWishlistIds((prev) =>
      res.saved ? [...prev, targetEventId] : prev.filter((id) => id !== targetEventId)
    );
  };

  const handleToggleFollow = async () => {
    if (!organizer) return;
    if (!user) {
      const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
      navigate(`/login?reason=follow&returnTo=${returnTo}`);
      return;
    }
    setFollowBusy(true);
    try {
      const res = await apiFetch<{ following: boolean; followerCount: number }>(
        `/users/follow/${organizer.userId}`,
        { method: 'POST' }
      );
      setOrganizer((prev) =>
        prev ? { ...prev, isFollowing: res.following, followerCount: res.followerCount } : prev
      );
    } finally {
      setFollowBusy(false);
    }
  };

  const handleJoinWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaitlistErr('');
    setWaitlistMsg('');
    try {
      const res = await apiFetch<{ joined: boolean; waitlistCount: number }>(
        `/events/${event._id}/waitlist`,
        {
          method: 'POST',
          body: JSON.stringify({ email: waitlistEmail }),
        }
      );
      if (res.joined) {
        setWaitlistMsg(`You are on the waitlist (${res.waitlistCount} waiting). We will notify you if tickets open up.`);
      }
    } catch (err) {
      setWaitlistErr(err instanceof Error ? err.message : 'Unable to join waitlist');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setRevBusy(true);
    setRevFeedback('');
    try {
      await apiFetch('/users/reviews', {
        method: 'POST',
        body: JSON.stringify({
          eventId: event._id,
          rating: revRating,
          title: revTitle,
          comment: revComment,
        }),
      });
      setRevTitle('');
      setRevComment('');
      setRevFeedback('Review published!');
      await load();
    } catch (err) {
      setRevFeedback(err instanceof Error ? err.message : 'Could not post review');
    } finally {
      setRevBusy(false);
    }
  };

  const faqs = [
    {
      q: 'What does the upfront ticket price include?',
      a: `All-in prices already include the ${feePct}% platform convenience fee and ${gstPct}% GST on the convenience fee so your cart total matches what you see here.`,
    },
    {
      q: 'What is the refund and transfer policy for this event?',
      a: event.refundPolicy || 'Free cancellation up to 24 hrs before showtime unless stated otherwise by the organizer.',
    },
    {
      q: 'How do I enter the venue after booking?',
      a: event.transitInfo?.gatePolicy || 'Present your Event Ghuru QR pass on your phone at the entry gate along with valid government ID.',
    },
    {
      q: 'What does KYC Verified Organizer mean?',
      a: 'Event Ghuru verified this organizer’s government identity (PAN), GST registration, and payout bank account before publishing paid listings.',
    },
  ];

  const mapsExternalUrl = `https://www.openstreetmap.org/?mlat=${event.lat}&mlon=${event.lng}#map=16/${event.lat}/${event.lng}`;
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${event.lat},${event.lng}`;

  return (
    <div className="pb-28 lg:pb-0 eg-page-enter">
      {/* Premium Midnight Event Hero Banner (Phase 1–8 Consistency) */}
      <section className="relative overflow-hidden bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 right-0 h-80 w-80 rounded-full bg-electric-purple/20 blur-3xl"
        />
        <div className="relative max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
          <div className="lg:col-span-7 flex flex-col gap-sm">
            <div className="flex flex-wrap items-center gap-xs">
              <span className="px-sm py-micro rounded-full bg-electric-purple text-card-surface font-label text-label-sm uppercase">
                {event.category}
              </span>
              {event.trending && (
                <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-electric-purple/25 border border-electric-purple/40 text-card-surface font-label text-label-sm">
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">trending_up</span>
                  Trending
                </span>
              )}
              {event.featured && !event.trending && (
                <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-card-surface/95 text-deep-navy font-label text-label-sm">
                  <span className="material-symbols-outlined text-[15px] text-vibrant-orange" aria-hidden="true">star</span>
                  Featured
                </span>
              )}
              {(organizer?.kycVerified ?? event.organizerVerified) && (
                <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-navy-surface text-purple-light font-label text-label-sm">
                  <span className="material-symbols-outlined text-[16px] text-success" aria-hidden="true">
                    verified
                  </span>
                  KYC Verified Organizer
                </span>
              )}
              {event.ratingCount > 0 ? (
                <span className="inline-flex items-center gap-micro font-label text-label-sm text-card-surface tabular-nums">
                  <span className="material-symbols-outlined text-[16px] text-warning" aria-hidden="true">
                    star
                  </span>
                  {event.ratingAvg.toFixed(1)} ({event.ratingCount.toLocaleString('en-IN')} review
                  {event.ratingCount === 1 ? '' : 's'})
                </span>
              ) : (
                <span className="font-label text-label-sm text-purple-light">No reviews yet</span>
              )}
            </div>

            <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-card-surface">
              {event.title}
            </h1>
            <p className="font-body text-body-lg text-purple-light">{event.subtitle}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm pt-xs">
              <div className="flex items-center gap-xs text-card-surface">
                <span className="material-symbols-outlined text-electric-purple" aria-hidden="true">
                  calendar_today
                </span>
                <span className="font-label text-label-md tabular-nums">{event.dateDisplay}</span>
              </div>
              <div className="flex items-center gap-xs text-card-surface">
                <span className="material-symbols-outlined text-electric-purple" aria-hidden="true">
                  location_on
                </span>
                <span className="font-label text-label-md">
                  {event.venueName}, {event.city}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-sm pt-sm">
              {isEnded ? (
                <span className="min-h-[48px] px-lg rounded-md bg-navy-surface border border-card-surface/20 text-purple-light font-label text-label-lg inline-flex items-center gap-xs">
                  This event has ended
                </span>
              ) : isSoldOut ? (
                <a
                  href="#waitlist"
                  className="min-h-[48px] px-lg rounded-md bg-electric-purple text-card-surface font-label text-label-lg inline-flex items-center gap-xs"
                >
                  Sold Out — Join Waitlist
                </a>
              ) : (
                <>
                  <Link
                    to={bookingUrl}
                    className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center gap-xs hover:brightness-95 transition"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      confirmation_number
                    </span>
                    {startingAllIn === 0
                      ? 'Book Free Pass'
                      : `Book Tickets • From ${formatInr(startingAllIn)}`}
                  </Link>
                  <Link
                    to={`/events/${event.slug}/tickets`}
                    className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-lg inline-flex items-center hover:border-electric-purple transition"
                  >
                    Compare Tiers
                  </Link>
                </>
              )}

              <button
                type="button"
                onClick={() => handleToggleWishlist(event._id)}
                aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                aria-pressed={wishlisted}
                className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-md inline-flex items-center gap-micro hover:border-electric-purple transition"
              >
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    wishlisted ? 'text-error' : 'text-card-surface'
                  }`}
                  aria-hidden="true"
                >
                  {wishlisted ? 'favorite' : 'favorite_border'}
                </span>
                {wishlisted ? 'Saved' : 'Save'}
              </button>

              <button
                type="button"
                onClick={handleShare}
                aria-label="Share event"
                className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-md inline-flex items-center gap-micro hover:border-electric-purple transition"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  share
                </span>
                Share
              </button>

              <Link
                to={`/groups?event=${event._id}`}
                className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-md inline-flex items-center gap-micro hover:border-electric-purple transition"
              >
                <span className="material-symbols-outlined text-[18px] text-purple-light" aria-hidden="true">
                  groups
                </span>
                Group Ghuru
              </Link>

              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `${event.title} — ${event.dateDisplay} at ${event.venueName}, ${event.city} ${window.location.origin}/events/${event.slug}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share on WhatsApp"
                className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-md inline-flex items-center gap-micro hover:border-success transition"
              >
                <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
                  chat
                </span>
                WhatsApp
              </a>
            </div>

            {shareToast && (
              <span role="status" className="font-label text-label-sm text-success">
                {shareToast}
              </span>
            )}

            <p className="font-label text-label-sm text-purple-light tabular-nums">
              {startingAllIn > 0
                ? `All-in starting price incl. ${feePct}% fee & GST • ${remainingTotal} total seats/passes left`
                : `Instant QR ticket • Free entry pass • ${remainingTotal} spots left`}
              {eventOrdersCount > 0 ? ` • ${eventOrdersCount} booked` : ''}
            </p>
          </div>

          {/* Gallery Viewer */}
          <div className="lg:col-span-5 flex flex-col gap-xs">
            <div className="relative rounded-lg overflow-hidden border border-card-surface/15 shadow-lg group">
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label="Open fullscreen poster gallery"
                className="block w-full text-left"
              >
                <EventImage
                  key={gallery[activePhotoIdx] || event.coverImage}
                  src={gallery[activePhotoIdx] || event.coverImage}
                  alt={event.title}
                  category={event.category}
                  eager
                  sizes="(min-width: 1024px) 42vw, 100vw"
                />
              </button>
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label="Expand image fullscreen"
                className="absolute bottom-sm right-sm min-h-[36px] px-sm rounded-full bg-deep-navy/85 text-card-surface font-label text-label-sm inline-flex items-center gap-micro hover:bg-electric-purple transition"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  open_in_full
                </span>
                <span>
                  {activePhotoIdx + 1} / {gallery.length}
                </span>
              </button>
            </div>
            {gallery.length > 1 && (
              <div className="grid grid-cols-4 gap-xs">
                {gallery.map((imgUrl, idx) => (
                  <button
                    key={imgUrl}
                    type="button"
                    aria-label={`View event photo ${idx + 1}`}
                    onClick={() => setActivePhotoIdx(idx)}
                    className={`rounded-md overflow-hidden border-2 transition ${
                      idx === activePhotoIdx
                        ? 'border-electric-purple'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <EventImage
                      src={imgUrl}
                      alt={`${event.title} photo ${idx + 1}`}
                      category={event.category}
                      sizes="120px"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main Content */}
      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 flex flex-col gap-lg min-w-0">
          {/* About & Highlights */}
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-headline-md text-main-text">About this event</h2>
            <p className="font-body text-body-lg text-main-text leading-relaxed">
              {event.description}
            </p>
            {event.highlights?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs pt-sm">
                {event.highlights.map((h) => (
                  <div key={h} className="flex items-start gap-xs">
                    <span
                      className="material-symbols-outlined text-[18px] text-success mt-0.5 shrink-0"
                      aria-hidden="true"
                    >
                      check_circle
                    </span>
                    <span className="font-body text-body-md text-main-text">{h}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-xs pt-xs border-t border-border-line/70">
              <span className="px-sm py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
                Instant QR Entry
              </span>
              {event.sessions?.[0]?.hasSeatMap ? (
                <span className="px-sm py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
                  Interactive Seated Venue
                </span>
              ) : (
                <span className="px-sm py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
                  Open Standing / Zone Entry
                </span>
              )}
              {event.moodTags?.map((tag) => (
                <span
                  key={tag}
                  className="px-sm py-micro rounded-full bg-purple-light/60 font-label text-label-sm text-electric-purple"
                >
                  {tag}
                </span>
              ))}
            </div>
          </section>

          {/* Lineup / Schedule */}
          {event.lineup?.length > 0 && (
            <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
              <h2 className="font-headline text-headline-md text-main-text">
                Event Schedule &amp; Lineup
              </h2>
              <div className="flex flex-col gap-sm">
                {event.lineup.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col sm:flex-row sm:items-start gap-xs sm:gap-md p-sm rounded-md bg-page-bg border border-border-line"
                  >
                    <span className="font-label text-label-md text-electric-purple tabular-nums shrink-0 sm:w-28">
                      {item.time}
                    </span>
                    <div>
                      <p className="font-title text-label-lg text-main-text">{item.title}</p>
                      <p className="font-body text-body-md text-muted-text">{item.subtitle}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Venue Map & Transit */}
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-md text-main-text">
                  Venue, Map &amp; Transit
                </h2>
                <p className="font-body text-body-md text-muted-text">
                  {event.venueName} — {event.address}
                </p>
              </div>
              <div className="flex flex-wrap gap-xs">
                <a
                  href={directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-sm rounded-md bg-electric-purple text-card-surface font-label text-label-sm inline-flex items-center gap-micro hover:brightness-110 transition"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    directions
                  </span>
                  Get Directions
                </a>
                <a
                  href={mapsExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-sm rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-sm inline-flex items-center gap-micro"
                >
                  OpenStreetMap
                </a>
              </div>
            </div>

            {Number.isFinite(event.lat) && Number.isFinite(event.lng) && (
              <div
                ref={mapBoxRef}
                aria-label={`Map showing ${event.venueName}`}
                className="w-full h-[220px] rounded-md overflow-hidden border border-border-line z-0"
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-sm">
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">Metro</span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.transitInfo?.metro || 'Check local metro & bus routes'}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">Parking</span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.transitInfo?.parking || 'Venue parking subject to availability'}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">Entry</span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.transitInfo?.gatePolicy || 'Instant QR entry at gate'}
                </p>
              </div>
            </div>
          </section>

          {/* Refund Policy, Terms & FAQs */}
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
            <h2 className="font-headline text-headline-md text-main-text">
              FAQs, Refund &amp; Entry Policy
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Refund Policy
                </span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.refundPolicy || 'Free cancellation up to 24 hrs before showtime.'}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Terms &amp; Conditions
                </span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.termsAndConditions || 'Standard Event Ghuru entry & venue safety terms apply.'}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-xs pt-xs">
              {faqs.map((faq, idx) => {
                const open = openFaqIdx === idx;
                return (
                  <div key={faq.q} className="border border-border-line rounded-md overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenFaqIdx(open ? null : idx)}
                      className="w-full px-md py-sm text-left font-label text-label-md text-main-text bg-page-bg flex items-center justify-between gap-sm"
                    >
                      <span>{faq.q}</span>
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        {open ? 'expand_less' : 'expand_more'}
                      </span>
                    </button>
                    {open && (
                      <div className="px-md py-sm bg-card-surface font-body text-body-md text-muted-text border-t border-border-line">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Verified Reviews & Ratings Breakdown */}
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-md text-main-text">
                  {event.ratingCount > 0
                    ? `Verified Attendee Reviews (${event.ratingAvg.toFixed(1)} ★)`
                    : 'Verified Attendee Reviews (No reviews yet)'}
                </h2>
                <p className="font-body text-label-md text-muted-text">
                  Only customers with a confirmed booking for this event can post a review.
                </p>
              </div>
              {!user && (
                <Link
                  to={`/login?returnTo=${encodeURIComponent(location.pathname)}`}
                  className="min-h-[40px] px-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md inline-flex items-center"
                >
                  Login to Review
                </Link>
              )}
            </div>

            {reviews.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-md p-md rounded-md bg-page-bg border border-border-line items-center">
                <div className="sm:col-span-4 text-center sm:text-left">
                  <p className="font-headline text-display-lg-mobile text-main-text tabular-nums">
                    {event.ratingAvg.toFixed(1)}
                  </p>
                  <p className="font-label text-label-sm text-muted-text tabular-nums">
                    Based on {event.ratingCount} verified review
                    {event.ratingCount === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="sm:col-span-8 flex flex-col gap-micro">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = reviewBreakdown[star] || 0;
                    const pct = event.ratingCount > 0 ? Math.round((count / event.ratingCount) * 100) : 0;
                    return (
                      <div key={star} className="flex items-center gap-xs text-label-sm tabular-nums">
                        <span className="w-8 font-label text-main-text">{star} ★</span>
                        <div className="flex-1 h-2 rounded-full bg-border-line overflow-hidden">
                          <div
                            className="h-full bg-warning rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-8 text-right text-muted-text">{count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {canReview && (
              <form
                onSubmit={handleSubmitReview}
                className="p-md rounded-md bg-page-bg border border-electric-purple/25 flex flex-col gap-sm"
              >
                <p className="font-title text-label-lg text-main-text">
                  Write your verified review
                </p>
                <div className="flex flex-wrap gap-xs items-center">
                  {[5, 4, 3, 2, 1].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setRevRating(s)}
                      className={`min-h-[34px] px-sm rounded-full font-label text-label-sm ${
                        revRating === s
                          ? 'bg-deep-navy text-card-surface'
                          : 'bg-card-surface border border-border-line text-main-text'
                      }`}
                    >
                      {s} ★
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  placeholder="Review headline (optional)"
                  value={revTitle}
                  onChange={(e) => setRevTitle(e.target.value)}
                  className="h-[44px] px-sm rounded-md border border-border-line bg-card-surface text-body-md"
                />
                <textarea
                  required
                  rows={3}
                  placeholder="Share sound quality, seating view, entry experience..."
                  value={revComment}
                  onChange={(e) => setRevComment(e.target.value)}
                  className="p-sm rounded-md border border-border-line bg-card-surface text-body-md"
                />
                <div className="flex items-center justify-between gap-sm">
                  <span className="font-label text-label-sm text-muted-text">{revFeedback}</span>
                  <button
                    type="submit"
                    disabled={revBusy}
                    className="min-h-[40px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition"
                  >
                    {revBusy ? 'Posting...' : 'Post Review'}
                  </button>
                </div>
              </form>
            )}

            {reviews.length === 0 ? (
              <p className="font-body text-body-md text-muted-text">
                No reviews yet — Be the first verified attendee to review this experience after booking.
              </p>
            ) : (
              <div className="flex flex-col gap-sm">
                {reviews.map((rev) => (
                  <div
                    key={rev._id}
                    className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs"
                  >
                    <div className="flex items-center justify-between gap-xs">
                      <div className="flex items-center gap-xs">
                        <span className="font-label text-label-lg text-main-text">
                          {rev.userName}
                        </span>
                        <span className="px-xs py-micro rounded-full bg-success/15 text-main-text font-label text-label-sm">
                          Verified Booking
                        </span>
                      </div>
                      <span className="font-label text-label-sm text-warning tabular-nums">
                        {'★'.repeat(rev.rating)} ({rev.rating}/5)
                      </span>
                    </div>
                    {rev.title && (
                      <p className="font-title text-label-lg text-main-text">{rev.title}</p>
                    )}
                    <p className="font-body text-body-md text-main-text">{rev.comment}</p>
                    {rev.organizerReply && (
                      <div className="mt-xs pl-sm border-l-2 border-electric-purple">
                        <p className="font-label text-label-sm text-electric-purple">
                          Reply from {organizer?.brandName || event.organizerName}
                        </p>
                        <p className="font-body text-label-md text-muted-text">
                          {rev.organizerReply}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 flex flex-col gap-md">
          {/* Ticket Tiers & All-In Fee Breakup */}
          <div className="bg-card-surface border border-border-line rounded-lg p-lg shadow-md flex flex-col gap-md">
            <div className="flex items-center justify-between gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Ticket Tiers &amp; Pricing
              </span>
              <StatusPill
                label={
                  isEnded
                    ? 'Ended'
                    : isSoldOut
                      ? 'Sold Out'
                      : event.availabilityStatus.replace(/_/g, ' ')
                }
                tone={
                  isEnded || isSoldOut
                    ? 'error'
                    : event.availabilityStatus === 'AVAILABLE'
                      ? 'success'
                      : 'warning'
                }
              />
            </div>

            <div className="flex flex-col gap-sm">
              {event.ticketTiers.map((tier) => {
                const left = tier.remaining ?? Math.max(0, tier.capacity - tier.sold);
                const feeInr =
                  tier.convenienceFeeInr ??
                  (tier.priceInr > 0 ? Math.round(tier.priceInr * (feePct / 100)) : 0);
                const gstInr =
                  tier.gstInr ?? (feeInr > 0 ? Math.round(feeInr * (gstPct / 100)) : 0);
                const allIn = tier.allInPriceInr ?? tier.priceInr + feeInr + gstInr;

                return (
                  <div
                    key={tier.tierId}
                    className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-micro"
                  >
                    <div className="flex items-start justify-between gap-sm">
                      <div className="min-w-0">
                        <p className="font-label text-label-lg text-main-text">{tier.name}</p>
                        {tier.description && (
                          <p className="font-body text-label-sm text-muted-text">
                            {tier.description}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-price text-price-md text-main-text tabular-nums block">
                          {allIn === 0 ? 'Free' : `${formatInr(allIn)}`}
                        </span>
                        {allIn > 0 && (
                          <span className="font-label text-label-sm text-muted-text block">
                            all-in
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-xs text-label-sm text-muted-text tabular-nums">
                      <span>{left > 0 ? `${left} remaining` : 'Sold Out'}</span>
                      {tier.priceInr > 0 && (
                        <span>
                          {formatInr(tier.priceInr)} + {formatInr(feeInr)} fee + {formatInr(gstInr)} GST
                        </span>
                      )}
                    </div>

                    {tier.perks?.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-micro">
                        {tier.perks.map((perk) => (
                          <span
                            key={perk}
                            className="px-xs py-0.5 rounded bg-card-surface border border-border-line font-label text-label-sm text-main-text"
                          >
                            {perk}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {isEnded ? (
              <div className="w-full min-h-[48px] rounded-md bg-page-bg border border-border-line text-muted-text font-label text-label-lg inline-flex items-center justify-center">
                Event Ended
              </div>
            ) : isSoldOut ? (
              <form id="waitlist" onSubmit={handleJoinWaitlist} className="flex flex-col gap-xs pt-xs border-t border-border-line">
                <p className="font-label text-label-md text-main-text">
                  Sold Out — Join Waitlist
                </p>
                <input
                  type="email"
                  required
                  value={waitlistEmail}
                  onChange={(e) => setWaitlistEmail(e.target.value)}
                  placeholder="Enter email for restock alerts"
                  className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md"
                />
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition"
                >
                  Notify Me When Available
                </button>
                {waitlistMsg && (
                  <p className="font-body text-label-sm text-success">{waitlistMsg}</p>
                )}
                {waitlistErr && (
                  <p className="font-body text-label-sm text-error">{waitlistErr}</p>
                )}
              </form>
            ) : (
              <Link
                to={bookingUrl}
                className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center justify-center hover:brightness-95 transition"
              >
                {hasSeatMap ? 'Select Date & Seats' : 'Choose Tickets'}
              </Link>
            )}

            {/* Pre-booking refund rule summary + optional update/price alert */}
            <div className="pt-xs border-t border-border-line flex flex-col gap-xs">
              <p className="font-body text-caption text-secondary-text">
                {event.refundPolicy || 'Free cancellation up to 24 hrs before showtime.'}
              </p>
              <button
                type="button"
                aria-expanded={showPriceAlert}
                onClick={() => setShowPriceAlert((v) => !v)}
                className="w-fit font-label text-label-sm text-purple-deep hover:underline inline-flex items-center gap-micro"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  notifications_active
                </span>
                {showPriceAlert ? 'Hide event alerts' : 'Get price-drop & update alerts'}
              </button>
              {showPriceAlert && (
                <SavedSearchAlertBox
                  city={event.city}
                  category={event.category}
                  queryText={event.title}
                  defaultEmail={user?.email}
                  compact
                  heading="Track updates for this event"
                  description="We will notify you on schedule changes or lower-tier availability."
                />
              )}
            </div>
          </div>

          {/* Trust Passport Card (real KYC, refund rate, median refund time, definitions) */}
          {trustPassport ? (
            <TrustPassportCard
              organizerUserId={organizer?.userId || event.organizerPgId}
              passport={trustPassport}
              isFollowing={Boolean(organizer?.isFollowing)}
              followBusy={followBusy}
              onToggleFollow={handleToggleFollow}
            />
          ) : (
          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
            <div className="flex items-start justify-between gap-sm">
              <div className="flex items-center gap-sm min-w-0">
                <span className="w-11 h-11 rounded-full bg-purple-light text-electric-purple inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {(organizer?.kycVerified ?? event.organizerVerified)
                      ? 'verified'
                      : 'storefront'}
                  </span>
                </span>
                <div className="min-w-0">
                  <Link
                    to={`/organizers/${organizer?.userId || event.organizerPgId}`}
                    className="font-title text-label-lg text-main-text hover:text-electric-purple transition truncate block"
                  >
                    {organizer?.brandName || event.organizerName}
                  </Link>
                  <p className="font-body text-label-sm text-muted-text">
                    {organizer?.kycVerified ?? event.organizerVerified
                      ? 'KYC, GST & Bank Account Verified'
                      : 'Event Organizer'}
                  </p>
                </div>
              </div>
            </div>

            {organizer && (
              <div className="grid grid-cols-3 gap-xs py-xs border-y border-border-line text-center tabular-nums">
                <div>
                  <p className="font-price text-label-lg text-main-text">
                    {organizer.liveEventCount}
                  </p>
                  <p className="font-label text-label-sm text-muted-text">Upcoming</p>
                </div>
                <div>
                  <p className="font-price text-label-lg text-main-text">
                    {organizer.followerCount}
                  </p>
                  <p className="font-label text-label-sm text-muted-text">Followers</p>
                </div>
                <div>
                  <p className="font-price text-label-lg text-main-text">
                    {organizer.ratingCount > 0 ? `${organizer.ratingAvg.toFixed(1)} ★` : '—'}
                  </p>
                  <p className="font-label text-label-sm text-muted-text">Rating</p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-xs">
              <button
                type="button"
                onClick={handleToggleFollow}
                disabled={followBusy}
                className={`flex-1 min-h-[42px] px-sm rounded-md font-label text-label-md inline-flex items-center justify-center gap-micro transition ${
                  organizer?.isFollowing
                    ? 'bg-purple-light text-electric-purple border border-electric-purple'
                    : 'bg-deep-navy text-card-surface hover:bg-navy-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {organizer?.isFollowing ? 'check' : 'person_add'}
                </span>
                {organizer?.isFollowing ? 'Following' : 'Follow'}
              </button>
              <Link
                to={`/organizers/${organizer?.userId || event.organizerPgId}`}
                className="min-h-[42px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md text-main-text inline-flex items-center"
              >
                View Profile
              </Link>
            </div>
          </div>
          )}
        </aside>
      </div>

      {/* Related Events */}
      {relatedEvents.length > 0 && (
        <section className="max-w-container-max mx-auto px-sm md:px-md pb-xl flex flex-col gap-md">
          <div className="flex items-end justify-between gap-sm">
            <div>
              <h2 className="font-headline text-headline-md text-main-text">Related Live Events</h2>
              <p className="font-body text-body-md text-muted-text">
                Similar category or happening nearby in {event.city}
              </p>
            </div>
            <Link
              to={`/explore?city=${encodeURIComponent(event.city)}`}
              className="font-label text-label-md text-electric-purple hover:underline shrink-0"
            >
              Explore more →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-md">
            {relatedEvents.map((rel) => (
              <EventCard
                key={rel._id}
                event={rel}
                reasonText={rel.reasonTag}
                wishlisted={wishlistIds.includes(rel._id)}
                onToggleWishlist={handleToggleWishlist}
              />
            ))}
          </div>
        </section>
      )}

      {/* Fullscreen Poster Lightbox */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${event.title} fullscreen gallery`}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setLightboxOpen(false);
            if (e.key === 'ArrowRight' && gallery.length > 1)
              setActivePhotoIdx((i) => (i + 1) % gallery.length);
            if (e.key === 'ArrowLeft' && gallery.length > 1)
              setActivePhotoIdx((i) => (i - 1 + gallery.length) % gallery.length);
          }}
          className="fixed inset-0 z-50 bg-deep-navy/95 flex flex-col items-center justify-center p-md gap-md"
        >
          <div className="w-full max-w-4xl flex items-center justify-between text-card-surface">
            <span className="font-label text-label-md tabular-nums">
              {event.title} ({activePhotoIdx + 1} / {gallery.length})
            </span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close fullscreen gallery"
              className="w-[44px] h-[44px] rounded-full bg-navy-surface text-card-surface inline-flex items-center justify-center hover:bg-electric-purple"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                close
              </span>
            </button>
          </div>
          <div className="w-full max-w-4xl relative rounded-lg overflow-hidden">
            <EventImage
              src={gallery[activePhotoIdx] || event.coverImage}
              alt={`${event.title} fullscreen photo ${activePhotoIdx + 1}`}
              category={event.category}
              eager
            />
            {gallery.length > 1 && (
              <div className="absolute inset-x-sm top-1/2 -translate-y-1/2 flex justify-between pointer-events-none">
                <button
                  type="button"
                  onClick={() => setActivePhotoIdx((i) => (i - 1 + gallery.length) % gallery.length)}
                  aria-label="Previous photo"
                  className="pointer-events-auto w-[44px] h-[44px] rounded-full bg-deep-navy/85 text-card-surface inline-flex items-center justify-center hover:bg-electric-purple"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    chevron_left
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePhotoIdx((i) => (i + 1) % gallery.length)}
                  aria-label="Next photo"
                  className="pointer-events-auto w-[44px] h-[44px] rounded-full bg-deep-navy/85 text-card-surface inline-flex items-center justify-center hover:bg-electric-purple"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Sticky Bottom Book CTA — clears CustomerLayout 57px bottom nav cleanly */}
      {!isEnded && (
        <div className="lg:hidden fixed bottom-[57px] inset-x-0 z-30 bg-card-surface/95 backdrop-blur border-t border-border-line px-sm py-xs shadow-lg flex items-center justify-between gap-sm">
          <div className="min-w-0">
            <p className="font-price text-title-md text-main-text tabular-nums leading-tight">
              {isSoldOut
                ? 'Sold Out'
                : startingAllIn === 0
                  ? 'Free Entry'
                  : `From ${formatInr(startingAllIn)}`}
            </p>
            <p className="font-label text-label-sm text-muted-text truncate tabular-nums">
              {isSoldOut
                ? 'Join waitlist alerts'
                : startingAllIn > 0
                  ? `incl. fees & GST • ${remainingTotal} left`
                  : `${remainingTotal} spots left`}
            </p>
          </div>
          {isSoldOut ? (
            <a
              href="#waitlist"
              className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-lg inline-flex items-center justify-center shrink-0"
            >
              Waitlist
            </a>
          ) : (
            <Link
              to={bookingUrl}
              className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center justify-center shrink-0 hover:brightness-95 active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none"
            >
              {hasSeatMap ? 'Select Seats' : 'Book Tickets'}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

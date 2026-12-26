import { Link } from 'react-router-dom';
import type { EventDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { EventImage } from './EventImage';
import { StatusPill, type StatusTone } from './StatusPill';

export type EventCardVariant = 'poster' | 'compact' | 'list' | 'map';

interface EventCardProps {
  event: EventDoc;
  variant?: EventCardVariant;
  wishlisted?: boolean;
  onToggleWishlist?: (eventId: string) => void;
  onCardClick?: () => void;
  reasonText?: string | null;
  loading?: boolean;
}

export function EventCard({
  event,
  variant = 'poster',
  wishlisted,
  onToggleWishlist,
  onCardClick,
  reasonText,
  loading = false,
}: EventCardProps) {
  if (loading) {
    return (
      <div className="bg-card-surface border border-border-line rounded-lg overflow-hidden animate-pulse">
        <div className="aspect-[16/10] bg-border-line" />
        <div className="p-md flex flex-col gap-xs">
          <div className="h-4 w-24 bg-border-line rounded-full" />
          <div className="h-6 w-4/5 bg-border-line rounded" />
          <div className="h-4 w-2/3 bg-border-line rounded" />
        </div>
      </div>
    );
  }

  const isEnded = Boolean(event.isEnded || (event.startAt && new Date(event.startAt) <= new Date()));
  const isSoldOut = Boolean(event.isSoldOut || event.availabilityStatus === 'SOLD_OUT');
  const allInPrice = event.minAllInPriceInr ?? event.minPriceInr;

  const statusConfig: Record<string, { label: string; tone: StatusTone }> = {
    AVAILABLE: { label: 'Available', tone: 'success' },
    FAST_FILLING: { label: 'Fast Filling', tone: 'warning' },
    ALMOST_SOLD_OUT: { label: 'Almost Sold Out', tone: 'error' },
    SOLD_OUT: { label: 'Sold Out', tone: 'error' },
  };
  const st = isEnded
    ? { label: 'Ended', tone: 'neutral' as StatusTone }
    : isSoldOut
      ? statusConfig.SOLD_OUT
      : statusConfig[event.availabilityStatus] || statusConfig.AVAILABLE;

  const ctaButton = isEnded ? (
    <Link
      to={`/events/${event.slug}`}
      onClick={onCardClick}
      className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-secondary-text font-label text-label-lg inline-flex items-center justify-center shrink-0"
    >
      Ended
    </Link>
  ) : isSoldOut ? (
    <Link
      to={`/events/${event.slug}`}
      onClick={onCardClick}
      className="min-h-[44px] px-md rounded-md bg-error/15 text-error font-label text-label-lg inline-flex items-center justify-center shrink-0"
    >
      Sold Out
    </Link>
  ) : (
    <Link
      to={`/events/${event.slug}`}
      onClick={onCardClick}
      className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center justify-center hover:brightness-95 active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none shrink-0"
    >
      Book
    </Link>
  );

  // Horizontal List Variant
  if (variant === 'list') {
    return (
      <article className="group bg-card-surface border border-border-line rounded-lg overflow-hidden shadow-sm eg-card-hover flex flex-col sm:flex-row">
        <Link to={`/events/${event.slug}`} onClick={onCardClick} className="sm:w-56 shrink-0 relative block overflow-hidden">
          <EventImage
            src={event.coverImage}
            alt={`${event.title} — ${event.venueName}, ${event.city}`}
            category={event.category}
            imgClassName="group-hover:scale-[1.03] transition-transform duration-300 motion-reduce:transition-none motion-reduce:transform-none"
          />
          <span className="absolute bottom-xs left-xs px-xs py-micro rounded-sm bg-card-surface text-deep-navy font-label text-label-sm uppercase tabular-nums shadow-sm">
            {event.dateBadge}
          </span>
        </Link>
        <div className="p-md flex-1 flex flex-col justify-between gap-xs min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-xs">
            <div className="flex flex-wrap items-center gap-xs">
              <StatusPill label={event.category} tone="purple" />
              <StatusPill label={st.label} tone={st.tone} />
              {event.trending && (
                <span className="inline-flex items-center gap-micro px-xs py-micro rounded-full bg-electric-purple/15 text-purple-deep font-label text-label-sm">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">trending_up</span>
                  Trending
                </span>
              )}
              {event.featured && !event.trending && (
                <span className="inline-flex items-center gap-micro px-xs py-micro rounded-full bg-deep-navy/10 text-deep-navy font-label text-label-sm">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">star</span>
                  Featured
                </span>
              )}
            </div>
            {onToggleWishlist && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleWishlist(event._id);
                }}
                aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                aria-pressed={Boolean(wishlisted)}
                className="w-[44px] h-[44px] rounded-full bg-page-bg text-main-text inline-flex items-center justify-center hover:bg-purple-light active:scale-[0.95] transition motion-reduce:transition-none"
              >
                <span className={`material-symbols-outlined text-[20px] ${wishlisted ? 'text-error' : ''}`} aria-hidden="true">
                  {wishlisted ? 'favorite' : 'favorite_border'}
                </span>
              </button>
            )}
          </div>
          <Link to={`/events/${event.slug}`}>
            <h3 className="font-title text-title-md text-main-text line-clamp-1 hover:text-electric-purple transition-colors">
              {event.title}
            </h3>
          </Link>
          <p className="font-body text-body-sm text-secondary-text tabular-nums">
            {event.dateDisplay} • {event.venueName}, {event.city}
          </p>
          <div className="pt-xs border-t border-border-line flex items-center justify-between gap-sm">
            <div>
              <span className="font-price text-price-lg text-main-text tabular-nums">
                {isEnded ? 'Event Ended' : isSoldOut ? 'Sold Out' : allInPrice === 0 ? 'Free' : `From ${formatInr(allInPrice)}`}
              </span>
              {!isEnded && !isSoldOut && allInPrice > 0 && (
                <span className="ml-xs font-label text-label-sm text-secondary-text">incl. fees &amp; GST</span>
              )}
            </div>
            {ctaButton}
          </div>
        </div>
      </article>
    );
  }

  // Compact / Map Variant
  if (variant === 'compact' || variant === 'map') {
    return (
      <article className="bg-card-surface border border-border-line rounded-lg overflow-hidden shadow-sm eg-card-hover p-sm flex gap-sm items-center">
        <Link to={`/events/${event.slug}`} className="w-24 shrink-0 rounded-md overflow-hidden block">
          <EventImage
            src={event.coverImage}
            alt={event.title}
            category={event.category}
            aspectClass="aspect-square"
          />
        </Link>
        <div className="flex-1 min-w-0 flex flex-col gap-micro">
          <div className="flex items-center justify-between gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-deep truncate">
              {event.dateBadge} • {event.city}
            </span>
            {variant === 'map' && (
              <span className="font-label text-label-sm text-secondary-text">{event.category}</span>
            )}
          </div>
          <Link to={`/events/${event.slug}`}>
            <h3 className="font-title text-title-md text-main-text truncate hover:text-electric-purple">
              {event.title}
            </h3>
          </Link>
          <p className="font-body text-caption text-secondary-text truncate">{event.venueName}</p>
          <div className="flex items-center justify-between gap-xs pt-micro">
            <span className="font-price text-price-md text-main-text tabular-nums">
              {isEnded ? 'Ended' : isSoldOut ? 'Sold Out' : allInPrice === 0 ? 'Free' : formatInr(allInPrice)}
            </span>
            {ctaButton}
          </div>
        </div>
      </article>
    );
  }

  // Default Poster Variant (16:10 poster art + full discovery metadata)
  return (
    <article className="group h-full bg-card-surface border border-border-line rounded-lg overflow-hidden shadow-md eg-card-hover hover:border-electric-purple/40 flex flex-col">
      <div className="relative w-full overflow-hidden">
        <Link to={`/events/${event.slug}`} onClick={onCardClick} className="block w-full">
          <EventImage
            src={event.coverImage}
            alt={`${event.title} — ${event.venueName}, ${event.city}`}
            category={event.category}
            imgClassName="group-hover:scale-[1.03] transition-transform duration-300 motion-reduce:transition-none motion-reduce:transform-none"
          />
        </Link>
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-deep-navy/85 to-transparent pointer-events-none" />
        <div className="absolute top-sm left-sm flex flex-wrap items-center gap-micro max-w-[75%]">
          <span className="px-sm py-micro rounded-full bg-deep-navy/90 backdrop-blur-sm text-card-surface font-label text-label-sm uppercase">
            {event.category}
          </span>
          {event.trending && (
            <span className="inline-flex items-center gap-micro px-xs py-micro rounded-full bg-electric-purple/95 text-card-surface font-label text-label-sm">
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">trending_up</span>
              Trending
            </span>
          )}
          {event.featured && !event.trending && (
            <span className="inline-flex items-center gap-micro px-xs py-micro rounded-full bg-card-surface/95 text-deep-navy font-label text-label-sm">
              <span className="material-symbols-outlined text-[14px] text-vibrant-orange" aria-hidden="true">star</span>
              Featured
            </span>
          )}
        </div>
        {onToggleWishlist && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist(event._id);
            }}
            aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
            aria-pressed={Boolean(wishlisted)}
            className="absolute top-sm right-sm w-[44px] h-[44px] rounded-full bg-card-surface/95 text-main-text inline-flex items-center justify-center shadow-sm hover:scale-105 active:scale-[0.95] transition motion-reduce:transition-none"
          >
            <span
              className={`material-symbols-outlined text-[20px] ${
                wishlisted ? 'text-error' : 'text-main-text'
              }`}
              aria-hidden="true"
            >
              {wishlisted ? 'favorite' : 'favorite_border'}
            </span>
          </button>
        )}
        <span className="absolute bottom-sm left-sm px-xs py-micro rounded-sm bg-card-surface text-deep-navy font-label text-label-sm uppercase tabular-nums shadow-sm">
          {event.dateBadge}
        </span>
      </div>

      <div className="p-md flex flex-col flex-1 gap-xs">
        <div className="flex flex-wrap items-center justify-between gap-xs">
          <StatusPill label={st.label} tone={st.tone} />
          {event.ratingCount > 0 && (
            <span className="inline-flex items-center gap-micro font-label text-label-sm text-main-text tabular-nums">
              <span className="material-symbols-outlined text-[16px] text-warning" aria-hidden="true">
                star
              </span>
              {event.ratingAvg.toFixed(1)} ({event.ratingCount.toLocaleString('en-IN')})
            </span>
          )}
        </div>

        <Link to={`/events/${event.slug}`} onClick={onCardClick}>
          <h3 className="font-title text-title-md text-main-text line-clamp-2 hover:text-electric-purple transition-colors">
            {event.title}
          </h3>
        </Link>

        {reasonText && (
          <span className="inline-flex items-center gap-micro px-xs py-micro rounded-sm bg-purple-light/70 text-purple-deep font-label text-label-sm w-fit">
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              auto_awesome
            </span>
            {reasonText}
          </span>
        )}

        <p className="font-body text-body-md text-secondary-text tabular-nums">{event.dateDisplay}</p>
        <p className="font-body text-body-md text-secondary-text truncate">
          {event.venueName}, {event.city}
        </p>

        <div className="mt-auto pt-sm border-t border-border-line flex items-center justify-between gap-sm">
          <div className="flex flex-col">
            <span className="font-price text-price-lg text-main-text tabular-nums leading-tight">
              {isEnded
                ? 'Event Ended'
                : isSoldOut
                  ? 'Sold Out'
                  : allInPrice === 0
                    ? 'Free'
                    : `From ${formatInr(allInPrice)}`}
            </span>
            {!isEnded && !isSoldOut && allInPrice > 0 && (
              <span className="font-label text-label-sm text-secondary-text">incl. fees &amp; GST</span>
            )}
          </div>
          {ctaButton}
        </div>
      </div>
    </article>
  );
}

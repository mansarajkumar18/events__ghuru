import { Link } from 'react-router-dom';
import type { EventDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { EventImage } from './EventImage';

interface EventCardProps {
  event: EventDoc;
  wishlisted?: boolean;
  onToggleWishlist?: (eventId: string) => void;
}

export function EventCard({ event, wishlisted, onToggleWishlist }: EventCardProps) {
  const isEnded = Boolean(event.isEnded || (event.startAt && new Date(event.startAt) <= new Date()));
  const isSoldOut = Boolean(event.isSoldOut || event.availabilityStatus === 'SOLD_OUT');
  const allInPrice = event.minAllInPriceInr ?? event.minPriceInr;
  const statusMap = {
    AVAILABLE: { label: 'Available', dot: 'bg-success', bg: 'bg-success/15' },
    FAST_FILLING: { label: 'Fast Filling', dot: 'bg-warning', bg: 'bg-warning/15' },
    ALMOST_SOLD_OUT: { label: 'Almost Sold Out', dot: 'bg-error', bg: 'bg-error/15' },
    SOLD_OUT: { label: 'Sold Out', dot: 'bg-error', bg: 'bg-error/15' },
  };
  const st = isEnded
    ? { label: 'Ended', dot: 'bg-muted-text', bg: 'bg-border-line/70' }
    : isSoldOut
      ? statusMap.SOLD_OUT
      : statusMap[event.availabilityStatus] || statusMap.AVAILABLE;

  return (
    <article className="group bg-card-surface border border-border-line rounded-lg overflow-hidden shadow-[0_8px_30px_rgba(11,16,38,0.06)] hover:-translate-y-0.5 hover:border-electric-purple/35 hover:shadow-[0_14px_36px_rgba(11,16,38,0.12)] transition-all duration-200 flex flex-col">
      <div className="relative w-full overflow-hidden">
        <Link to={`/events/${event.slug}`} className="block w-full">
          <EventImage
            src={event.coverImage}
            alt={`${event.title} — ${event.venueName}, ${event.city}`}
            category={event.category}
            imgClassName="group-hover:scale-[1.03] transition-transform duration-300"
          />
        </Link>
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-deep-navy/85 to-transparent pointer-events-none" />
        <span className="absolute top-sm left-sm px-sm py-micro rounded-full bg-deep-navy/90 text-card-surface font-label text-label-sm uppercase">
          {event.category}
        </span>
        {onToggleWishlist && (
          <button
            type="button"
            onClick={() => onToggleWishlist(event._id)}
            aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
            aria-pressed={Boolean(wishlisted)}
            className="absolute top-sm right-sm w-[44px] h-[44px] rounded-full bg-card-surface/95 text-main-text inline-flex items-center justify-center shadow-sm hover:scale-105 transition"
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
          <span
            className={`inline-flex items-center gap-micro px-xs py-micro rounded-full ${st.bg} text-main-text font-label text-label-sm uppercase whitespace-nowrap`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} aria-hidden="true" />
            {st.label}
          </span>
          {event.ratingCount > 0 && (
            <span className="inline-flex items-center gap-micro font-label text-label-sm text-main-text tabular-nums">
              <span className="material-symbols-outlined text-[16px] text-warning" aria-hidden="true">
                star
              </span>
              {event.ratingAvg.toFixed(1)} ({event.ratingCount.toLocaleString('en-IN')})
            </span>
          )}
        </div>

        <Link to={`/events/${event.slug}`}>
          <h3 className="font-title text-title-md text-main-text line-clamp-2 hover:text-electric-purple transition-colors">
            {event.title}
          </h3>
        </Link>

        <p className="font-body text-body-md text-muted-text tabular-nums">{event.dateDisplay}</p>
        <p className="font-body text-body-md text-muted-text truncate">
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
              <span className="font-label text-label-sm text-muted-text">incl. fees &amp; GST</span>
            )}
          </div>
          {isEnded ? (
            <Link
              to={`/events/${event.slug}`}
              className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-muted-text font-label text-label-lg inline-flex items-center justify-center shrink-0"
            >
              Ended
            </Link>
          ) : isSoldOut ? (
            <Link
              to={`/events/${event.slug}`}
              className="min-h-[44px] px-md rounded-md bg-error/15 text-error font-label text-label-lg inline-flex items-center justify-center shrink-0"
            >
              Sold Out
            </Link>
          ) : (
            <Link
              to={`/events/${event.slug}`}
              className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center justify-center hover:brightness-95 transition shrink-0"
            >
              Book
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

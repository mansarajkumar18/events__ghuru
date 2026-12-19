import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import type { EventDoc, ReviewDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { StatusPill } from '../../components/ui/StatusPill';
import { EventImage } from '../../components/ui/EventImage';

export function EventDetailsPage() {
  const { idOrSlug } = useParams();
  const [event, setEvent] = useState<EventDoc | null>(null);
  const [reviews, setReviews] = useState<ReviewDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{ event: EventDoc; reviews: ReviewDoc[] }>(`/events/${idOrSlug}`);
      setEvent(data.event);
      setReviews(data.reviews);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load event');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [idOrSlug]);

  if (loading) return <div className="max-w-container-max mx-auto p-md"><CardSkeleton count={2} /></div>;
  if (error || !event) return <div className="max-w-container-max mx-auto p-md"><ErrorRetry message={error || 'Event not found'} onRetry={load} /></div>;

  const hasSeatMap = event.sessions?.[0]?.hasSeatMap;
  const isEnded = Boolean(event.isEnded || (event.startAt && new Date(event.startAt) <= new Date()));
  const isSoldOut = Boolean(event.isSoldOut || event.availabilityStatus === 'SOLD_OUT');

  return (
    <div>
      {/* Dark Hero Banner */}
      <section className="bg-deep-navy text-card-surface">
        <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-center">
          <div className="lg:col-span-7 flex flex-col gap-sm">
            <div className="flex flex-wrap items-center gap-xs">
              <span className="px-sm py-micro rounded-full bg-electric-purple text-card-surface font-label text-label-sm uppercase">
                {event.category}
              </span>
              {event.organizerVerified && (
                <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-navy-surface text-purple-light font-label text-label-sm">
                  <span className="material-symbols-outlined text-[16px] text-success">verified</span>
                  Verified Organizer
                </span>
              )}
              {event.ratingCount > 0 ? (
                <span className="inline-flex items-center gap-micro font-label text-label-sm text-card-surface tabular-nums">
                  <span className="material-symbols-outlined text-[16px] text-warning" aria-hidden="true">star</span>
                  {event.ratingAvg.toFixed(1)} ({event.ratingCount.toLocaleString('en-IN')} review{event.ratingCount === 1 ? '' : 's'})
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
                <span className="material-symbols-outlined text-vibrant-orange">calendar_today</span>
                <span className="font-label text-label-md tabular-nums">{event.dateDisplay}</span>
              </div>
              <div className="flex items-center gap-xs text-card-surface">
                <span className="material-symbols-outlined text-vibrant-orange">location_on</span>
                <span className="font-label text-label-md">{event.venueName}, {event.city}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-sm pt-sm">
              {isEnded ? (
                <span className="min-h-[48px] px-lg rounded-md bg-navy-surface border border-card-surface/20 text-purple-light font-label text-label-lg inline-flex items-center gap-xs">
                  This event has ended
                </span>
              ) : isSoldOut ? (
                <>
                  <span className="min-h-[48px] px-lg rounded-md bg-error/20 border border-error/40 text-card-surface font-label text-label-lg inline-flex items-center gap-xs">
                    Sold Out
                  </span>
                  <Link
                    to="/explore"
                    className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-lg inline-flex items-center"
                  >
                    Explore Similar Events
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    to={hasSeatMap ? `/events/${event.slug}/seats` : `/events/${event.slug}/tickets`}
                    className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center gap-xs hover:brightness-95"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">confirmation_number</span>
                    {(event.minAllInPriceInr ?? event.minPriceInr) === 0
                      ? 'Book Free Pass'
                      : `Book Tickets • From ${formatInr(event.minAllInPriceInr ?? event.minPriceInr)}`}
                  </Link>
                  <Link
                    to={`/events/${event.slug}/tickets`}
                    className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-lg inline-flex items-center"
                  >
                    Compare Tiers
                  </Link>
                </>
              )}
            </div>
            <p className="font-label text-label-sm text-purple-light">
              {(event.minAllInPriceInr ?? event.minPriceInr) > 0
                ? 'All-in starting price incl. fees & GST • Instant QR ticket'
                : 'Instant QR ticket • Free entry pass'}
            </p>
          </div>

          <div className="lg:col-span-5 rounded-lg overflow-hidden border border-card-surface/15 shadow-2xl">
            <EventImage
              src={event.coverImage}
              alt={event.title}
              category={event.category}
              eager
              sizes="(min-width: 1024px) 42vw, 100vw"
            />
          </div>
        </div>
      </section>

      {/* Main Details */}
      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 flex flex-col gap-lg">
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-headline-md text-main-text">About this event</h2>
            <p className="font-body text-body-lg text-main-text leading-relaxed">{event.description}</p>
            {event.highlights?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs pt-sm">
                {event.highlights.map((h) => (
                  <div key={h} className="flex items-start gap-xs">
                    <span className="material-symbols-outlined text-[18px] text-success mt-0.5">
                      check_circle
                    </span>
                    <span className="font-body text-body-md text-main-text">{h}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {event.lineup?.length > 0 && (
            <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
              <h2 className="font-headline text-headline-md text-main-text">
                Event Schedule &amp; Lineup
              </h2>
              <div className="flex flex-col gap-sm">
                {event.lineup.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-md p-sm rounded-md bg-page-bg border border-border-line"
                  >
                    <span className="font-label text-label-md text-electric-purple tabular-nums shrink-0">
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

          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-headline-md text-main-text">Venue &amp; Transit</h2>
            <p className="font-body text-body-md text-main-text">{event.address}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-sm pt-xs">
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">Metro</span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.transitInfo?.metro || 'Check venue directions & local transit'}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">Parking</span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.transitInfo?.parking || 'Paid venue parking available'}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">Entry</span>
                <p className="font-body text-body-md text-main-text mt-micro">
                  {event.transitInfo?.gatePolicy || 'Instant QR entry'}
                </p>
              </div>
            </div>
          </section>

          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-main-text">
                {event.ratingCount > 0
                  ? `Reviews & Ratings (${event.ratingAvg.toFixed(1)} ★)`
                  : 'Reviews & Ratings (No reviews yet)'}
              </h2>
              <Link
                to={`/reviews?eventId=${event._id}`}
                className="min-h-[40px] px-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md inline-flex items-center"
              >
                Write a Review
              </Link>
            </div>
            {reviews.length === 0 ? (
              <p className="font-body text-body-md text-muted-text">
                Be the first attendee to review this experience.
              </p>
            ) : (
              <div className="flex flex-col gap-sm">
                {reviews.map((rev) => (
                  <div key={rev._id} className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-label text-label-lg text-main-text">{rev.userName}</span>
                      <span className="font-label text-label-sm text-warning tabular-nums">
                        {'★'.repeat(rev.rating)} ({rev.rating}/5)
                      </span>
                    </div>
                    {rev.title && <p className="font-title text-label-lg text-main-text">{rev.title}</p>}
                    <p className="font-body text-body-md text-main-text">{rev.comment}</p>
                    {rev.organizerReply && (
                      <div className="mt-xs pl-sm border-l-2 border-electric-purple">
                        <p className="font-label text-label-sm text-electric-purple">
                          Reply from {event.organizerName}
                        </p>
                        <p className="font-body text-label-md text-muted-text">{rev.organizerReply}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Summary */}
        <aside className="lg:col-span-4 sticky top-24 flex flex-col gap-md">
          <div className="bg-card-surface border border-border-line rounded-lg p-lg shadow-[0_8px_30px_rgba(11,16,38,0.06)] flex flex-col gap-md">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm uppercase text-muted-text">Tickets</span>
              <StatusPill
                label={event.availabilityStatus.replace(/_/g, ' ')}
                tone={event.availabilityStatus === 'AVAILABLE' ? 'success' : 'warning'}
              />
            </div>
            <div className="flex flex-col gap-xs">
              {event.ticketTiers.map((tier) => (
                <div
                  key={tier.tierId}
                  className="flex items-center justify-between p-sm rounded-md bg-page-bg border border-border-line"
                >
                  <div>
                    <p className="font-label text-label-lg text-main-text">{tier.name}</p>
                    <p className="font-body text-label-sm text-muted-text">
                      {tier.capacity - tier.sold} left
                    </p>
                  </div>
                  <span className="font-price text-price-md text-main-text tabular-nums">
                    {formatInr(tier.priceInr)}
                  </span>
                </div>
              ))}
            </div>

            {isEnded ? (
              <div className="w-full min-h-[48px] rounded-md bg-page-bg border border-border-line text-muted-text font-label text-label-lg inline-flex items-center justify-center">
                Event Ended
              </div>
            ) : isSoldOut ? (
              <div className="w-full min-h-[48px] rounded-md bg-error/15 text-error font-label text-label-lg inline-flex items-center justify-center">
                Sold Out
              </div>
            ) : (
              <Link
                to={hasSeatMap ? `/events/${event.slug}/seats` : `/events/${event.slug}/tickets`}
                className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center justify-center hover:brightness-95"
              >
                {hasSeatMap ? 'Select Date & Seats' : 'Choose Tickets'}
              </Link>
            )}
          </div>

          <div className="bg-card-surface border border-border-line rounded-lg p-md flex items-center gap-sm">
            <span className="w-11 h-11 rounded-full bg-purple-light text-electric-purple inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined">verified</span>
            </span>
            <div>
              <p className="font-title text-label-lg text-main-text">{event.organizerName}</p>
              <p className="font-body text-label-md text-muted-text">
                {event.organizerVerified ? 'KYC Verified Organizer' : 'Standard Organizer'}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

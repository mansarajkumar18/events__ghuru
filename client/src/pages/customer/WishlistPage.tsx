import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

export function WishlistPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ events: EventDoc[] }>('/users/wishlist');
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved wishlist');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user?.id]);

  const remove = async (eventId: string) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/users/wishlist/${eventId}`, { method: 'POST' });
      setEvents((prev) => prev.filter((e) => e._id !== eventId));
      setFeedback('Removed from your wishlist.');
      window.setTimeout(() => setFeedback(''), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update wishlist. Please try again.');
    }
  };

  if (!user) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-2xl">
        <EmptyState
          icon="favorite"
          title="Sign in to see your Saved Wishlist"
          message="Keep track of concerts, comedy shows, and workshops you want to book."
          ctaLabel="Login"
          ctaTo="/login?reason=wishlist&returnTo=/wishlist"
        />
      </div>
    );
  }

  const urgentCount = events.filter(
    (e) =>
      !e.isEnded &&
      (e.availabilityStatus === 'FAST_FILLING' || e.availabilityStatus === 'ALMOST_SOLD_OUT')
  ).length;

  return (
    <div className="eg-page-enter">
      {/* Midnight Header Banner (Phase 1–10 Consistency) */}
      <section className="relative overflow-hidden bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-64 w-64 rounded-full bg-electric-purple/20 blur-3xl"
        />
        <div className="relative max-w-container-max mx-auto px-sm md:px-md py-lg lg:py-xl flex flex-wrap items-end justify-between gap-sm">
          <div>
            <span className="px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase inline-block">
              Saved Experiences
            </span>
            <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-card-surface mt-xs">
              My Wishlist
            </h1>
            <p className="font-body text-body-md text-purple-light mt-micro">
              Keep track of your favourite live shows with upfront pricing and availability status.
            </p>
          </div>
          {!loading && (
            <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
              {events.length} saved event{events.length === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
        {feedback && (
          <div role="status" className="p-sm rounded-md bg-purple-light/70 border border-electric-purple/25 text-purple-deep font-label text-label-md">
            {feedback}
          </div>
        )}

        {urgentCount > 0 && !loading && (
          <div className="p-sm rounded-md bg-warning/15 border border-warning/35 font-label text-label-md text-main-text flex items-center gap-xs">
            <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">
              local_fire_department
            </span>
            <span>
              {urgentCount} saved event{urgentCount === 1 ? ' is' : 's are'} filling fast — book early before tiers sell out.
            </span>
          </div>
        )}

        {error && <ErrorRetry message={error} onRetry={load} />}

        {loading ? (
          <CardSkeleton count={3} />
        ) : events.length === 0 ? (
          <EmptyState
            icon="favorite_border"
            title="Your Wishlist is Waiting!"
            message="Save the events you love and keep all your favourite experiences in one place."
            ctaLabel="Explore Events"
            ctaTo="/explore"
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
            {events.map((ev) => (
              <EventCard key={ev._id} event={ev} wishlisted onToggleWishlist={remove} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

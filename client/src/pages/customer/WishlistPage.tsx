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
    await apiFetch(`/users/wishlist/${eventId}`, { method: 'POST' });
    setEvents((prev) => prev.filter((e) => e._id !== eventId));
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
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Saved Wishlist</h1>
        <p className="font-body text-body-md text-muted-text">
          Live pricing and availability alerts for your saved shows
        </p>
      </div>

      {urgentCount > 0 && !loading && (
        <div className="p-sm rounded-md bg-warning/15 border border-warning/35 font-label text-label-md text-main-text flex items-center gap-xs">
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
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
          title="Your wishlist is empty"
          message="Tap the heart icon on any event card to save it for later."
          ctaLabel="Explore Events"
          ctaTo="/explore"
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
          {events.map((ev) => (
            <EventCard key={ev._id} event={ev} wishlisted onToggleWishlist={remove} />
          ))}
        </div>
      )}
    </div>
  );
}

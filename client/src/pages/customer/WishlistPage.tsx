import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { CardSkeleton, EmptyState } from '../../components/ui/StateViews';

export function WishlistPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ events: EventDoc[] }>('/users/wishlist');
      setEvents(res.events);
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
          ctaTo="/login"
        />
      </div>
    );
  }

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Saved Wishlist</h1>
        <p className="font-body text-body-md text-muted-text">
          Events you saved across Chennai, Bengaluru &amp; Mumbai
        </p>
      </div>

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

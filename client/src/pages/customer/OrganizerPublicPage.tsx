import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc, OrganizerPublicSummary } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

export function OrganizerPublicPage() {
  const { organizerUserId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [organizer, setOrganizer] = useState<OrganizerPublicSummary | null>(null);
  const [upcomingEvents, setUpcomingEvents] = useState<EventDoc[]>([]);
  const [pastEvents, setPastEvents] = useState<EventDoc[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [followLoading, setFollowLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [orgRes, wishRes] = await Promise.all([
        apiFetch<{
          organizer: OrganizerPublicSummary;
          upcomingEvents: EventDoc[];
          pastEvents: EventDoc[];
        }>(`/events/organizer/${organizerUserId}`),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({
              wishlistIds: [] as string[],
            }))
          : Promise.resolve({ wishlistIds: [] as string[] }),
      ]);
      setOrganizer(orgRes.organizer);
      setUpcomingEvents(orgRes.upcomingEvents);
      setPastEvents(orgRes.pastEvents);
      setWishlistIds(wishRes.wishlistIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load organizer profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [organizerUserId, user?.id]);

  const handleToggleFollow = async () => {
    if (!organizer) return;
    if (!user) {
      const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
      navigate(`/login?reason=follow&returnTo=${returnTo}`);
      return;
    }
    setFollowLoading(true);
    try {
      const res = await apiFetch<{ following: boolean; followerCount: number }>(
        `/users/follow/${organizer.userId}`,
        { method: 'POST' }
      );
      setOrganizer((prev) =>
        prev
          ? { ...prev, isFollowing: res.following, followerCount: res.followerCount }
          : prev
      );
    } finally {
      setFollowLoading(false);
    }
  };

  const handleToggleWishlist = async (eventId: string) => {
    if (!user) {
      const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
      navigate(`/login?reason=wishlist&returnTo=${returnTo}`);
      return;
    }
    const res = await apiFetch<{ saved: boolean }>(`/users/wishlist/${eventId}`, { method: 'POST' });
    setWishlistIds((prev) =>
      res.saved ? [...prev, eventId] : prev.filter((id) => id !== eventId)
    );
  };

  if (loading) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl">
        <CardSkeleton count={3} />
      </div>
    );
  }

  if (error || !organizer) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl">
        <ErrorRetry message={error || 'Organizer profile not found'} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl">
      <div className="bg-deep-navy text-card-surface rounded-xl p-lg md:p-xl flex flex-col md:flex-row md:items-center justify-between gap-lg border border-navy-surface">
        <div className="flex flex-col gap-xs max-w-2xl">
          <div className="flex flex-wrap items-center gap-xs">
            <span className="px-sm py-micro rounded-full bg-electric-purple/25 text-purple-light font-label text-label-sm uppercase">
              {organizer.categoryFocus}
            </span>
            {organizer.kycVerified && (
              <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-success/20 text-card-surface font-label text-label-sm">
                <span className="material-symbols-outlined text-[16px] text-success" aria-hidden="true">
                  verified
                </span>
                KYC Verified Organizer
              </span>
            )}
          </div>
          <h1 className="font-headline text-headline-lg text-card-surface">{organizer.brandName}</h1>
          <p className="font-body text-body-md text-purple-light">
            Based in {organizer.city} •{' '}
            {organizer.kycVerified
              ? 'Identity, tax registration & payout bank verified by Event Ghuru.'
              : 'Standard organizer account.'}
          </p>
          <div className="flex flex-wrap items-center gap-md pt-xs font-label text-label-md text-purple-light tabular-nums">
            <span>{organizer.liveEventCount} upcoming</span>
            <span>{organizer.pastEventCount} past</span>
            <span>{organizer.followerCount} follower{organizer.followerCount === 1 ? '' : 's'}</span>
            <span>
              {organizer.ratingCount > 0
                ? `${organizer.ratingAvg.toFixed(1)} ★ (${organizer.ratingCount} review${
                    organizer.ratingCount === 1 ? '' : 's'
                  })`
                : 'No reviews yet'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-sm shrink-0">
          <button
            type="button"
            onClick={handleToggleFollow}
            disabled={followLoading}
            className={`min-h-[44px] px-lg rounded-md font-label text-label-lg inline-flex items-center gap-xs transition ${
              organizer.isFollowing
                ? 'bg-navy-surface border border-electric-purple text-card-surface'
                : 'bg-electric-purple text-card-surface hover:brightness-110'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {organizer.isFollowing ? 'check' : 'person_add'}
            </span>
            {organizer.isFollowing ? 'Following' : 'Follow Organizer'}
          </button>
          <Link
            to="/explore"
            className="min-h-[44px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-md inline-flex items-center"
          >
            All Events
          </Link>
        </div>
      </div>

      <section className="flex flex-col gap-md">
        <h2 className="font-headline text-headline-md text-main-text">
          Upcoming Events ({upcomingEvents.length})
        </h2>
        {upcomingEvents.length === 0 ? (
          <EmptyState
            icon="event"
            title="No upcoming shows listed"
            message={`${organizer.brandName} has no upcoming events open right now.`}
            ctaLabel="Explore All Events"
            ctaTo="/explore"
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
            {upcomingEvents.map((ev) => (
              <EventCard
                key={ev._id}
                event={ev}
                wishlisted={wishlistIds.includes(ev._id)}
                onToggleWishlist={handleToggleWishlist}
              />
            ))}
          </div>
        )}
      </section>

      {pastEvents.length > 0 && (
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-md text-main-text">
            Past Events ({pastEvents.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md opacity-85">
            {pastEvents.map((ev) => (
              <EventCard key={ev._id} event={ev} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

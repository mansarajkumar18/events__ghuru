import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity, CITIES } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

const CATEGORIES = ['All', 'Concerts', 'Comedy', 'Food Festivals', 'Sports', 'Workshops', 'Tech & Meetups', 'Arts & Culture'];

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const { city, setCity } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [category, setCategory] = useState(params.get('category') || 'All');
  const [mood, setMood] = useState(params.get('mood') || '');
  const [priceMax, setPriceMax] = useState(params.get('priceMax') || '');
  const [freeOnly, setFreeOnly] = useState(params.get('freeOnly') === 'true');
  const [sort, setSort] = useState('popular');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [events, setEvents] = useState<EventDoc[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchEvents = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (city && city !== 'All') qs.set('city', city);
      if (category && category !== 'All') qs.set('category', category);
      if (mood) qs.set('mood', mood);
      if (priceMax) qs.set('priceMax', priceMax);
      if (freeOnly) qs.set('freeOnly', 'true');
      qs.set('sort', sort);

      const [evRes, wishRes] = await Promise.all([
        apiFetch<{ events: EventDoc[] }>(`/events?${qs.toString()}`),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({ wishlistIds: [] }))
          : Promise.resolve({ wishlistIds: [] }),
      ]);
      setEvents(evRes.events);
      setWishlistIds(wishRes.wishlistIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, [city, category, mood, priceMax, freeOnly, sort, user?.id]);

  const resetFilters = () => {
    setCategory('All');
    setMood('');
    setPriceMax('');
    setFreeOnly(false);
    setCity('All');
    setParams({});
  };

  const handleToggleWishlist = async (eventId: string) => {
    if (!user) {
      navigate(`/login?returnTo=${encodeURIComponent('/explore' + window.location.search)}`);
      return;
    }
    const res = await apiFetch<{ saved: boolean }>(`/users/wishlist/${eventId}`, { method: 'POST' });
    setWishlistIds((prev) => (res.saved ? [...prev, eventId] : prev.filter((id) => id !== eventId)));
  };

  const FilterPanel = (
    <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-md">
      <div className="flex items-center justify-between">
        <h2 className="font-headline text-title-md text-main-text">Filters</h2>
        <button type="button" onClick={resetFilters} className="font-label text-label-md text-electric-purple hover:underline">
          Reset all
        </button>
      </div>

      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-muted-text">City</span>
        <div className="flex flex-wrap gap-xs">
          {CITIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCity(c)}
              className={`min-h-[36px] px-sm rounded-full font-label text-label-md transition ${
                city === c
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-page-bg text-main-text border border-border-line'
              }`}
            >
              {c === 'All' ? 'All Cities' : c}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-muted-text">Category</span>
        <div className="flex flex-col gap-micro">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[40px] px-sm rounded-md text-left font-label text-label-md flex items-center justify-between ${
                category === cat
                  ? 'bg-purple-light text-electric-purple'
                  : 'text-main-text hover:bg-page-bg'
              }`}
            >
              <span>{cat}</span>
              {category === cat && <span className="material-symbols-outlined text-[18px]">check</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-muted-text">Budget</span>
        <label className="flex items-center gap-xs font-body text-body-md cursor-pointer">
          <input
            type="checkbox"
            checked={freeOnly}
            onChange={(e) => setFreeOnly(e.target.checked)}
            className="rounded text-electric-purple"
          />
          Free Events Only
        </label>
        <div className="flex flex-wrap gap-xs">
          {['499', '999', '1999'].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPriceMax(priceMax === p ? '' : p)}
              className={`min-h-[36px] px-sm rounded-full font-label text-label-md tabular-nums ${
                priceMax === p
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-page-bg border border-border-line text-main-text'
              }`}
            >
              Under ₹{p}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-lg flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text min-h-[36px] flex items-center">
            {loading ? (
              <span className="inline-block w-48 h-7 rounded bg-border-line animate-pulse" />
            ) : (
              `${events.length} event${events.length === 1 ? '' : 's'} in ${city === 'All' ? 'India' : city}`
            )}
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Showing verified events with instant QR tickets
          </p>
        </div>
        <div className="flex items-center gap-xs">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden min-h-[44px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">tune</span>
            Filters
          </button>
          <select
            aria-label="Sort events"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="min-h-[44px] px-sm rounded-md bg-card-surface border border-border-line font-label text-label-md text-main-text"
          >
            <option value="popular">Most Popular</option>
            <option value="rating">Highest Rated</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-md items-start">
        <aside className="hidden lg:block lg:col-span-3 sticky top-24">{FilterPanel}</aside>

        <div className="lg:col-span-9 flex flex-col gap-md">
          {error && <ErrorRetry message={error} onRetry={fetchEvents} />}
          {loading ? (
            <CardSkeleton count={6} />
          ) : events.length === 0 ? (
            <EmptyState
              icon="event_busy"
              title="No matching events"
              message="Try clearing a filter or switching to All Cities to discover live experiences."
              ctaLabel="Reset Filters"
              onAction={resetFilters}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-md">
              {events.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Mobile 390px Filter Bottom Sheet (Screen 2b) */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 bg-deep-navy/60 flex items-end lg:hidden">
          <div className="bg-card-surface w-full rounded-t-xl p-md max-h-[85vh] overflow-y-auto flex flex-col gap-md">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-main-text">Filter Events</h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="w-10 h-10 rounded-full bg-page-bg inline-flex items-center justify-center"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            {FilterPanel}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
            >
              Show {events.length} Events
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

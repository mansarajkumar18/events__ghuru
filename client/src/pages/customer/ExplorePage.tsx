import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity, CITIES } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

const CATEGORIES = [
  'All',
  'Concerts',
  'Comedy',
  'Food Festivals',
  'Sports',
  'Workshops',
  'Tech & Meetups',
  'Arts & Culture',
];

const DATE_PRESETS = [
  { value: '', label: 'Any Date' },
  { value: 'TODAY', label: 'Today' },
  { value: 'TOMORROW', label: 'Tomorrow' },
  { value: 'THIS_WEEKEND', label: 'This Weekend' },
  { value: 'THIS_MONTH', label: 'This Month' },
];

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const { city: ctxCity, setCity } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const urlCity = params.get('city');
  const activeCity = urlCity && CITIES.includes(urlCity) ? urlCity : ctxCity;
  const category = params.get('category') || 'All';
  const mood = params.get('mood') || '';
  const timeBucket = params.get('timeBucket') || '';
  const dateFrom = params.get('dateFrom') || '';
  const dateTo = params.get('dateTo') || '';
  const priceMax = params.get('priceMax') || '';
  const priceMaxStrict = params.get('priceMaxStrict') === 'true' || Boolean(priceMax);
  const freeOnly = params.get('freeOnly') === 'true';
  const sort = params.get('sort') || 'popular';
  const qParam = params.get('q') || '';

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Keep header CityContext in sync when arriving via shared ?city=... URL
  useEffect(() => {
    if (urlCity && CITIES.includes(urlCity) && urlCity !== ctxCity) {
      setCity(urlCity);
    }
  }, [urlCity]);

  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(updates).forEach(([k, v]) => {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    });
    setParams(next);
  };

  const handleCitySelect = (c: string) => {
    setCity(c);
    updateParams({ city: c });
  };

  const fetchEvents = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (activeCity && activeCity !== 'All') qs.set('city', activeCity);
      if (category && category !== 'All') qs.set('category', category);
      if (mood) qs.set('mood', mood);
      if (qParam) qs.set('q', qParam);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      if (timeBucket && !dateFrom && !dateTo) qs.set('timeBucket', timeBucket);
      if (priceMax) {
        qs.set('priceMax', priceMax);
        if (priceMaxStrict) qs.set('priceMaxStrict', 'true');
      }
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
  }, [
    activeCity,
    category,
    mood,
    timeBucket,
    dateFrom,
    dateTo,
    priceMax,
    priceMaxStrict,
    freeOnly,
    sort,
    qParam,
    user?.id,
  ]);

  const resetFilters = () => {
    const next = new URLSearchParams();
    if (activeCity && activeCity !== 'All') next.set('city', activeCity);
    setParams(next);
  };

  const switchToAllCities = () => {
    setCity('All');
    updateParams({ city: 'All' });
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

  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (category !== 'All') {
    activeChips.push({
      key: 'category',
      label: category,
      onClear: () => updateParams({ category: null }),
    });
  }
  if (mood) {
    activeChips.push({
      key: 'mood',
      label: `Mood: ${mood}`,
      onClear: () => updateParams({ mood: null }),
    });
  }
  if (timeBucket && !dateFrom && !dateTo) {
    const label = DATE_PRESETS.find((d) => d.value === timeBucket)?.label || timeBucket;
    activeChips.push({
      key: 'date',
      label,
      onClear: () => updateParams({ timeBucket: null }),
    });
  }
  if (dateFrom || dateTo) {
    activeChips.push({
      key: 'custom-date',
      label: `Dates: ${dateFrom || 'Any'} to ${dateTo || 'Any'}`,
      onClear: () => updateParams({ dateFrom: null, dateTo: null }),
    });
  }
  if (freeOnly) {
    activeChips.push({
      key: 'free',
      label: 'Free Events',
      onClear: () => updateParams({ freeOnly: null }),
    });
  }
  if (priceMax) {
    activeChips.push({
      key: 'priceMax',
      label: `Under ₹${priceMax}`,
      onClear: () => updateParams({ priceMax: null, priceMaxStrict: null }),
    });
  }
  if (qParam) {
    activeChips.push({
      key: 'q',
      label: `Search: "${qParam}"`,
      onClear: () => updateParams({ q: null }),
    });
  }

  const FilterPanel = (
    <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-md">
      <div className="flex items-center justify-between">
        <h2 className="font-headline text-title-md text-main-text">Filters</h2>
        <button
          type="button"
          onClick={resetFilters}
          className="font-label text-label-md text-electric-purple hover:underline"
        >
          Reset filters
        </button>
      </div>

      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-muted-text">City</span>
        <div className="flex flex-wrap gap-xs">
          {CITIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => handleCitySelect(c)}
              className={`min-h-[36px] px-sm rounded-full font-label text-label-md transition ${
                activeCity === c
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
        <span className="font-label text-label-sm uppercase text-muted-text">Date</span>
        <div className="flex flex-wrap gap-xs">
          {DATE_PRESETS.map((d) => (
            <button
              key={d.value || 'ANY'}
              type="button"
              onClick={() => updateParams({ timeBucket: d.value || null, dateFrom: null, dateTo: null })}
              className={`min-h-[34px] px-sm rounded-full font-label text-label-sm transition ${
                (timeBucket || '') === d.value && !dateFrom && !dateTo
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-page-bg text-main-text border border-border-line'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-xs pt-micro">
          <label className="flex flex-col gap-micro font-label text-label-sm text-muted-text">
            From
            <input
              type="date"
              aria-label="Filter from date"
              value={dateFrom}
              onChange={(e) => updateParams({ dateFrom: e.target.value || null, timeBucket: null })}
              className="rounded-md border border-border-line bg-page-bg px-xs py-micro text-label-sm text-main-text"
            />
          </label>
          <label className="flex flex-col gap-micro font-label text-label-sm text-muted-text">
            To
            <input
              type="date"
              aria-label="Filter to date"
              value={dateTo}
              onChange={(e) => updateParams({ dateTo: e.target.value || null, timeBucket: null })}
              className="rounded-md border border-border-line bg-page-bg px-xs py-micro text-label-sm text-main-text"
            />
          </label>
        </div>
      </div>

      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-muted-text">Category</span>
        <div className="flex flex-col gap-micro">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => updateParams({ category: cat === 'All' ? null : cat })}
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
            onChange={(e) => updateParams({ freeOnly: e.target.checked ? 'true' : null })}
            className="rounded text-electric-purple"
          />
          Free Events Only
        </label>
        <div className="flex flex-wrap gap-xs">
          {['499', '999', '1999'].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() =>
                priceMax === p
                  ? updateParams({ priceMax: null, priceMaxStrict: null })
                  : updateParams({ priceMax: p, priceMaxStrict: 'true' })
              }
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
              `${events.length} event${events.length === 1 ? '' : 's'} in ${
                activeCity === 'All' ? 'India' : activeCity
              }`
            )}
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Verified live events with upfront all-in pricing &amp; instant QR passes
          </p>
        </div>
        <div className="flex items-center gap-xs">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden min-h-[44px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">tune</span>
            Filters{activeChips.length > 0 ? ` (${activeChips.length})` : ''}
          </button>
          <select
            aria-label="Sort events"
            value={sort}
            onChange={(e) => updateParams({ sort: e.target.value === 'popular' ? null : e.target.value })}
            className="min-h-[44px] px-sm rounded-md bg-card-surface border border-border-line font-label text-label-md text-main-text"
          >
            <option value="popular">Most Popular</option>
            <option value="rating">Highest Rated</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* Active filter chips */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-xs">
          <span className="font-label text-label-sm uppercase text-muted-text">Active:</span>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onClear}
              aria-label={`Remove filter ${chip.label}`}
              className="min-h-[34px] pl-sm pr-xs rounded-full bg-purple-light text-electric-purple font-label text-label-sm inline-flex items-center gap-micro hover:brightness-95 transition"
            >
              <span>{chip.label}</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                close
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={resetFilters}
            className="font-label text-label-sm text-muted-text hover:text-main-text underline ml-xs"
          >
            Clear all filters
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-md items-start">
        <aside className="hidden lg:block lg:col-span-3 sticky top-24">{FilterPanel}</aside>

        <div className="lg:col-span-9 flex flex-col gap-md">
          {error && <ErrorRetry message={error} onRetry={fetchEvents} />}
          {loading ? (
            <CardSkeleton count={6} />
          ) : events.length === 0 ? (
            <div className="flex flex-col items-center gap-sm">
              <EmptyState
                icon="event_busy"
                title="No matching events"
                message={
                  activeCity !== 'All'
                    ? `No events matched your filters in ${activeCity}. Try clearing filters or browsing all cities across India.`
                    : 'No events matched these filters. Try resetting your filter selection.'
                }
                ctaLabel="Reset Filters"
                onAction={resetFilters}
              />
              {activeCity !== 'All' && (
                <button
                  type="button"
                  onClick={switchToAllCities}
                  className="font-label text-label-md text-electric-purple hover:underline"
                >
                  Or view live events in All Cities →
                </button>
              )}
            </div>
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

      {/* Mobile 390px Filter Bottom Sheet */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 bg-deep-navy/60 flex items-end lg:hidden">
          <div className="bg-card-surface w-full rounded-t-xl p-md max-h-[85vh] overflow-y-auto flex flex-col gap-md">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-main-text">Filter Events</h2>
              <button
                type="button"
                aria-label="Close filters"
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
              Show {events.length} Event{events.length === 1 ? '' : 's'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

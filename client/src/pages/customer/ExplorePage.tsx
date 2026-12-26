import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity, CITIES } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { ActiveFilterChips, SortSelect } from '../../components/ui/DiscoveryControls';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { SavedSearchAlertBox } from '../../components/discovery/SavedSearchAlertBox';
import { formatInr } from '../../lib/format';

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

const MOOD_OPTIONS = ['Date Night', 'Family Friendly'];

const DATE_PRESETS = [
  { value: '', label: 'Any Date' },
  { value: 'TODAY', label: 'Today' },
  { value: 'TOMORROW', label: 'Tomorrow' },
  { value: 'THIS_WEEKEND', label: 'This Weekend' },
  { value: 'THIS_MONTH', label: 'This Month' },
];

const SORT_OPTIONS = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'soonest', label: 'Soonest First' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'rating', label: 'Highest Rated' },
];

interface FacetCounts {
  totalLive: number;
  byCity: Record<string, number>;
  byCategory: Record<string, number>;
  byMood: Record<string, number>;
  freeCount: number;
  verifiedCount: number;
}

const PAGE_SIZE = 9;

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const { city: ctxCity, setCity } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const citiesParam = params.get('cities') || '';
  const selectedCities = citiesParam
    ? citiesParam
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s !== 'All')
    : [];
  const urlCity = params.get('city');
  const activeCity =
    selectedCities.length > 0
      ? selectedCities[0]
      : urlCity && CITIES.includes(urlCity)
        ? urlCity
        : ctxCity;

  const category = params.get('category') || 'All';
  const mood = params.get('mood') || '';
  const timeBucket = params.get('timeBucket') || '';
  const dateFrom = params.get('dateFrom') || '';
  const dateTo = params.get('dateTo') || '';
  const priceMax = params.get('priceMax') || '';
  const allInPriceMax = params.get('allInPriceMax') || '';
  const priceMaxStrict = params.get('priceMaxStrict') === 'true' || Boolean(priceMax);
  const freeOnly = params.get('freeOnly') === 'true';
  const verifiedOnly = params.get('verifiedOnly') === 'true';
  const sort = params.get('sort') || 'recommended';
  const qParam = params.get('q') || '';

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [facetCounts, setFacetCounts] = useState<FacetCounts | null>(null);
  const [rankingExplanation, setRankingExplanation] = useState<string | null>(null);
  const [typoCorrectedFrom, setTypoCorrectedFrom] = useState<string | null>(null);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (selectedCities.length === 0 && urlCity && CITIES.includes(urlCity) && urlCity !== ctxCity) {
      setCity(urlCity, { manual: false });
    }
  }, [urlCity]);

  // Lock background scroll & support Escape close for mobile filter bottom sheet
  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileFiltersOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileFiltersOpen]);

  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(updates).forEach(([k, v]) => {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    });
    setVisibleCount(PAGE_SIZE);
    setParams(next);
  };

  const toggleMultiCity = (c: string) => {
    if (c === 'All') {
      setCity('All', { manual: true });
      updateParams({ city: 'All', cities: null });
      return;
    }
    const base = selectedCities.length > 0 ? selectedCities : activeCity !== 'All' ? [activeCity] : [];
    const exists = base.includes(c);
    const nextCities = exists ? base.filter((x) => x !== c) : [...base, c];
    if (nextCities.length === 0) {
      setCity('All', { manual: true });
      updateParams({ city: 'All', cities: null });
    } else if (nextCities.length === 1) {
      setCity(nextCities[0], { manual: true });
      updateParams({ city: nextCities[0], cities: null });
    } else {
      updateParams({ city: null, cities: nextCities.join(',') });
    }
  };

  const fetchEvents = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (selectedCities.length > 0) {
        qs.set('cities', selectedCities.join(','));
      } else if (activeCity && activeCity !== 'All') {
        qs.set('city', activeCity);
      }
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
      if (allInPriceMax) qs.set('allInPriceMax', allInPriceMax);
      if (freeOnly) qs.set('freeOnly', 'true');
      if (verifiedOnly) qs.set('verifiedOnly', 'true');
      qs.set('sort', sort);

      const [evRes, wishRes] = await Promise.all([
        apiFetch<{
          events: EventDoc[];
          facetCounts?: FacetCounts;
          rankingExplanation?: string | null;
          typoCorrectedFrom?: string | null;
        }>(`/events?${qs.toString()}`),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({ wishlistIds: [] }))
          : Promise.resolve({ wishlistIds: [] }),
      ]);
      setEvents(evRes.events);
      if (evRes.facetCounts) setFacetCounts(evRes.facetCounts);
      setRankingExplanation(evRes.rankingExplanation || null);
      setTypoCorrectedFrom(evRes.typoCorrectedFrom || null);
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
    citiesParam,
    activeCity,
    category,
    mood,
    timeBucket,
    dateFrom,
    dateTo,
    priceMax,
    allInPriceMax,
    priceMaxStrict,
    freeOnly,
    verifiedOnly,
    sort,
    qParam,
    user?.id,
  ]);

  const resetFilters = () => {
    const next = new URLSearchParams();
    if (selectedCities.length === 0 && activeCity && activeCity !== 'All') {
      next.set('city', activeCity);
    }
    setVisibleCount(PAGE_SIZE);
    setParams(next);
  };

  const switchToAllCities = () => {
    setCity('All', { manual: true });
    updateParams({ city: 'All', cities: null });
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

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (selectedCities.length > 0) {
    activeChips.push({
      key: 'cities',
      label: `Cities: ${selectedCities.join(', ')}`,
      onRemove: switchToAllCities,
    });
  }
  if (category !== 'All') {
    activeChips.push({
      key: 'category',
      label: category,
      onRemove: () => updateParams({ category: null }),
    });
  }
  if (mood) {
    activeChips.push({
      key: 'mood',
      label: `Mood: ${mood}`,
      onRemove: () => updateParams({ mood: null }),
    });
  }
  if (timeBucket && !dateFrom && !dateTo) {
    const label = DATE_PRESETS.find((d) => d.value === timeBucket)?.label || timeBucket;
    activeChips.push({
      key: 'date',
      label,
      onRemove: () => updateParams({ timeBucket: null }),
    });
  }
  if (dateFrom || dateTo) {
    activeChips.push({
      key: 'custom-date',
      label: `Dates: ${dateFrom || 'Any'} to ${dateTo || 'Any'}`,
      onRemove: () => updateParams({ dateFrom: null, dateTo: null }),
    });
  }
  if (freeOnly) {
    activeChips.push({
      key: 'free',
      label: 'Free Events',
      onRemove: () => updateParams({ freeOnly: null }),
    });
  }
  if (allInPriceMax) {
    activeChips.push({
      key: 'allInPriceMax',
      label: `All-in ≤ ${formatInr(Number(allInPriceMax))}`,
      onRemove: () => updateParams({ allInPriceMax: null }),
    });
  } else if (priceMax) {
    activeChips.push({
      key: 'priceMax',
      label: `Under ₹${priceMax}`,
      onRemove: () => updateParams({ priceMax: null, priceMaxStrict: null }),
    });
  }
  if (verifiedOnly) {
    activeChips.push({
      key: 'verifiedOnly',
      label: 'KYC Verified Only',
      onRemove: () => updateParams({ verifiedOnly: null }),
    });
  }
  if (qParam) {
    activeChips.push({
      key: 'q',
      label: `Search: "${qParam}"`,
      onRemove: () => updateParams({ q: null }),
    });
  }

  const sliderVal = allInPriceMax ? Number(allInPriceMax) : priceMax ? Number(priceMax) : 3000;
  const displayedEvents = events.slice(0, visibleCount);
  const scopeLabel =
    selectedCities.length > 0
      ? selectedCities.join(', ')
      : activeCity === 'All'
        ? 'India'
        : activeCity;

  const FilterPanel = (
    <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-md shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-headline text-title-md text-main-text">Filters</h2>
        <button
          type="button"
          onClick={resetFilters}
          className="font-label text-label-md text-purple-deep hover:underline"
        >
          Reset all
        </button>
      </div>

      {/* Multi-City Facets with Live Counts */}
      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-secondary-text">
          Cities (multi-select)
        </span>
        <div className="flex flex-wrap gap-xs">
          {CITIES.map((c) => {
            const isSelected =
              c === 'All'
                ? selectedCities.length === 0 && activeCity === 'All'
                : selectedCities.includes(c) || (selectedCities.length === 0 && activeCity === c);
            const cnt =
              c === 'All' ? facetCounts?.totalLive : facetCounts?.byCity?.[c] ?? undefined;
            return (
              <button
                key={c}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleMultiCity(c)}
                className={`min-h-[38px] px-sm rounded-full font-label text-label-sm inline-flex items-center gap-micro transition ${
                  isSelected
                    ? 'bg-deep-navy text-card-surface'
                    : 'bg-page-bg text-main-text border border-border-line hover:border-electric-purple'
                }`}
              >
                <span>{c === 'All' ? 'All Cities' : c}</span>
                {cnt !== undefined && (
                  <span className="opacity-80 tabular-nums">({cnt})</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Date Presets + Calendar */}
      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-secondary-text">Date</span>
        <div className="flex flex-wrap gap-xs">
          {DATE_PRESETS.map((d) => (
            <button
              key={d.value || 'ANY'}
              type="button"
              onClick={() => updateParams({ timeBucket: d.value || null, dateFrom: null, dateTo: null })}
              className={`min-h-[36px] px-sm rounded-full font-label text-label-sm transition ${
                (timeBucket || '') === d.value && !dateFrom && !dateTo
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-page-bg text-main-text border border-border-line hover:border-electric-purple'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-xs pt-micro">
          <label className="flex flex-col gap-micro font-label text-label-sm text-secondary-text">
            From
            <input
              type="date"
              aria-label="Filter from date"
              value={dateFrom}
              onChange={(e) => updateParams({ dateFrom: e.target.value || null, timeBucket: null })}
              className="min-h-[40px] rounded-md border border-border-line bg-page-bg px-xs text-label-sm text-main-text"
            />
          </label>
          <label className="flex flex-col gap-micro font-label text-label-sm text-secondary-text">
            To
            <input
              type="date"
              aria-label="Filter to date"
              value={dateTo}
              onChange={(e) => updateParams({ dateTo: e.target.value || null, timeBucket: null })}
              className="min-h-[40px] rounded-md border border-border-line bg-page-bg px-xs text-label-sm text-main-text"
            />
          </label>
        </div>
      </div>

      {/* Category Facets with Live Counts */}
      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-secondary-text">Category</span>
        <div className="flex flex-col gap-micro">
          {CATEGORIES.map((cat) => {
            const cnt =
              cat === 'All' ? facetCounts?.totalLive : facetCounts?.byCategory?.[cat] ?? 0;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => updateParams({ category: cat === 'All' ? null : cat })}
                className={`min-h-[40px] px-sm rounded-md text-left font-label text-label-md flex items-center justify-between transition ${
                  category === cat
                    ? 'bg-purple-light text-purple-deep'
                    : 'text-main-text hover:bg-page-bg'
                }`}
              >
                <span>{cat}</span>
                <span className="tabular-nums text-label-sm opacity-80">
                  {facetCounts ? cnt : ''}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mood Facets */}
      <div className="flex flex-col gap-xs">
        <span className="font-label text-label-sm uppercase text-secondary-text">Mood</span>
        <div className="flex flex-wrap gap-xs">
          {MOOD_OPTIONS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => updateParams({ mood: mood === m ? null : m })}
              className={`min-h-[36px] px-sm rounded-full font-label text-label-sm inline-flex items-center gap-micro transition ${
                mood === m
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-page-bg text-main-text border border-border-line hover:border-electric-purple'
              }`}
            >
              <span>{m}</span>
              {facetCounts?.byMood?.[m] !== undefined && (
                <span className="opacity-80 tabular-nums">({facetCounts.byMood[m]})</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* All-In Budget Slider + Quick Caps */}
      <div className="flex flex-col gap-xs">
        <div className="flex items-center justify-between">
          <span className="font-label text-label-sm uppercase text-secondary-text">
            All-In Price Cap
          </span>
          <span className="font-label text-label-sm text-main-text tabular-nums">
            {sliderVal >= 3000 ? 'Any price' : `≤ ${formatInr(sliderVal)}`}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={3000}
          step={100}
          aria-label="Maximum all-in ticket price"
          value={Math.min(3000, sliderVal)}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= 3000) {
              updateParams({ allInPriceMax: null, priceMax: null, priceMaxStrict: null, freeOnly: null });
            } else if (v === 0) {
              updateParams({ freeOnly: 'true', allInPriceMax: null, priceMax: null, priceMaxStrict: null });
            } else {
              updateParams({ allInPriceMax: String(v), freeOnly: null, priceMax: null, priceMaxStrict: null });
            }
          }}
          className="w-full accent-electric-purple"
        />
        <label className="flex items-center justify-between gap-xs font-body text-body-md cursor-pointer pt-micro">
          <span className="flex items-center gap-xs">
            <input
              type="checkbox"
              checked={freeOnly}
              onChange={(e) =>
                updateParams({
                  freeOnly: e.target.checked ? 'true' : null,
                  allInPriceMax: null,
                  priceMax: null,
                })
              }
              className="rounded text-electric-purple"
            />
            Free Events Only
          </span>
          {facetCounts && (
            <span className="font-label text-label-sm text-secondary-text tabular-nums">
              {facetCounts.freeCount}
            </span>
          )}
        </label>
        <div className="flex flex-wrap gap-xs pt-micro">
          {['499', '799', '1000', '2000'].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() =>
                allInPriceMax === p
                  ? updateParams({ allInPriceMax: null })
                  : updateParams({ allInPriceMax: p, priceMax: null, priceMaxStrict: null, freeOnly: null })
              }
              className={`min-h-[36px] px-sm rounded-full font-label text-label-sm tabular-nums ${
                allInPriceMax === p
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-page-bg border border-border-line text-main-text hover:border-electric-purple'
              }`}
            >
              ≤ ₹{p}
            </button>
          ))}
        </div>
      </div>

      {/* Verified Organizer Toggle */}
      <label className="flex items-center justify-between gap-xs pt-xs border-t border-border-line font-body text-body-md cursor-pointer">
        <span className="flex items-center gap-xs">
          <input
            type="checkbox"
            checked={verifiedOnly}
            onChange={(e) => updateParams({ verifiedOnly: e.target.checked ? 'true' : null })}
            className="rounded text-electric-purple"
          />
          KYC Verified Organizers
        </span>
        {facetCounts && (
          <span className="font-label text-label-sm text-secondary-text tabular-nums">
            {facetCounts.verifiedCount}
          </span>
        )}
      </label>
    </div>
  );

  return (
    <div className="eg-page-enter">
      {/* Premium Midnight Explore Hero + Quick Category Rail */}
      <section className="relative overflow-hidden bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/3 h-64 w-64 rounded-full bg-electric-purple/20 blur-3xl"
        />
        <div className="relative max-w-container-max mx-auto px-sm md:px-md py-lg flex flex-col gap-md">
          <div className="flex flex-wrap items-end justify-between gap-sm">
            <div>
              <span className="px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase inline-block">
                Explore Live Events
              </span>
              <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-card-surface mt-xs min-h-[36px] flex items-center">
                {loading ? (
                  <span className="inline-block w-48 h-7 rounded bg-card-surface/20 animate-pulse" />
                ) : (
                  <span className="tabular-nums">
                    {events.length} event{events.length === 1 ? '' : 's'} in {scopeLabel}
                  </span>
                )}
              </h1>
              <p className="font-body text-body-md text-purple-light mt-micro">
                {rankingExplanation || 'Verified live events with upfront all-in pricing & instant QR passes'}
              </p>
            </div>
          </div>

          {/* Horizontal Quick Category Navigation Rail */}
          <div
            role="tablist"
            aria-label="Filter by category"
            className="flex items-center gap-xs overflow-x-auto pb-micro"
          >
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              const count =
                cat === 'All'
                  ? facetCounts?.totalLive
                  : facetCounts?.byCategory?.[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => updateParams({ category: cat === 'All' ? null : cat })}
                  className={`min-h-[44px] px-sm rounded-full font-label text-label-sm whitespace-nowrap shrink-0 inline-flex items-center gap-micro border transition-all duration-150 motion-reduce:transition-none ${
                    active
                      ? 'bg-vibrant-orange text-deep-navy border-vibrant-orange shadow-sm'
                      : 'bg-card-surface/10 text-card-surface border-card-surface/15 hover:bg-card-surface/20'
                  }`}
                >
                  <span>{cat}</span>
                  {typeof count === 'number' && (
                    <span className="opacity-80 tabular-nums">({count})</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md py-lg flex flex-col gap-lg">
        {/* Toolbar: Mobile Filters + Sort + Grid/List */}
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div className="flex flex-wrap items-center gap-xs">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              className="lg:hidden min-h-[44px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md inline-flex items-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                tune
              </span>
              Filters{activeChips.length > 0 ? ` (${activeChips.length})` : ''}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-xs">
            <SortSelect
              value={sort}
              onChange={(next) => updateParams({ sort: next === 'recommended' ? null : next })}
              options={SORT_OPTIONS}
            />

            <div
              role="group"
              aria-label="Result view mode"
              className="hidden sm:inline-flex rounded-md border border-border-line bg-card-surface p-0.5"
            >
              <button
                type="button"
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
                className={`min-w-[44px] min-h-[44px] rounded-sm inline-flex items-center justify-center transition ${
                  viewMode === 'grid' ? 'bg-deep-navy text-card-surface' : 'text-secondary-text hover:text-main-text'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  grid_view
                </span>
              </button>
              <button
                type="button"
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={`min-w-[44px] min-h-[44px] rounded-sm inline-flex items-center justify-center transition ${
                  viewMode === 'list' ? 'bg-deep-navy text-card-surface' : 'text-secondary-text hover:text-main-text'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  view_list
                </span>
              </button>
            </div>
          </div>
        </div>

      {/* Active removable filter chips */}
      <ActiveFilterChips chips={activeChips} onClearAll={resetFilters} />

      {typoCorrectedFrom && !loading && (
        <div className="bg-purple-light/60 border border-electric-purple/25 rounded-md px-md py-sm font-body text-body-md text-main-text">
          Showing closest matches for <span className="font-semibold">"{typoCorrectedFrom}"</span>.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-md items-start">
        <aside className="hidden lg:block lg:col-span-3 sticky top-24">{FilterPanel}</aside>

        <div className="lg:col-span-9 flex flex-col gap-md">
          {error && <ErrorRetry message={error} onRetry={fetchEvents} />}
          {loading ? (
            <CardSkeleton count={6} />
          ) : events.length === 0 ? (
            <div className="flex flex-col gap-md">
              <EmptyState
                icon="event_busy"
                title="No matching events found"
                message={
                  activeCity !== 'All'
                    ? `No events matched your filters in ${scopeLabel}. Try widening your city, date, or budget.`
                    : 'No events matched these filters. Try resetting your filter selection.'
                }
                ctaLabel="Reset Filters"
                onAction={resetFilters}
              />
              <div className="flex flex-wrap items-center justify-center gap-xs">
                {activeCity !== 'All' && (
                  <button
                    type="button"
                    onClick={switchToAllCities}
                    className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface font-label text-label-md text-purple-deep hover:border-electric-purple"
                  >
                    Browse All Cities
                  </button>
                )}
                {timeBucket && (
                  <button
                    type="button"
                    onClick={() => updateParams({ timeBucket: null })}
                    className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface font-label text-label-md text-main-text hover:border-electric-purple"
                  >
                    Clear Date Filter
                  </button>
                )}
                {(priceMax || allInPriceMax) && (
                  <button
                    type="button"
                    onClick={() =>
                      updateParams({ priceMax: null, allInPriceMax: null, priceMaxStrict: null })
                    }
                    className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface font-label text-label-md text-main-text hover:border-electric-purple"
                  >
                    Remove Price Cap
                  </button>
                )}
              </div>
              <SavedSearchAlertBox
                city={activeCity}
                category={category}
                mood={mood || null}
                queryText={qParam || null}
                maxPriceInr={allInPriceMax ? Number(allInPriceMax) : priceMax ? Number(priceMax) : null}
                defaultEmail={user?.email}
                heading={`Get notified when matching ${category !== 'All' ? category : 'live'} events launch`}
              />
            </div>
          ) : (
            <>
              <div
                className={
                  viewMode === 'list'
                    ? 'flex flex-col gap-md'
                    : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-md items-stretch'
                }
              >
                {displayedEvents.map((ev) => (
                  <EventCard
                    key={ev._id}
                    event={ev}
                    variant={viewMode === 'list' ? 'list' : 'poster'}
                    wishlisted={wishlistIds.includes(ev._id)}
                    onToggleWishlist={handleToggleWishlist}
                  />
                ))}
              </div>

              {events.length > visibleCount && (
                <div className="flex flex-col items-center gap-xs pt-sm">
                  <span className="font-label text-label-sm text-secondary-text tabular-nums">
                    Showing {displayedEvents.length} of {events.length} events
                  </span>
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="min-h-[44px] px-lg rounded-md border border-border-line bg-card-surface font-label text-label-md text-main-text hover:border-electric-purple active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none"
                  >
                    Load More Events
                  </button>
                </div>
              )}

              {events.length <= 2 && activeCity !== 'All' && (
                <SavedSearchAlertBox
                  city={activeCity}
                  category={category}
                  mood={mood || null}
                  queryText={qParam || null}
                  maxPriceInr={allInPriceMax ? Number(allInPriceMax) : priceMax ? Number(priceMax) : null}
                  defaultEmail={user?.email}
                  compact
                  heading={`Want more options in ${activeCity}?`}
                  description="We will notify you when new matching shows are approved in your city."
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Bottom Sheet */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 bg-deep-navy/60 flex items-end lg:hidden"
          onClick={() => setMobileFiltersOpen(false)}
        >
          <div
            className="bg-card-surface w-full rounded-t-xl p-md max-h-[85vh] overflow-y-auto flex flex-col gap-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-main-text">Filter Events</h2>
              <button
                type="button"
                aria-label="Close filters"
                onClick={() => setMobileFiltersOpen(false)}
                className="w-[44px] h-[44px] rounded-full bg-page-bg inline-flex items-center justify-center"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            {FilterPanel}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:bg-purple-deep transition sticky bottom-0"
            >
              Show {events.length} Event{events.length === 1 ? '' : 's'}
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

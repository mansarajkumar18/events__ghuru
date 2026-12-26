import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity, CITIES } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { ActiveFilterChips, SortSelect } from '../../components/ui/DiscoveryControls';
import {
  SearchAutocompleteInput,
  recordRecentSearch,
} from '../../components/ui/SearchAutocompleteInput';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { SavedSearchAlertBox } from '../../components/discovery/SavedSearchAlertBox';
import { parseNaturalSearchQuery } from '../../lib/naturalSearch';

const QUICK_SEARCHES = ['Anirudh', 'Comedy', 'Food Truck', 'IPL', 'Pottery', 'AI Summit'];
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
const SORT_OPTIONS = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'soonest', label: 'Soonest First' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'rating', label: 'Highest Rated' },
];

export function SearchResultsPage() {
  const [params, setParams] = useSearchParams();
  const { city: ctxCity, setCity } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const urlQ = params.get('q') || '';
  const urlCity = params.get('city');
  const activeCity = urlCity && CITIES.includes(urlCity) ? urlCity : ctxCity;
  const activeCategory = params.get('category') || 'All';
  const activeMood = params.get('mood') || '';
  const activeBucket = params.get('timeBucket') || '';
  const activePriceMax = params.get('priceMax') || '';
  const activeAllInMax = params.get('allInPriceMax') || '';
  const activeFreeOnly = params.get('freeOnly') === 'true';
  const activeSort = params.get('sort') || 'recommended';

  const [queryInput, setQueryInput] = useState(urlQ);
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [typoCorrectedFrom, setTypoCorrectedFrom] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setQueryInput(urlQ);
  }, [urlQ]);

  useEffect(() => {
    if (urlCity && CITIES.includes(urlCity) && urlCity !== ctxCity) {
      setCity(urlCity, { manual: false });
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

  const runSearch = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (urlQ.trim()) qs.set('q', urlQ.trim());
      if (activeCity && activeCity !== 'All') qs.set('city', activeCity);
      if (activeCategory && activeCategory !== 'All') qs.set('category', activeCategory);
      if (activeMood) qs.set('mood', activeMood);
      if (activeBucket) qs.set('timeBucket', activeBucket);
      if (activeFreeOnly) qs.set('freeOnly', 'true');
      if (activePriceMax) {
        qs.set('priceMax', activePriceMax);
        qs.set('priceMaxStrict', 'true');
      }
      if (activeAllInMax) qs.set('allInPriceMax', activeAllInMax);
      if (activeSort) qs.set('sort', activeSort);

      const [res, wishRes] = await Promise.all([
        apiFetch<{ events: EventDoc[]; typoCorrectedFrom?: string | null }>(
          `/events?${qs.toString()}`
        ),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({ wishlistIds: [] }))
          : Promise.resolve({ wishlistIds: [] }),
      ]);
      setEvents(res.events);
      setTypoCorrectedFrom(res.typoCorrectedFrom || null);
      setWishlistIds(wishRes.wishlistIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search events');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch();
  }, [
    urlQ,
    activeCity,
    activeCategory,
    activeMood,
    activeBucket,
    activePriceMax,
    activeAllInMax,
    activeFreeOnly,
    activeSort,
    user?.id,
  ]);

  const applyNaturalSearch = (rawTerm: string) => {
    const clean = rawTerm.trim();
    if (clean) recordRecentSearch(clean);
    const parsed = parseNaturalSearchQuery(clean);
    if (parsed.hasStructuredIntent) {
      updateParams({
        q: parsed.cleanKeyword || null,
        city: parsed.city || activeCity,
        category: parsed.category || null,
        mood: parsed.mood || null,
        timeBucket: parsed.timeBucket || null,
        freeOnly: parsed.freeOnly ? 'true' : null,
        priceMax: parsed.priceMax !== undefined ? String(parsed.priceMax) : null,
        priceMaxStrict: parsed.priceMaxStrict ? 'true' : null,
      });
      if (parsed.city) setCity(parsed.city, { manual: true });
      return;
    }
    updateParams({ q: clean || null });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    applyNaturalSearch(queryInput);
  };

  const handlePickSuggestion = (term: string) => {
    setQueryInput(term);
    applyNaturalSearch(term);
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

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (urlQ) {
      chips.push({
        key: 'q',
        label: `"${urlQ}"`,
        onRemove: () => {
          setQueryInput('');
          updateParams({ q: null });
        },
      });
    }
    if (activeCategory !== 'All') {
      chips.push({
        key: 'category',
        label: activeCategory,
        onRemove: () => updateParams({ category: null }),
      });
    }
    if (activeMood) {
      chips.push({
        key: 'mood',
        label: activeMood,
        onRemove: () => updateParams({ mood: null }),
      });
    }
    if (activeBucket) {
      chips.push({
        key: 'timeBucket',
        label:
          activeBucket === 'THIS_WEEKEND'
            ? 'This Weekend'
            : activeBucket === 'TODAY'
              ? 'Today / Tonight'
              : activeBucket === 'TOMORROW'
                ? 'Tomorrow'
                : activeBucket,
        onRemove: () => updateParams({ timeBucket: null }),
      });
    }
    if (activeFreeOnly) {
      chips.push({
        key: 'freeOnly',
        label: 'Free Events',
        onRemove: () => updateParams({ freeOnly: null }),
      });
    }
    if (activePriceMax) {
      chips.push({
        key: 'priceMax',
        label: `Under ₹${activePriceMax}`,
        onRemove: () => updateParams({ priceMax: null, priceMaxStrict: null }),
      });
    }
    if (activeAllInMax) {
      chips.push({
        key: 'allInPriceMax',
        label: `All-in ≤ ₹${activeAllInMax}`,
        onRemove: () => updateParams({ allInPriceMax: null }),
      });
    }
    return chips;
  }, [urlQ, activeCategory, activeMood, activeBucket, activeFreeOnly, activePriceMax, activeAllInMax]);

  return (
    <div className="eg-page-enter">
      {/* Premium Midnight Search Hero (Phase 1–7 Consistency) */}
      <section className="relative overflow-hidden bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-1/4 h-64 w-64 rounded-full bg-electric-purple/20 blur-3xl"
        />
        <div className="relative max-w-container-max mx-auto px-sm md:px-md py-lg lg:py-xl flex flex-col gap-md">
          <div>
            <span className="px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase inline-block">
              Smart Event Search
            </span>
            <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-card-surface mt-xs">
              Search Events in {activeCity === 'All' ? 'India' : activeCity}
            </h1>
            <p className="font-body text-body-md text-purple-light mt-micro">
              Find live experiences by event name, artist, venue, mood, or budget.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-xs max-w-3xl">
            <div className="flex-1 flex items-center gap-xs bg-card-surface text-main-text border border-border-line rounded-md px-sm h-[52px] min-w-0 shadow-md focus-within:ring-2 focus-within:ring-electric-purple">
              <span className="material-symbols-outlined text-secondary-text shrink-0" aria-hidden="true">
                search
              </span>
              <SearchAutocompleteInput
                value={queryInput}
                onChange={setQueryInput}
                city={activeCity}
                placeholder="Search events, artists, venues or locations..."
                onPickQuery={handlePickSuggestion}
              />
              {queryInput && (
                <button
                  type="button"
                  aria-label="Clear search text"
                  onClick={() => {
                    setQueryInput('');
                    updateParams({ q: null });
                  }}
                  className="w-8 h-8 rounded-full text-secondary-text hover:bg-page-bg inline-flex items-center justify-center shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    close
                  </span>
                </button>
              )}
            </div>
            <button
              type="submit"
              className="min-h-[52px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95 active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none shrink-0 shadow-md"
            >
              Search
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-light">Popular:</span>
            {QUICK_SEARCHES.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => handlePickSuggestion(term)}
                className="min-h-[44px] px-sm rounded-full bg-card-surface/10 border border-card-surface/15 text-card-surface font-label text-label-sm hover:bg-card-surface/20 transition-colors motion-reduce:transition-none"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md py-lg flex flex-col gap-lg">
        {/* Clean Filter & Sort Bar (100% Backend-Supported Query Params) */}
        <div className="bg-card-surface border border-border-line rounded-lg p-sm flex flex-wrap items-center gap-xs shadow-sm">
          <select
            aria-label="Filter by city"
            value={activeCity}
            onChange={(e) => {
              const nextCity = e.target.value;
              setCity(nextCity, { manual: true });
              updateParams({ city: nextCity === 'All' ? 'All' : nextCity });
            }}
            className="min-h-[44px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md text-main-text"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Cities' : c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={activeCategory}
            onChange={(e) =>
              updateParams({ category: e.target.value === 'All' ? null : e.target.value })
            }
            className="min-h-[44px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md text-main-text"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date"
            value={activeBucket}
            onChange={(e) => updateParams({ timeBucket: e.target.value || null })}
            className="min-h-[44px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md text-main-text"
          >
            <option value="">Any Date</option>
            <option value="TODAY">Today / Tonight</option>
            <option value="TOMORROW">Tomorrow</option>
            <option value="THIS_WEEKEND">This Weekend</option>
            <option value="THIS_MONTH">This Month</option>
          </select>

          <select
            aria-label="Filter by max price"
            value={activeFreeOnly ? 'FREE' : activeAllInMax}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'FREE') {
                updateParams({ freeOnly: 'true', allInPriceMax: null, priceMax: null, priceMaxStrict: null });
              } else {
                updateParams({ freeOnly: null, allInPriceMax: val || null, priceMax: null, priceMaxStrict: null });
              }
            }}
            className="min-h-[44px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md text-main-text"
          >
            <option value="">Any Price</option>
            <option value="FREE">Free Events</option>
            <option value="499">All-in ≤ ₹499</option>
            <option value="999">All-in ≤ ₹999</option>
            <option value="1999">All-in ≤ ₹1,999</option>
          </select>

          <div className="sm:ml-auto">
            <SortSelect
              value={activeSort}
              onChange={(next) => updateParams({ sort: next === 'recommended' ? null : next })}
              options={SORT_OPTIONS}
            />
          </div>
        </div>

        <ActiveFilterChips
          chips={activeChips}
          onClearAll={() => {
            setQueryInput('');
            setParams(activeCity !== 'All' ? { city: activeCity } : {});
          }}
        />

      {typoCorrectedFrom && !loading && (
        <div className="bg-purple-light/60 border border-electric-purple/25 rounded-md px-md py-sm font-body text-body-md text-main-text">
          No exact matches for <span className="font-semibold">"{typoCorrectedFrom}"</span> — showing closest matches in{' '}
          <span className="font-semibold">{activeCity === 'All' ? 'India' : activeCity}</span>.
        </div>
      )}

      <h2 className="font-headline text-headline-md text-main-text tabular-nums min-h-[32px] flex items-center">
        {loading ? (
          <span className="inline-block w-44 h-6 rounded bg-border-line animate-pulse" />
        ) : (
          `${events.length} matching event${events.length === 1 ? '' : 's'}${
            activeCity !== 'All' ? ` in ${activeCity}` : ''
          }`
        )}
      </h2>

      {error && <ErrorRetry message={error} onRetry={runSearch} />}

      {loading ? (
        <CardSkeleton count={3} />
      ) : events.length === 0 ? (
        <div className="flex flex-col gap-md">
          <EmptyState
            icon="search_off"
            title="No matching events found"
            message={
              activeCity !== 'All'
                ? `We couldn't find live matches${urlQ ? ` for "${urlQ}"` : ''} in ${activeCity}. Try clearing filters or searching across India.`
                : `We couldn't find live matches${urlQ ? ` for "${urlQ}"` : ''}. Save an alert below and we will notify you first.`
            }
            ctaLabel="Clear Search & Filters"
            onAction={() => {
              setQueryInput('');
              setParams(activeCity !== 'All' ? { city: activeCity } : {});
            }}
          />
          <div className="flex flex-wrap items-center justify-center gap-xs">
            {activeCity !== 'All' && (
              <button
                type="button"
                onClick={() => {
                  setCity('All', { manual: true });
                  updateParams({ city: 'All' });
                }}
                className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface font-label text-label-md text-purple-deep hover:border-electric-purple"
              >
                Search Across All Cities →
              </button>
            )}
            {activeBucket && (
              <button
                type="button"
                onClick={() => updateParams({ timeBucket: null })}
                className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface font-label text-label-md text-main-text hover:border-electric-purple"
              >
                Try Any Date
              </button>
            )}
          </div>
          <SavedSearchAlertBox
            city={activeCity}
            category={activeCategory}
            mood={activeMood || null}
            queryText={urlQ || null}
            maxPriceInr={activeAllInMax ? Number(activeAllInMax) : activePriceMax ? Number(activePriceMax) : null}
            defaultEmail={user?.email}
            heading="Capture this demand — notify me when live"
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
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
  );
}

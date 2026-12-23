import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity, CITIES } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import {
  SearchAutocompleteInput,
  recordRecentSearch,
} from '../../components/ui/SearchAutocompleteInput';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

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
  const activeBucket = params.get('timeBucket') || '';
  const activeSort = params.get('sort') || 'popular';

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

  const runSearch = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (urlQ.trim()) qs.set('q', urlQ.trim());
      if (activeCity && activeCity !== 'All') qs.set('city', activeCity);
      if (activeCategory && activeCategory !== 'All') qs.set('category', activeCategory);
      if (activeBucket) qs.set('timeBucket', activeBucket);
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
  }, [urlQ, activeCity, activeCategory, activeBucket, activeSort, user?.id]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const term = queryInput.trim();
    if (term) recordRecentSearch(term);
    updateParams({ q: term || null });
  };

  const handlePickSuggestion = (term: string) => {
    recordRecentSearch(term);
    setQueryInput(term);
    updateParams({ q: term });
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
  if (urlQ) {
    activeChips.push({
      key: 'q',
      label: `"${urlQ}"`,
      onClear: () => {
        setQueryInput('');
        updateParams({ q: null });
      },
    });
  }
  if (activeCategory !== 'All') {
    activeChips.push({
      key: 'category',
      label: activeCategory,
      onClear: () => updateParams({ category: null }),
    });
  }
  if (activeBucket) {
    activeChips.push({
      key: 'timeBucket',
      label:
        activeBucket === 'THIS_WEEKEND'
          ? 'This Weekend'
          : activeBucket === 'TODAY'
            ? 'Today'
            : activeBucket === 'TOMORROW'
              ? 'Tomorrow'
              : activeBucket,
      onClear: () => updateParams({ timeBucket: null }),
    });
  }

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div className="flex flex-col gap-sm">
        <h1 className="font-headline text-headline-lg text-main-text">
          Search Events in {activeCity === 'All' ? 'India' : activeCity}
        </h1>
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-xs max-w-3xl">
          <div className="flex-1 flex items-center gap-xs bg-card-surface border border-border-line rounded-md px-sm h-[52px] min-w-0">
            <span className="material-symbols-outlined text-muted-text shrink-0" aria-hidden="true">
              search
            </span>
            <SearchAutocompleteInput
              value={queryInput}
              onChange={setQueryInput}
              city={activeCity}
              placeholder="Search artists, venues, categories, neighborhoods..."
              onPickQuery={handlePickSuggestion}
            />
          </div>
          <button
            type="submit"
            className="min-h-[52px] px-lg rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition shrink-0"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-xs">
          <span className="font-label text-label-sm uppercase text-muted-text">Popular:</span>
          {QUICK_SEARCHES.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => handlePickSuggestion(term)}
              className="min-h-[36px] px-sm rounded-full bg-card-surface border border-border-line font-label text-label-md hover:border-electric-purple"
            >
              {term}
            </button>
          ))}
        </div>

        {/* Inline Filters: Category, Date, Sort */}
        <div className="flex flex-wrap items-center gap-xs pt-xs">
          <select
            aria-label="Filter by category"
            value={activeCategory}
            onChange={(e) =>
              updateParams({ category: e.target.value === 'All' ? null : e.target.value })
            }
            className="min-h-[40px] px-sm rounded-md bg-card-surface border border-border-line font-label text-label-md text-main-text"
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
            className="min-h-[40px] px-sm rounded-md bg-card-surface border border-border-line font-label text-label-md text-main-text"
          >
            <option value="">Any Date</option>
            <option value="TODAY">Today / Tonight</option>
            <option value="TOMORROW">Tomorrow</option>
            <option value="THIS_WEEKEND">This Weekend</option>
            <option value="THIS_MONTH">This Month</option>
          </select>

          <select
            aria-label="Sort search results"
            value={activeSort}
            onChange={(e) =>
              updateParams({ sort: e.target.value === 'popular' ? null : e.target.value })
            }
            className="min-h-[40px] px-sm rounded-md bg-card-surface border border-border-line font-label text-label-md text-main-text"
          >
            <option value="popular">Most Popular</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="rating">Highest Rated</option>
          </select>
        </div>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-xs">
            <span className="font-label text-label-sm uppercase text-muted-text">Active:</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                aria-label={`Remove ${chip.label}`}
                className="min-h-[34px] pl-sm pr-xs rounded-full bg-purple-light text-electric-purple font-label text-label-sm inline-flex items-center gap-micro"
              >
                <span>{chip.label}</span>
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  close
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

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
        <div className="flex flex-col items-center gap-sm">
          <EmptyState
            icon="search_off"
            title="No matching events found"
            message={
              activeCity !== 'All'
                ? `We couldn't find live matches${urlQ ? ` for "${urlQ}"` : ''} in ${activeCity}. Try clearing search filters or browsing All Cities.`
                : `We couldn't find live matches${urlQ ? ` for "${urlQ}"` : ''}. Try another keyword or browse upcoming shows.`
            }
            ctaLabel="Clear Search & Filters"
            onAction={() => {
              setQueryInput('');
              setParams(activeCity !== 'All' ? { city: activeCity } : {});
            }}
          />
          {activeCity !== 'All' && (
            <button
              type="button"
              onClick={() => {
                setCity('All');
                updateParams({ city: 'All' });
              }}
              className="font-label text-label-md text-electric-purple hover:underline"
            >
              Search across All Cities in India →
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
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
  );
}

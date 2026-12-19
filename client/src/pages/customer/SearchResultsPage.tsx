import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { CardSkeleton, EmptyState } from '../../components/ui/StateViews';

const QUICK_SEARCHES = ['Anirudh', 'Comedy', 'Food Truck', 'IPL', 'Pottery', 'AI Summit'];

export function SearchResultsPage() {
  const [params, setParams] = useSearchParams();
  const { city } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [query, setQuery] = useState(params.get('q') || '');
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const runSearch = async (qVal: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (qVal.trim()) qs.set('q', qVal.trim());
      const activeCity = params.get('city') || city;
      if (activeCity && activeCity !== 'All' && !qVal.trim()) qs.set('city', activeCity);
      const timeBucket = params.get('timeBucket');
      if (timeBucket) qs.set('timeBucket', timeBucket);

      const res = await apiFetch<{ events: EventDoc[] }>(`/events?${qs.toString()}`);
      setEvents(res.events);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch(query);
  }, [params.toString()]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (query.trim()) next.set('q', query.trim());
    setParams(next);
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div className="flex flex-col gap-sm">
        <h1 className="font-headline text-headline-lg text-main-text">
          Search Events in {city === 'All' ? 'India' : city}
        </h1>
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-xs max-w-2xl">
          <div className="flex-1 flex items-center gap-xs bg-card-surface border border-border-line rounded-md px-sm h-[52px]">
            <span className="material-symbols-outlined text-muted-text">search</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search artists, venues, categories, neighborhoods..."
              className="w-full border-0 bg-transparent text-body-md focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="min-h-[52px] px-lg rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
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
              onClick={() => {
                setQuery(term);
                setParams({ q: term });
              }}
              className="min-h-[36px] px-sm rounded-full bg-card-surface border border-border-line font-label text-label-md hover:border-electric-purple"
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      <h2 className="font-headline text-headline-md text-main-text tabular-nums min-h-[32px] flex items-center">
        {loading ? (
          <span className="inline-block w-44 h-6 rounded bg-border-line animate-pulse" />
        ) : (
          `${events.length} matching event${events.length === 1 ? '' : 's'}`
        )}
      </h2>

      {loading ? (
        <CardSkeleton count={3} />
      ) : events.length === 0 ? (
        <EmptyState
          icon="search_off"
          title="No events found — try this weekend instead"
          message={`We couldn't find live matches for "${query}". Explore all upcoming weekend experiences across India.`}
          ctaLabel="Browse All Events"
          onAction={() => {
            setQuery('');
            setParams({});
          }}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
          {events.map((ev) => (
            <EventCard
              key={ev._id}
              event={ev}
              onToggleWishlist={
                user
                  ? undefined
                  : () => navigate('/login')
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

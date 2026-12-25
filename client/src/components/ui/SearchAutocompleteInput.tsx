import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { parseNaturalSearchQuery, type ParsedNaturalQuery } from '../../lib/naturalSearch';

interface SuggestionEvent {
  id: string;
  slug: string;
  title: string;
  category: string;
  city: string;
  venueName: string;
  minPriceInr: number;
}

interface SuggestionsResponse {
  suggestions: SuggestionEvent[];
  categories: string[];
  venues?: string[];
  organizers?: string[];
  trending: Array<{ id: string; slug: string; title: string; category: string; city: string }>;
  typoCorrected?: boolean;
  parsedIntent?: ParsedNaturalQuery | null;
}

const RECENT_KEY = 'eg_recent_searches';

export function recordRecentSearch(term: string) {
  const clean = term.trim();
  if (!clean || clean.length < 2) return;
  try {
    const prev: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

export function getRecentSearches(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function SearchAutocompleteInput({
  value,
  onChange,
  city,
  placeholder = 'Search artists, venues, comedy, food...',
  onPickQuery,
  inputClassName = 'w-full border-0 bg-transparent text-body-md text-main-text placeholder:text-muted-text focus:outline-none p-0',
}: {
  value: string;
  onChange: (val: string) => void;
  city?: string;
  placeholder?: string;
  onPickQuery: (term: string) => void;
  inputClassName?: string;
}) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [recent, setRecent] = useState<string[]>(() => getRecentSearches());

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => {
      const qs = new URLSearchParams();
      if (value.trim()) qs.set('q', value.trim());
      if (city && city !== 'All') qs.set('city', city);
      apiFetch<SuggestionsResponse>(`/events/suggestions?${qs.toString()}`)
        .then(setData)
        .catch(() => setData(null));
    }, 160);
    return () => clearTimeout(handle);
  }, [value, city, open]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const hasTyped = value.trim().length > 0;
  const parsedPreview = useMemo(() => parseNaturalSearchQuery(value), [value]);
  const showPanel =
    open &&
    Boolean(
      (recent.length > 0 && !hasTyped) ||
        parsedPreview.hasStructuredIntent ||
        (data && (data.suggestions.length > 0 || data.trending.length > 0 || data.categories.length > 0))
    );

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <input
        type="search"
        value={value}
        onFocus={() => {
          setRecent(getRecentSearches());
          setOpen(true);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        placeholder={placeholder}
        aria-label="Search events"
        aria-autocomplete="list"
        className={inputClassName}
      />

      {showPanel && (
        <div className="absolute left-0 right-0 top-[calc(100%+10px)] bg-card-surface text-main-text border border-border-line rounded-lg shadow-xl z-50 overflow-hidden max-h-[360px] overflow-y-auto">
          {hasTyped && parsedPreview.hasStructuredIntent && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onPickQuery(value.trim());
              }}
              className="w-full text-left px-sm py-xs bg-purple-light/55 border-b border-border-line flex flex-wrap items-center justify-between gap-xs hover:bg-purple-light transition"
            >
              <span className="inline-flex flex-wrap items-center gap-micro">
                <span className="material-symbols-outlined text-[16px] text-electric-purple" aria-hidden="true">
                  auto_awesome
                </span>
                <span className="font-label text-label-sm uppercase text-purple-deep">
                  Smart Search:
                </span>
                {parsedPreview.chips.map((chip) => (
                  <span
                    key={chip}
                    className="px-xs py-micro rounded-full bg-card-surface text-main-text border border-border-line font-label text-label-sm"
                  >
                    {chip}
                  </span>
                ))}
              </span>
              <span className="font-label text-label-sm text-purple-deep">Apply →</span>
            </button>
          )}
          {!hasTyped && recent.length > 0 && (
            <div className="p-xs border-b border-border-line">
              <div className="flex items-center justify-between px-xs py-micro">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Recent searches
                </span>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(RECENT_KEY);
                    setRecent([]);
                  }}
                  className="font-label text-label-sm text-electric-purple hover:underline"
                >
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-micro px-xs pb-micro">
                {recent.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      onChange(term);
                      setOpen(false);
                      onPickQuery(term);
                    }}
                    className="min-h-[32px] px-sm rounded-full bg-page-bg border border-border-line font-label text-label-sm hover:border-electric-purple"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}

          {data && data.suggestions.length > 0 && (
            <div className="p-xs">
              <p className="px-xs py-micro font-label text-label-sm uppercase text-muted-text">
                {data.typoCorrected
                  ? `Closest matches for "${value.trim()}"`
                  : hasTyped
                    ? 'Matching events'
                    : `Popular${city && city !== 'All' ? ` in ${city}` : ''}`}
              </p>
              {data.suggestions.map((ev) => (
                <Link
                  key={ev.id}
                  to={`/events/${ev.slug}`}
                  onClick={() => {
                    recordRecentSearch(ev.title);
                    setOpen(false);
                  }}
                  className="flex items-center justify-between gap-sm px-xs py-xs rounded-md hover:bg-purple-light/50 transition"
                >
                  <div className="min-w-0">
                    <p className="font-label text-label-md text-main-text truncate">{ev.title}</p>
                    <p className="font-body text-label-sm text-muted-text truncate">
                      {ev.category} • {ev.venueName}, {ev.city}
                    </p>
                  </div>
                  <span className="font-label text-label-sm text-electric-purple shrink-0">
                    View →
                  </span>
                </Link>
              ))}
            </div>
          )}

          {data && (data.venues?.length || 0) > 0 && hasTyped && (
            <div className="px-sm py-xs border-t border-border-line flex flex-col gap-micro">
              <span className="font-label text-label-sm uppercase text-secondary-text">Venues</span>
              <div className="flex flex-wrap gap-xs">
                {data.venues!.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      const venueOnly = v.split(',')[0].trim();
                      onChange(venueOnly);
                      setOpen(false);
                      onPickQuery(venueOnly);
                    }}
                    className="min-h-[34px] px-xs rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text inline-flex items-center gap-micro hover:border-electric-purple"
                  >
                    <span className="material-symbols-outlined text-[14px] text-electric-purple" aria-hidden="true">
                      location_on
                    </span>
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}

          {data && (data.organizers?.length || 0) > 0 && hasTyped && (
            <div className="px-sm py-xs border-t border-border-line flex flex-col gap-micro">
              <span className="font-label text-label-sm uppercase text-secondary-text">Organizers</span>
              <div className="flex flex-wrap gap-xs">
                {data.organizers!.map((org) => (
                  <button
                    key={org}
                    type="button"
                    onClick={() => {
                      onChange(org);
                      setOpen(false);
                      onPickQuery(org);
                    }}
                    className="min-h-[34px] px-xs rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text inline-flex items-center gap-micro hover:border-electric-purple"
                  >
                    <span className="material-symbols-outlined text-[14px] text-success" aria-hidden="true">
                      verified
                    </span>
                    {org}
                  </button>
                ))}
              </div>
            </div>
          )}

          {data && data.categories.length > 0 && (
            <div className="px-sm py-xs border-t border-border-line bg-page-bg/60 flex flex-wrap items-center gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">Categories:</span>
              {data.categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate(`/explore?category=${encodeURIComponent(cat)}`);
                  }}
                  className="px-xs py-micro rounded-full bg-card-surface border border-border-line font-label text-label-sm hover:border-electric-purple"
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity } from '../../context/CityContext';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';

const CATEGORY_META = [
  { name: 'Concerts', icon: 'music_note', color: 'bg-purple-light text-electric-purple' },
  { name: 'Comedy', icon: 'theater_comedy', color: 'bg-warning/15 text-main-text' },
  { name: 'Food Festivals', icon: 'restaurant', color: 'bg-success/15 text-main-text' },
  { name: 'Sports', icon: 'sports_cricket', color: 'bg-purple-light text-electric-purple' },
  { name: 'Workshops', icon: 'palette', color: 'bg-warning/15 text-main-text' },
  { name: 'Tech & Meetups', icon: 'terminal', color: 'bg-success/15 text-main-text' },
  { name: 'Arts & Culture', icon: 'museum', color: 'bg-purple-light text-electric-purple' },
];

const MOODS = [
  'Tonight',
  'This Weekend',
  'Date Night',
  'Family Friendly',
  'Under ₹499',
  'Free Events',
];

export function CategoriesPage() {
  const { city, setCity } = useCity();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState<Array<{ name: string; icon?: string; count: number }>>([]);
  const [cities, setCities] = useState<Array<{ name: string; eventCount: number }>>([]);
  const [cityCatCounts, setCityCatCounts] = useState<Record<string, number>>({});

  const loadMeta = () => {
    setLoading(true);
    setError('');
    Promise.all([
      apiFetch<{
        cities: Array<{ name: string; eventCount: number }>;
        categories: Array<{ name: string; icon?: string; count: number }>;
      }>('/events/meta'),
      city !== 'All'
        ? apiFetch<{ events: Array<{ category: string }> }>(`/events?city=${encodeURIComponent(city)}`)
        : Promise.resolve(null),
    ])
      .then(([meta, localRes]) => {
        setCities(meta.cities || []);
        setCategories(meta.categories || []);
        if (localRes) {
          const map: Record<string, number> = {};
          for (const ev of localRes.events) {
            map[ev.category] = (map[ev.category] || 0) + 1;
          }
          setCityCatCounts(map);
        } else {
          setCityCatCounts({});
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load categories'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadMeta();
  }, [city]);

  const displayCategories = CATEGORY_META.map((meta) => {
    const matched = categories.find((c) => c.name === meta.name);
    const indiaCount = matched?.count ?? 0;
    const localCount = city === 'All' ? indiaCount : cityCatCounts[meta.name] ?? 0;
    return { ...meta, indiaCount, localCount };
  });

  const activeCategories = displayCategories.filter((c) => c.indiaCount > 0);
  const comingSoonCategories = displayCategories.filter((c) => c.indiaCount === 0);

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl">
      <div>
        <span className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm uppercase">
          Curated Discovery
        </span>
        <h1 className="font-headline text-headline-lg text-main-text mt-xs">
          Browse by Category
        </h1>
        <p className="font-body text-body-md text-muted-text">
          Real live event counts across India{city !== 'All' ? ` (and in ${city})` : ''}.
        </p>
      </div>

      {error && <ErrorRetry message={error} onRetry={loadMeta} />}

      {loading ? (
        <CardSkeleton count={3} />
      ) : (
        <div className="flex flex-col gap-lg">
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
            {activeCategories.map((c) => {
              const targetCity = city !== 'All' && c.localCount > 0 ? city : 'All';
              return (
                <Link
                  key={c.name}
                  to={`/explore?category=${encodeURIComponent(c.name)}&city=${encodeURIComponent(targetCity)}`}
                  className="bg-card-surface border border-border-line rounded-lg p-md flex items-center justify-between hover:border-electric-purple/40 hover:-translate-y-0.5 transition-all shadow-[0_8px_30px_rgba(11,16,38,0.06)]"
                >
                  <div className="flex items-center gap-md">
                    <span className={`w-12 h-12 rounded-md inline-flex items-center justify-center ${c.color}`}>
                      <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                        {c.icon}
                      </span>
                    </span>
                    <div>
                      <h2 className="font-title text-title-md text-main-text">{c.name}</h2>
                      <p className="font-body text-label-md text-muted-text tabular-nums">
                        {c.indiaCount} live event{c.indiaCount === 1 ? '' : 's'} in India
                        {city !== 'All' && c.localCount > 0 ? ` • ${c.localCount} in ${city}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-muted-text" aria-hidden="true">
                    arrow_forward
                  </span>
                </Link>
              );
            })}
          </section>

          {comingSoonCategories.length > 0 && (
            <section className="flex flex-col gap-sm">
              <h2 className="font-headline text-title-md text-muted-text">Launching Soon</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
                {comingSoonCategories.map((c) => (
                  <div
                    key={c.name}
                    className="bg-card-surface/70 border border-dashed border-border-line rounded-lg p-md flex items-center justify-between opacity-75"
                  >
                    <div className="flex items-center gap-md">
                      <span className="w-12 h-12 rounded-md inline-flex items-center justify-center bg-page-bg text-muted-text">
                        <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                          {c.icon}
                        </span>
                      </span>
                      <div>
                        <h3 className="font-title text-title-md text-main-text">{c.name}</h3>
                        <p className="font-body text-label-md text-muted-text">Coming soon</p>
                      </div>
                    </div>
                    <span className="px-xs py-micro rounded-full bg-page-bg font-label text-label-sm text-muted-text">
                      0 live
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <section className="flex flex-col gap-sm">
        <h2 className="font-headline text-headline-md text-main-text">Browse by mood</h2>
        <div className="flex flex-wrap gap-xs">
          {MOODS.map((m) => (
            <Link
              key={m}
              to={
                m === 'Free Events'
                  ? `/explore?city=${encodeURIComponent(city)}&freeOnly=true`
                  : m === 'Under ₹499'
                    ? `/explore?city=${encodeURIComponent(city)}&priceMax=499&priceMaxStrict=true`
                    : `/explore?city=${encodeURIComponent(city)}&mood=${encodeURIComponent(m)}`
              }
              className="min-h-[44px] px-md rounded-full bg-card-surface border border-border-line font-label text-label-md text-main-text inline-flex items-center hover:bg-deep-navy hover:text-card-surface transition"
            >
              {m}
            </Link>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-sm">
        <h2 className="font-headline text-headline-md text-main-text">Browse by city</h2>
        {loading ? (
          <CardSkeleton count={2} />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-sm">
            {cities.map((ct) => (
              <button
                key={ct.name}
                type="button"
                onClick={() => {
                  setCity(ct.name);
                  navigate(`/explore?city=${encodeURIComponent(ct.name)}`);
                }}
                className="bg-deep-navy text-card-surface rounded-lg p-md text-left hover:bg-navy-surface transition border border-navy-surface"
              >
                <p className="font-title text-title-md">{ct.name}</p>
                <p className="font-label text-label-sm text-purple-light tabular-nums">
                  {ct.eventCount === 0
                    ? 'Coming soon'
                    : `${ct.eventCount} live event${ct.eventCount === 1 ? '' : 's'}`}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity } from '../../context/CityContext';
import { CardSkeleton } from '../../components/ui/StateViews';

const CATEGORY_META = [
  { name: 'Concerts', icon: 'music_note', color: 'bg-purple-light text-electric-purple' },
  { name: 'Comedy', icon: 'theater_comedy', color: 'bg-warning/15 text-main-text' },
  { name: 'Food Festivals', icon: 'restaurant', color: 'bg-success/15 text-main-text' },
  { name: 'Sports', icon: 'sports_cricket', color: 'bg-purple-light text-electric-purple' },
  { name: 'Workshops', icon: 'palette', color: 'bg-warning/15 text-main-text' },
  { name: 'Tech & Meetups', icon: 'terminal', color: 'bg-success/15 text-main-text' },
  { name: 'Arts & Culture', icon: 'museum', color: 'bg-purple-light text-electric-purple' },
];

const MOODS = ['Tonight', 'This Weekend', 'Date Night', 'Family Friendly', 'Under ₹499', 'Free Events'];

export function CategoriesPage() {
  const { city, setCity } = useCity();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Array<{ name: string; icon?: string; count: number }>>([]);
  const [cities, setCities] = useState<Array<{ name: string; eventCount: number }>>([]);

  useEffect(() => {
    setLoading(true);
    apiFetch<{
      cities: Array<{ name: string; eventCount: number }>;
      categories: Array<{ name: string; icon?: string; count: number }>;
    }>('/events/meta')
      .then((d) => {
        setCities(d.cities || []);
        setCategories(d.categories || []);
      })
      .catch(() => {
        setCities([]);
        setCategories([]);
      })
      .finally(() => setLoading(false));
  }, []);

  const displayCategories = CATEGORY_META.map((meta) => {
    const matched = categories.find((c) => c.name === meta.name);
    return { ...meta, count: matched?.count ?? 0 };
  });

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl">
      <div>
        <span className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm uppercase">
          Curated Discovery
        </span>
        <h1 className="font-headline text-headline-lg text-main-text mt-xs">
          Browse by Category in {city === 'All' ? 'India' : city}
        </h1>
        <p className="font-body text-body-md text-muted-text">
          Real live event counts across active categories and cities.
        </p>
      </div>

      {loading ? (
        <CardSkeleton count={3} />
      ) : (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
          {displayCategories.map((c) => (
            <Link
              key={c.name}
              to={`/explore?category=${encodeURIComponent(c.name)}`}
              className="bg-card-surface border border-border-line rounded-lg p-md flex items-center justify-between hover:border-electric-purple/40 hover:-translate-y-0.5 transition-all shadow-[0_8px_30px_rgba(11,16,38,0.06)]"
            >
              <div className="flex items-center gap-md">
                <span className={`w-12 h-12 rounded-md inline-flex items-center justify-center ${c.color}`}>
                  <span className="material-symbols-outlined text-[24px]" aria-hidden="true">{c.icon}</span>
                </span>
                <div>
                  <h2 className="font-title text-title-md text-main-text">{c.name}</h2>
                  <p className="font-body text-label-md text-muted-text tabular-nums">
                    {c.count === 0 ? 'Coming soon' : `${c.count} live event${c.count === 1 ? '' : 's'}`}
                  </p>
                </div>
              </div>
              <span className="material-symbols-outlined text-muted-text" aria-hidden="true">arrow_forward</span>
            </Link>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-sm">
        <h2 className="font-headline text-headline-md text-main-text">Browse by mood</h2>
        <div className="flex flex-wrap gap-xs">
          {MOODS.map((m) => (
            <Link
              key={m}
              to={
                m === 'Free Events'
                  ? '/explore?freeOnly=true'
                  : m === 'Under ₹499'
                    ? '/explore?priceMax=499'
                    : `/explore?mood=${encodeURIComponent(m)}`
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
                  navigate('/explore');
                }}
                className="bg-deep-navy text-card-surface rounded-lg p-md text-left hover:bg-navy-surface transition border border-navy-surface"
              >
                <p className="font-title text-title-md">{ct.name}</p>
                <p className="font-label text-label-sm text-purple-light tabular-nums">
                  {ct.eventCount === 0
                    ? 'Coming soon'
                    : `${ct.eventCount} event${ct.eventCount === 1 ? '' : 's'}`}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

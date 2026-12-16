import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity } from '../../context/CityContext';

const CATEGORY_CARDS = [
  { name: 'Concerts', icon: 'music_note', count: 84, color: 'bg-purple-light text-electric-purple' },
  { name: 'Comedy', icon: 'theater_comedy', count: 52, color: 'bg-warning/15 text-main-text' },
  { name: 'Food Festivals', icon: 'restaurant', count: 38, color: 'bg-success/15 text-main-text' },
  { name: 'Sports', icon: 'sports_cricket', count: 29, color: 'bg-purple-light text-electric-purple' },
  { name: 'Workshops', icon: 'palette', count: 45, color: 'bg-warning/15 text-main-text' },
  { name: 'Tech & Meetups', icon: 'terminal', count: 36, color: 'bg-success/15 text-main-text' },
  { name: 'Arts & Culture', icon: 'museum', count: 24, color: 'bg-purple-light text-electric-purple' },
];

const MOODS = ['Tonight', 'This Weekend', 'Date Night', 'Family Friendly', 'Under ₹499', 'Free Events'];

export function CategoriesPage() {
  const { city, setCity } = useCity();
  const navigate = useNavigate();
  const [cities, setCities] = useState<Array<{ name: string; eventCount: number }>>([
    { name: 'Chennai', eventCount: 248 },
    { name: 'Bengaluru', eventCount: 312 },
    { name: 'Mumbai', eventCount: 289 },
    { name: 'Delhi NCR', eventCount: 264 },
    { name: 'Hyderabad', eventCount: 190 },
  ]);

  useEffect(() => {
    apiFetch<{ cities: Array<{ name: string; eventCount: number }> }>('/events/meta')
      .then((d) => {
        if (d.cities?.length) setCities(d.cities);
      })
      .catch(() => {});
  }, []);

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
          Pick a category, mood, or city to jump into verified live experiences.
        </p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
        {CATEGORY_CARDS.map((c) => (
          <Link
            key={c.name}
            to={`/explore?category=${encodeURIComponent(c.name)}`}
            className="bg-card-surface border border-border-line rounded-lg p-md flex items-center justify-between hover:border-electric-purple/40 hover:-translate-y-0.5 transition-all shadow-[0_8px_30px_rgba(11,16,38,0.06)]"
          >
            <div className="flex items-center gap-md">
              <span className={`w-12 h-12 rounded-md inline-flex items-center justify-center ${c.color}`}>
                <span className="material-symbols-outlined text-[24px]">{c.icon}</span>
              </span>
              <div>
                <h2 className="font-title text-title-md text-main-text">{c.name}</h2>
                <p className="font-body text-label-md text-muted-text tabular-nums">
                  {c.count} live events
                </p>
              </div>
            </div>
            <span className="material-symbols-outlined text-muted-text">arrow_forward</span>
          </Link>
        ))}
      </section>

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
                {ct.eventCount} events
              </p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import { CategoryTile, CityTile } from '../../components/ui/DiscoveryTiles';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { SavedSearchAlertBox } from '../../components/discovery/SavedSearchAlertBox';

const CATEGORY_META = [
  { name: 'Concerts', desc: 'Stadium tours, indie gigs & live acoustic sets' },
  { name: 'Comedy', desc: 'Stand-up specials, improv clubs & open mics' },
  { name: 'Food Festivals', desc: 'Pop-up kitchens, tastings & weekend food trucks' },
  { name: 'Sports', desc: 'Fan screenings, match nights & active events' },
  { name: 'Workshops', desc: 'Pottery, studio painting & hands-on masterclasses' },
  { name: 'Tech & Meetups', desc: 'AI summits, founder mixers & developer talks' },
  { name: 'Arts & Culture', desc: 'Sufi evenings, heritage walks & stage theatre' },
];

const EDITORIAL_COLLECTIONS = [
  { label: 'Under ₹499', query: 'allInPriceMax=499', icon: 'savings', desc: 'Budget-friendly outings incl. fees' },
  { label: 'Free Entry', query: 'freeOnly=true', icon: 'redeem', desc: 'Community talks & zero-cost meetups' },
  { label: 'This Weekend', query: 'timeBucket=THIS_WEEKEND', icon: 'weekend', desc: 'Saturday & Sunday live picks' },
  { label: 'Date Night', query: 'mood=Date+Night', icon: 'favorite', desc: 'Intimate acoustic, Sufi & comedy sets' },
  { label: 'Family Friendly', query: 'mood=Family+Friendly', icon: 'groups', desc: 'Daytime workshops, food & screenings' },
];

export function CategoriesPage() {
  const { city, setCity } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState<Array<{ name: string; count: number }>>([]);
  const [cities, setCities] = useState<Array<{ name: string; eventCount: number }>>([]);
  const [notifyCategory, setNotifyCategory] = useState<string | null>(null);

  const loadMeta = () => {
    setLoading(true);
    setError('');
    apiFetch<{
      cities: Array<{ name: string; eventCount: number }>;
      categories: Array<{ name: string; count: number }>;
    }>('/events/meta')
      .then((meta) => {
        setCities(meta.cities || []);
        setCategories(meta.categories || []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load categories'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadMeta();
  }, [city]);

  const activeCategories = CATEGORY_META.map((m) => ({
    ...m,
    count: categories.find((c) => c.name === m.name)?.count ?? 0,
  })).filter((c) => c.count > 0);

  const launchingSoonCategories = CATEGORY_META.map((m) => ({
    ...m,
    count: categories.find((c) => c.name === m.name)?.count ?? 0,
  })).filter((c) => c.count === 0);

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl eg-page-enter">
      <div>
        <span className="px-sm py-micro rounded-full bg-purple-light text-purple-deep font-label text-label-sm uppercase">
          Curated Experience Guide
        </span>
        <h1 className="font-headline text-headline-lg text-main-text mt-xs">
          Explore Categories &amp; Cities
        </h1>
        <p className="font-body text-body-md text-secondary-text">
          Visual collections backed by real live inventory across India.
        </p>
      </div>

      {error && <ErrorRetry message={error} onRetry={loadMeta} />}

      {loading ? (
        <CardSkeleton count={4} />
      ) : (
        <section className="flex flex-col gap-md">
          <div className="flex items-end justify-between gap-sm">
            <h2 className="font-headline text-headline-md text-main-text">Active Categories</h2>
            <Link
              to={`/explore?city=${encodeURIComponent(city)}`}
              className="font-label text-label-md text-purple-deep hover:underline"
            >
              View all events →
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-sm">
            {activeCategories.map((c) => (
              <CategoryTile
                key={c.name}
                name={c.name}
                description={c.desc}
                count={c.count}
                to={`/explore?category=${encodeURIComponent(c.name)}&city=All`}
              />
            ))}
          </div>

          {launchingSoonCategories.length > 0 && (
            <div className="pt-sm flex flex-col gap-sm">
              <div className="flex flex-wrap items-center justify-between gap-xs">
                <h3 className="font-title text-title-md text-secondary-text">
                  Launching Soon ({launchingSoonCategories.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setNotifyCategory((prev) =>
                      prev ? null : launchingSoonCategories[0].name
                    )
                  }
                  className="min-h-[40px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-sm text-purple-deep hover:border-electric-purple"
                >
                  {notifyCategory ? 'Close Notify Form' : 'Notify Me When These Launch'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-sm">
                {launchingSoonCategories.map((c) => (
                  <CategoryTile
                    key={c.name}
                    name={c.name}
                    description="Coming soon — subscribe for launch alert"
                    count={0}
                    to="/categories"
                    disabled
                  />
                ))}
              </div>
              {notifyCategory && (
                <SavedSearchAlertBox
                  city={city}
                  category={notifyCategory}
                  defaultEmail={user?.email}
                  compact
                  heading={`Notify me when ${notifyCategory} launches`}
                  description="We will alert you as soon as verified organizers publish events in this category."
                />
              )}
            </div>
          )}
        </section>
      )}

      {/* Editorial Collections */}
      <section className="flex flex-col gap-md">
        <h2 className="font-headline text-headline-md text-main-text">Editorial Collections</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-sm">
          {EDITORIAL_COLLECTIONS.map((col) => (
            <Link
              key={col.label}
              to={`/explore?city=${encodeURIComponent(city)}&${col.query}`}
              className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm eg-card-hover flex flex-col gap-xs"
            >
              <span className="w-10 h-10 rounded-md bg-purple-light text-purple-deep inline-flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  {col.icon}
                </span>
              </span>
              <span className="font-title text-title-md text-main-text">{col.label}</span>
              <span className="font-body text-caption text-secondary-text">{col.desc}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* City Hubs */}
      {cities.length > 0 && (
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-md text-main-text">Browse by City</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-sm">
            {cities.map((ct) => (
              <CityTile
                key={ct.name}
                name={ct.name}
                eventCount={ct.eventCount}
                selected={city === ct.name}
                onClick={() => {
                  setCity(ct.name, { manual: true });
                  navigate(`/explore?city=${encodeURIComponent(ct.name)}`);
                }}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

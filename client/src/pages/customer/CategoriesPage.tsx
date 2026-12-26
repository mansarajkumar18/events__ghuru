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
  const [sortBy, setSortBy] = useState<'popular' | 'alpha'>('popular');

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
  }))
    .filter((c) => c.count > 0)
    .sort((a, b) => (sortBy === 'popular' ? b.count - a.count : a.name.localeCompare(b.name)));

  const launchingSoonCategories = CATEGORY_META.map((m) => ({
    ...m,
    count: categories.find((c) => c.name === m.name)?.count ?? 0,
  })).filter((c) => c.count === 0);

  const totalLiveInCategories = activeCategories.reduce((sum, c) => sum + c.count, 0);

  return (
    <div className="eg-page-enter">
      {/* Premium Category Discovery Hero (Phase 1 Midnight Palette) */}
      <section className="relative overflow-hidden bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-72 w-72 rounded-full bg-electric-purple/20 blur-3xl"
        />
        <div className="relative max-w-container-max mx-auto px-sm md:px-md py-lg lg:py-xl flex flex-col gap-sm">
          <span className="px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase w-fit">
            Curated Experience Guide
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-card-surface tracking-tight">
            Explore Categories &amp; Cities
          </h1>
          <p className="font-body text-body-lg text-purple-light max-w-2xl">
            Browse visual experience collections backed by real live inventory across India.
          </p>
          {!loading && !error && (
            <div className="flex flex-wrap gap-xs pt-micro">
              <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
                {activeCategories.length} active categor{activeCategories.length === 1 ? 'y' : 'ies'}
              </span>
              <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
                {totalLiveInCategories} live event{totalLiveInCategories === 1 ? '' : 's'}
              </span>
              {cities.length > 0 && (
                <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
                  {cities.length} cit{cities.length === 1 ? 'y' : 'ies'}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl">
      {error && <ErrorRetry message={error} onRetry={loadMeta} />}

      {loading ? (
        <CardSkeleton count={4} />
      ) : (
        <section className="flex flex-col gap-md">
          <div className="flex flex-wrap items-end justify-between gap-sm">
            <div>
              <h2 className="font-headline text-headline-md text-main-text">Active Categories</h2>
              <p className="font-body text-body-sm text-secondary-text">
                Select a category to filter live events across all hubs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-xs">
              <button
                type="button"
                onClick={() => setSortBy('popular')}
                aria-pressed={sortBy === 'popular'}
                className={`min-h-[44px] px-sm rounded-full font-label text-label-sm border transition-colors ${
                  sortBy === 'popular'
                    ? 'bg-deep-navy text-card-surface border-deep-navy'
                    : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
                }`}
              >
                Most Popular
              </button>
              <button
                type="button"
                onClick={() => setSortBy('alpha')}
                aria-pressed={sortBy === 'alpha'}
                className={`min-h-[44px] px-sm rounded-full font-label text-label-sm border transition-colors ${
                  sortBy === 'alpha'
                    ? 'bg-deep-navy text-card-surface border-deep-navy'
                    : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
                }`}
              >
                A–Z
              </button>
              <Link
                to={`/explore?city=${encodeURIComponent(city)}`}
                className="min-h-[44px] px-sm inline-flex items-center font-label text-label-md text-purple-deep hover:underline"
              >
                View all events →
              </Link>
            </div>
          </div>
          {activeCategories.length === 0 ? (
            <div className="bg-card-surface border border-border-line rounded-lg p-lg text-center flex flex-col items-center gap-xs">
              <span className="material-symbols-outlined text-[32px] text-secondary-text" aria-hidden="true">
                category
              </span>
              <p className="font-title text-title-md text-main-text">No active categories available right now</p>
              <p className="font-body text-body-sm text-secondary-text">
                Check back shortly or browse all events to see upcoming launches.
              </p>
              <Link
                to="/explore?city=All"
                className="mt-xs min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center hover:bg-purple-deep transition-colors"
              >
                Explore All Events
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-sm">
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
          )}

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
                  className="min-h-[44px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-sm text-purple-deep hover:border-electric-purple transition-colors"
                >
                  {notifyCategory ? 'Close Notify Form' : 'Notify Me When These Launch'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-sm">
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
    </div>
  );
}

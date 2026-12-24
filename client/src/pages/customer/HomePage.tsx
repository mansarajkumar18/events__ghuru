import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity, CITIES } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { EventImage } from '../../components/ui/EventImage';
import { SearchAutocompleteInput, recordRecentSearch } from '../../components/ui/SearchAutocompleteInput';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { formatInr } from '../../lib/format';
import { buildHomeDiscoverySections } from '../../lib/discoveryRules';

const MOOD_CHIPS = [
  { label: 'Tonight', query: 'mood=Tonight' },
  { label: 'This Weekend', query: 'mood=This+Weekend' },
  { label: 'Under ₹499', query: 'priceMax=499&priceMaxStrict=true' },
  { label: 'Date Night', query: 'mood=Date+Night' },
  { label: 'Family Friendly', query: 'mood=Family+Friendly' },
  { label: 'Free Events', query: 'freeOnly=true' },
];

const CATEGORY_ICON: Record<string, { icon: string; desc: string }> = {
  Concerts: { icon: 'music_note', desc: 'Live stadium & indie shows' },
  Comedy: { icon: 'theater_comedy', desc: 'Stand-up specials & improv' },
  'Food Festivals': { icon: 'restaurant', desc: 'Pop-ups, tastings & trucks' },
  Sports: { icon: 'sports_cricket', desc: 'Screenings & tournaments' },
  Workshops: { icon: 'palette', desc: 'Pottery, art & hands-on craft' },
  'Tech & Meetups': { icon: 'terminal', desc: 'AI summits & dev talks' },
  'Arts & Culture': { icon: 'museum', desc: 'Sufi nights & heritage events' },
};

export function HomePage() {
  const { city, setCity } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [cityEvents, setCityEvents] = useState<EventDoc[]>([]);
  const [allEvents, setAllEvents] = useState<EventDoc[]>([]);
  const [metaCategories, setMetaCategories] = useState<Array<{ name: string; count: number }>>([]);
  const [metaCities, setMetaCities] = useState<Array<{ name: string; eventCount: number }>>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchText, setSearchText] = useState('');
  const [searchCity, setSearchCity] = useState(city === 'All' ? 'Chennai' : city);
  const [searchDate, setSearchDate] = useState('THIS_WEEKEND');
  const [slideIdx, setSlideIdx] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [evRes, allRes, metaRes, wishRes] = await Promise.all([
        apiFetch<{ events: EventDoc[] }>(`/events?city=${encodeURIComponent(city)}`),
        city === 'All'
          ? Promise.resolve(null)
          : apiFetch<{ events: EventDoc[] }>('/events?city=All&limit=20').catch(() => null),
        apiFetch<{
          categories: Array<{ name: string; count: number }>;
          cities: Array<{ name: string; eventCount: number }>;
        }>('/events/meta').catch(() => ({ categories: [], cities: [] })),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({ wishlistIds: [] }))
          : Promise.resolve({ wishlistIds: [] }),
      ]);
      setCityEvents(evRes.events);
      setAllEvents(allRes ? allRes.events : evRes.events);
      setMetaCategories(metaRes.categories || []);
      setMetaCities(metaRes.cities || []);
      setWishlistIds(wishRes.wishlistIds);
      setSlideIdx(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch events');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSearchCity(city);
    loadData();
  }, [city, user?.id]);

  // Shared thin-catalogue rules: hero slides never repeat in rails below, thin rails hide or cross-city label
  const {
    carouselPool,
    upcoming: upcomingRail,
    weekendOrTrending: trendingRail,
    under499: under499Rail,
  } = buildHomeDiscoverySections({
    city,
    cityEvents,
    allEvents,
    minRailSize: 3,
  });
  const activeSlide = carouselPool[slideIdx % Math.max(carouselPool.length, 1)];

  useEffect(() => {
    if (carouselPool.length <= 1 || carouselPaused) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = setInterval(() => {
      setSlideIdx((i) => (i + 1) % carouselPool.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [carouselPool.length, carouselPaused]);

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

  const submitSearch = (qOverride?: string) => {
    const term = (qOverride ?? searchText).trim();
    if (term) recordRecentSearch(term);
    setCity(searchCity);
    const params = new URLSearchParams();
    if (term) params.set('q', term);
    params.set('city', searchCity);
    if (searchDate) params.set('timeBucket', searchDate);
    navigate(`/search?${params.toString()}`);
  };

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    submitSearch();
  };

  const activeCategories = metaCategories.filter((c) => c.count > 0);
  const comingSoonCategories = metaCategories.filter((c) => c.count === 0);

  return (
    <div>
      {/* HOME HERO SHELL — Navy gradient + atmospheric poster backdrop, single shadow scale, tabular counts */}
      <section className="relative bg-gradient-to-br from-deep-navy via-navy-surface to-deep-navy text-card-surface overflow-hidden">
        {activeSlide?.coverImage && (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-cover bg-center opacity-15 blur-2xl scale-110 pointer-events-none"
            style={{ backgroundImage: `url(${activeSlide.coverImage})` }}
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-deep-navy/95 via-navy-surface/85 to-purple-deep/45 pointer-events-none"
        />
        <div className="relative z-10 max-w-container-max mx-auto px-sm md:px-md py-lg lg:py-2xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-center">
          {/* Left Hero Search & Mood Discovery */}
          <div className="lg:col-span-7 flex flex-col gap-md">
            <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-card-surface/10 text-purple-light font-label text-label-sm uppercase w-fit min-h-[28px]">
              <span className="material-symbols-outlined text-[16px] text-vibrant-orange" aria-hidden="true">
                bolt
              </span>
              {loading ? (
                <span className="inline-block w-36 h-3.5 rounded bg-card-surface/20 animate-pulse" />
              ) : (
                `${cityEvents.length} Live Event${cityEvents.length === 1 ? '' : 's'} in ${
                  city === 'All' ? 'India' : city
                }`
              )}
            </span>

            <div>
              <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-card-surface">
                Discover. Book. Experience.
              </h1>
              <p className="font-body text-body-lg text-purple-light max-w-xl mt-xs">
                Concerts, comedy, food festivals, sports and workshops happening near you with
                verified organizers and instant QR entry passes.
              </p>
            </div>

            {/* WHITE SEARCH CARD — zero-truncation 2-row compact bar */}
            <form
              onSubmit={handleHeroSearch}
              className="bg-card-surface text-main-text rounded-lg p-sm shadow-lg flex flex-col gap-xs"
            >
              <div className="flex items-center gap-xs px-xs h-[46px] border-b border-border-line min-w-0">
                <span className="material-symbols-outlined text-[20px] text-muted-text shrink-0" aria-hidden="true">
                  search
                </span>
                <SearchAutocompleteInput
                  value={searchText}
                  onChange={setSearchText}
                  city={searchCity}
                  placeholder="Search Anirudh, comedy, food..."
                  onPickQuery={(term) => submitSearch(term)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-xs items-center">
                <div className="sm:col-span-4 flex items-center gap-xs px-xs h-[44px] sm:border-r border-border-line">
                  <span className="material-symbols-outlined text-[20px] text-electric-purple shrink-0" aria-hidden="true">
                    location_on
                  </span>
                  <select
                    aria-label="City"
                    value={searchCity}
                    onChange={(e) => setSearchCity(e.target.value)}
                    className="w-full border-0 bg-transparent font-label text-label-md text-main-text focus:outline-none p-0"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c === 'All' ? 'All Cities' : c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-5 flex items-center gap-xs px-xs h-[44px]">
                  <span className="material-symbols-outlined text-[20px] text-muted-text shrink-0" aria-hidden="true">
                    calendar_today
                  </span>
                  <select
                    aria-label="Date"
                    value={searchDate}
                    onChange={(e) => setSearchDate(e.target.value)}
                    className="w-full border-0 bg-transparent font-label text-label-md text-main-text focus:outline-none p-0"
                  >
                    <option value="THIS_WEEKEND">This Weekend</option>
                    <option value="TODAY">Tonight / Today</option>
                    <option value="TOMORROW">Tomorrow</option>
                    <option value="THIS_MONTH">This Month</option>
                    <option value="">Any Date</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    className="w-full min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
                  >
                    Search
                  </button>
                </div>
              </div>
            </form>

            {/* QUICK MOOD CHIPS */}
            <div className="flex flex-wrap items-center gap-xs">
              <span className="font-label text-label-sm uppercase text-purple-light mr-xs">
                Quick moods:
              </span>
              {MOOD_CHIPS.map((m) => (
                <Link
                  key={m.label}
                  to={`/explore?city=${encodeURIComponent(city)}&${m.query}`}
                  className="min-h-[40px] px-sm rounded-full bg-card-surface/15 text-card-surface font-label text-label-md inline-flex items-center hover:bg-card-surface/25 transition"
                >
                  {m.label}
                </Link>
              ))}
            </div>
          </div>

          {/* Right Hero: Featured Event Visual Carousel */}
          <div
            className="lg:col-span-5"
            onMouseEnter={() => setCarouselPaused(true)}
            onMouseLeave={() => setCarouselPaused(false)}
          >
            {loading ? (
              <div className="aspect-[16/10] rounded-xl bg-navy-surface border border-card-surface/15 animate-pulse" />
            ) : activeSlide ? (
              <div className="bg-navy-surface/95 border border-card-surface/15 rounded-xl overflow-hidden shadow-2xl">
                <div className="relative">
                  <EventImage
                    key={activeSlide._id}
                    src={activeSlide.coverImage}
                    alt={activeSlide.title}
                    category={activeSlide.category}
                    eager
                    imgClassName="eg-hero-zoom"
                    sizes="(min-width: 1024px) 42vw, 100vw"
                  />
                  <div className="absolute top-sm left-sm flex items-center gap-xs">
                    <span className="px-sm py-micro rounded-full bg-electric-purple text-card-surface font-label text-label-sm uppercase shadow">
                      {activeSlide.featured ? 'Featured' : activeSlide.category}
                    </span>
                  </div>
                  {carouselPool.length > 1 && (
                    <div className="absolute top-sm right-sm flex items-center gap-micro">
                      <button
                        type="button"
                        aria-label="Previous featured event"
                        onClick={() =>
                          setSlideIdx((i) => (i - 1 + carouselPool.length) % carouselPool.length)
                        }
                        className="w-9 h-9 rounded-full bg-deep-navy/85 text-card-surface hover:bg-electric-purple inline-flex items-center justify-center transition"
                      >
                        <span className="material-symbols-outlined text-[18px]">chevron_left</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Next featured event"
                        onClick={() => setSlideIdx((i) => (i + 1) % carouselPool.length)}
                        className="w-9 h-9 rounded-full bg-deep-navy/85 text-card-surface hover:bg-electric-purple inline-flex items-center justify-center transition"
                      >
                        <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-md flex flex-col gap-xs">
                  <div className="flex items-center justify-between gap-xs">
                    <span className="font-label text-label-sm uppercase text-purple-light truncate">
                      {activeSlide.dateDisplay} • {activeSlide.city}
                    </span>
                    {carouselPool.length > 1 && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {carouselPool.map((item, idx) => (
                          <button
                            key={item._id}
                            type="button"
                            aria-label={`View featured slide ${idx + 1}: ${item.title}`}
                            onClick={() => setSlideIdx(idx)}
                            className={`h-2 rounded-full transition-all ${
                              idx === slideIdx % carouselPool.length
                                ? 'w-5 bg-card-surface'
                                : 'w-2 bg-card-surface/35'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <Link
                    to={`/events/${activeSlide.slug}`}
                    className="font-headline text-title-md text-card-surface hover:text-purple-light transition line-clamp-1"
                  >
                    {activeSlide.title}
                  </Link>
                  <p className="font-body text-label-md text-purple-light truncate">
                    {activeSlide.venueName}, {activeSlide.city}
                  </p>

                  <div className="pt-xs flex items-center justify-between gap-sm">
                    <div>
                      <span className="font-price text-title-md text-card-surface tabular-nums block">
                        {(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr) === 0
                          ? 'Free Entry'
                          : `From ${formatInr(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr)}`}
                      </span>
                      {(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr) > 0 && (
                        <span className="font-label text-label-sm text-purple-light/85">
                          incl. fees &amp; GST
                        </span>
                      )}
                    </div>
                    <Link
                      to={`/events/${activeSlide.slug}`}
                      className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center hover:brightness-95 transition shrink-0"
                    >
                      {(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr) === 0
                        ? 'Book Free Pass'
                        : 'Book Tickets'}
                    </Link>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* PROVABLE TRUST STRIP */}
      <section className="bg-card-surface border-b border-border-line">
        <div className="max-w-container-max mx-auto px-sm md:px-md py-sm grid grid-cols-2 lg:grid-cols-4 gap-sm">
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-electric-purple" aria-hidden="true">
              verified
            </span>
            <span className="font-label text-label-md md:text-label-lg text-main-text">
              KYC-Checked Organizers
            </span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-success" aria-hidden="true">
              lock
            </span>
            <span className="font-label text-label-md md:text-label-lg text-main-text">
              Razorpay UPI &amp; Cards
            </span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-electric-purple" aria-hidden="true">
              qr_code_2
            </span>
            <span className="font-label text-label-md md:text-label-lg text-main-text">
              Instant QR Entry Passes
            </span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-success" aria-hidden="true">
              receipt_long
            </span>
            <span className="font-label text-label-md md:text-label-lg text-main-text">
              All-In Pricing Upfront
            </span>
          </div>
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md flex flex-col gap-xl pt-xl">
        {error && <ErrorRetry message={error} onRetry={loadData} />}

        {/* SECTION 1: UPCOMING IN SELECTED CITY OR HONEST CROSS-CITY RESCUE */}
        <section className="flex flex-col gap-md">
          <div className="flex items-end justify-between gap-sm">
            <div>
              <h2 className="font-headline text-headline-lg text-main-text">
                {city === 'All'
                  ? 'Upcoming Across India'
                  : upcomingRail.isCrossCity
                    ? `Upcoming in ${city} & Across India`
                    : `Upcoming in ${city}`}
              </h2>
              <p className="font-body text-body-md text-muted-text">
                {cityEvents.length > 0 && upcomingRail.isCrossCity
                  ? `${cityEvents.length} verified upcoming show${cityEvents.length === 1 ? '' : 's'} in ${city} plus curated picks across nearby cities`
                  : cityEvents.length > 0
                    ? `${cityEvents.length} verified upcoming show${cityEvents.length === 1 ? '' : 's'} ready for instant booking`
                    : upcomingRail.items.length > 0
                      ? `No upcoming shows left in ${city} beyond the hero spotlight — showing live shows across India`
                      : 'Curated live shows happening across India'}
              </p>
            </div>
            <Link
              to={`/explore?city=${encodeURIComponent(city)}`}
              className="font-label text-label-lg text-electric-purple hover:underline shrink-0"
            >
              View all →
            </Link>
          </div>

          {loading ? (
            <CardSkeleton count={3} />
          ) : upcomingRail.items.length === 0 ? (
            <EmptyState
              icon="event_upcoming"
              title={
                cityEvents.length > 0
                  ? `Featured ${city} spotlight shown above`
                  : `No upcoming events scheduled in ${city} yet`
              }
              message="Switch to All Cities to explore live concerts, comedy nights, and summits happening across India."
              ctaLabel="Browse All Cities"
              onAction={() => setCity('All')}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
              {upcomingRail.items.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          )}
        </section>

        {/* SECTION 2: CATEGORIES WITH REAL COUNTS */}
        {metaCategories.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">Browse Categories</h2>
                <p className="font-body text-body-md text-muted-text">
                  Live catalogue counts across India
                </p>
              </div>
              <Link to="/categories" className="font-label text-label-lg text-electric-purple hover:underline">
                All categories →
              </Link>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-sm">
              {activeCategories.slice(0, 6).map((cat) => {
                const meta = CATEGORY_ICON[cat.name] || { icon: 'event', desc: 'Live experiences' };
                return (
                  <Link
                    key={cat.name}
                    to={`/explore?category=${encodeURIComponent(cat.name)}&city=${encodeURIComponent(city)}`}
                    className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs hover:border-electric-purple/40 hover:-translate-y-0.5 transition-all shadow-md"
                  >
                    <div className="flex items-center justify-between gap-xs">
                      <span className="w-10 h-10 rounded-md bg-purple-light text-electric-purple inline-flex items-center justify-center">
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          {meta.icon}
                        </span>
                      </span>
                      <span className="px-xs py-micro rounded-full bg-page-bg font-label text-label-sm text-main-text tabular-nums">
                        {cat.count} live
                      </span>
                    </div>
                    <span className="font-title text-title-md text-main-text">{cat.name}</span>
                    <span className="font-body text-label-md text-muted-text">{meta.desc}</span>
                  </Link>
                );
              })}
              {activeCategories.length < 6 &&
                comingSoonCategories.slice(0, 6 - activeCategories.length).map((cat) => {
                  const meta = CATEGORY_ICON[cat.name] || { icon: 'event', desc: 'Launching soon' };
                  return (
                    <div
                      key={cat.name}
                      className="bg-card-surface/70 border border-dashed border-border-line rounded-lg p-md flex flex-col gap-xs opacity-75"
                    >
                      <div className="flex items-center justify-between gap-xs">
                        <span className="w-10 h-10 rounded-md bg-page-bg text-muted-text inline-flex items-center justify-center">
                          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                            {meta.icon}
                          </span>
                        </span>
                        <span className="px-xs py-micro rounded-full bg-page-bg font-label text-label-sm text-muted-text">
                          Coming soon
                        </span>
                      </div>
                      <span className="font-title text-title-md text-main-text">{cat.name}</span>
                      <span className="font-body text-label-md text-muted-text">{meta.desc}</span>
                    </div>
                  );
                })}
            </div>
          </section>
        )}

        {/* SECTION 3: WEEKEND & TRENDING PICKS (HIDDEN WHEN THIN <3, CROSS-CITY LABELLED) */}
        {trendingRail.items.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">
                  {trendingRail.isCrossCity
                    ? 'Trending Across India & Weekend Highlights'
                    : 'Trending & Weekend Highlights'}
                </h2>
                <p className="font-body text-body-md text-muted-text">
                  {trendingRail.isCrossCity
                    ? 'Popular live shows across Indian cities (hero spotlight excluded)'
                    : 'More popular live shows in your city'}
                </p>
              </div>
              <Link to="/map" className="font-label text-label-lg text-electric-purple hover:underline shrink-0">
                Explore Interactive Map →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
              {trendingRail.items.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          </section>
        )}

        {/* SECTION 4: UNDER ₹499 & FREE EXPERIENCES (HIDDEN WHEN THIN <3, STRICTLY NON-DUPLICATE) */}
        {under499Rail.items.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">
                  {under499Rail.isCrossCity
                    ? 'Under ₹499 & Free Picks Across India'
                    : 'Under ₹499 & Free Picks'}
                </h2>
                <p className="font-body text-body-md text-muted-text">
                  Workshops, tech summits &amp; community experiences under ₹499 base price
                </p>
              </div>
              <Link
                to="/explore?priceMax=499&priceMaxStrict=true&city=All"
                className="font-label text-label-lg text-electric-purple hover:underline shrink-0"
              >
                See all under ₹499 →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
              {under499Rail.items.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          </section>
        )}

        {/* SECTION 5: CITIES ACROSS INDIA (REAL COUNTS) */}
        {metaCities.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">Explore Cities</h2>
                <p className="font-body text-body-md text-muted-text">
                  Switch cities to see live shows near each hub
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-sm">
              {metaCities.map((ct) => (
                <button
                  key={ct.name}
                  type="button"
                  onClick={() => {
                    setCity(ct.name);
                    navigate(`/explore?city=${encodeURIComponent(ct.name)}`);
                  }}
                  className={`p-md rounded-lg border text-left transition flex flex-col gap-micro ${
                    city === ct.name
                      ? 'bg-deep-navy text-card-surface border-electric-purple'
                      : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple/50'
                  }`}
                >
                  <span className="font-title text-title-md">{ct.name}</span>
                  <span
                    className={`font-label text-label-sm tabular-nums ${
                      city === ct.name ? 'text-purple-light' : 'text-muted-text'
                    }`}
                  >
                    {ct.eventCount === 0
                      ? 'Coming soon'
                      : `${ct.eventCount} live event${ct.eventCount === 1 ? '' : 's'}`}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* SECTION 6: ORGANIZER ACQUISITION CTA */}
        <section className="rounded-xl bg-deep-navy text-card-surface border border-navy-surface p-lg md:p-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-md">
          <div className="max-w-xl flex flex-col gap-xs">
            <span className="px-sm py-micro rounded-full bg-electric-purple/25 text-purple-light font-label text-label-sm uppercase w-fit">
              Event Ghuru Organizer Studio
            </span>
            <h2 className="font-headline text-headline-lg text-card-surface">
              Hosting a concert, comedy show, or workshop?
            </h2>
            <p className="font-body text-body-md text-purple-light">
              Launch tickets in minutes with KYC verification, QR check-in scanning, and GST-ready
              payouts via Razorpay.
            </p>
          </div>
          <Link
            to="/for-organizers"
            className="min-h-[48px] px-lg rounded-md bg-electric-purple text-card-surface font-label text-label-lg inline-flex items-center gap-xs hover:brightness-110 transition shrink-0"
          >
            Host Your Event →
          </Link>
        </section>
      </div>
    </div>
  );
}

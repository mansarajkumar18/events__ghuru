import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { CategoryTile, CityTile } from '../../components/ui/DiscoveryTiles';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import {
  buildHomeDiscoverySections,
  type HomeEventVelocity,
} from '../../lib/discoveryRules';
import { parseNaturalSearchQuery } from '../../lib/naturalSearch';
import { HomeHeroSection } from '../../components/home/HomeHeroSection';
import { WeekendQuickFinderStrip } from '../../components/home/WeekendQuickFinderStrip';
import {
  VerifiedOrganizersSpotlight,
  type VerifiedOrganizerSpotlightItem,
} from '../../components/home/VerifiedOrganizersSpotlight';
import {
  HomeValuePropsSection,
  ThinCityAlertCard,
} from '../../components/home/HomeValuePropsSection';

interface HomeInsightsResponse {
  velocity7d: Record<string, HomeEventVelocity>;
  verifiedOrganizers: VerifiedOrganizerSpotlightItem[];
  personalization: {
    isPersonalized: boolean;
    userCity: string | null;
    interests: string[];
    wishlistCategories: string[];
    reasonsByEventId: Record<string, string>;
  };
  trendingIdsOrdered: string[];
}

const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  Concerts: 'Stadium tours, indie sets & live music nights',
  Comedy: 'Stand-up specials, improv & club showcases',
  'Food Festivals': 'Curated street tastings, pop-ups & trucks',
  Sports: 'Live fan screenings, cricket & active mornings',
  Workshops: 'Hands-on pottery, studio art & creative crafts',
  'Tech & Meetups': 'AI builder summits, founder mixers & talks',
  'Arts & Culture': 'Sufi evenings, heritage walks & theatre',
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
  const [commissionPercent, setCommissionPercent] = useState<number>(8);
  const [insights, setInsights] = useState<HomeInsightsResponse | null>(null);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchText, setSearchText] = useState('');
  const [searchCity, setSearchCity] = useState(city === 'All' ? 'Chennai' : city);
  const [searchDate, setSearchDate] = useState('THIS_WEEKEND');
  const [nearMeState, setNearMeState] = useState({ locating: false, message: '' });
  const [showLaunchingSoon, setShowLaunchingSoon] = useState(false);
  const loadSeqRef = useRef(0);
  const metaLoadedRef = useRef(false);

  const loadData = async () => {
    const reqId = ++loadSeqRef.current;
    setLoading(true);
    setError('');
    try {
      const needStaticMeta = !metaLoadedRef.current;
      const needAllFetch = !metaLoadedRef.current || allEvents.length === 0;
      const [allRes, metaRes, insightsRes, wishRes] = await Promise.all([
        needAllFetch
          ? apiFetch<{ events: EventDoc[] }>('/events?city=All&limit=40')
          : Promise.resolve({ events: allEvents }),
        needStaticMeta
          ? apiFetch<{
              categories: Array<{ name: string; count: number }>;
              cities: Array<{ name: string; eventCount: number }>;
              commissionPercent?: number;
            }>('/events/meta').catch(() => ({
              categories: [],
              cities: [],
              commissionPercent: 8,
            }))
          : Promise.resolve(null),
        !insights || needStaticMeta
          ? apiFetch<HomeInsightsResponse>('/events/home-insights').catch(() => null)
          : Promise.resolve(insights),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({ wishlistIds: [] }))
          : Promise.resolve({ wishlistIds: [] }),
      ]);
      if (reqId !== loadSeqRef.current) return;

      let resolvedCityEvents =
        city === 'All' ? allRes.events : allRes.events.filter((e) => e.city === city);
      // If catalogue grows beyond 40 live events, also fetch city-specific endpoint cleanly
      if (city !== 'All' && allRes.events.length >= 40) {
        const specific = await apiFetch<{ events: EventDoc[] }>(
          `/events?city=${encodeURIComponent(city)}`
        ).catch(() => null);
        if (specific) resolvedCityEvents = specific.events;
        if (reqId !== loadSeqRef.current) return;
      }

      setAllEvents(allRes.events);
      setCityEvents(resolvedCityEvents);
      if (metaRes) {
        metaLoadedRef.current = true;
        setMetaCategories(metaRes.categories || []);
        setMetaCities(metaRes.cities || []);
        setCommissionPercent(metaRes.commissionPercent ?? 8);
      }
      setInsights(insightsRes);
      setWishlistIds(wishRes.wishlistIds);
    } catch (err) {
      if (reqId !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to fetch events');
    } finally {
      if (reqId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setSearchCity(city);
    loadData();
  }, [city]);

  useEffect(() => {
    // Re-fetch user-scoped insights/wishlist cleanly if auth state changes after mount
    if (!metaLoadedRef.current) return;
    Promise.all([
      apiFetch<HomeInsightsResponse>('/events/home-insights').catch(() => null),
      user
        ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({ wishlistIds: [] }))
        : Promise.resolve({ wishlistIds: [] }),
    ]).then(([insightsRes, wishRes]) => {
      if (insightsRes) setInsights(insightsRes);
      setWishlistIds(wishRes.wishlistIds);
    });
  }, [user?.id]);

  const trackClick = (event: EventDoc, bannerSlot: string) => {
    apiFetch('/events/track', {
      method: 'POST',
      body: JSON.stringify({
        stage: 'BANNER_CLICK',
        eventId: event._id,
        city: event.city,
        category: event.category,
        bannerSlot,
      }),
    }).catch(() => {});
  };

  const {
    carouselPool,
    isThinCity,
    personalized,
    upcoming: upcomingRail,
    weekendOrTrending: trendingRail,
    under499: under499Rail,
    dateNightOrFamily: dateFamilyRail,
  } = useMemo(
    () =>
      buildHomeDiscoverySections({
        city,
        cityEvents,
        allEvents,
        velocity7d: insights?.velocity7d,
        personalizedReasons: insights?.personalization.reasonsByEventId,
        isPersonalized: Boolean(user && insights?.personalization.isPersonalized),
        minRailSize: 3,
      }),
    [city, cityEvents, allEvents, insights, user?.id]
  );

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
    const raw = (qOverride ?? searchText).trim();
    const parsed = parseNaturalSearchQuery(raw);
    const effectiveCity = parsed.city || searchCity || city;
    if (effectiveCity && effectiveCity !== city) {
      setCity(effectiveCity, { manual: true });
    }

    if (parsed.hasStructuredIntent) {
      const qs = new URLSearchParams();
      qs.set('city', effectiveCity || 'All');
      if (parsed.category) qs.set('category', parsed.category);
      if (parsed.mood) qs.set('mood', parsed.mood);
      if (parsed.freeOnly) qs.set('freeOnly', 'true');
      if (parsed.priceMax !== undefined) {
        qs.set('priceMax', String(parsed.priceMax));
        if (parsed.priceMaxStrict) qs.set('priceMaxStrict', 'true');
      }
      if (parsed.timeBucket || searchDate) {
        qs.set('timeBucket', parsed.timeBucket || searchDate);
      }
      if (parsed.cleanKeyword) qs.set('q', parsed.cleanKeyword);
      navigate(`/explore?${qs.toString()}`);
      return;
    }

    const params = new URLSearchParams();
    if (raw) params.set('q', raw);
    params.set('city', effectiveCity || 'All');
    if (searchDate) params.set('timeBucket', searchDate);
    navigate(`/search?${params.toString()}`);
  };

  const handleNearMeClick = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      navigate(`/map?city=${encodeURIComponent(city)}`);
      return;
    }
    setNearMeState({ locating: true, message: '' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNearMeState({ locating: false, message: '' });
        navigate(
          `/map?city=All&lat=${pos.coords.latitude.toFixed(5)}&lng=${pos.coords.longitude.toFixed(5)}`
        );
      },
      () => {
        setNearMeState({
          locating: false,
          message: `Location permission needed for Near Me sorting. Showing ${city} venues on the map instead.`,
        });
      },
      { enableHighAccuracy: false, timeout: 7000 }
    );
  };

  const activeCategories = metaCategories.filter((c) => c.count > 0);
  const comingSoonCategories = metaCategories.filter((c) => c.count === 0);
  const activeCities = metaCities.filter((c) => c.eventCount > 0);
  const comingSoonCities = metaCities.filter((c) => c.eventCount === 0);

  return (
    <div className="eg-page-enter" data-home-loaded={loading ? 'false' : 'true'}>
      {/* FULL-BLEED CINEMATIC HERO + NATURAL SEARCH + ACCESSIBLE CAROUSEL */}
      <HomeHeroSection
        city={city}
        cityEventsCount={cityEvents.length}
        carouselPool={carouselPool}
        loading={loading}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        searchCity={searchCity}
        onSearchCityChange={setSearchCity}
        searchDate={searchDate}
        onSearchDateChange={setSearchDate}
        onSearchSubmit={submitSearch}
        onNearMeClick={handleNearMeClick}
        nearMeState={nearMeState}
        onTrackHeroClick={(ev) => trackClick(ev, 'hero-carousel')}
      />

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

        {/* INTERACTIVE WEEKEND QUICK FINDER */}
        {!loading && allEvents.length > 0 && (
          <WeekendQuickFinderStrip city={city} allEvents={allEvents} />
        )}

        {/* THIN-CITY RESCUE + SAVED SEARCH ALERT WHEN CITY HAS 0 OR 1 EVENT (FEATURED IN HERO ABOVE) */}
        {!loading && isThinCity && (
          <ThinCityAlertCard
            city={city}
            userEmail={user?.email}
            sameCityCount={cityEvents.length}
          />
        )}

        {/* PERSONALIZED RAIL — STRICTLY FOR LOGGED-IN USERS WITH REAL SIGNALS (CITY / INTERESTS / WISHLIST) */}
        {user && personalized.items.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">
                  Picked For Your Interests
                </h2>
                <p className="font-body text-body-md text-secondary-text">
                  {insights?.personalization.interests.length
                    ? `Matched to your saved interests (${insights.personalization.interests.join(', ')}) and city preferences`
                    : `Based on your city preference (${insights?.personalization.userCity || city}) and saved shows`}
                </p>
              </div>
              <Link to="/profile" className="font-label text-label-lg text-electric-purple hover:underline shrink-0">
                Tune interests →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
              {personalized.items.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                  onCardClick={() => trackClick(ev, 'home-personalized')}
                  reasonText={personalized.reasons[ev._id]}
                />
              ))}
            </div>
          </section>
        )}

        {/* SECTION 1: UPCOMING IN CITY (OR LABELLED NEARBY CITIES RESCUE) */}
        <section id="upcoming-events" className="flex flex-col gap-md scroll-mt-20">
          <div className="flex items-end justify-between gap-sm">
            <div>
              <h2 className="font-headline text-headline-lg text-main-text">
                {city === 'All'
                  ? 'Upcoming Across India'
                  : upcomingRail.isCrossCity
                    ? `Live Nearby & Beyond ${city}`
                    : `Upcoming in ${city}`}
              </h2>
              <p className="font-body text-body-md text-secondary-text">
                {cityEvents.length === 1 && upcomingRail.isCrossCity
                  ? `${city}'s live show is spotlighted in the hero above — here are verified shows happening in other Indian cities`
                  : cityEvents.length > 0 && upcomingRail.isCrossCity
                    ? `Remaining ${city} shows paired with curated events from nearby Indian hubs (hero spotlight excluded)`
                    : cityEvents.length > 0
                      ? `${cityEvents.length} verified upcoming show${cityEvents.length === 1 ? '' : 's'} ready for instant booking`
                      : `Curated live shows happening across India`}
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
                  onCardClick={() => trackClick(ev, 'home-upcoming')}
                  reasonText={
                    city !== 'All' && ev.city !== city ? `In nearby hub ${ev.city}` : undefined
                  }
                />
              ))}
            </div>
          )}
        </section>

        {/* SECTION 2: TRENDING (REAL 7-DAY VELOCITY, LABELLED) */}
        {trendingRail.items.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">
                  {trendingRail.isCrossCity
                    ? 'Trending Across India'
                    : `Trending in ${city}`}
                </h2>
                <p className="font-body text-body-md text-secondary-text">
                  {trendingRail.isCrossCity
                    ? 'Ranked by 7-day booking & page view activity across Indian cities (zero duplicates)'
                    : 'Ranked by recent 7-day activity in your city'}
                </p>
              </div>
              <Link to="/map" className="font-label text-label-lg text-electric-purple hover:underline shrink-0">
                Explore Map →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
              {trendingRail.items.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                  onCardClick={() => trackClick(ev, 'home-trending')}
                  reasonText={insights?.velocity7d?.[ev._id]?.label}
                />
              ))}
            </div>
          </section>
        )}

        {/* SECTION 3: UNDER ₹499 & FREE / DATE NIGHT & FAMILY COLLECTIONS */}
        {(under499Rail.items.length > 0 || dateFamilyRail.items.length > 0) && (
          <section className="flex flex-col gap-lg">
            {under499Rail.items.length > 0 && (
              <div className="flex flex-col gap-md">
                <div className="flex items-end justify-between gap-sm">
                  <div>
                    <h2 className="font-headline text-headline-lg text-main-text">
                      {under499Rail.isCrossCity
                        ? 'Under ₹499 & Free Picks Across India'
                        : 'Under ₹499 & Free Picks'}
                    </h2>
                    <p className="font-body text-body-md text-secondary-text">
                      Community meetups, screenings &amp; shows starting under ₹499 base price
                    </p>
                  </div>
                  <Link
                    to="/explore?priceMax=499&priceMaxStrict=true&city=All"
                    className="font-label text-label-lg text-electric-purple hover:underline shrink-0"
                  >
                    See all under ₹499 →
                  </Link>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
                  {under499Rail.items.map((ev) => (
                    <EventCard
                      key={ev._id}
                      event={ev}
                      wishlisted={wishlistIds.includes(ev._id)}
                      onToggleWishlist={handleToggleWishlist}
                      onCardClick={() => trackClick(ev, 'home-under499')}
                    />
                  ))}
                </div>
              </div>
            )}

            {dateFamilyRail.items.length > 0 && (
              <div className="flex flex-col gap-md">
                <div className="flex items-end justify-between gap-sm">
                  <div>
                    <h2 className="font-headline text-headline-lg text-main-text">
                      Date Night &amp; Family Collections
                    </h2>
                    <p className="font-body text-body-md text-secondary-text">
                      Acoustic sets, Sufi nights, comedy clubs &amp; weekend workshops
                    </p>
                  </div>
                  <Link
                    to="/explore?mood=Date+Night&city=All"
                    className="font-label text-label-lg text-electric-purple hover:underline shrink-0"
                  >
                    Browse mood collections →
                  </Link>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
                  {dateFamilyRail.items.map((ev) => (
                    <EventCard
                      key={ev._id}
                      event={ev}
                      wishlisted={wishlistIds.includes(ev._id)}
                      onToggleWishlist={handleToggleWishlist}
                      onCardClick={() => trackClick(ev, 'home-date-family')}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* SECTION 4: VERIFIED ORGANIZERS SPOTLIGHT (TRUST PASSPORT MINI) */}
        {insights?.verifiedOrganizers && insights.verifiedOrganizers.length > 0 && (
          <VerifiedOrganizersSpotlight organizers={insights.verifiedOrganizers} />
        )}

        {/* SECTION 5: EXPLORE CITIES VISUAL ACCENT TILES */}
        {activeCities.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">Explore Cities</h2>
                <p className="font-body text-body-md text-secondary-text">
                  Jump directly to live calendars across active hubs
                </p>
              </div>
              {comingSoonCities.length > 0 && (
                <span className="font-label text-label-sm text-secondary-text">
                  Expanding next: {comingSoonCities.map((c) => c.name).join(', ')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-sm">
              {activeCities.map((ct) => (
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

        {/* SECTION 6: VISUAL 4:5 CATEGORIES WITH HIDDEN 0-EVENT DISCLOSURE */}
        {metaCategories.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between gap-sm">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">
                  Explore by Category
                </h2>
                <p className="font-body text-body-md text-secondary-text">
                  Visual experience guides with live inventory counts across India
                </p>
              </div>
              <Link to="/categories" className="font-label text-label-lg text-electric-purple hover:underline shrink-0">
                All categories →
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-sm">
              {activeCategories.slice(0, 6).map((cat) => (
                <CategoryTile
                  key={cat.name}
                  name={cat.name}
                  description={CATEGORY_DESCRIPTIONS[cat.name] || 'Live curated experiences'}
                  count={cat.count}
                  to={`/explore?category=${encodeURIComponent(cat.name)}&city=${encodeURIComponent(city)}`}
                />
              ))}
            </div>

            {comingSoonCategories.length > 0 && (
              <div className="pt-xs">
                <button
                  type="button"
                  onClick={() => setShowLaunchingSoon((v) => !v)}
                  aria-expanded={showLaunchingSoon}
                  className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface text-secondary-text font-label text-label-md inline-flex items-center gap-xs hover:border-electric-purple transition"
                >
                  <span>
                    {showLaunchingSoon ? 'Hide' : 'Show'} launching-soon categories (
                    {comingSoonCategories.length})
                  </span>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {showLaunchingSoon ? 'expand_less' : 'expand_more'}
                  </span>
                </button>
                {showLaunchingSoon && (
                  <div className="mt-sm grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-sm">
                    {comingSoonCategories.map((cat) => (
                      <CategoryTile
                        key={cat.name}
                        name={cat.name}
                        description="Coming soon in this city"
                        count={0}
                        to="/categories"
                        disabled
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* SECTION 7: BUILT-ONLY NO-SURPRISE GUARANTEES & TRANSPARENT ORGANIZER STUDIO CTA */}
        <HomeValuePropsSection commissionPercent={commissionPercent} />
      </div>
    </div>
  );
}

import type { EventDoc } from '../types';

export interface HomeEventVelocity {
  bookings7d: number;
  views7d: number;
  score: number;
  label: string | null;
}

export interface HomeDiscoveryRail {
  items: EventDoc[];
  isCrossCity: boolean;
  sameCityCount: number;
  crossCityCount: number;
}

export interface HomeDiscoverySections {
  carouselPool: EventDoc[];
  isThinCity: boolean;
  personalized: {
    items: EventDoc[];
    reasons: Record<string, string>;
  };
  upcoming: HomeDiscoveryRail;
  weekendOrTrending: HomeDiscoveryRail;
  under499: HomeDiscoveryRail;
  dateNightOrFamily: HomeDiscoveryRail;
}

/**
 * Shared Phase 3 Home Discovery & Thin-Catalogue Allocation Engine.
 * Guarantees:
 * 1. An event ID can appear in AT MOST ONE section across the entire Home page (hero + rails = 0 duplicates).
 * 2. Works cleanly for 1-event cities, mid-size cities (2-5), and large catalogues (10+ events).
 * 3. Personalization section only populates when authenticated real user reasons exist.
 * 4. Trending rail uses real 7-day booking/view velocity ordering first.
 */
export function buildHomeDiscoverySections(params: {
  city: string;
  cityEvents: EventDoc[];
  allEvents: EventDoc[];
  velocity7d?: Record<string, HomeEventVelocity>;
  personalizedReasons?: Record<string, string>;
  isPersonalized?: boolean;
  minRailSize?: number;
}): HomeDiscoverySections {
  const {
    city,
    cityEvents,
    allEvents,
    velocity7d = {},
    personalizedReasons = {},
    isPersonalized = false,
    minRailSize = 3,
  } = params;

  const uniqueAll = new Map<string, EventDoc>();
  for (const e of [...cityEvents, ...allEvents]) {
    if (!uniqueAll.has(e._id)) uniqueAll.set(e._id, e);
  }
  const deduplicatedAll = Array.from(uniqueAll.values());

  // Reserve events for rails below when total live catalogue is modest; scale hero up to 5 on rich catalogues
  const maxHeroSlides =
    city !== 'All' && cityEvents.length === 1
      ? 1
      : deduplicatedAll.length >= 12
        ? 5
        : deduplicatedAll.length >= 8
          ? 3
          : deduplicatedAll.length >= 5
            ? 2
            : 1;

  const carouselSource = cityEvents.length > 0 ? cityEvents : deduplicatedAll;
  const carouselPool = carouselSource
    .slice()
    .sort(
      (a, b) =>
        Number(b.featured) - Number(a.featured) ||
        (velocity7d[b._id]?.score ?? 0) - (velocity7d[a._id]?.score ?? 0) ||
        Number(b.trending) - Number(a.trending)
    )
    .slice(0, maxHeroSlides);

  const shownIds = new Set<string>(carouselPool.map((e) => e._id));

  const sameCityRemaining = cityEvents.filter((e) => !shownIds.has(e._id));
  const otherCityRemaining =
    city === 'All'
      ? []
      : deduplicatedAll.filter((e) => !shownIds.has(e._id) && e.city !== city);

  const isThinCity = city !== 'All' && cityEvents.length <= 1;

  // Optional Personalization Rail (logged-in users with real profile/interest/wishlist signals only)
  const personalizedItems: EventDoc[] = [];
  if (isPersonalized && Object.keys(personalizedReasons).length > 0) {
    const pCandidates = [...sameCityRemaining, ...otherCityRemaining].filter(
      (e) => Boolean(personalizedReasons[e._id])
    );
    const minPersonalized = isThinCity ? 3 : Math.min(3, pCandidates.length);
    if (pCandidates.length >= 2) {
      for (const ev of pCandidates.slice(0, Math.max(minPersonalized, 3))) {
        personalizedItems.push(ev);
        shownIds.add(ev._id);
      }
    }
  }

  const sameCityAfterPersonal = cityEvents.filter((e) => !shownIds.has(e._id));
  const otherCityAfterPersonal =
    city === 'All'
      ? []
      : deduplicatedAll.filter((e) => !shownIds.has(e._id) && e.city !== city);

  // Rail 1: Upcoming / Nearby Rescue (same city first, labelled cross-city fill up to minRailSize)
  const upcomingPicked: EventDoc[] = [...sameCityAfterPersonal.slice(0, minRailSize)];
  if (upcomingPicked.length < minRailSize) {
    for (const ev of otherCityAfterPersonal) {
      if (upcomingPicked.length >= minRailSize) break;
      if (!upcomingPicked.some((x) => x._id === ev._id)) {
        upcomingPicked.push(ev);
      }
    }
  }
  upcomingPicked.forEach((e) => shownIds.add(e._id));

  const makeRail = (picked: EventDoc[]): HomeDiscoveryRail => {
    const sameCityCount = picked.filter((e) => city === 'All' || e.city === city).length;
    const crossCityCount = picked.length - sameCityCount;
    return {
      items: picked,
      isCrossCity: city !== 'All' && crossCityCount > 0,
      sameCityCount,
      crossCityCount,
    };
  };

  const remainingPool = [
    ...cityEvents.filter((e) => !shownIds.has(e._id)),
    ...(city === 'All'
      ? []
      : deduplicatedAll.filter((e) => !shownIds.has(e._id) && e.city !== city)),
  ];

  // Rail 2: Trending ordered by real 7-day booking/view velocity (hide if thin < 2 remaining, prefer >= 3)
  const trendingCandidates = remainingPool
    .slice()
    .sort((a, b) => {
      const va = velocity7d[a._id]?.score ?? 0;
      const vb = velocity7d[b._id]?.score ?? 0;
      if (vb !== va) return vb - va;
      return Number(b.trending) - Number(a.trending);
    })
    .filter((e) => (velocity7d[e._id]?.score ?? 0) > 0 || e.trending || e.timeBucket === 'THIS_WEEKEND');

  const weekendPicked =
    trendingCandidates.length >= minRailSize
      ? trendingCandidates.slice(0, minRailSize)
      : trendingCandidates.length >= 2 && remainingPool.length >= 2
        ? trendingCandidates
        : [];
  weekendPicked.forEach((e) => shownIds.add(e._id));

  // Rail 3: Under ₹499 & Free Experiences (strictly unseen)
  const under499Pool = remainingPool.filter(
    (e) => !shownIds.has(e._id) && (e.minPriceInr === 0 || e.minPriceInr < 499)
  );
  const under499Picked = under499Pool.length >= 2 ? under499Pool.slice(0, minRailSize) : [];
  under499Picked.forEach((e) => shownIds.add(e._id));

  // Rail 4: Date Night & Family Picks (strictly unseen)
  const dateFamilyPool = remainingPool.filter(
    (e) =>
      !shownIds.has(e._id) &&
      e.moodTags.some((m) => m === 'Date Night' || m === 'Family Friendly')
  );
  const dateFamilyPicked = dateFamilyPool.length >= 2 ? dateFamilyPool.slice(0, minRailSize) : [];
  dateFamilyPicked.forEach((e) => shownIds.add(e._id));

  return {
    carouselPool,
    isThinCity,
    personalized: {
      items: personalizedItems,
      reasons: personalizedReasons,
    },
    upcoming: makeRail(upcomingPicked),
    weekendOrTrending: makeRail(weekendPicked),
    under499: makeRail(under499Picked),
    dateNightOrFamily: makeRail(dateFamilyPicked),
  };
}

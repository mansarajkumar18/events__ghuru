import type { EventDoc } from '../types';

export interface HomeDiscoveryRail {
  items: EventDoc[];
  isCrossCity: boolean;
  sameCityCount: number;
  crossCityCount: number;
}

export interface HomeDiscoverySections {
  carouselPool: EventDoc[];
  upcoming: HomeDiscoveryRail;
  weekendOrTrending: HomeDiscoveryRail;
  under499: HomeDiscoveryRail;
}

/**
 * Shared thin-catalogue discovery rules:
 * 1. Hero carousel slides are strictly excluded from all lower discovery card rails (zero duplication).
 * 2. Rails below minimum card density (`minRailSize = 3`) are either rescued cleanly from other cities
 *    (with `isCrossCity = true` for explicit cross-city labelling) or hidden completely.
 */
export function buildHomeDiscoverySections(params: {
  city: string;
  cityEvents: EventDoc[];
  allEvents: EventDoc[];
  minRailSize?: number;
}): HomeDiscoverySections {
  const { city, cityEvents, allEvents, minRailSize = 3 } = params;

  const uniqueAll = new Map<string, EventDoc>();
  for (const e of [...cityEvents, ...allEvents]) {
    if (!uniqueAll.has(e._id)) uniqueAll.set(e._id, e);
  }
  const deduplicatedAll = Array.from(uniqueAll.values());

  // Reserve enough non-hero events for at least one full 3-card shelf when catalogue is thin
  const maxHeroSlides =
    deduplicatedAll.length >= 9 ? 3 : deduplicatedAll.length >= 5 ? 2 : 1;

  const carouselSource = cityEvents.length > 0 ? cityEvents : deduplicatedAll;
  const carouselPool = carouselSource
    .slice()
    .sort((a, b) => Number(b.featured) - Number(a.featured) || Number(b.trending) - Number(a.trending))
    .slice(0, maxHeroSlides);

  const shownIds = new Set<string>(carouselPool.map((e) => e._id));

  const sameCityRemaining = cityEvents.filter((e) => !shownIds.has(e._id));
  const otherCityRemaining = deduplicatedAll.filter(
    (e) => !shownIds.has(e._id) && (city === 'All' || e.city !== city)
  );

  // Upcoming rail: fill same-city first, rescue from cross-city only up to minRailSize (3) when thin
  const upcomingPicked: EventDoc[] = [...sameCityRemaining.slice(0, minRailSize)];
  if (upcomingPicked.length < minRailSize) {
    for (const ev of otherCityRemaining) {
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
    ...deduplicatedAll.filter((e) => !shownIds.has(e._id) && e.city !== city),
  ];

  // Secondary rails: hide if fewer than `minRailSize` cards remain (no thin 1-2 card gaps)
  const trendingCandidates = remainingPool.filter(
    (e) => e.trending || e.timeBucket === 'THIS_WEEKEND'
  );
  const weekendPicked =
    trendingCandidates.length >= minRailSize ? trendingCandidates.slice(0, minRailSize) : [];
  weekendPicked.forEach((e) => shownIds.add(e._id));

  const under499Candidates = remainingPool.filter(
    (e) => !shownIds.has(e._id) && (e.minPriceInr === 0 || e.minPriceInr < 499)
  );
  const under499Picked =
    under499Candidates.length >= minRailSize ? under499Candidates.slice(0, minRailSize) : [];
  under499Picked.forEach((e) => shownIds.add(e._id));

  return {
    carouselPool,
    upcoming: makeRail(upcomingPicked),
    weekendOrTrending: makeRail(weekendPicked),
    under499: makeRail(under499Picked),
  };
}

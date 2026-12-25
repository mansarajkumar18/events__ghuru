import { prisma } from '../config/postgres.js';
import { isEventLiveBookable, shouldExcludeDemoData } from './catalogDefinition.js';
import { computeOrderFeeSnapshot } from './settingsService.js';

export interface HomeEventVelocity {
  bookings7d: number;
  views7d: number;
  score: number;
  label: string | null;
}

export interface VerifiedOrganizerSpotlight {
  userId: string;
  brandName: string;
  city: string;
  categoryFocus: string;
  kycVerified: boolean;
  gstVerified: boolean;
  bankVerified: boolean;
  verifiedSince: string;
  liveEventCount: number;
  completedEventCount: number;
  ordersCount: number;
  followerCount: number;
  isFollowing: boolean;
  ratingAvg: number;
  ratingCount: number;
  nextEvent: {
    id: string;
    slug: string;
    title: string;
    city: string;
    category: string;
    coverImage: string;
    dateDisplay: string;
    minAllInPriceInr: number;
  } | null;
}

export interface HomePersonalization {
  isPersonalized: boolean;
  userCity: string | null;
  interests: string[];
  wishlistCategories: string[];
  reasonsByEventId: Record<string, string>;
}

export interface HomeInsightsPayload {
  velocity7d: Record<string, HomeEventVelocity>;
  verifiedOrganizers: VerifiedOrganizerSpotlight[];
  personalization: HomePersonalization;
  trendingIdsOrdered: string[];
}

interface PublicInsightsSnapshot {
  expiresAt: number;
  velocity7d: Record<string, HomeEventVelocity>;
  verifiedOrganizers: Omit<VerifiedOrganizerSpotlight, 'isFollowing'>[];
  trendingIdsOrdered: string[];
  liveEventsMeta: Array<{ id: string; category: string; city: string }>;
}

const publicSnapshotCache = new Map<string, PublicInsightsSnapshot>();

/**
 * Computes real PostgreSQL-backed home discovery insights in at most 2 compact round-trips
 * (plus a 15s per-mode in-memory public snapshot cache to keep Neon pool load ultra-light):
 * 1. 7-day booking + view velocity per live event (honest demand labels, never fabricated counts).
 * 2. KYC-verified Organizer Spotlight summaries from actual organizer profiles & reviews.
 * 3. Logged-in user personalization reasons based strictly on saved city, interests, and wishlist.
 */
export async function buildHomeInsights(options: {
  userId?: string | null;
  excludeDemoOverride?: unknown;
  includeDemoOverride?: unknown;
}): Promise<HomeInsightsPayload> {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86400 * 1000);

  // Round 1: Config + optional authenticated user personalization data in parallel
  const [cfg, user, wishItems, userFollows] = await Promise.all([
    prisma.platformConfig.findUnique({
      where: { key: 'default' },
      select: {
        featureFlags: true,
        commissionPercent: true,
        convenienceFeePercent: true,
        gstPercent: true,
      },
    }),
    options.userId
      ? prisma.user.findUnique({
          where: { id: options.userId },
          select: { city: true, interests: true },
        })
      : Promise.resolve(null),
    options.userId
      ? prisma.wishlistItem.findMany({
          where: { userId: options.userId },
          select: { eventMongoId: true },
        })
      : Promise.resolve([]),
    options.userId
      ? prisma.organizerFollow.findMany({
          where: { userId: options.userId },
          select: { organizerUserId: true },
        })
      : Promise.resolve([]),
  ]);

  const excludeDemo = await shouldExcludeDemoData({
    excludeDemoOverride: options.excludeDemoOverride,
    includeDemoOverride: options.includeDemoOverride,
    configFlags: cfg?.featureFlags,
  });

  const feeCfg = {
    commissionPercent: cfg?.commissionPercent ?? 8.0,
    convenienceFeePercent: cfg?.convenienceFeePercent ?? 6.5,
    gstPercent: cfg?.gstPercent ?? 18.0,
  };

  const cacheKey = excludeDemo ? 'real-only' : 'with-demo';
  const cached = publicSnapshotCache.get(cacheKey);
  let snapshot: PublicInsightsSnapshot;

  if (cached && cached.expiresAt > Date.now()) {
    snapshot = cached;
  } else {
    // Round 2: Single parallel batch for all public catalogue, velocity, organizer & review signals
    const demoWhere = excludeDemo ? { isDemo: false } : {};
    const [
      allStatusLiveEvents,
      verifiedProfiles,
      bookings7dRows,
      views7dRows,
      orgOrders,
      orgFollowers,
      publishedReviews,
    ] = await Promise.all([
      prisma.event.findMany({
        where: { status: 'LIVE', ...demoWhere },
        select: {
          id: true,
          slug: true,
          title: true,
          city: true,
          category: true,
          coverImage: true,
          dateDisplay: true,
          minPriceInr: true,
          trending: true,
          featured: true,
          organizerPgId: true,
          status: true,
          startAt: true,
          isDemo: true,
        },
        orderBy: [{ startAt: 'asc' }],
      }),
      prisma.organizerProfile.findMany({
        where: {
          kycStatus: 'VERIFIED',
          status: 'ACTIVE',
          ...demoWhere,
        },
        select: {
          userId: true,
          brandName: true,
          city: true,
          categoryFocus: true,
          gstin: true,
          bankVerified: true,
          updatedAt: true,
        },
        take: 8,
      }),
      prisma.booking.groupBy({
        by: ['eventMongoId'],
        where: {
          status: 'CONFIRMED',
          createdAt: { gte: sevenDaysAgo },
          ...demoWhere,
        },
        _count: { _all: true },
      }),
      prisma.analyticsEvent.groupBy({
        by: ['eventId'],
        where: {
          eventId: { not: null },
          stage: { in: ['EVENT_VIEW', 'EVENT_DETAIL', 'BANNER_CLICK'] },
          createdAt: { gte: sevenDaysAgo },
          ...demoWhere,
        },
        _count: { _all: true },
      }),
      prisma.booking.groupBy({
        by: ['organizerPgId'],
        where: {
          organizerPgId: { not: null },
          status: 'CONFIRMED',
          ...demoWhere,
        },
        _count: { _all: true },
      }),
      prisma.organizerFollow.groupBy({
        by: ['organizerUserId'],
        _count: { _all: true },
      }),
      prisma.review.findMany({
        where: {
          moderationStatus: 'PUBLISHED',
          ...demoWhere,
        },
        select: { eventId: true, rating: true },
      }),
    ]);

    const futureLiveEvents = allStatusLiveEvents.filter((ev) =>
      isEventLiveBookable(ev, now, excludeDemo)
    );
    const bookingsMap = new Map(bookings7dRows.map((r) => [r.eventMongoId, r._count._all]));
    const viewsMap = new Map(
      views7dRows.filter((r) => r.eventId).map((r) => [r.eventId as string, r._count._all])
    );

    const velocity7d: Record<string, HomeEventVelocity> = {};
    for (const ev of futureLiveEvents) {
      const b7 = bookingsMap.get(ev.id) || 0;
      const v7 = viewsMap.get(ev.id) || 0;
      const score = b7 * 10 + v7 + (ev.trending ? 5 : 0) + (ev.featured ? 1 : 0);
      const label =
        b7 > 0
          ? `${b7} order${b7 === 1 ? '' : 's'} in last 7d`
          : v7 > 0
            ? `${v7} view${v7 === 1 ? '' : 's'} in last 7d`
            : ev.trending
              ? 'Trending pick'
              : null;
      velocity7d[ev.id] = { bookings7d: b7, views7d: v7, score, label };
    }

    const trendingIdsOrdered = futureLiveEvents
      .slice()
      .sort((a, b) => (velocity7d[b.id]?.score ?? 0) - (velocity7d[a.id]?.score ?? 0))
      .map((e) => e.id);

    const orgIdByEventId = new Map(allStatusLiveEvents.map((e) => [e.id, e.organizerPgId]));
    const revByOrg = new Map<string, { sum: number; count: number }>();
    for (const r of publishedReviews) {
      const orgId = orgIdByEventId.get(r.eventId);
      if (!orgId) continue;
      const cur = revByOrg.get(orgId) || { sum: 0, count: 0 };
      cur.sum += r.rating;
      cur.count += 1;
      revByOrg.set(orgId, cur);
    }

    const ordersByOrg = new Map(
      orgOrders.filter((r) => r.organizerPgId).map((r) => [r.organizerPgId as string, r._count._all])
    );
    const followersByOrg = new Map(orgFollowers.map((r) => [r.organizerUserId, r._count._all]));

    const verifiedOrganizers = verifiedProfiles
      .map((profile) => {
        const events = allStatusLiveEvents.filter((e) => e.organizerPgId === profile.userId);
        const upcoming = events.filter((e) => !e.startAt || new Date(e.startAt) > now);
        const completed = events.filter((e) => Boolean(e.startAt && new Date(e.startAt) <= now));
        const rev = revByOrg.get(profile.userId);
        const ratingCount = rev?.count ?? 0;
        const ratingAvg = ratingCount > 0 ? Number(((rev?.sum ?? 0) / ratingCount).toFixed(1)) : 0;
        const nextEv = upcoming[0] || null;
        const minAllIn =
          nextEv && nextEv.minPriceInr > 0
            ? computeOrderFeeSnapshot({ subtotalInr: nextEv.minPriceInr, ...feeCfg })
                .totalBeforeDiscountInr
            : 0;

        return {
          userId: profile.userId,
          brandName: profile.brandName,
          city: profile.city,
          categoryFocus: profile.categoryFocus || 'Live Experiences',
          kycVerified: true,
          gstVerified: Boolean(profile.gstin),
          bankVerified: Boolean(profile.bankVerified),
          verifiedSince: profile.updatedAt.toISOString(),
          liveEventCount: upcoming.length,
          completedEventCount: completed.length,
          ordersCount: ordersByOrg.get(profile.userId) ?? 0,
          followerCount: followersByOrg.get(profile.userId) ?? 0,
          ratingAvg,
          ratingCount,
          nextEvent: nextEv
            ? {
                id: nextEv.id,
                slug: nextEv.slug,
                title: nextEv.title,
                city: nextEv.city,
                category: nextEv.category,
                coverImage: nextEv.coverImage,
                dateDisplay: nextEv.dateDisplay,
                minAllInPriceInr: minAllIn,
              }
            : null,
        };
      })
      .filter((o) => o.liveEventCount > 0 || o.completedEventCount > 0)
      .sort((a, b) => b.liveEventCount - a.liveEventCount || b.ratingCount - a.ratingCount);

    snapshot = {
      expiresAt: Date.now() + 15000,
      velocity7d,
      verifiedOrganizers,
      trendingIdsOrdered,
      liveEventsMeta: futureLiveEvents.map((e) => ({
        id: e.id,
        category: e.category,
        city: e.city,
      })),
    };
    publicSnapshotCache.set(cacheKey, snapshot);
  }

  const userFollowedSet = new Set(userFollows.map((f: { organizerUserId: string }) => f.organizerUserId));
  const verifiedOrganizers: VerifiedOrganizerSpotlight[] = snapshot.verifiedOrganizers.map((o) => ({
    ...o,
    isFollowing: userFollowedSet.has(o.userId),
  }));

  let personalization: HomePersonalization = {
    isPersonalized: false,
    userCity: null,
    interests: [],
    wishlistCategories: [],
    reasonsByEventId: {},
  };

  if (user) {
    const wishIds = new Set(wishItems.map((w: { eventMongoId: string }) => w.eventMongoId));
    const wishCats = Array.from(
      new Set(snapshot.liveEventsMeta.filter((e) => wishIds.has(e.id)).map((e) => e.category))
    );
    const userInterestsLower = new Set(user.interests.map((i: string) => i.toLowerCase()));
    const reasonsByEventId: Record<string, string> = {};

    for (const ev of snapshot.liveEventsMeta) {
      const interestMatch =
        userInterestsLower.has(ev.category.toLowerCase()) ||
        user.interests.some((i: string) => ev.category.toLowerCase().includes(i.toLowerCase()));
      if (interestMatch) {
        reasonsByEventId[ev.id] = `Matches your ${ev.category} interest`;
      } else if (!wishIds.has(ev.id) && wishCats.includes(ev.category)) {
        reasonsByEventId[ev.id] = `Similar to your saved ${ev.category}`;
      } else if (user.city && ev.city === user.city) {
        reasonsByEventId[ev.id] = `In your city, ${user.city}`;
      }
    }

    personalization = {
      isPersonalized:
        user.interests.length > 0 || wishCats.length > 0 || Object.keys(reasonsByEventId).length > 0,
      userCity: user.city || null,
      interests: user.interests,
      wishlistCategories: wishCats,
      reasonsByEventId,
    };
  }

  return {
    velocity7d: snapshot.velocity7d,
    verifiedOrganizers,
    personalization,
    trendingIdsOrdered: snapshot.trendingIdsOrdered,
  };
}

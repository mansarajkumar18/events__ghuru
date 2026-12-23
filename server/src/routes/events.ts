import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';
import { isBannerScheduledActive, computeOrderFeeSnapshot } from '../services/settingsService.js';
import { asJsonArray, asJsonObject, withMongoId, withMongoIds } from '../utils/prismaCompat.js';

const router = Router();

function computeRemainingCapacity(ticketTiers: unknown): number {
  const tiers = asJsonArray<{ capacity?: number; sold?: number }>(ticketTiers);
  return tiers.reduce((sum, t) => sum + Math.max(0, (Number(t.capacity) || 0) - (Number(t.sold) || 0)), 0);
}

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

function istDayStartUtc(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day) - IST_OFFSET_MS);
}

export function resolveDateFilterWindow(preset?: string, dateFrom?: string, dateTo?: string): { gte: Date; lte: Date } | null {
  if (dateFrom || dateTo) {
    const gte = dateFrom ? new Date(`${dateFrom}T00:00:00+05:30`) : new Date(0);
    const lte = dateTo ? new Date(`${dateTo}T23:59:59.999+05:30`) : new Date('2099-12-31T23:59:59+05:30');
    if (!Number.isNaN(gte.getTime()) && !Number.isNaN(lte.getTime())) {
      return { gte, lte };
    }
  }
  if (!preset) return null;
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();
  const dow = istNow.getUTCDay(); // 0=Sun .. 6=Sat

  if (preset === 'TODAY' || preset === 'TONIGHT') {
    const gte = istDayStartUtc(y, m, d);
    return { gte, lte: new Date(gte.getTime() + 86400000 - 1) };
  }
  if (preset === 'TOMORROW') {
    const gte = istDayStartUtc(y, m, d + 1);
    return { gte, lte: new Date(gte.getTime() + 86400000 - 1) };
  }
  if (preset === 'THIS_WEEKEND') {
    const daysToSat = dow === 6 ? 0 : dow === 0 ? -1 : 6 - dow;
    const satStart = istDayStartUtc(y, m, d + daysToSat);
    const sunEnd = new Date(istDayStartUtc(y, m, d + daysToSat + 2).getTime() - 1);
    return { gte: new Date(Math.max(Date.now(), satStart.getTime())), lte: sunEnd };
  }
  if (preset === 'THIS_MONTH') {
    const gte = istDayStartUtc(y, m, d);
    const monthEnd = new Date(istDayStartUtc(y, m + 1, 1).getTime() - 1);
    return { gte, lte: monthEnd };
  }
  return null;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function matchesFuzzyQuery(ev: {
  title: string;
  subtitle?: string;
  category: string;
  venueName: string;
  neighborhood?: string;
  city: string;
  organizerName: string;
}, query: string): boolean {
  const qLower = query.trim().toLowerCase();
  if (qLower.length < 3) return false;
  const haystack = `${ev.title} ${ev.category} ${ev.venueName} ${ev.neighborhood || ''} ${ev.city} ${ev.organizerName}`.toLowerCase();
  if (haystack.includes(qLower)) return true;
  const words = haystack.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const qWords = qLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (qWords.length === 0) return false;
  const maxDist = qLower.length <= 4 ? 1 : 2;
  return qWords.every((qw) =>
    words.some((w) => w.startsWith(qw) || levenshtein(qw, w) <= maxDist)
  );
}

router.get('/meta', async (req, res, next) => {
  try {
    const now = new Date();
    const [config, liveEvents] = await Promise.all([
      prisma.platformConfig.findUnique({ where: { key: 'default' } }),
      prisma.event.findMany({
        where: {
          status: 'LIVE',
          OR: [{ startAt: null }, { startAt: { gt: now } }],
        },
        select: { city: true, category: true },
      }),
    ]);

    const cityCountMap = new Map<string, number>();
    const categoryCountMap = new Map<string, number>();
    for (const ev of liveEvents) {
      cityCountMap.set(ev.city, (cityCountMap.get(ev.city) || 0) + 1);
      categoryCountMap.set(ev.category, (categoryCountMap.get(ev.category) || 0) + 1);
    }

    const filterCity = typeof req.query.city === 'string' ? req.query.city : undefined;
    const filterCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
    const filterAudience = typeof req.query.audience === 'string' ? req.query.audience : undefined;

    const cities = asJsonArray<{
      name?: string;
      launchState?: string;
      active?: boolean;
      displayOrder?: number;
      eventCount?: number;
    }>(config?.activeCities)
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
      .map((c) => ({
        ...c,
        eventCount: c.name ? cityCountMap.get(c.name) ?? 0 : 0,
      }));

    const categories = asJsonArray<{
      name?: string;
      launchState?: string;
      active?: boolean;
      displayOrder?: number;
      count?: number;
    }>(config?.activeCategories)
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
      .map((c) => ({
        ...c,
        count: c.name ? categoryCountMap.get(c.name) ?? 0 : 0,
      }));

    const featuredBanners = asJsonArray<{
      active?: boolean | null;
      startAt?: Date | string | null;
      endAt?: Date | string | null;
      city?: string | null;
      category?: string | null;
      audience?: string | null;
      displayOrder?: number;
    }>(config?.featuredBannerSlots)
      .filter((b) =>
        isBannerScheduledActive(b, now, {
          city: filterCity,
          category: filterCategory,
          audience: filterAudience,
        })
      )
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

    const announcementBar = asJsonObject<{
      active?: boolean;
      startAt?: string;
      endAt?: string;
    }>(config?.announcementBar);

    const announcementActive =
      Boolean(announcementBar?.active) &&
      (!announcementBar?.startAt || new Date(announcementBar.startAt) <= now) &&
      (!announcementBar?.endAt || new Date(announcementBar.endAt) >= now);

    const cmsPages = asJsonArray<{ slug?: string; title?: string; body?: string }>(config?.cmsPages);

    res.json({
      cities,
      categories,
      totalLiveEvents: liveEvents.length,
      featuredBanners,
      announcementBar: announcementActive ? announcementBar : null,
      featureFlags: config?.featureFlags ?? null,
      maintenanceMode: config?.maintenanceMode ?? { enabled: false },
      cmsPages: cmsPages.map((p) => ({ slug: p.slug, title: p.title, body: p.body })),
      commissionPercent: config?.commissionPercent ?? 8.0,
      convenienceFeePercent: config?.convenienceFeePercent ?? 6.5,
      gstPercent: config?.gstPercent ?? 18.0,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/suggestions', async (req, res, next) => {
  try {
    const qRaw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const cityRaw = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const now = new Date();
    const where: Prisma.EventWhereInput = {
      status: 'LIVE',
      OR: [{ startAt: null }, { startAt: { gt: now } }],
    };
    if (cityRaw && cityRaw !== 'All') {
      where.city = cityRaw;
    }

    const candidates = await prisma.event.findMany({
      where,
      select: {
        id: true,
        slug: true,
        title: true,
        category: true,
        city: true,
        venueName: true,
        neighborhood: true,
        organizerName: true,
        minPriceInr: true,
        featured: true,
        trending: true,
      },
      orderBy: [{ featured: 'desc' }, { ratingCount: 'desc' }],
      take: 40,
    });

    const trending = candidates
      .filter((e) => e.featured || e.trending)
      .slice(0, 5)
      .map((e) => ({ id: e.id, slug: e.slug, title: e.title, category: e.category, city: e.city }));

    if (!qRaw) {
      const topCategories = Array.from(new Set(candidates.map((c) => c.category))).slice(0, 5);
      res.json({ suggestions: candidates.slice(0, 5), categories: topCategories, trending });
      return;
    }

    const qLower = qRaw.toLowerCase();
    let matched = candidates.filter((e) =>
      `${e.title} ${e.category} ${e.venueName} ${e.neighborhood} ${e.city} ${e.organizerName}`
        .toLowerCase()
        .includes(qLower)
    );
    let typoCorrected = false;
    if (matched.length === 0 && qRaw.length >= 3) {
      matched = candidates.filter((e) => matchesFuzzyQuery(e, qRaw));
      typoCorrected = matched.length > 0;
    }

    const categories = Array.from(
      new Set(
        candidates
          .map((c) => c.category)
          .filter((cat) => cat.toLowerCase().includes(qLower) || (qLower.length >= 3 && levenshtein(qLower, cat.toLowerCase()) <= 2))
      )
    ).slice(0, 4);

    res.json({
      suggestions: matched.slice(0, 6),
      categories,
      trending,
      typoCorrected,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const {
      city,
      category,
      q,
      mood,
      timeBucket,
      dateFrom,
      dateTo,
      priceMax,
      priceMaxStrict,
      freeOnly,
      featured,
      trending,
      includeEnded,
      userLat,
      userLng,
      radiusKm,
      sort = 'popular',
      limit = '50',
    } = req.query;

    const now = new Date();
    const where: Prisma.EventWhereInput = { status: 'LIVE' };
    const andClauses: Prisma.EventWhereInput[] = [];
    if (includeEnded !== 'true') {
      andClauses.push({ OR: [{ startAt: null }, { startAt: { gt: now } }] });
    }

    if (city && city !== 'All') {
      where.city = String(city);
    }
    if (category && category !== 'All') {
      where.category = String(category);
    }
    if (mood) {
      where.moodTags = { has: String(mood) };
    }

    const dateFromStr = typeof dateFrom === 'string' && dateFrom ? dateFrom : undefined;
    const dateToStr = typeof dateTo === 'string' && dateTo ? dateTo : undefined;
    const bucketStr = typeof timeBucket === 'string' && timeBucket ? timeBucket : undefined;
    const dateWindow = resolveDateFilterWindow(bucketStr, dateFromStr, dateToStr);

    if (dateFromStr || dateToStr) {
      if (dateWindow) {
        andClauses.push({ startAt: { gte: dateWindow.gte, lte: dateWindow.lte } });
      }
    } else if (bucketStr && bucketStr !== 'ALL') {
      const legacyBucket = bucketStr === 'TODAY' ? 'TONIGHT' : bucketStr;
      if (dateWindow) {
        andClauses.push({
          OR: [
            { startAt: { gte: dateWindow.gte, lte: dateWindow.lte } },
            { timeBucket: legacyBucket },
          ],
        });
      } else {
        where.timeBucket = legacyBucket;
      }
    }

    if (freeOnly === 'true') {
      where.minPriceInr = 0;
    } else if (priceMax) {
      const cap = Number(priceMax);
      if (Number.isFinite(cap)) {
        where.minPriceInr = priceMaxStrict === 'true' ? { lt: cap } : { lte: cap };
      }
    }
    if (featured === 'true') {
      where.featured = true;
    }
    if (trending === 'true') {
      where.trending = true;
    }

    const baseWhere: Prisma.EventWhereInput = {
      ...where,
      ...(andClauses.length > 0 ? { AND: [...andClauses] } : {}),
    };

    const qStr = typeof q === 'string' ? q.trim() : '';
    if (qStr) {
      andClauses.push({
        OR: [
          { title: { contains: qStr, mode: 'insensitive' } },
          { subtitle: { contains: qStr, mode: 'insensitive' } },
          { category: { contains: qStr, mode: 'insensitive' } },
          { venueName: { contains: qStr, mode: 'insensitive' } },
          { neighborhood: { contains: qStr, mode: 'insensitive' } },
          { city: { contains: qStr, mode: 'insensitive' } },
          { organizerName: { contains: qStr, mode: 'insensitive' } },
        ],
      });
    }
    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    let orderBy: Prisma.EventOrderByWithRelationInput = { ratingCount: 'desc' };
    if (sort === 'price_asc') orderBy = { minPriceInr: 'asc' };
    if (sort === 'price_desc') orderBy = { minPriceInr: 'desc' };
    if (sort === 'rating') orderBy = { ratingAvg: 'desc' };
    if (sort === 'newest') orderBy = { createdAt: 'desc' };

    let [rawEvents, cfg] = await Promise.all([
      prisma.event.findMany({
        where,
        orderBy,
        take: Math.min(Number(limit) || 50, 100),
      }),
      prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { commissionPercent: true, convenienceFeePercent: true, gstPercent: true },
      }),
    ]);

    let typoCorrectedFrom: string | null = null;
    if (qStr && qStr.length >= 3 && rawEvents.length === 0) {
      const candidates = await prisma.event.findMany({
        where: baseWhere,
        orderBy,
        take: 60,
      });
      const fuzzy = candidates.filter((ev) => matchesFuzzyQuery(ev, qStr));
      if (fuzzy.length > 0) {
        rawEvents = fuzzy;
        typoCorrectedFrom = qStr;
      }
    }

    const convenienceFeePercent = cfg?.convenienceFeePercent ?? 6.5;
    const gstPercent = cfg?.gstPercent ?? 18.0;

    const eventIds = rawEvents.map((e) => e.id);
    const reviewAggs =
      eventIds.length > 0
        ? await prisma.review.groupBy({
            by: ['eventId'],
            where: { eventId: { in: eventIds }, moderationStatus: 'PUBLISHED' },
            _count: { _all: true },
            _avg: { rating: true },
          })
        : [];
    const revStatsByEvent = new Map(reviewAggs.map((r) => [r.eventId, r]));

    const parsedUserLat = userLat !== undefined && userLat !== '' ? Number(userLat) : NaN;
    const parsedUserLng = userLng !== undefined && userLng !== '' ? Number(userLng) : NaN;
    const hasUserCoords = Number.isFinite(parsedUserLat) && Number.isFinite(parsedUserLng);
    const maxRadius = radiusKm !== undefined && radiusKm !== '' ? Number(radiusKm) : NaN;

    let events = withMongoIds(rawEvents).map((ev) => {
      const stat = revStatsByEvent.get(ev.id);
      const realCount = stat?._count._all ?? 0;
      const realAvg = stat?._avg.rating ? Number(stat._avg.rating.toFixed(1)) : 0;
      const remainingCapacity = computeRemainingCapacity(ev.ticketTiers);
      const isEnded = Boolean(ev.startAt && new Date(ev.startAt) <= now);
      const isSoldOut = ev.availabilityStatus === 'SOLD_OUT' || remainingCapacity <= 0;
      const minAllInPriceInr =
        ev.minPriceInr > 0
          ? computeOrderFeeSnapshot({
              subtotalInr: ev.minPriceInr,
              commissionPercent: cfg?.commissionPercent ?? 8.0,
              convenienceFeePercent,
              gstPercent,
            }).totalBeforeDiscountInr
          : 0;
      const computedDist =
        hasUserCoords && Number.isFinite(ev.lat) && Number.isFinite(ev.lng)
          ? haversineKm(parsedUserLat, parsedUserLng, ev.lat, ev.lng)
          : null;
      return {
        ...ev,
        distanceKm: computedDist,
        ratingCount: realCount,
        ratingAvg: realAvg,
        remainingCapacity,
        isEnded,
        isSoldOut,
        minAllInPriceInr,
      };
    });

    if (hasUserCoords && Number.isFinite(maxRadius) && maxRadius > 0) {
      events = events.filter((ev) => ev.distanceKm !== null && ev.distanceKm <= maxRadius);
    }
    if (sort === 'distance' && hasUserCoords) {
      events.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
    }

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    const utmSource = typeof req.query.utm_source === 'string' ? req.query.utm_source : 'direct';

    if (q && String(q).trim() && events.length === 0) {
      prisma.analyticsEvent
        .create({
          data: {
            stage: 'SEARCH_ZERO_RESULTS',
            searchQuery: String(q).trim().toLowerCase(),
            city: city && city !== 'All' ? String(city) : 'All',
            category: category && category !== 'All' ? String(category) : 'All',
            device,
            utmSource,
          },
        })
        .catch(() => {});
    } else if (events.length > 0) {
      prisma.analyticsEvent
        .create({
          data: {
            stage: 'EVENT_VIEW',
            city: city && city !== 'All' ? String(city) : null,
            category: category && category !== 'All' ? String(category) : null,
            device,
            utmSource,
          },
        })
        .catch(() => {});
    }

    res.json({ events, total: events.length, typoCorrectedFrom });
  } catch (err) {
    next(err);
  }
});

router.post('/track', async (req, res, next) => {
  try {
    const { stage, eventId, city, category, utmSource, utmCampaign, bannerSlot, isReturning } =
      req.body;
    const allowed = ['EVENT_VIEW', 'EVENT_DETAIL', 'CHECKOUT_STARTED', 'BANNER_CLICK'];
    if (!stage || !allowed.includes(String(stage))) {
      res.status(400).json({ error: 'Invalid tracking stage' });
      return;
    }
    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    await prisma.analyticsEvent.create({
      data: {
        stage: String(stage),
        eventId: eventId ? String(eventId) : null,
        city: city ? String(city) : null,
        category: category ? String(category) : null,
        device,
        utmSource: utmSource ? String(utmSource) : 'direct',
        utmCampaign: utmCampaign ? String(utmCampaign) : null,
        bannerSlot: bannerSlot ? String(bannerSlot) : null,
        isReturning: Boolean(isReturning),
      },
    });
    res.status(201).json({ tracked: true });
  } catch (err) {
    next(err);
  }
});

router.get('/media/:id', async (req, res, next) => {
  try {
    const asset = await prisma.mediaAsset.findUnique({
      where: { id: String(req.params.id) },
      select: { mimeType: true, dataBase64: true },
    });
    if (!asset) {
      res.status(404).json({ error: 'Media asset not found' });
      return;
    }
    const cleanB64 = asset.dataBase64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(cleanB64, 'base64');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/:idOrSlug', async (req, res, next) => {
  try {
    const { idOrSlug } = req.params;
    const rawEvent = await prisma.event.findFirst({
      where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    });

    if (!rawEvent) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    const event = withMongoId(rawEvent);

    const now = new Date();
    const [rawReviews, cfg] = await Promise.all([
      prisma.review.findMany({
        where: { eventId: rawEvent.id, moderationStatus: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { commissionPercent: true, convenienceFeePercent: true, gstPercent: true },
      }),
    ]);

    const convenienceFeePercent = cfg?.convenienceFeePercent ?? 6.5;
    const gstPercent = cfg?.gstPercent ?? 18.0;
    const minAllInPriceInr =
      rawEvent.minPriceInr > 0
        ? computeOrderFeeSnapshot({
            subtotalInr: rawEvent.minPriceInr,
            commissionPercent: cfg?.commissionPercent ?? 8.0,
            convenienceFeePercent,
            gstPercent,
          }).totalBeforeDiscountInr
        : 0;

    const reviews = withMongoIds(rawReviews).map((r) => ({
      ...r,
      organizerReply: r.organizerReplyHidden ? undefined : r.organizerReply,
    }));

    const realRatingCount = reviews.length;
    const realRatingAvg =
      realRatingCount > 0
        ? Number((reviews.reduce((s, r) => s + r.rating, 0) / realRatingCount).toFixed(1))
        : 0;
    const remainingCapacity = computeRemainingCapacity(rawEvent.ticketTiers);
    const isEnded = Boolean(rawEvent.startAt && new Date(rawEvent.startAt) <= now);
    const isSoldOut = rawEvent.availabilityStatus === 'SOLD_OUT' || remainingCapacity <= 0;

    const pLat = typeof req.query.userLat === 'string' ? Number(req.query.userLat) : NaN;
    const pLng = typeof req.query.userLng === 'string' ? Number(req.query.userLng) : NaN;
    const computedDist =
      Number.isFinite(pLat) && Number.isFinite(pLng) && Number.isFinite(rawEvent.lat) && Number.isFinite(rawEvent.lng)
        ? haversineKm(pLat, pLng, rawEvent.lat, rawEvent.lng)
        : null;

    const eventWithRealMetrics = {
      ...event,
      distanceKm: computedDist,
      ratingCount: realRatingCount,
      ratingAvg: realRatingAvg,
      remainingCapacity,
      isEnded,
      isSoldOut,
      minAllInPriceInr,
      convenienceFeePercent,
      gstPercent,
    };

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    prisma.analyticsEvent
      .create({
        data: {
          stage: 'EVENT_DETAIL',
          eventId: rawEvent.id,
          organizerPgId: rawEvent.organizerPgId,
          city: rawEvent.city,
          category: rawEvent.category,
          device,
          utmSource: typeof req.query.utm_source === 'string' ? req.query.utm_source : 'direct',
          utmCampaign: typeof req.query.utm_campaign === 'string' ? req.query.utm_campaign : null,
          bannerSlot: typeof req.query.banner === 'string' ? req.query.banner : null,
        },
      })
      .catch(() => {});

    res.json({ event: eventWithRealMetrics, reviews });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/seats', async (req, res, next) => {
  try {
    const { id } = req.params;
    const sessionId = String(req.query.sessionId || 'sess-1');
    const now = new Date();

    await prisma.seatReservation.updateMany({
      where: { eventId: id, sessionId, status: 'HELD', heldUntil: { lt: now } },
      data: { status: 'AVAILABLE', heldBySession: null, heldUntil: null },
    });

    const seats = await prisma.seatReservation.findMany({
      where: { eventId: id, sessionId },
      orderBy: [{ section: 'asc' }, { row: 'asc' }, { number: 'asc' }],
    });

    res.json({ seats: withMongoIds(seats) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/seats/hold', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { sessionId, seatIds, holdToken } = req.body;
    if (!sessionId || !Array.isArray(seatIds) || seatIds.length === 0) {
      res.status(400).json({ error: 'sessionId and seatIds are required' });
      return;
    }

    const ev = await prisma.event.findUnique({
      where: { id },
      select: { status: true, startAt: true, availabilityStatus: true },
    });
    if (!ev || ev.status !== 'LIVE') {
      res.status(400).json({ error: 'Event is not currently open for booking' });
      return;
    }
    if (ev.startAt && new Date(ev.startAt) <= new Date()) {
      res.status(400).json({ error: 'This event has ended and seats can no longer be held' });
      return;
    }
    if (ev.availabilityStatus === 'SOLD_OUT') {
      res.status(409).json({ error: 'This event is sold out' });
      return;
    }

    const heldUntil = new Date(Date.now() + 10 * 60 * 1000);
    const result = await prisma.seatReservation.updateMany({
      where: {
        eventId: id,
        sessionId: String(sessionId),
        seatId: { in: seatIds.map(String) },
        status: { in: ['AVAILABLE', 'HELD'] },
      },
      data: {
        status: 'HELD',
        heldBySession: holdToken ? String(holdToken) : 'guest',
        heldUntil,
      },
    });

    res.json({ heldCount: result.count, heldUntil });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/track', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const { stage, sessionId } = req.body;
    const allowed = ['EVENT_VIEW', 'EVENT_DETAIL', 'CHECKOUT_STARTED'];
    if (!allowed.includes(String(stage))) {
      res.status(400).json({ error: 'Invalid tracking stage' });
      return;
    }
    const event = await prisma.event.findUnique({
      where: { id },
      select: { city: true, category: true, organizerPgId: true },
    });
    await prisma.analyticsEvent.create({
      data: {
        stage: String(stage),
        eventId: id,
        organizerPgId: event?.organizerPgId ?? null,
        city: event?.city ?? null,
        category: event?.category ?? null,
        sessionId: sessionId ? String(sessionId) : null,
      },
    });
    res.status(201).json({ tracked: true });
  } catch (err) {
    next(err);
  }
});

export default router;

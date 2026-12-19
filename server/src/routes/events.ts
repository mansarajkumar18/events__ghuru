import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';
import { isBannerScheduledActive } from '../services/settingsService.js';
import { asJsonArray, asJsonObject, withMongoId, withMongoIds } from '../utils/prismaCompat.js';

const router = Router();

router.get('/meta', async (req, res, next) => {
  try {
    const config = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
    const now = new Date();
    const filterCity = typeof req.query.city === 'string' ? req.query.city : undefined;
    const filterCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
    const filterAudience = typeof req.query.audience === 'string' ? req.query.audience : undefined;

    const cities = asJsonArray<{ launchState?: string; active?: boolean; displayOrder?: number }>(
      config?.activeCities
    )
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

    const categories = asJsonArray<{ launchState?: string; active?: boolean; displayOrder?: number }>(
      config?.activeCategories
    )
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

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

router.get('/', async (req, res, next) => {
  try {
    const {
      city,
      category,
      q,
      mood,
      timeBucket,
      priceMax,
      freeOnly,
      featured,
      trending,
      sort = 'popular',
      limit = '50',
    } = req.query;

    const where: Prisma.EventWhereInput = { status: 'LIVE' };

    if (city && city !== 'All') {
      where.city = String(city);
    }
    if (category && category !== 'All') {
      where.category = String(category);
    }
    if (mood) {
      where.moodTags = { has: String(mood) };
    }
    if (timeBucket) {
      where.timeBucket = String(timeBucket);
    }
    if (freeOnly === 'true') {
      where.minPriceInr = 0;
    } else if (priceMax) {
      where.minPriceInr = { lte: Number(priceMax) };
    }
    if (featured === 'true') {
      where.featured = true;
    }
    if (trending === 'true') {
      where.trending = true;
    }
    if (q && String(q).trim()) {
      const term = String(q).trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { subtitle: { contains: term, mode: 'insensitive' } },
        { category: { contains: term, mode: 'insensitive' } },
        { venueName: { contains: term, mode: 'insensitive' } },
        { neighborhood: { contains: term, mode: 'insensitive' } },
        { city: { contains: term, mode: 'insensitive' } },
        { organizerName: { contains: term, mode: 'insensitive' } },
      ];
    }

    let orderBy: Prisma.EventOrderByWithRelationInput = { ratingCount: 'desc' };
    if (sort === 'price_asc') orderBy = { minPriceInr: 'asc' };
    if (sort === 'price_desc') orderBy = { minPriceInr: 'desc' };
    if (sort === 'rating') orderBy = { ratingAvg: 'desc' };
    if (sort === 'newest') orderBy = { createdAt: 'desc' };

    const rawEvents = await prisma.event.findMany({
      where,
      orderBy,
      take: Math.min(Number(limit) || 50, 100),
    });
    const events = withMongoIds(rawEvents);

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

    res.json({ events, total: events.length });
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

    const rawReviews = await prisma.review.findMany({
      where: { eventId: rawEvent.id, moderationStatus: 'PUBLISHED' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    const reviews = withMongoIds(rawReviews).map((r) => ({
      ...r,
      organizerReply: r.organizerReplyHidden ? undefined : r.organizerReply,
    }));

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

    res.json({ event, reviews });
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

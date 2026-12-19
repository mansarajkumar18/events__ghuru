import { Router } from 'express';
import { connectMongo, getLastMongoError } from '../config/mongo.js';
import { EventModel } from '../models/mongo/Event.js';
import { SeatReservationModel } from '../models/mongo/SeatReservation.js';
import { ReviewModel } from '../models/mongo/Review.js';
import { PlatformConfigModel } from '../models/mongo/PlatformConfig.js';
import { AnalyticsEventModel } from '../models/mongo/AnalyticsEvent.js';
import { isBannerScheduledActive } from '../services/settingsService.js';

const router = Router();

router.use(async (_req, res, next) => {
  if (process.env.NODE_ENV === 'test') {
    next();
    return;
  }
  try {
    await connectMongo();
    next();
  } catch (err) {
    res.status(503).json({
      error: `MongoDB connection unavailable: ${getLastMongoError() || (err instanceof Error ? err.message : 'Connection failed')}`,
      code: 'MONGODB_UNAVAILABLE',
    });
  }
});

router.get('/meta', async (req, res, next) => {
  try {
    const config = await PlatformConfigModel.findOne({ key: 'default' }).lean();
    const now = new Date();
    const filterCity = typeof req.query.city === 'string' ? req.query.city : undefined;
    const filterCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
    const filterAudience = typeof req.query.audience === 'string' ? req.query.audience : undefined;

    const cities = (config?.activeCities ?? [])
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

    const categories = (config?.activeCategories ?? [])
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

    const featuredBanners = (config?.featuredBannerSlots ?? [])
      .filter((b) =>
        isBannerScheduledActive(b, now, {
          city: filterCity,
          category: filterCategory,
          audience: filterAudience,
        })
      )
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

    const announcementActive =
      Boolean(config?.announcementBar?.active) &&
      (!config?.announcementBar?.startAt || new Date(config.announcementBar.startAt) <= now) &&
      (!config?.announcementBar?.endAt || new Date(config.announcementBar.endAt) >= now);

    res.json({
      cities,
      categories,
      featuredBanners,
      announcementBar: announcementActive ? config?.announcementBar : null,
      featureFlags: config?.featureFlags ?? null,
      maintenanceMode: config?.maintenanceMode ?? { enabled: false },
      cmsPages: (config?.cmsPages ?? []).map((p) => ({ slug: p.slug, title: p.title, body: p.body })),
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

    const filter: Record<string, unknown> = { status: 'LIVE' };

    if (city && city !== 'All') {
      filter.city = String(city);
    }
    if (category && category !== 'All') {
      filter.category = String(category);
    }
    if (mood) {
      filter.moodTags = { $in: [String(mood)] };
    }
    if (timeBucket) {
      filter.timeBucket = String(timeBucket);
    }
    if (freeOnly === 'true') {
      filter.minPriceInr = 0;
    } else if (priceMax) {
      filter.minPriceInr = { $lte: Number(priceMax) };
    }
    if (featured === 'true') {
      filter.featured = true;
    }
    if (trending === 'true') {
      filter.trending = true;
    }
    if (q) {
      const escaped = String(q)
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { title: regex },
        { subtitle: regex },
        { category: regex },
        { venueName: regex },
        { neighborhood: regex },
        { city: regex },
        { organizerName: regex },
      ];
    }

    let sortObj: Record<string, 1 | -1> = { ratingCount: -1 };
    if (sort === 'price_asc') sortObj = { minPriceInr: 1 };
    if (sort === 'price_desc') sortObj = { minPriceInr: -1 };
    if (sort === 'rating') sortObj = { ratingAvg: -1 };
    if (sort === 'newest') sortObj = { createdAt: -1 };

    const events = await EventModel.find(filter)
      .sort(sortObj)
      .limit(Math.min(Number(limit) || 50, 100))
      .lean();

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    const utmSource = typeof req.query.utm_source === 'string' ? req.query.utm_source : 'direct';

    if (q && String(q).trim() && events.length === 0) {
      AnalyticsEventModel.create({
        stage: 'SEARCH_ZERO_RESULTS',
        searchQuery: String(q).trim().toLowerCase(),
        city: city && city !== 'All' ? String(city) : 'All',
        category: category && category !== 'All' ? String(category) : 'All',
        device,
        utmSource,
      }).catch(() => {});
    } else if (events.length > 0) {
      AnalyticsEventModel.create({
        stage: 'EVENT_VIEW',
        city: city && city !== 'All' ? String(city) : undefined,
        category: category && category !== 'All' ? String(category) : undefined,
        device,
        utmSource,
      }).catch(() => {});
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
    await AnalyticsEventModel.create({
      stage: String(stage),
      eventId: eventId ? String(eventId) : undefined,
      city: city ? String(city) : undefined,
      category: category ? String(category) : undefined,
      device,
      utmSource: utmSource ? String(utmSource) : 'direct',
      utmCampaign: utmCampaign ? String(utmCampaign) : null,
      bannerSlot: bannerSlot ? String(bannerSlot) : null,
      isReturning: Boolean(isReturning),
    });
    res.status(201).json({ tracked: true });
  } catch (err) {
    next(err);
  }
});

router.get('/:idOrSlug', async (req, res, next) => {
  try {
    const { idOrSlug } = req.params;
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrSlug);
    const event = await EventModel.findOne(
      isObjectId ? { _id: idOrSlug } : { slug: idOrSlug }
    ).lean();

    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    const rawReviews = await ReviewModel.find({
      eventId: event._id,
      moderationStatus: 'PUBLISHED',
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const reviews = rawReviews.map((r) => ({
      ...r,
      organizerReply: r.organizerReplyHidden ? undefined : r.organizerReply,
    }));

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    AnalyticsEventModel.create({
      stage: 'EVENT_DETAIL',
      eventId: String(event._id),
      organizerPgId: event.organizerPgId,
      city: event.city,
      category: event.category,
      device,
      utmSource: typeof req.query.utm_source === 'string' ? req.query.utm_source : 'direct',
      utmCampaign: typeof req.query.utm_campaign === 'string' ? req.query.utm_campaign : null,
      bannerSlot: typeof req.query.banner === 'string' ? req.query.banner : null,
    }).catch(() => {});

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

    // Release expired holds cleanly
    await SeatReservationModel.updateMany(
      { eventId: id, sessionId, status: 'HELD', heldUntil: { $lt: now } },
      { $set: { status: 'AVAILABLE', heldBySession: null, heldUntil: null } }
    );

    const seats = await SeatReservationModel.find({ eventId: id, sessionId })
      .sort({ section: 1, row: 1, number: 1 })
      .lean();

    res.json({ seats });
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
    const result = await SeatReservationModel.updateMany(
      {
        eventId: id,
        sessionId,
        seatId: { $in: seatIds },
        status: { $in: ['AVAILABLE', 'HELD'] },
      },
      {
        $set: {
          status: 'HELD',
          heldBySession: holdToken || 'guest',
          heldUntil,
        },
      }
    );

    res.json({ heldCount: result.modifiedCount, heldUntil });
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
    const event = await EventModel.findById(id).select('city category organizerPgId').lean();
    await AnalyticsEventModel.create({
      stage: String(stage),
      eventId: id,
      organizerPgId: event?.organizerPgId,
      city: event?.city,
      category: event?.category,
      sessionId: sessionId ? String(sessionId) : undefined,
    });
    res.status(201).json({ tracked: true });
  } catch (err) {
    next(err);
  }
});

export default router;

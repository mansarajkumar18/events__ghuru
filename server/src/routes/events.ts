import { Router } from 'express';
import { EventModel } from '../models/mongo/Event.js';
import { SeatReservationModel } from '../models/mongo/SeatReservation.js';
import { ReviewModel } from '../models/mongo/Review.js';
import { PlatformConfigModel } from '../models/mongo/PlatformConfig.js';

const router = Router();

router.get('/meta', async (_req, res, next) => {
  try {
    const config = await PlatformConfigModel.findOne({ key: 'default' }).lean();
    res.json({
      cities: config?.activeCities ?? [
        { name: 'Chennai', eventCount: 248, active: true },
        { name: 'Bengaluru', eventCount: 312, active: true },
        { name: 'Mumbai', eventCount: 289, active: true },
        { name: 'Delhi NCR', eventCount: 264, active: true },
        { name: 'Hyderabad', eventCount: 190, active: true },
      ],
      categories: config?.activeCategories ?? [],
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
      const regex = new RegExp(String(q).trim(), 'i');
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

    res.json({ events, total: events.length });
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

    const reviews = await ReviewModel.find({
      eventId: event._id,
      moderationStatus: 'PUBLISHED',
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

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

export default router;

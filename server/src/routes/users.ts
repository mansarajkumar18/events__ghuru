import { Router } from 'express';
import { prisma } from '../config/postgres.js';
import { authenticate, type AuthRequest } from '../middleware/auth.js';
import { EventModel } from '../models/mongo/Event.js';
import { NotificationModel } from '../models/mongo/Notification.js';
import { ReviewModel } from '../models/mongo/Review.js';

const router = Router();

router.patch('/profile', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { name, phone, city, interests, savedAttendees } = req.body;
    const data: Record<string, unknown> = {};
    if (name !== undefined) data.name = String(name).trim();
    if (phone !== undefined) data.phone = String(phone).trim();
    if (city !== undefined) data.city = String(city);
    if (Array.isArray(interests)) data.interests = interests;
    if (Array.isArray(savedAttendees)) data.savedAttendees = savedAttendees;

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data,
      include: { organizerProfile: true },
    });

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
        city: user.city,
        interests: user.interests,
        savedAttendees: user.savedAttendees,
        ghuruCoins: user.ghuruCoins,
        twoFactorEnabled: user.twoFactorEnabled,
        organizerProfile: user.organizerProfile,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/wishlist', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const items = await prisma.wishlistItem.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
    });
    const eventIds = items.map((i) => i.eventMongoId);
    const events = await EventModel.find({ _id: { $in: eventIds } }).lean();
    res.json({ wishlistIds: eventIds, events });
  } catch (err) {
    next(err);
  }
});

router.post('/wishlist/:eventMongoId', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const eventMongoId = String(req.params.eventMongoId);
    const existing = await prisma.wishlistItem.findUnique({
      where: {
        userId_eventMongoId: {
          userId: req.user!.id,
          eventMongoId,
        },
      },
    });

    if (existing) {
      await prisma.wishlistItem.delete({ where: { id: existing.id } });
      res.json({ saved: false });
      return;
    }

    await prisma.wishlistItem.create({
      data: {
        userId: req.user!.id,
        eventMongoId,
      },
    });
    res.json({ saved: true });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const notifications = await NotificationModel.find({ userPgId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();
    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/read-all', authenticate, async (req: AuthRequest, res, next) => {
  try {
    await NotificationModel.updateMany(
      { userPgId: req.user!.id, read: false },
      { $set: { read: true } }
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/:id/read', authenticate, async (req: AuthRequest, res, next) => {
  try {
    await NotificationModel.updateOne(
      { _id: String(req.params.id), userPgId: req.user!.id },
      { $set: { read: true } }
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/reviews', async (req, res, next) => {
  try {
    const { eventId } = req.query;
    const filter: Record<string, unknown> = { moderationStatus: 'PUBLISHED' };
    if (eventId) filter.eventId = eventId;
    const reviews = await ReviewModel.find(filter).sort({ createdAt: -1 }).limit(30).lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
});

router.post('/reviews', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { eventId, rating, title, comment, tags } = req.body;
    if (!eventId || !rating || !comment) {
      res.status(400).json({ error: 'Event, rating, and review comment are required' });
      return;
    }

    const event = await EventModel.findById(eventId);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    const review = await ReviewModel.create({
      eventId: event._id,
      eventTitle: event.title,
      userPgId: req.user!.id,
      userName: req.user!.name,
      rating: Math.min(5, Math.max(1, Number(rating))),
      title: title || '',
      comment: String(comment),
      tags: Array.isArray(tags) ? tags : [],
    });

    const newCount = event.ratingCount + 1;
    const newAvg = Number(
      (((event.ratingAvg * event.ratingCount) + Number(rating)) / newCount).toFixed(1)
    );
    event.ratingCount = newCount;
    event.ratingAvg = newAvg;
    await event.save();

    res.status(201).json({ review });
  } catch (err) {
    next(err);
  }
});

export default router;

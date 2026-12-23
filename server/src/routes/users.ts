import { Router } from 'express';
import { prisma } from '../config/postgres.js';
import { authenticate, type AuthRequest } from '../middleware/auth.js';
import {
  recalculateEventRating,
  scanReviewTextForFlags,
} from '../services/moderationService.js';
import { computeOrderFeeSnapshot } from '../services/settingsService.js';
import { asJsonArray, withMongoId, withMongoIds } from '../utils/prismaCompat.js';

const router = Router();

router.patch('/profile', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { name, phone, city, interests, savedAttendees, marketingOptIn } = req.body;
    const data: Record<string, unknown> = {};
    if (name !== undefined) data.name = String(name).trim();
    if (phone !== undefined) data.phone = String(phone).trim();
    if (city !== undefined) data.city = String(city);
    if (Array.isArray(interests)) data.interests = interests;
    if (Array.isArray(savedAttendees)) data.savedAttendees = savedAttendees;
    if (typeof marketingOptIn === 'boolean') data.marketingOptIn = marketingOptIn;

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
        marketingOptIn: user.marketingOptIn,
        twoFactorEnabled: user.twoFactorEnabled,
        organizerProfile: user.organizerProfile,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/coins', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const [user, transactions] = await Promise.all([
      prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { ghuruCoins: true },
      }),
      prisma.coinTransaction.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ]);

    res.json({
      balance: user?.ghuruCoins ?? 0,
      redemptionLive: false,
      rules: [
        'Earn 100 Ghuru Coins on account registration.',
        'Earn 2% of booking total back in Ghuru Coins (minimum 10 Coins) on every confirmed booking.',
        'Checkout coin redemption is coming soon — earned Coins stay safely banked in your wallet.',
      ],
      transactions,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/wishlist', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const now = new Date();
    const [items, cfg] = await Promise.all([
      prisma.wishlistItem.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { commissionPercent: true, convenienceFeePercent: true, gstPercent: true },
      }),
    ]);
    const eventIds = items.map((i) => i.eventMongoId);
    if (eventIds.length === 0) {
      res.json({ wishlistIds: [], events: [] });
      return;
    }

    const [rawEvents, reviewAggs] = await Promise.all([
      prisma.event.findMany({ where: { id: { in: eventIds } } }),
      prisma.review.groupBy({
        by: ['eventId'],
        where: { eventId: { in: eventIds }, moderationStatus: 'PUBLISHED' },
        _count: { _all: true },
        _avg: { rating: true },
      }),
    ]);
    const revMap = new Map(reviewAggs.map((r) => [r.eventId, r]));
    const feeCfg = {
      commissionPercent: cfg?.commissionPercent ?? 8.0,
      convenienceFeePercent: cfg?.convenienceFeePercent ?? 6.5,
      gstPercent: cfg?.gstPercent ?? 18.0,
    };

    const events = withMongoIds(rawEvents).map((ev) => {
      const stat = revMap.get(ev.id);
      const tiers = asJsonArray<{ capacity?: number; sold?: number }>(ev.ticketTiers);
      const remainingCapacity = tiers.reduce(
        (sum, t) => sum + Math.max(0, (Number(t.capacity) || 0) - (Number(t.sold) || 0)),
        0
      );
      const isEnded = Boolean(ev.startAt && new Date(ev.startAt) <= now);
      const isSoldOut = ev.availabilityStatus === 'SOLD_OUT' || remainingCapacity <= 0;
      const minAllInPriceInr =
        ev.minPriceInr > 0
          ? computeOrderFeeSnapshot({ subtotalInr: ev.minPriceInr, ...feeCfg })
              .totalBeforeDiscountInr
          : 0;
      return {
        ...ev,
        distanceKm: null,
        ratingCount: stat?._count._all ?? 0,
        ratingAvg: stat?._avg.rating ? Number(stat._avg.rating.toFixed(1)) : 0,
        remainingCapacity,
        isEnded,
        isSoldOut,
        minAllInPriceInr,
      };
    });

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

router.post('/follow/:organizerUserId', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const organizerUserId = String(req.params.organizerUserId);
    const existing = await prisma.organizerFollow.findUnique({
      where: {
        userId_organizerUserId: {
          userId: req.user!.id,
          organizerUserId,
        },
      },
    });

    let following = false;
    if (existing) {
      await prisma.organizerFollow.delete({ where: { id: existing.id } });
      following = false;
    } else {
      await prisma.organizerFollow.create({
        data: {
          userId: req.user!.id,
          organizerUserId,
        },
      });
      following = true;
    }
    const followerCount = await prisma.organizerFollow.count({ where: { organizerUserId } });
    res.json({ following, followerCount });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userPgId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    res.json({ notifications: withMongoIds(notifications) });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/read-all', authenticate, async (req: AuthRequest, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userPgId: req.user!.id, read: false },
      data: { read: true },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/:id/read', authenticate, async (req: AuthRequest, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { id: String(req.params.id), userPgId: req.user!.id },
      data: { read: true },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/reviews/my', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const [myReviews, confirmedBookings] = await Promise.all([
      prisma.review.findMany({
        where: { userPgId: req.user!.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.booking.findMany({
        where: { userId: req.user!.id, status: 'CONFIRMED' },
        select: { eventMongoId: true, eventTitle: true, sessionDate: true, bookingCode: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const seen = new Set<string>();
    const eligibleEvents: Array<{ eventId: string; title: string; bookingCode: string; sessionDate: string }> = [];
    for (const b of confirmedBookings) {
      if (!seen.has(b.eventMongoId)) {
        seen.add(b.eventMongoId);
        eligibleEvents.push({
          eventId: b.eventMongoId,
          title: b.eventTitle,
          bookingCode: b.bookingCode,
          sessionDate: b.sessionDate,
        });
      }
    }

    res.json({
      reviews: withMongoIds(myReviews),
      eligibleEvents,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/reviews/:id', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const reviewId = String(req.params.id);
    const existing = await prisma.review.findUnique({ where: { id: reviewId } });
    if (!existing || existing.userPgId !== req.user!.id) {
      res.status(404).json({ error: 'Review not found' });
      return;
    }

    const ageDays = (Date.now() - new Date(existing.createdAt).getTime()) / (1000 * 60 * 60 * 24);
    if (ageDays > 30) {
      res.status(400).json({ error: 'The 30-day edit window for this review has closed.' });
      return;
    }

    const { rating, title, comment } = req.body;
    const nextRating = rating !== undefined ? Math.min(5, Math.max(1, Number(rating))) : existing.rating;
    const nextTitle = title !== undefined ? String(title).trim() : existing.title;
    const nextComment = comment !== undefined ? String(comment).trim() : existing.comment;
    if (!nextComment) {
      res.status(400).json({ error: 'Review comment cannot be empty.' });
      return;
    }

    const scan = scanReviewTextForFlags(`${nextTitle} ${nextComment}`);
    const updated = await prisma.review.update({
      where: { id: existing.id },
      data: {
        rating: nextRating,
        title: nextTitle,
        comment: nextComment,
        moderationStatus: scan.flagged ? 'FLAGGED' : 'PUBLISHED',
        autoFlagReasons: scan.reasons,
      },
    });
    const ratingSummary = await recalculateEventRating(existing.eventId);
    res.json({ review: withMongoId(updated), ...ratingSummary });
  } catch (err) {
    next(err);
  }
});

router.get('/reviews', async (req, res, next) => {
  try {
    const { eventId } = req.query;
    const raw = await prisma.review.findMany({
      where: {
        moderationStatus: 'PUBLISHED',
        ...(eventId ? { eventId: String(eventId) } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    const reviews = withMongoIds(raw).map((r) => ({
      ...r,
      organizerReply: r.organizerReplyHidden ? undefined : r.organizerReply,
    }));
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

    const event = await prisma.event.findUnique({ where: { id: String(eventId) } });
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    // Phase 7 rule: verified-booking-only reviews enforced server-side
    const verifiedBooking = await prisma.booking.findFirst({
      where: {
        userId: req.user!.id,
        eventMongoId: event.id,
        status: 'CONFIRMED',
      },
      select: { id: true },
    });
    if (!verifiedBooking) {
      res.status(403).json({
        error: 'Only customers with a confirmed booking for this event can submit a review.',
      });
      return;
    }

    const scan = scanReviewTextForFlags(`${title || ''} ${comment}`);
    const review = await prisma.review.create({
      data: {
        eventId: event.id,
        eventTitle: event.title,
        userPgId: req.user!.id,
        userName: req.user!.name,
        verifiedBookingId: verifiedBooking.id,
        rating: Math.min(5, Math.max(1, Number(rating))),
        title: title ? String(title) : '',
        comment: String(comment),
        tags: Array.isArray(tags) ? tags.map(String) : [],
        moderationStatus: scan.flagged ? 'FLAGGED' : 'PUBLISHED',
        autoFlagReasons: scan.reasons,
      },
    });

    if (scan.flagged) {
      await prisma.moderationReport.create({
        data: {
          targetType: 'REVIEW',
          targetId: review.id,
          targetTitle: `Auto-flagged review on ${event.title}`,
          targetOwnerId: req.user!.id,
          organizerName: event.organizerName,
          city: event.city,
          category: event.category,
          reason: scan.reasons.join('; '),
          details: String(comment),
          targetSnapshot: { comment: String(comment), rating: review.rating },
          reporterPgId: 'SYSTEM_AUTOMOD',
          reporterName: 'Auto-Moderation Filter',
          severity: 'MEDIUM',
          status: 'OPEN',
        },
      });
    }

    const updatedRating = await recalculateEventRating(event.id);
    res.status(201).json({
      review: withMongoId(review),
      flaggedForModeration: scan.flagged,
      ...updatedRating,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reports', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { targetType, targetId, targetTitle, organizerName, city, category, reason, details } =
      req.body;
    const validTypes = ['EVENT', 'REVIEW', 'ORGANIZER', 'USER', 'IMAGE'];
    if (!targetType || !validTypes.includes(String(targetType)) || !targetId || !reason) {
      res.status(400).json({ error: 'targetType, targetId, and reason are required' });
      return;
    }
    const report = await prisma.moderationReport.create({
      data: {
        targetType: String(targetType),
        targetId: String(targetId),
        targetTitle: String(targetTitle || `${targetType} #${targetId}`),
        organizerName: organizerName ? String(organizerName) : '',
        city: city ? String(city) : '',
        category: category ? String(category) : '',
        reason: String(reason).trim(),
        details: details ? String(details).trim() : '',
        reporterPgId: req.user!.id,
        reporterName: req.user!.name,
        severity:
          String(targetType) === 'IMAGE' || String(targetType) === 'ORGANIZER' ? 'HIGH' : 'MEDIUM',
        status: 'OPEN',
      },
    });
    res.status(201).json({ report: withMongoId(report) });
  } catch (err) {
    next(err);
  }
});

router.post('/appeals', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { reportId, message } = req.body;
    if (!reportId || !message || !String(message).trim()) {
      res.status(400).json({ error: 'reportId and appeal message are required' });
      return;
    }
    const existing = await prisma.moderationReport.findUnique({ where: { id: String(reportId) } });
    if (!existing) {
      res.status(404).json({ error: 'Moderation report not found' });
      return;
    }
    const appealMsg = String(message).trim();
    const report = await prisma.moderationReport.update({
      where: { id: existing.id },
      data: {
        appealStatus: 'PENDING',
        appealMessage: appealMsg,
        appealedAt: new Date(),
        status: 'APPEALED',
      },
    });

    await prisma.notification.create({
      data: {
        userPgId: 'ADMIN',
        roleScope: 'ADMIN',
        type: 'SYSTEM',
        title: `Moderation Appeal Submitted: ${report.targetTitle}`,
        message: `${req.user!.name} appealed moderation action: ${appealMsg}`,
        actionLabel: 'Review Appeal',
        link: '/admin/moderation?status=APPEALED',
      },
    });

    res.json({ report: withMongoId(report) });
  } catch (err) {
    next(err);
  }
});

export default router;

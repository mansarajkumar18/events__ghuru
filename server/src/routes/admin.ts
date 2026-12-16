import { Router } from 'express';
import { prisma } from '../config/postgres.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { EventModel } from '../models/mongo/Event.js';
import { ModerationReportModel } from '../models/mongo/ModerationReport.js';
import { PlatformConfigModel } from '../models/mongo/PlatformConfig.js';
import { ReviewModel } from '../models/mongo/Review.js';
import { NotificationModel } from '../models/mongo/Notification.js';

const router = Router();
router.use(authenticate, requireRole('ADMIN'));

router.get('/dashboard', async (_req, res, next) => {
  try {
    const [bookings, payments, pendingApprovals, openReports, pendingRefunds, usersCount, organizersCount] =
      await Promise.all([
        prisma.booking.findMany({ include: { tickets: true }, orderBy: { createdAt: 'desc' } }),
        prisma.payment.findMany({ where: { status: 'CAPTURED' } }),
        EventModel.countDocuments({ status: 'PENDING_APPROVAL' }),
        ModerationReportModel.countDocuments({ status: 'OPEN' }),
        prisma.refund.count({ where: { status: 'PENDING' } }),
        prisma.user.count(),
        prisma.organizerProfile.count(),
      ]);

    const gmvInr = payments.reduce((s, p) => s + p.amountInr, 0);
    const commissionInr = Math.round(gmvInr * 0.08);

    const events = await EventModel.find({ status: 'LIVE' }).lean();
    const byCityMap = new Map<string, { city: string; bookings: number; gmv: number }>();
    for (const b of bookings) {
      const cur = byCityMap.get(b.city) || { city: b.city, bookings: 0, gmv: 0 };
      cur.bookings += 1;
      cur.gmv += b.totalInr;
      byCityMap.set(b.city, cur);
    }

    const byCategoryMap = new Map<string, number>();
    for (const e of events) {
      byCategoryMap.set(e.category, (byCategoryMap.get(e.category) || 0) + 1);
    }

    res.json({
      kpis: {
        gmvInr,
        commissionInr,
        totalBookings: bookings.length,
        activeEvents: events.length,
        pendingApprovals,
        openReports,
        pendingRefunds,
        usersCount,
        organizersCount,
      },
      topCities: [...byCityMap.values()].sort((a, b) => b.gmv - a.gmv),
      categoriesBreakdown: [...byCategoryMap.entries()].map(([category, count]) => ({ category, count })),
      recentBookings: bookings.slice(0, 8),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/approvals', async (_req, res, next) => {
  try {
    const events = await EventModel.find({
      status: { $in: ['PENDING_APPROVAL', 'REJECTED', 'LIVE'] },
    })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

router.post('/approvals/:eventId/decision', async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const { decision, notes } = req.body;
    const status = decision === 'APPROVE' ? 'LIVE' : 'REJECTED';

    const event = await EventModel.findByIdAndUpdate(
      eventId,
      { $set: { status, approvalNotes: notes || '' } },
      { new: true }
    );

    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    await NotificationModel.create({
      userPgId: event.organizerPgId,
      roleScope: 'ORGANIZER',
      type: 'SYSTEM',
      title: `Event ${status === 'LIVE' ? 'Approved' : 'Returned'}: ${event.title}`,
      message: notes || (status === 'LIVE' ? 'Your event is now live on Event Ghuru!' : 'Please review checklist notes.'),
      actionLabel: 'Open Studio',
      link: '/organizer/dashboard',
    });

    res.json({ event });
  } catch (err) {
    next(err);
  }
});

router.get('/moderation', async (_req, res, next) => {
  try {
    const [reports, flaggedReviews] = await Promise.all([
      ModerationReportModel.find().sort({ createdAt: -1 }).lean(),
      ReviewModel.find({ moderationStatus: { $in: ['FLAGGED', 'PUBLISHED'] } })
        .sort({ createdAt: -1 })
        .limit(15)
        .lean(),
    ]);
    res.json({ reports, reviews: flaggedReviews });
  } catch (err) {
    next(err);
  }
});

router.post('/moderation/:reportId/resolve', async (req, res, next) => {
  try {
    const { reportId } = req.params;
    const { status, resolutionNote } = req.body;
    const report = await ModerationReportModel.findByIdAndUpdate(
      reportId,
      {
        $set: {
          status: status === 'DISMISSED' ? 'DISMISSED' : 'RESOLVED',
          resolutionNote: resolutionNote || 'Reviewed by Trust & Safety',
        },
      },
      { new: true }
    );
    res.json({ report });
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const users = await prisma.user.findMany({
      where: q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { city: { contains: q, mode: 'insensitive' } },
            ],
          }
        : undefined,
      include: {
        _count: { select: { bookings: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:userId/status', async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { status } = req.body;
    const user = await prisma.user.update({
      where: { id: userId },
      data: { status: status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE' },
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

router.get('/organizers', async (_req, res, next) => {
  try {
    const organizers = await prisma.organizerProfile.findMany({
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, city: true } },
        payouts: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ organizers });
  } catch (err) {
    next(err);
  }
});

router.patch('/organizers/:orgId/kyc', async (req, res, next) => {
  try {
    const { orgId } = req.params;
    const { kycStatus, kycNotes } = req.body;
    const organizer = await prisma.organizerProfile.update({
      where: { id: orgId },
      data: {
        kycStatus: kycStatus === 'VERIFIED' ? 'VERIFIED' : kycStatus === 'REJECTED' ? 'REJECTED' : 'PENDING',
        kycNotes: kycNotes || null,
      },
    });

    await EventModel.updateMany(
      { organizerPgId: organizer.userId },
      { $set: { organizerVerified: organizer.kycStatus === 'VERIFIED' } }
    );

    res.json({ organizer });
  } catch (err) {
    next(err);
  }
});

router.get('/payments', async (_req, res, next) => {
  try {
    const payments = await prisma.payment.findMany({
      include: {
        booking: {
          select: {
            bookingCode: true,
            eventTitle: true,
            city: true,
            attendeeName: true,
            attendeeEmail: true,
            status: true,
          },
        },
      },
      orderBy: { paidAt: 'desc' },
      take: 100,
    });
    res.json({ payments });
  } catch (err) {
    next(err);
  }
});

router.get('/refunds', async (_req, res, next) => {
  try {
    const refunds = await prisma.refund.findMany({
      include: {
        booking: true,
        payment: true,
      },
      orderBy: { requestedAt: 'desc' },
    });
    res.json({ refunds });
  } catch (err) {
    next(err);
  }
});

router.post('/refunds/:refundId/process', async (req, res, next) => {
  try {
    const { refundId } = req.params;
    const { decision, adminNotes } = req.body;
    const approve = decision === 'APPROVE';

    const refund = await prisma.$transaction(async (tx) => {
      const updated = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: approve ? 'PROCESSED' : 'REJECTED',
          processedAt: new Date(),
          adminNotes: adminNotes || (approve ? 'Processed by Admin Finance' : 'Policy exception declined'),
        },
      });

      if (approve) {
        await tx.booking.update({
          where: { id: updated.bookingId },
          data: { status: 'REFUNDED' },
        });
        await tx.payment.update({
          where: { id: updated.paymentId },
          data: { status: 'REFUNDED' },
        });
        await tx.ticket.updateMany({
          where: { bookingId: updated.bookingId },
          data: { status: 'CANCELLED' },
        });
      }
      return updated;
    });

    res.json({ refund });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics', async (_req, res, next) => {
  try {
    const [bookings, events] = await Promise.all([
      prisma.booking.findMany({ include: { tickets: true } }),
      EventModel.find({ status: 'LIVE' }).lean(),
    ]);

    const categoryMap = new Map<string, { category: string; events: number; revenueInr: number }>();
    const eventLookup = new Map(events.map((e) => [String(e._id), e]));

    for (const e of events) {
      const cur = categoryMap.get(e.category) || { category: e.category, events: 0, revenueInr: 0 };
      cur.events += 1;
      categoryMap.set(e.category, cur);
    }

    for (const b of bookings) {
      const ev = eventLookup.get(b.eventMongoId);
      if (ev) {
        const cur = categoryMap.get(ev.category);
        if (cur) cur.revenueInr += b.totalInr;
      }
    }

    res.json({
      funnel: [
        { stage: 'Event Views', count: 48200, pct: 100 },
        { stage: 'Seat / Ticket Selected', count: 14940, pct: 31 },
        { stage: 'Checkout Started', count: 6750, pct: 14 },
        { stage: 'Paid & Confirmed', count: 4320 + bookings.length, pct: 9 },
      ],
      categoryPerformance: [...categoryMap.values()],
    });
  } catch (err) {
    next(err);
  }
});

router.get('/settings', async (_req, res, next) => {
  try {
    const config = await PlatformConfigModel.findOne({ key: 'default' }).lean();
    res.json({ config });
  } catch (err) {
    next(err);
  }
});

router.patch('/settings', async (req, res, next) => {
  try {
    const {
      commissionPercent,
      convenienceFeePercent,
      gstPercent,
      activeCities,
      activeCategories,
      featuredBannerSlots,
    } = req.body;

    const config = await PlatformConfigModel.findOneAndUpdate(
      { key: 'default' },
      {
        $set: {
          ...(commissionPercent !== undefined ? { commissionPercent: Number(commissionPercent) } : {}),
          ...(convenienceFeePercent !== undefined ? { convenienceFeePercent: Number(convenienceFeePercent) } : {}),
          ...(gstPercent !== undefined ? { gstPercent: Number(gstPercent) } : {}),
          ...(Array.isArray(activeCities) ? { activeCities } : {}),
          ...(Array.isArray(activeCategories) ? { activeCategories } : {}),
          ...(Array.isArray(featuredBannerSlots) ? { featuredBannerSlots } : {}),
        },
      },
      { new: true, upsert: true }
    );
    res.json({ config });
  } catch (err) {
    next(err);
  }
});

export default router;

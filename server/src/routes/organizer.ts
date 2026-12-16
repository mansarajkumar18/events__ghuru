import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { EventModel } from '../models/mongo/Event.js';
import { SeatReservationModel } from '../models/mongo/SeatReservation.js';
import { NotificationModel } from '../models/mongo/Notification.js';

const router = Router();

router.post('/kyc', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { brandName, legalName, gstin, pan, bankName, bankAccountLast4, ifsc } = req.body;
    if (!brandName || !legalName) {
      res.status(400).json({ error: 'Brand name and legal entity name are required' });
      return;
    }

    const profile = await prisma.organizerProfile.upsert({
      where: { userId: req.user!.id },
      update: {
        brandName: String(brandName),
        legalName: String(legalName),
        gstin: gstin ? String(gstin) : null,
        pan: pan ? String(pan) : null,
        bankName: bankName ? String(bankName) : null,
        bankAccountLast4: bankAccountLast4 ? String(bankAccountLast4).slice(-4) : null,
        ifsc: ifsc ? String(ifsc).toUpperCase() : null,
        kycStatus: 'PENDING',
      },
      create: {
        userId: req.user!.id,
        brandName: String(brandName),
        legalName: String(legalName),
        gstin: gstin ? String(gstin) : null,
        pan: pan ? String(pan) : null,
        bankName: bankName ? String(bankName) : null,
        bankAccountLast4: bankAccountLast4 ? String(bankAccountLast4).slice(-4) : null,
        ifsc: ifsc ? String(ifsc).toUpperCase() : null,
        kycStatus: 'PENDING',
      },
    });

    if (req.user!.role === 'USER') {
      await prisma.user.update({
        where: { id: req.user!.id },
        data: { role: 'ORGANIZER' },
      });
    }

    res.status(201).json({ organizerProfile: profile });
  } catch (err) {
    next(err);
  }
});

router.get('/dashboard', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const orgFilter = req.user!.role === 'ADMIN' ? {} : { organizerPgId: req.user!.id };
    const events = await EventModel.find(orgFilter).sort({ createdAt: -1 }).lean();
    const eventIds = events.map((e) => String(e._id));

    const bookings = await prisma.booking.findMany({
      where: eventIds.length ? { eventMongoId: { in: eventIds } } : { id: '__none__' },
      include: { tickets: true },
      orderBy: { createdAt: 'desc' },
    });

    const totalRevenue = bookings.reduce((s, b) => s + b.totalInr, 0);
    const ticketsSold = bookings.reduce((s, b) => s + b.tickets.length, 0);
    const checkedInCount = bookings.reduce(
      (s, b) => s + b.tickets.filter((t) => t.status === 'USED').length,
      0
    );

    const orgProfile = await prisma.organizerProfile.findUnique({
      where: { userId: req.user!.id },
      include: { payouts: { orderBy: { createdAt: 'desc' } } },
    });

    res.json({
      organizerProfile: orgProfile,
      kpis: {
        totalRevenueInr: totalRevenue,
        ticketsSold,
        totalBookings: bookings.length,
        checkedInCount,
        liveEventsCount: events.filter((e) => e.status === 'LIVE').length,
      },
      events,
      recentBookings: bookings.slice(0, 12),
      nextPayout: orgProfile?.payouts.find((p) => p.status === 'SCHEDULED') ?? {
        payoutRef: 'PAY-NEXT-FRI',
        amountInr: Math.round(totalRevenue * 0.92),
        periodLabel: 'This Friday Settlement',
        status: 'SCHEDULED',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/events', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const {
      title,
      subtitle,
      category,
      city,
      neighborhood,
      venueName,
      address,
      coverImage,
      dateBadge,
      dateDisplay,
      description,
      highlights,
      sessions,
      ticketTiers,
      addOns,
      publishMode,
    } = req.body;

    if (!title || !category || !city || !venueName || !description) {
      res.status(400).json({ error: 'Title, category, city, venue, and description are required' });
      return;
    }

    const orgProfile = await prisma.organizerProfile.findUnique({
      where: { userId: req.user!.id },
    });

    const slug =
      String(title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') +
      '-' +
      crypto.randomBytes(2).toString('hex');

    const tiers = Array.isArray(ticketTiers) && ticketTiers.length > 0
      ? ticketTiers
      : [
          {
            tierId: 'tier-gen',
            name: 'General Admission',
            description: 'Standard entry pass with instant QR ticket',
            priceInr: 799,
            capacity: 250,
            sold: 0,
            perks: ['Instant QR entry'],
            status: 'AVAILABLE',
          },
        ];

    const minPriceInr = Math.min(...tiers.map((t: { priceInr: number }) => Number(t.priceInr) || 0));

    const eventSessions =
      Array.isArray(sessions) && sessions.length > 0
        ? sessions
        : [
            {
              sessionId: 'sess-1',
              label: dateDisplay || 'Sat, 26 Dec 2026 • 7:00 PM IST',
              dateLabel: dateBadge || 'SAT • 26 DEC',
              timeLabel: '7:00 PM IST',
              hasSeatMap: true,
              seatsAvailable: 60,
            },
          ];

    const event = await EventModel.create({
      slug,
      title: String(title),
      subtitle: subtitle || '',
      category: String(category),
      moodTags: ['This Weekend'],
      city: String(city),
      neighborhood: neighborhood || city,
      venueName: String(venueName),
      address: address || `${venueName}, ${city}`,
      coverImage:
        coverImage ||
        'https://lh3.googleusercontent.com/aida/ALJJyrDAQJr3o7NnYFjXUUQ4p7bD-3WeX80Z5_9Ili1PXwK4zwwbTDC8CQeGBBVnSqVkvm0XTC_LDUpGrDzl8wrDi56uvlIGE7a3KmyIoSkRInnCc6ESyPunj0ULEU1WiyNPwWtVMMJU7DeDFHFQYF7wO85C6dFKK36fhPnyNAkLmIrVzY8x7k7gnavKhTAbwoi7bVFA2esHjFbWqNs3-YHxT_9LKkl5TH3KA8-ecXgOMCjvgnBvxqdRAnAC',
      dateBadge: dateBadge || 'SAT • 26 DEC',
      dateDisplay: dateDisplay || 'Sat, 26 Dec 2026 • 7:00 PM IST',
      status: publishMode === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL',
      minPriceInr,
      organizerPgId: req.user!.id,
      organizerName: orgProfile?.brandName || req.user!.name,
      organizerVerified: orgProfile?.kycStatus === 'VERIFIED',
      description: String(description),
      highlights: Array.isArray(highlights) ? highlights : ['Instant QR ticket', 'Verified organizer'],
      sessions: eventSessions,
      ticketTiers: tiers,
      addOns: Array.isArray(addOns) ? addOns : [],
    });

    // Generate default seat map for session 1
    const seatDocs: Array<Record<string, unknown>> = [];
    const rows = ['A', 'B', 'C', 'D'];
    for (const r of rows) {
      const isVip = r === 'A';
      const tier = isVip && tiers[1] ? tiers[1] : tiers[0];
      for (let num = 1; num <= 10; num++) {
        seatDocs.push({
          eventId: event._id,
          sessionId: eventSessions[0].sessionId,
          seatId: `${r}${num}`,
          section: tier.name,
          tierId: tier.tierId,
          row: r,
          number: num,
          priceInr: tier.priceInr,
          status: 'AVAILABLE',
        });
      }
    }
    await SeatReservationModel.insertMany(seatDocs);

    res.status(201).json({ event });
  } catch (err) {
    next(err);
  }
});

router.patch('/events/:eventId/pricing', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const eventId = String(req.params.eventId);
    const { ticketTiers } = req.body;
    const event = await EventModel.findById(eventId);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    if (req.user!.role !== 'ADMIN' && event.organizerPgId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    if (Array.isArray(ticketTiers)) {
      event.set('ticketTiers', ticketTiers);
      event.minPriceInr = Math.min(...ticketTiers.map((t: { priceInr: number }) => Number(t.priceInr) || 0));
      await event.save();
    }

    res.json({ event });
  } catch (err) {
    next(err);
  }
});

router.get('/promos', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const orgProfile = await prisma.organizerProfile.findUnique({ where: { userId: req.user!.id } });
    const promos = await prisma.promoCode.findMany({
      where: orgProfile ? { organizerId: orgProfile.id } : {},
      orderBy: { createdAt: 'desc' },
    });
    res.json({ promos });
  } catch (err) {
    next(err);
  }
});

router.post('/promos', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const { code, eventMongoId, discountType, discountValue, maxDiscountInr, usageLimit } = req.body;
    if (!code || !discountValue) {
      res.status(400).json({ error: 'Promo code and discount value are required' });
      return;
    }
    const orgProfile = await prisma.organizerProfile.findUnique({ where: { userId: req.user!.id } });
    const promo = await prisma.promoCode.create({
      data: {
        code: String(code).trim().toUpperCase(),
        eventMongoId: eventMongoId || null,
        organizerId: orgProfile?.id || null,
        discountType: discountType === 'FLAT' ? 'FLAT' : 'PERCENT',
        discountValue: Number(discountValue),
        maxDiscountInr: maxDiscountInr ? Number(maxDiscountInr) : null,
        usageLimit: Number(usageLimit) || 500,
      },
    });
    res.status(201).json({ promo });
  } catch (err) {
    next(err);
  }
});

router.get('/attendees', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const orgFilter = req.user!.role === 'ADMIN' ? {} : { organizerPgId: req.user!.id };
    const events = await EventModel.find(orgFilter).select('_id title').lean();
    const eventIds = events.map((e) => String(e._id));

    const bookings = await prisma.booking.findMany({
      where: eventIds.length ? { eventMongoId: { in: eventIds } } : { id: '__none__' },
      include: { tickets: true, payments: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.json({ bookings, events });
  } catch (err) {
    next(err);
  }
});

router.post('/broadcast', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const { eventId, title, message } = req.body;
    if (!title || !message) {
      res.status(400).json({ error: 'Title and message are required' });
      return;
    }

    const bookings = await prisma.booking.findMany({
      where: eventId ? { eventMongoId: String(eventId) } : {},
      select: { userId: true },
    });

    const userIds = [...new Set(bookings.map((b) => b.userId).filter(Boolean))] as string[];
    if (userIds.length > 0) {
      await NotificationModel.insertMany(
        userIds.map((uid) => ({
          userPgId: uid,
          roleScope: 'USER',
          type: 'ORGANIZER',
          title: String(title),
          message: String(message),
          actionLabel: 'My Bookings',
          link: '/my-bookings',
        }))
      );
    }

    res.json({ sentCount: userIds.length });
  } catch (err) {
    next(err);
  }
});

router.post('/scanner/verify', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const { code, gateName } = req.body;
    if (!code) {
      res.status(400).json({ error: 'Ticket code or QR payload is required' });
      return;
    }

    let lookupCode = String(code).trim();
    if (lookupCode.startsWith('{')) {
      try {
        const parsed = JSON.parse(lookupCode);
        if (parsed.ticketCode) lookupCode = parsed.ticketCode;
      } catch {
        // Keep raw string
      }
    }

    const ticket = await prisma.ticket.findFirst({
      where: {
        OR: [{ ticketCode: lookupCode }, { qrPayload: String(code).trim() }],
      },
      include: { booking: true },
    });

    if (!ticket) {
      res.status(404).json({
        valid: false,
        status: 'INVALID',
        message: 'Ticket not found in Event Ghuru registry',
      });
      return;
    }

    if (ticket.status === 'CANCELLED') {
      res.status(400).json({
        valid: false,
        status: 'CANCELLED',
        message: 'Ticket has been cancelled or refunded',
        ticket,
      });
      return;
    }

    if (ticket.status === 'USED') {
      res.json({
        valid: false,
        status: 'ALREADY_CHECKED_IN',
        message: `Already checked in at ${ticket.gateName || 'Gate 1'}`,
        ticket,
      });
      return;
    }

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: 'USED',
        checkedInAt: new Date(),
        gateName: gateName || 'Gate 2 — Main Entry',
      },
      include: { booking: true },
    });

    res.json({
      valid: true,
      status: 'CHECKED_IN',
      message: 'Valid ticket — entry granted',
      ticket: updated,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/refunds-payouts', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const orgProfile = await prisma.organizerProfile.findUnique({
      where: { userId: req.user!.id },
      include: { payouts: { orderBy: { createdAt: 'desc' } } },
    });

    const orgFilter = req.user!.role === 'ADMIN' ? {} : { organizerPgId: req.user!.id };
    const events = await EventModel.find(orgFilter).select('_id').lean();
    const eventIds = events.map((e) => String(e._id));

    const refunds = await prisma.refund.findMany({
      where: eventIds.length ? { booking: { eventMongoId: { in: eventIds } } } : { id: '__none__' },
      include: { booking: true, payment: true },
      orderBy: { requestedAt: 'desc' },
    });

    res.json({
      refunds,
      payouts: orgProfile?.payouts ?? [],
      organizerProfile: orgProfile,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refunds/:refundId/decision', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const refundId = String(req.params.refundId);
    const { decision, note } = req.body;
    const approve = decision === 'APPROVE';

    const refund = await prisma.$transaction(async (tx) => {
      const updated = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: approve ? 'PROCESSED' : 'REJECTED',
          processedAt: new Date(),
          adminNotes: note || (approve ? 'Approved by organizer' : 'Declined per event policy'),
        },
        include: { booking: true },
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

export default router;

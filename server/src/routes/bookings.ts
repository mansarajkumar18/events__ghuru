import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';
import {
  authenticate,
  checkUserBookingEligibility,
  optionalAuth,
  type AuthRequest,
} from '../middleware/auth.js';
import { EventModel } from '../models/mongo/Event.js';
import { SeatReservationModel } from '../models/mongo/SeatReservation.js';
import { NotificationModel } from '../models/mongo/Notification.js';
import { PlatformConfigModel } from '../models/mongo/PlatformConfig.js';
import { AnalyticsEventModel } from '../models/mongo/AnalyticsEvent.js';
import {
  computeOrderFeeSnapshot,
  resolveEffectiveCommissionRate,
  validatePromoEligibility,
} from '../services/settingsService.js';

const router = Router();

router.post('/validate-promo', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const { code, subtotalInr, eventId } = req.body;
    if (!code) {
      res.status(400).json({ error: 'Promo code is required' });
      return;
    }

    const promo = await prisma.promoCode.findUnique({
      where: { code: String(code).trim().toUpperCase() },
    });

    if (!promo) {
      res.status(404).json({ error: 'Invalid or expired promo code' });
      return;
    }

    const ev = eventId
      ? await EventModel.findById(String(eventId)).select('category organizerPgId').lean()
      : null;
    const userPastUsageCount = req.user?.id
      ? await prisma.booking.count({
          where: { userId: req.user.id, promoCode: promo.code, status: { in: ['CONFIRMED', 'REFUNDED'] } },
        })
      : 0;

    const subtotal = Number(subtotalInr) || 0;
    const check = validatePromoEligibility({
      promo,
      subtotalInr: subtotal,
      eventId: eventId ? String(eventId) : undefined,
      category: ev?.category,
      organizerPgId: ev?.organizerPgId,
      userPastUsageCount,
    });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    let discountInr =
      promo.discountType === 'PERCENT'
        ? Math.round((subtotal * promo.discountValue) / 100)
        : promo.discountValue;

    if (promo.maxDiscountInr && discountInr > promo.maxDiscountInr) {
      discountInr = promo.maxDiscountInr;
    }
    discountInr = Math.min(discountInr, subtotal);

    res.json({
      valid: true,
      code: promo.code,
      discountInr,
      description:
        promo.discountType === 'PERCENT'
          ? `${promo.discountValue}% off${promo.maxDiscountInr ? ` (up to ₹${promo.maxDiscountInr})` : ''}`
          : `Flat ₹${promo.discountValue} off`,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const eligibility = await checkUserBookingEligibility(req.user);
    if (!eligibility.allowed) {
      res.status(eligibility.statusCode || 403).json({ error: eligibility.error });
      return;
    }

    const {
      eventMongoId,
      sessionId,
      sessionLabel,
      sessionDate,
      items,
      seats,
      addOns,
      promoCode,
      attendeeName,
      attendeeEmail,
      attendeePhone,
      attendees,
      paymentMethod,
      paymentProvider,
      splitPay,
      utmSource,
      utmCampaign,
      bannerSlot,
    } = req.body;

    if (!eventMongoId || !attendeeName || !attendeeEmail || !attendeePhone) {
      res.status(400).json({ error: 'Event and primary attendee contact details are required' });
      return;
    }

    const event = await EventModel.findById(eventMongoId);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    if (event.organizerPgId) {
      const orgProfile = await prisma.organizerProfile.findUnique({
        where: { userId: event.organizerPgId },
        select: { status: true },
      });
      if (orgProfile?.status === 'SUSPENDED') {
        res.status(403).json({
          error:
            'Ticket sales are temporarily paused because this organizer is suspended. Existing confirmed tickets remain valid.',
        });
        return;
      }
    }

    const selectedSeats: Array<{ seatId: string; tierName: string; priceInr: number }> =
      Array.isArray(seats) ? seats : [];
    const selectedItems: Array<{ tierId: string; tierName: string; quantity: number; priceInr: number }> =
      Array.isArray(items) ? items : [];
    const selectedAddOns: Array<{ addOnId: string; name: string; priceInr: number; quantity: number }> =
      Array.isArray(addOns) ? addOns : [];

    // Build line items for tickets
    const ticketSpecs: Array<{ tierName: string; seatLabel: string | null; priceInr: number }> = [];
    if (selectedSeats.length > 0) {
      for (const s of selectedSeats) {
        ticketSpecs.push({
          tierName: s.tierName || 'Gold Zone',
          seatLabel: s.seatId,
          priceInr: Number(s.priceInr) || event.minPriceInr,
        });
      }
    } else if (selectedItems.length > 0) {
      for (const item of selectedItems) {
        const qty = Math.max(1, Number(item.quantity) || 1);
        for (let i = 0; i < qty; i++) {
          ticketSpecs.push({
            tierName: item.tierName,
            seatLabel: null,
            priceInr: Number(item.priceInr) || event.minPriceInr,
          });
        }
      }
    }

    if (ticketSpecs.length === 0) {
      res.status(400).json({ error: 'At least one ticket or seat must be selected' });
      return;
    }

    const ticketsSubtotal = ticketSpecs.reduce((sum, t) => sum + t.priceInr, 0);
    const addOnsSubtotal = selectedAddOns.reduce(
      (sum, a) => sum + (Number(a.priceInr) || 0) * (Number(a.quantity) || 1),
      0
    );
    const subtotalInr = ticketsSubtotal + addOnsSubtotal;
    const platformCfg = await PlatformConfigModel.findOne({ key: 'default' }).lean();
    if (platformCfg?.maintenanceMode?.enabled && req.user?.role !== 'ADMIN') {
      res.status(503).json({
        maintenance: true,
        error:
          platformCfg.maintenanceMode.message ||
          'Event Ghuru checkout is temporarily paused for maintenance.',
      });
      return;
    }

    const orgProfile = await prisma.organizerProfile.findUnique({
      where: { userId: event.organizerPgId },
      select: { commissionRate: true, customCommissionOverride: true },
    });
    const effectiveComm = resolveEffectiveCommissionRate({
      globalPercent: platformCfg?.commissionPercent ?? 8.0,
      categoryCommissions: platformCfg?.categoryCommissions,
      category: event.category,
      organizerRate: orgProfile?.commissionRate,
      customOrganizerOverride: orgProfile?.customCommissionOverride,
    });
    const feeSnap = computeOrderFeeSnapshot({
      subtotalInr,
      commissionPercent: effectiveComm.rate,
      convenienceFeePercent: platformCfg?.convenienceFeePercent ?? 6.5,
      gstPercent: platformCfg?.gstPercent ?? 18.0,
    });
    const commissionRateApplied = feeSnap.commissionRateApplied;
    const commissionInr = feeSnap.commissionInr;
    const convenienceFeeInr = feeSnap.convenienceFeeInr;
    const gstInr = feeSnap.gstInr;

    let discountInr = 0;
    let appliedPromo: string | null = null;
    if (promoCode) {
      const promo = await prisma.promoCode.findUnique({
        where: { code: String(promoCode).trim().toUpperCase() },
      });
      if (promo) {
        const userUsed = req.user?.id
          ? await prisma.booking.count({
              where: {
                userId: req.user.id,
                promoCode: promo.code,
                status: { in: ['CONFIRMED', 'REFUNDED'] },
              },
            })
          : 0;
        const promoCheck = validatePromoEligibility({
          promo,
          subtotalInr,
          eventId: String(event._id),
          category: event.category,
          organizerPgId: event.organizerPgId,
          userPastUsageCount: userUsed,
        });
        if (promoCheck.valid) {
          discountInr =
            promo.discountType === 'PERCENT'
              ? Math.round((subtotalInr * promo.discountValue) / 100)
              : promo.discountValue;
          if (promo.maxDiscountInr) discountInr = Math.min(discountInr, promo.maxDiscountInr);
          discountInr = Math.min(discountInr, subtotalInr);
          appliedPromo = promo.code;
        }
      }
    }

    const totalInr = Math.max(0, subtotalInr + convenienceFeeInr + gstInr - discountInr);
    const bookingCode = `EG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const txnRef = `RZP_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const attendeeList: Array<{ name?: string }> = Array.isArray(attendees) ? attendees : [];

    // Atomic PostgreSQL transaction: Booking + Tickets + Payment + Promo usage
    const createdBooking = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.create({
        data: {
          bookingCode,
          userId: req.user?.id ?? null,
          eventMongoId: String(event._id),
          organizerPgId: event.organizerPgId,
          eventTitle: event.title,
          city: event.city,
          venueName: event.venueName,
          sessionLabel: sessionLabel || event.sessions[0]?.label || 'Main Session',
          sessionDate: sessionDate || event.dateDisplay,
          status: 'CONFIRMED',
          subtotalInr,
          convenienceFeeInr,
          gstInr,
          discountInr,
          totalInr,
          commissionRateApplied,
          commissionInr,
          promoCode: appliedPromo,
          utmSource: utmSource ? String(utmSource) : 'direct',
          utmCampaign: utmCampaign ? String(utmCampaign) : null,
          bannerSlot: bannerSlot ? String(bannerSlot) : null,
          attendeeName: String(attendeeName),
          attendeeEmail: String(attendeeEmail),
          attendeePhone: String(attendeePhone),
          attendeesJson: attendeeList,
          addOnsJson: selectedAddOns,
          splitPayJson: splitPay ?? null,
        },
      });

      const ticketData = ticketSpecs.map((spec, idx) => {
        const ticketCode = `${bookingCode}-T${idx + 1}`;
        const qrPayload = JSON.stringify({
          v: 1,
          bookingCode,
          ticketCode,
          eventId: String(event._id),
          seat: spec.seatLabel || spec.tierName,
          sig: crypto.createHash('sha256').update(`${ticketCode}:${event._id}`).digest('hex').slice(0, 12),
        });
        return {
          bookingId: booking.id,
          ticketCode,
          qrPayload,
          tierName: spec.tierName,
          seatLabel: spec.seatLabel,
          holderName: attendeeList[idx]?.name || String(attendeeName),
          priceInr: spec.priceInr,
          status: 'VALID' as const,
        };
      });

      await tx.ticket.createMany({ data: ticketData });

      await tx.payment.create({
        data: {
          bookingId: booking.id,
          userId: req.user?.id ?? null,
          txnRef,
          razorpayOrderId: `order_${crypto.randomBytes(6).toString('hex')}`,
          razorpayPaymentId: `pay_${crypto.randomBytes(6).toString('hex')}`,
          utrReference: `UTR${Date.now().toString().slice(-8)}${crypto.randomInt(1000, 9999)}`,
          method: (paymentMethod || 'UPI') as 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET',
          provider: paymentProvider || 'Razorpay UPI',
          amountInr: totalInr,
          status: 'CAPTURED',
          webhookConfirmedAt: new Date(),
          reconciliationStatus: 'MATCHED',
        },
      });

      if (appliedPromo) {
        await tx.promoCode.update({
          where: { code: appliedPromo },
          data: { usedCount: { increment: 1 } },
        });
      }

      if (req.user?.id) {
        const earned = Math.max(10, Math.round(totalInr * 0.02));
        const updatedUser = await tx.user.update({
          where: { id: req.user.id },
          data: { ghuruCoins: { increment: earned } },
          select: { ghuruCoins: true },
        });
        await tx.coinTransaction.create({
          data: {
            userId: req.user.id,
            delta: earned,
            balanceAfter: updatedUser.ghuruCoins,
            reason: `Booking ${bookingCode} cashback`,
            bookingId: booking.id,
          },
        });
      }

      return tx.booking.findUnique({
        where: { id: booking.id },
        include: { tickets: true, payments: true },
      });
    });

    // Update MongoDB seats & tier sold counts
    if (selectedSeats.length > 0 && sessionId) {
      await SeatReservationModel.updateMany(
        {
          eventId: event._id,
          sessionId,
          seatId: { $in: selectedSeats.map((s) => s.seatId) },
        },
        {
          $set: {
            status: 'BOOKED',
            bookingPgId: createdBooking!.id,
            heldUntil: null,
          },
        }
      );
    }

    for (const item of selectedItems) {
      await EventModel.updateOne(
        { _id: event._id, 'ticketTiers.tierId': item.tierId },
        { $inc: { 'ticketTiers.$.sold': Math.max(1, Number(item.quantity) || 1) } }
      );
    }

    if (req.user?.id) {
      await NotificationModel.create({
        userPgId: req.user.id,
        roleScope: 'USER',
        type: 'BOOKING',
        title: `Booking Confirmed: ${event.title}`,
        message: `${ticketSpecs.length} ticket(s) confirmed for ${event.dateDisplay}. Instant QR ready.`,
        actionLabel: 'View QR Ticket',
        link: `/ticket/${bookingCode}`,
      });
    }

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    const priorBookingsCount = req.user?.id
      ? await prisma.booking.count({
          where: { userId: req.user.id, id: { not: createdBooking!.id } },
        })
      : 0;
    const isReturning = priorBookingsCount > 0;
    const cleanUtmSource = utmSource ? String(utmSource) : 'direct';
    const cleanUtmCampaign = utmCampaign ? String(utmCampaign) : null;
    const cleanBannerSlot = bannerSlot ? String(bannerSlot) : null;

    AnalyticsEventModel.insertMany([
      {
        stage: 'CHECKOUT_STARTED',
        eventId: String(event._id),
        organizerPgId: event.organizerPgId,
        city: event.city,
        category: event.category,
        device,
        utmSource: cleanUtmSource,
        utmCampaign: cleanUtmCampaign,
        bannerSlot: cleanBannerSlot,
        isReturning,
        userPgId: req.user?.id,
      },
      {
        stage: 'PAYMENT_ATTEMPTED',
        eventId: String(event._id),
        organizerPgId: event.organizerPgId,
        city: event.city,
        category: event.category,
        device,
        utmSource: cleanUtmSource,
        utmCampaign: cleanUtmCampaign,
        bannerSlot: cleanBannerSlot,
        isReturning,
        userPgId: req.user?.id,
      },
      {
        stage: 'PAYMENT_SUCCESSFUL',
        eventId: String(event._id),
        organizerPgId: event.organizerPgId,
        city: event.city,
        category: event.category,
        device,
        utmSource: cleanUtmSource,
        utmCampaign: cleanUtmCampaign,
        bannerSlot: cleanBannerSlot,
        isReturning,
        userPgId: req.user?.id,
      },
    ]).catch(() => {});

    res.status(201).json({ booking: createdBooking });
  } catch (err) {
    next(err);
  }
});

router.get('/my', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { userId: req.user!.id },
      include: { tickets: true, payments: true, refunds: true },
      orderBy: { createdAt: 'desc' },
    });

    const eventIds = [...new Set(bookings.map((b) => b.eventMongoId))];
    const events = await EventModel.find({ _id: { $in: eventIds } })
      .select('title coverImage venueName city dateDisplay slug')
      .lean();
    const eventMap = new Map(events.map((e) => [String(e._id), e]));

    const enriched = bookings.map((b) => ({
      ...b,
      event: eventMap.get(b.eventMongoId) || null,
    }));

    res.json({ bookings: enriched });
  } catch (err) {
    next(err);
  }
});

router.get('/:bookingCode', async (req, res, next) => {
  try {
    const bookingCode = String(req.params.bookingCode);
    const booking = await prisma.booking.findFirst({
      where: {
        OR: [{ bookingCode }, { id: bookingCode }],
      },
      include: { tickets: true, payments: true, refunds: true },
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    const event = await EventModel.findById(booking.eventMongoId).lean();
    res.json({ booking, event });
  } catch (err) {
    next(err);
  }
});

router.post('/:bookingId/refund', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const bookingId = String(req.params.bookingId);
    const { reason } = req.body;

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { payments: true, refunds: true },
    });

    if (!booking || (booking.userId !== req.user!.id && req.user!.role !== 'ADMIN')) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    if (booking.refunds.some((r) => r.status === 'PENDING' || r.status === 'PROCESSED')) {
      res.status(400).json({ error: 'A refund request already exists for this booking' });
      return;
    }

    const payment = booking.payments[0];
    if (!payment) {
      res.status(400).json({ error: 'No captured payment found for this booking' });
      return;
    }

    const refund = await prisma.refund.create({
      data: {
        bookingId: booking.id,
        paymentId: payment.id,
        userId: booking.userId,
        amountInr: booking.totalInr,
        reason: reason || 'Customer requested cancellation within 24-hr policy window',
        policyEligible: true,
        status: 'PENDING',
      },
    });

    await NotificationModel.create({
      userPgId: req.user!.id,
      roleScope: 'USER',
      type: 'REFUND',
      title: `Refund Requested: ₹${booking.totalInr.toLocaleString('en-IN')}`,
      message: `Your refund request for ${booking.eventTitle} (${booking.bookingCode}) is under review.`,
      actionLabel: 'My Bookings',
      link: '/my-bookings',
    });

    res.status(201).json({ refund });
  } catch (err) {
    next(err);
  }
});

export default router;

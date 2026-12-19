import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';
import {
  authenticate,
  checkUserBookingEligibility,
  optionalAuth,
  type AuthRequest,
} from '../middleware/auth.js';
import {
  computeOrderFeeSnapshot,
  resolveEffectiveCommissionRate,
  validatePromoEligibility,
} from '../services/settingsService.js';
import { asJsonArray, asJsonObject, withMongoId } from '../utils/prismaCompat.js';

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
      ? await prisma.event.findUnique({
          where: { id: String(eventId) },
          select: { category: true, organizerPgId: true },
        })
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

    const event = await prisma.event.findUnique({ where: { id: String(eventMongoId) } });
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    if (event.status !== 'LIVE') {
      res.status(400).json({ error: 'This event is not currently open for ticket bookings.' });
      return;
    }
    if (event.startAt && new Date(event.startAt) <= new Date()) {
      res.status(400).json({ error: 'This event has already started or ended and cannot be booked.' });
      return;
    }
    if (event.availabilityStatus === 'SOLD_OUT') {
      res.status(409).json({ error: 'This event is sold out.' });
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
      const dbTiers = asJsonArray<{ tierId?: string; name?: string; capacity?: number; sold?: number; priceInr?: number }>(
        event.ticketTiers
      );
      for (const item of selectedItems) {
        const qty = Math.max(1, Number(item.quantity) || 1);
        const matchedTier = dbTiers.find((t) => t.tierId === item.tierId);
        if (matchedTier) {
          const left = Math.max(0, (Number(matchedTier.capacity) || 0) - (Number(matchedTier.sold) || 0));
          if (qty > left) {
            res.status(409).json({
              error: `Only ${left} pass(es) remaining for ${matchedTier.name || item.tierName}.`,
            });
            return;
          }
        }
        for (let i = 0; i < qty; i++) {
          ticketSpecs.push({
            tierName: matchedTier?.name || item.tierName,
            seatLabel: null,
            priceInr: Number(matchedTier?.priceInr ?? item.priceInr) || event.minPriceInr,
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
    const platformCfg = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
    const maint = asJsonObject<{ enabled?: boolean; message?: string }>(platformCfg?.maintenanceMode);
    if (maint?.enabled && req.user?.role !== 'ADMIN') {
      res.status(503).json({
        maintenance: true,
        error:
          maint.message ||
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
      categoryCommissions: asJsonArray<{ category?: string; commissionPercent?: number }>(
        platformCfg?.categoryCommissions
      ),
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
          eventId: event.id,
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
    const createdBooking = await prisma.$transaction(
      async (tx) => {
        const ticketData = ticketSpecs.map((spec, idx) => {
          const ticketCode = `${bookingCode}-T${idx + 1}`;
          const qrPayload = JSON.stringify({
            v: 1,
            bookingCode,
            ticketCode,
            eventId: event.id,
            seat: spec.seatLabel || spec.tierName,
            sig: crypto.createHash('sha256').update(`${ticketCode}:${event.id}`).digest('hex').slice(0, 12),
          });
          return {
            ticketCode,
            qrPayload,
            tierName: spec.tierName,
            seatLabel: spec.seatLabel,
            holderName: attendeeList[idx]?.name || String(attendeeName),
            priceInr: spec.priceInr,
            status: 'VALID' as const,
          };
        });

        const booking = await tx.booking.create({
          data: {
            bookingCode,
            userId: req.user?.id ?? null,
            eventMongoId: event.id,
            organizerPgId: event.organizerPgId,
            eventTitle: event.title,
            city: event.city,
            venueName: event.venueName,
            sessionLabel:
              sessionLabel ||
              (Array.isArray(event.sessions)
                ? ((event.sessions[0] as { label?: string } | undefined)?.label ?? 'Main Session')
                : 'Main Session'),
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
            tickets: { createMany: { data: ticketData } },
            payments: {
              create: {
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
            },
          },
          include: { tickets: true, payments: true },
        });

        const earned = req.user?.id ? Math.max(10, Math.round(totalInr * 0.02)) : 0;
        const [, updatedUser] = await Promise.all([
          appliedPromo
            ? tx.promoCode.update({
                where: { code: appliedPromo },
                data: { usedCount: { increment: 1 } },
              })
            : Promise.resolve(null),
          req.user?.id
            ? tx.user.update({
                where: { id: req.user.id },
                data: { ghuruCoins: { increment: earned } },
                select: { ghuruCoins: true },
              })
            : Promise.resolve(null),
        ]);

        if (req.user?.id && updatedUser) {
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

        return booking;
      },
      { maxWait: 10000, timeout: 25000 }
    );

    // Update PostgreSQL seats & tier sold counts
    if (selectedSeats.length > 0 && sessionId) {
      await prisma.seatReservation.updateMany({
        where: {
          eventId: event.id,
          sessionId: String(sessionId),
          seatId: { in: selectedSeats.map((s) => s.seatId) },
        },
        data: {
          status: 'BOOKED',
          bookingPgId: createdBooking!.id,
          heldUntil: null,
        },
      });
    }

    if (selectedItems.length > 0) {
      const tiers = asJsonArray<{ tierId?: string; sold?: number }>(event.ticketTiers);
      const updatedTiers = tiers.map((t) => {
        const matched = selectedItems.find((i) => i.tierId === t.tierId);
        if (!matched) return t;
        return { ...t, sold: (Number(t.sold) || 0) + Math.max(1, Number(matched.quantity) || 1) };
      });
      await prisma.event.update({
        where: { id: event.id },
        data: { ticketTiers: updatedTiers as unknown as object },
      });
    }

    if (req.user?.id) {
      await prisma.notification.create({
        data: {
          userPgId: req.user.id,
          roleScope: 'USER',
          type: 'BOOKING',
          title: `Booking Confirmed: ${event.title}`,
          message: `${ticketSpecs.length} ticket(s) confirmed for ${event.dateDisplay}. Instant QR ready.`,
          actionLabel: 'View QR Ticket',
          link: `/ticket/${bookingCode}`,
        },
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

    prisma.analyticsEvent
      .createMany({
        data: [
          {
            stage: 'CHECKOUT_STARTED',
            eventId: event.id,
            organizerPgId: event.organizerPgId,
            city: event.city,
            category: event.category,
            device,
            utmSource: cleanUtmSource,
            utmCampaign: cleanUtmCampaign,
            bannerSlot: cleanBannerSlot,
            isReturning,
            userPgId: req.user?.id ?? null,
          },
          {
            stage: 'PAYMENT_ATTEMPTED',
            eventId: event.id,
            organizerPgId: event.organizerPgId,
            city: event.city,
            category: event.category,
            device,
            utmSource: cleanUtmSource,
            utmCampaign: cleanUtmCampaign,
            bannerSlot: cleanBannerSlot,
            isReturning,
            userPgId: req.user?.id ?? null,
          },
          {
            stage: 'PAYMENT_SUCCESSFUL',
            eventId: event.id,
            organizerPgId: event.organizerPgId,
            city: event.city,
            category: event.category,
            device,
            utmSource: cleanUtmSource,
            utmCampaign: cleanUtmCampaign,
            bannerSlot: cleanBannerSlot,
            isReturning,
            userPgId: req.user?.id ?? null,
          },
        ],
      })
      .catch(() => {});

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
    const events =
      eventIds.length > 0
        ? await prisma.event.findMany({
            where: { id: { in: eventIds } },
            select: {
              id: true,
              title: true,
              coverImage: true,
              venueName: true,
              city: true,
              dateDisplay: true,
              slug: true,
            },
          })
        : [];
    const eventMap = new Map(events.map((e) => [e.id, withMongoId(e)]));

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

    const rawEvent = await prisma.event.findUnique({ where: { id: booking.eventMongoId } });
    res.json({ booking, event: rawEvent ? withMongoId(rawEvent) : null });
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

    await prisma.notification.create({
      data: {
        userPgId: req.user!.id,
        roleScope: 'USER',
        type: 'REFUND',
        title: `Refund Requested: ₹${booking.totalInr.toLocaleString('en-IN')}`,
        message: `Your refund request for ${booking.eventTitle} (${booking.bookingCode}) is under review.`,
        actionLabel: 'My Bookings',
        link: '/my-bookings',
      },
    });

    res.status(201).json({ refund });
  } catch (err) {
    next(err);
  }
});

export default router;

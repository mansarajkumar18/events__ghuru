import { Router } from 'express';
import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';
import {
  authenticate,
  checkUserBookingEligibility,
  optionalAuth,
  type AuthRequest,
} from '../middleware/auth.js';
import {
  createRazorpayOrder,
  isRazorpayConfigured,
  verifyRazorpayPaymentSignature,
} from '../services/razorpayService.js';
import {
  computeOrderFeeSnapshot,
  resolveEffectiveCommissionRate,
  validatePromoEligibility,
} from '../services/settingsService.js';
import { recordFunnelEvent } from '../services/funnelService.js';
import { asJsonArray, asJsonObject, withMongoId } from '../utils/prismaCompat.js';

const router = Router();

class BookingHttpError extends Error {
  statusCode: number;
  extra?: Record<string, unknown>;
  constructor(statusCode: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.statusCode = statusCode;
    this.extra = extra;
  }
}

interface TierRecord {
  tierId?: string;
  name?: string;
  capacity?: number;
  sold?: number;
  priceInr?: number;
  status?: string;
}

interface ValidatedSeatInput {
  seatId: string;
  tierName: string;
  priceInr: number;
}

interface ValidatedItemInput {
  tierId: string;
  tierName: string;
  quantity: number;
  priceInr: number;
}

interface ValidatedAddOnInput {
  addOnId: string;
  name: string;
  priceInr: number;
  quantity: number;
}

function computeNextAvailabilityStatus(tiers: TierRecord[]): string {
  const totalCap = tiers.reduce((s, t) => s + (Number(t.capacity) || 0), 0);
  const totalRem = tiers.reduce(
    (s, t) => s + Math.max(0, (Number(t.capacity) || 0) - (Number(t.sold) || 0)),
    0
  );
  if (totalCap <= 0 || totalRem <= 0) return 'SOLD_OUT';
  const ratio = totalRem / totalCap;
  if (ratio <= 0.1) return 'ALMOST_SOLD_OUT';
  if (ratio <= 0.25) return 'FAST_FILLING';
  return 'AVAILABLE';
}

async function lockAndComputeOrder(
  tx: Prisma.TransactionClient,
  params: {
    eventMongoId: string;
    sessionId?: string;
    holdToken?: string;
    seats: ValidatedSeatInput[];
    items: ValidatedItemInput[];
    addOns: ValidatedAddOnInput[];
    promoCode?: string | null;
    userId?: string | null;
    userRole?: string;
    platformCfg: {
      commissionPercent?: number | null;
      convenienceFeePercent?: number | null;
      gstPercent?: number | null;
      categoryCommissions?: unknown;
      maintenanceMode?: unknown;
    } | null;
  }
) {
  const maint = asJsonObject<{ enabled?: boolean; message?: string }>(
    params.platformCfg?.maintenanceMode
  );
  if (maint?.enabled && params.userRole !== 'ADMIN') {
    throw new BookingHttpError(
      503,
      maint.message || 'Event Ghuru checkout is temporarily paused for maintenance.',
      { maintenance: true }
    );
  }

  // Lock Event row to serialize concurrent tier & seat inventory mutations cleanly
  await tx.$queryRawUnsafe(`SELECT id FROM "Event" WHERE id = $1 FOR UPDATE`, params.eventMongoId);

  const event = await tx.event.findUnique({ where: { id: params.eventMongoId } });
  if (!event) throw new BookingHttpError(404, 'Event not found');
  if (event.status !== 'LIVE') {
    throw new BookingHttpError(400, 'This event is not currently open for ticket bookings.');
  }
  if (event.startAt && new Date(event.startAt) <= new Date()) {
    throw new BookingHttpError(400, 'This event has already started or ended and cannot be booked.');
  }
  if (event.availabilityStatus === 'SOLD_OUT') {
    throw new BookingHttpError(409, 'This event is sold out.');
  }

  const orgProfile = event.organizerPgId
    ? await tx.organizerProfile.findUnique({
        where: { userId: event.organizerPgId },
        select: { status: true, commissionRate: true, customCommissionOverride: true },
      })
    : null;
  if (orgProfile?.status === 'SUSPENDED') {
    throw new BookingHttpError(
      403,
      'Ticket sales are temporarily paused because this organizer is suspended. Existing confirmed tickets remain valid.'
    );
  }

  const dbTiers = asJsonArray<TierRecord>(event.ticketTiers);
  const ticketSpecs: Array<{
    tierId?: string;
    tierName: string;
    seatLabel: string | null;
    priceInr: number;
  }> = [];

  if (params.seats.length > 0) {
    if (!params.sessionId) {
      throw new BookingHttpError(400, 'sessionId is required when booking seats');
    }
    const now = new Date();
    const callerToken = params.holdToken || 'guest';
    const seatIds = [...new Set(params.seats.map((s) => String(s.seatId)))];

    // Release expired holds for this session first
    await tx.seatReservation.updateMany({
      where: {
        eventId: event.id,
        sessionId: params.sessionId,
        status: 'HELD',
        heldUntil: { lt: now },
      },
      data: { status: 'AVAILABLE', heldBySession: null, heldUntil: null },
    });

    const dbSeats = await tx.seatReservation.findMany({
      where: {
        eventId: event.id,
        sessionId: params.sessionId,
        seatId: { in: seatIds },
      },
    });

    if (dbSeats.length !== seatIds.length) {
      throw new BookingHttpError(404, 'One or more selected seats could not be found');
    }

    for (const dbSeat of dbSeats) {
      const heldByOther =
        dbSeat.status === 'BOOKED' ||
        (dbSeat.status === 'HELD' &&
          dbSeat.heldBySession !== callerToken &&
          Boolean(dbSeat.heldUntil && dbSeat.heldUntil >= now));
      if (heldByOther) {
        throw new BookingHttpError(
          409,
          `Seat ${dbSeat.seatId} is already reserved or booked by another attendee.`
        );
      }
      const matchedTier = dbTiers.find(
        (t) => t.tierId === dbSeat.tierId || t.name === dbSeat.section
      );
      ticketSpecs.push({
        tierId: matchedTier?.tierId || dbSeat.tierId,
        tierName: dbSeat.section || matchedTier?.name || 'Reserved Seat',
        seatLabel: dbSeat.seatId,
        priceInr: Number(dbSeat.priceInr) || Number(matchedTier?.priceInr) || event.minPriceInr,
      });
    }
  } else if (params.items.length > 0) {
    for (const item of params.items) {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const matchedTier = dbTiers.find((t) => t.tierId === item.tierId);
      if (matchedTier) {
        const left = Math.max(0, (Number(matchedTier.capacity) || 0) - (Number(matchedTier.sold) || 0));
        if (qty > left) {
          throw new BookingHttpError(
            409,
            `Only ${left} pass(es) remaining for ${matchedTier.name || item.tierName}.`
          );
        }
      }
      const unitPrice = Number(matchedTier?.priceInr ?? item.priceInr) || event.minPriceInr;
      for (let i = 0; i < qty; i++) {
        ticketSpecs.push({
          tierId: matchedTier?.tierId || item.tierId,
          tierName: matchedTier?.name || item.tierName,
          seatLabel: null,
          priceInr: unitPrice,
        });
      }
    }
  }

  if (ticketSpecs.length === 0) {
    throw new BookingHttpError(400, 'At least one ticket or seat must be selected');
  }

  const ticketsSubtotal = ticketSpecs.reduce((sum, t) => sum + t.priceInr, 0);
  const addOnsSubtotal = params.addOns.reduce(
    (sum, a) => sum + (Number(a.priceInr) || 0) * Math.max(1, Number(a.quantity) || 1),
    0
  );
  const subtotalInr = ticketsSubtotal + addOnsSubtotal;

  const platformCfg = params.platformCfg;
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

  let discountInr = 0;
  let appliedPromo: string | null = null;
  if (params.promoCode) {
    const promo = await tx.promoCode.findUnique({
      where: { code: String(params.promoCode).trim().toUpperCase() },
    });
    if (promo) {
      const userUsed = params.userId
        ? await tx.booking.count({
            where: {
              userId: params.userId,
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

  const totalInr = Math.max(0, subtotalInr + feeSnap.convenienceFeeInr + feeSnap.gstInr - discountInr);

  return {
    event,
    dbTiers,
    ticketSpecs,
    subtotalInr,
    convenienceFeeInr: feeSnap.convenienceFeeInr,
    gstInr: feeSnap.gstInr,
    commissionRateApplied: feeSnap.commissionRateApplied,
    commissionInr: feeSnap.commissionInr,
    discountInr,
    appliedPromo,
    totalInr,
  };
}

async function finalizeConfirmedBookingInTx(
  tx: Prisma.TransactionClient,
  params: {
    booking: {
      id: string;
      bookingCode: string;
      userId: string | null;
      eventMongoId: string;
      eventTitle: string;
      totalInr: number;
      promoCode: string | null;
      attendeeName: string;
      sessionId: string | null;
    };
    event: { id: string; title: string; dateDisplay: string; ticketTiers: unknown };
    ticketSpecs: Array<{
      tierId?: string;
      tierName: string;
      seatLabel: string | null;
      priceInr: number;
    }>;
  }
) {
  // Commit tickets if not already issued
  const existingTickets = await tx.ticket.count({ where: { bookingId: params.booking.id } });
  if (existingTickets === 0) {
    const attendeeRows = await tx.booking.findUnique({
      where: { id: params.booking.id },
      select: { attendeesJson: true },
    });
    const attendeeList = asJsonArray<{ name?: string }>(attendeeRows?.attendeesJson);
    const ticketData = params.ticketSpecs.map((spec, idx) => {
      const ticketCode = `${params.booking.bookingCode}-T${idx + 1}`;
      const qrPayload = JSON.stringify({
        v: 1,
        bookingCode: params.booking.bookingCode,
        ticketCode,
        eventId: params.event.id,
        seat: spec.seatLabel || spec.tierName,
        sig: crypto
          .createHash('sha256')
          .update(`${ticketCode}:${params.event.id}`)
          .digest('hex')
          .slice(0, 12),
      });
      return {
        bookingId: params.booking.id,
        ticketCode,
        qrPayload,
        tierName: spec.tierName,
        seatLabel: spec.seatLabel,
        holderName: attendeeList[idx]?.name || params.booking.attendeeName,
        priceInr: spec.priceInr,
        status: 'VALID' as const,
      };
    });
    await tx.ticket.createMany({ data: ticketData });
  }

  // Lock seats BOOKED if seated
  const seatLabels = params.ticketSpecs.map((s) => s.seatLabel).filter((x): x is string => Boolean(x));
  if (seatLabels.length > 0 && params.booking.sessionId) {
    await tx.seatReservation.updateMany({
      where: {
        eventId: params.event.id,
        sessionId: params.booking.sessionId,
        seatId: { in: seatLabels },
      },
      data: {
        status: 'BOOKED',
        bookingPgId: params.booking.id,
        heldBySession: null,
        heldUntil: null,
      },
    });
  }

  // Atomically update unified tier sold counts & event availabilityStatus
  const countByTierId = new Map<string, number>();
  const countByTierName = new Map<string, number>();
  for (const spec of params.ticketSpecs) {
    if (spec.tierId) {
      countByTierId.set(spec.tierId, (countByTierId.get(spec.tierId) || 0) + 1);
    } else {
      countByTierName.set(spec.tierName, (countByTierName.get(spec.tierName) || 0) + 1);
    }
  }

  const dbTiers = asJsonArray<TierRecord>(params.event.ticketTiers);
  const updatedTiers = dbTiers.map((t) => {
    const inc =
      (t.tierId ? countByTierId.get(t.tierId) || 0 : 0) +
      (t.name ? countByTierName.get(t.name) || 0 : 0);
    if (inc === 0) return t;
    const cap = Number(t.capacity) || 0;
    const curSold = Number(t.sold) || 0;
    if (curSold + inc > cap) {
      throw new BookingHttpError(
        409,
        `Only ${Math.max(0, cap - curSold)} ticket(s) left in ${t.name || 'selected tier'}.`
      );
    }
    const nextSold = curSold + inc;
    const left = Math.max(0, cap - nextSold);
    return {
      ...t,
      sold: nextSold,
      status: left <= 0 ? 'SOLD_OUT' : left <= 20 ? 'FAST_FILLING' : t.status || 'AVAILABLE',
    };
  });

  await tx.event.update({
    where: { id: params.event.id },
    data: {
      ticketTiers: updatedTiers as unknown as object,
      availabilityStatus: computeNextAvailabilityStatus(updatedTiers),
    },
  });

  if (params.booking.promoCode) {
    await tx.promoCode.update({
      where: { code: params.booking.promoCode },
      data: { usedCount: { increment: 1 } },
    });
  }

  if (params.booking.userId) {
    const existingCoin = await tx.coinTransaction.findFirst({
      where: { bookingId: params.booking.id },
      select: { id: true },
    });
    if (!existingCoin) {
      const earned = Math.max(10, Math.round(params.booking.totalInr * 0.02));
      const updatedUser = await tx.user.update({
        where: { id: params.booking.userId },
        data: { ghuruCoins: { increment: earned } },
        select: { ghuruCoins: true },
      });
      await tx.coinTransaction.create({
        data: {
          userId: params.booking.userId,
          delta: earned,
          balanceAfter: updatedUser.ghuruCoins,
          reason: `Booking ${params.booking.bookingCode} cashback`,
          bookingId: params.booking.id,
        },
      });
    }
    await tx.notification.create({
      data: {
        userPgId: params.booking.userId,
        roleScope: 'USER',
        type: 'BOOKING',
        title: `Booking Confirmed: ${params.event.title}`,
        message: `${params.ticketSpecs.length} ticket(s) confirmed for ${params.event.dateDisplay}. Instant QR ready.`,
        actionLabel: 'View QR Ticket',
        link: `/ticket/${params.booking.bookingCode}`,
      },
    });
  }
}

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
          where: {
            userId: req.user.id,
            promoCode: promo.code,
            status: { in: ['CONFIRMED', 'REFUNDED'] },
          },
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

// Phase 5 Step A: Idempotent Order Initiation (PENDING until Razorpay signature / webhook / test confirm)
router.post('/initiate', optionalAuth, async (req: AuthRequest, res, next) => {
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
      holdToken,
      idempotencyKey,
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
      utmSource,
      utmCampaign,
      bannerSlot,
    } = req.body;

    if (!eventMongoId || !attendeeName || !attendeeEmail || !attendeePhone) {
      res.status(400).json({ error: 'Event and primary attendee contact details are required' });
      return;
    }

    const cleanKey = idempotencyKey ? String(idempotencyKey).trim() : null;
    if (cleanKey) {
      const existing = await prisma.booking.findUnique({
        where: { idempotencyKey: cleanKey },
        include: { tickets: true, payments: true },
      });
      if (existing) {
        if (existing.status === 'CONFIRMED') {
          res.json({
            alreadyConfirmed: true,
            booking: existing,
            razorpay: { configured: isRazorpayConfigured(), amountPaise: existing.totalInr * 100 },
          });
          return;
        }
        const activePay = existing.payments[0];
        res.json({
          idempotentReplay: true,
          booking: existing,
          payment: activePay,
          razorpay: {
            configured: isRazorpayConfigured(),
            keyId: process.env.RAZORPAY_KEY_ID || null,
            orderId: activePay?.razorpayOrderId || null,
            amountPaise: existing.totalInr * 100,
          },
        });
        return;
      }
    }

    const selectedSeats: ValidatedSeatInput[] = Array.isArray(seats) ? seats : [];
    const selectedItems: ValidatedItemInput[] = Array.isArray(items) ? items : [];
    const selectedAddOns: ValidatedAddOnInput[] = Array.isArray(addOns) ? addOns : [];
    const attendeeList: Array<{ name?: string }> = Array.isArray(attendees) ? attendees : [];
    const platformCfg = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
    const gatewayConfigured = isRazorpayConfigured();

    const txResult = await prisma.$transaction(
      async (tx) => {
        const ctx = await lockAndComputeOrder(tx, {
          eventMongoId: String(eventMongoId),
          sessionId: sessionId ? String(sessionId) : undefined,
          holdToken: holdToken ? String(holdToken) : undefined,
          seats: selectedSeats,
          items: selectedItems,
          addOns: selectedAddOns,
          promoCode: promoCode ? String(promoCode) : null,
          userId: req.user?.id ?? null,
          userRole: req.user?.role,
          platformCfg,
        });

        // Re-lock held seats for 10 min during payment window
        if (selectedSeats.length > 0 && sessionId) {
          await tx.seatReservation.updateMany({
            where: {
              eventId: ctx.event.id,
              sessionId: String(sessionId),
              seatId: { in: selectedSeats.map((s) => String(s.seatId)) },
            },
            data: {
              status: 'HELD',
              heldBySession: holdToken ? String(holdToken) : 'guest',
              heldUntil: new Date(Date.now() + 10 * 60 * 1000),
            },
          });
        }

        const bookingCode = `EG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const txnRef = `RZP_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

        const pendingBooking = await tx.booking.create({
          data: {
            bookingCode,
            userId: req.user?.id ?? null,
            eventMongoId: ctx.event.id,
            organizerPgId: ctx.event.organizerPgId,
            eventTitle: ctx.event.title,
            city: ctx.event.city,
            venueName: ctx.event.venueName,
            sessionLabel:
              sessionLabel ||
              (Array.isArray(ctx.event.sessions)
                ? ((ctx.event.sessions[0] as { label?: string } | undefined)?.label ?? 'Main Session')
                : 'Main Session'),
            sessionDate: sessionDate || ctx.event.dateDisplay,
            status: 'PENDING',
            subtotalInr: ctx.subtotalInr,
            convenienceFeeInr: ctx.convenienceFeeInr,
            gstInr: ctx.gstInr,
            discountInr: ctx.discountInr,
            totalInr: ctx.totalInr,
            commissionRateApplied: ctx.commissionRateApplied,
            commissionInr: ctx.commissionInr,
            promoCode: ctx.appliedPromo,
            utmSource: utmSource ? String(utmSource) : 'direct',
            utmCampaign: utmCampaign ? String(utmCampaign) : null,
            bannerSlot: bannerSlot ? String(bannerSlot) : null,
            attendeeName: String(attendeeName),
            attendeeEmail: String(attendeeEmail),
            attendeePhone: String(attendeePhone),
            attendeesJson: attendeeList,
            addOnsJson: { addOns: selectedAddOns, ticketSpecs: ctx.ticketSpecs } as unknown as object,
            idempotencyKey: cleanKey,
            sessionId: sessionId ? String(sessionId) : null,
            holdToken: holdToken ? String(holdToken) : null,
            isDemo: Boolean(ctx.event.isDemo),
            payments: {
              create: {
                userId: req.user?.id ?? null,
                txnRef,
                method: (paymentMethod || 'UPI') as 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET',
                provider: gatewayConfigured
                  ? paymentProvider || 'Razorpay'
                  : `Simulated Test Mode (${paymentMethod || 'UPI'})`,
                amountInr: ctx.totalInr,
                status: 'PENDING',
                isSimulated: !gatewayConfigured,
                isDemo: Boolean(ctx.event.isDemo),
                reconciliationStatus: 'MATCHED',
                reconciliationNotes: gatewayConfigured
                  ? null
                  : 'TEST / SIMULATED — Non-gateway sandbox order',
              },
            },
          },
          include: { payments: true, tickets: true },
        });

        return { pendingBooking, payment: pendingBooking.payments[0], event: ctx.event };
      },
      { maxWait: 15000, timeout: 60000 }
    );

    const rzp = await createRazorpayOrder({
      amountInr: txResult.pendingBooking.totalInr,
      receipt: txResult.pendingBooking.bookingCode,
      notes: {
        bookingCode: txResult.pendingBooking.bookingCode,
        paymentId: txResult.payment.id,
      },
    });

    if (rzp.ok && rzp.orderId) {
      await prisma.payment.update({
        where: { id: txResult.payment.id },
        data: { razorpayOrderId: rzp.orderId },
      });
    } else if (!rzp.configured) {
      await prisma.payment.update({
        where: { id: txResult.payment.id },
        data: { razorpayOrderId: `order_sandbox_${txResult.pendingBooking.bookingCode}` },
      });
    }

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua) ? 'MOBILE' : 'DESKTOP';
    for (const stage of ['CHECKOUT_STARTED', 'PAYMENT_ATTEMPTED'] as const) {
      recordFunnelEvent({
        stage,
        eventId: txResult.event.id,
        organizerPgId: txResult.event.organizerPgId,
        city: txResult.event.city,
        category: txResult.event.category,
        device,
        utmSource: utmSource ? String(utmSource) : 'direct',
        utmCampaign: utmCampaign ? String(utmCampaign) : null,
        bannerSlot: bannerSlot ? String(bannerSlot) : null,
        sessionId: sessionId ? String(sessionId) : txResult.pendingBooking.bookingCode,
        userPgId: req.user?.id ?? null,
        orderRef: txResult.pendingBooking.bookingCode,
        isDemo: Boolean(txResult.event.isDemo),
      }).catch(() => {});
    }

    res.status(201).json({
      booking: txResult.pendingBooking,
      payment: txResult.payment,
      razorpay: {
        configured: rzp.configured,
        keyId: rzp.keyId || null,
        orderId: rzp.orderId || `order_sandbox_${txResult.pendingBooking.bookingCode}`,
        amountPaise: rzp.amountPaise,
        error: rzp.configured && !rzp.ok ? rzp.error : undefined,
      },
    });
  } catch (err) {
    if (err instanceof BookingHttpError) {
      res.status(err.statusCode).json({ error: err.message, ...(err.extra || {}) });
      return;
    }
    next(err);
  }
});

// Phase 5 Step B: Verify Razorpay Payment Signature & Commit Inventory/Tickets
router.post('/verify-payment', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const { bookingCode, razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
    if (!bookingCode || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      res.status(400).json({ error: 'Razorpay payment verification parameters are required' });
      return;
    }

    const sigCheck = verifyRazorpayPaymentSignature({
      razorpayOrderId: String(razorpayOrderId),
      razorpayPaymentId: String(razorpayPaymentId),
      razorpaySignature: String(razorpaySignature),
    });

    if (!sigCheck.configured) {
      res.status(400).json({ error: 'Razorpay keys are not configured on this server' });
      return;
    }
    if (!sigCheck.verified) {
      res.status(400).json({ error: 'Invalid Razorpay payment signature' });
      return;
    }

    const confirmed = await prisma.$transaction(
      async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { bookingCode: String(bookingCode) },
          include: { tickets: true, payments: true },
        });
        if (!booking) throw new BookingHttpError(404, 'Booking not found');
        if (booking.status === 'CONFIRMED') {
          return { booking, event: null as typeof booking extends never ? never : Awaited<ReturnType<typeof tx.event.findUnique>> };
        }

        await tx.$queryRawUnsafe(`SELECT id FROM "Event" WHERE id = $1 FOR UPDATE`, booking.eventMongoId);
        const event = await tx.event.findUnique({ where: { id: booking.eventMongoId } });
        if (!event) throw new BookingHttpError(404, 'Event not found');

        const addOnPayload = asJsonObject<{
          ticketSpecs?: Array<{
            tierId?: string;
            tierName: string;
            seatLabel: string | null;
            priceInr: number;
          }>;
        }>(booking.addOnsJson);
        const ticketSpecs = addOnPayload?.ticketSpecs || [];

        const latestPayment = booking.payments[booking.payments.length - 1];
        if (latestPayment) {
          await tx.payment.update({
            where: { id: latestPayment.id },
            data: {
              razorpayOrderId: String(razorpayOrderId),
              razorpayPaymentId: String(razorpayPaymentId),
              status: 'CAPTURED',
              webhookConfirmedAt: new Date(),
              reconciliationStatus: 'MATCHED',
              reconciliationNotes: 'Verified Razorpay Checkout HMAC signature',
            },
          });
        }

        const updatedBooking = await tx.booking.update({
          where: { id: booking.id },
          data: { status: 'CONFIRMED' },
        });

        await finalizeConfirmedBookingInTx(tx, {
          booking: updatedBooking,
          event,
          ticketSpecs,
        });

        return {
          booking: await tx.booking.findUnique({
            where: { id: booking.id },
            include: { tickets: true, payments: true },
          }),
          event,
        };
      },
      { maxWait: 15000, timeout: 60000 }
    );

    if (confirmed.booking && confirmed.event) {
      recordFunnelEvent({
        stage: 'PAYMENT_SUCCEEDED',
        eventId: confirmed.event.id,
        organizerPgId: confirmed.event.organizerPgId,
        city: confirmed.event.city,
        category: confirmed.event.category,
        utmSource: confirmed.booking.utmSource ?? 'direct',
        utmCampaign: confirmed.booking.utmCampaign ?? null,
        bannerSlot: confirmed.booking.bannerSlot ?? null,
        userPgId: req.user?.id ?? confirmed.booking.userId ?? null,
        orderRef: confirmed.booking.bookingCode,
        isDemo: Boolean(confirmed.event.isDemo),
      }).catch(() => {});
    }

    res.json({ verified: true, booking: confirmed.booking });
  } catch (err) {
    if (err instanceof BookingHttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Sandbox confirmation path ONLY when Razorpay gateway keys are not configured
router.post('/confirm-test', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    if (isRazorpayConfigured()) {
      res.status(400).json({
        error: 'Live/Test Razorpay keys are configured; complete payment via Razorpay checkout verification.',
      });
      return;
    }
    const { bookingCode, paymentMethod, paymentProvider } = req.body;
    if (!bookingCode) {
      res.status(400).json({ error: 'bookingCode is required' });
      return;
    }

    const confirmed = await prisma.$transaction(
      async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { bookingCode: String(bookingCode) },
          include: { tickets: true, payments: true },
        });
        if (!booking) throw new BookingHttpError(404, 'Booking not found');
        if (booking.status === 'CONFIRMED') {
          return { booking, event: null as typeof booking extends never ? never : Awaited<ReturnType<typeof tx.event.findUnique>> };
        }

        await tx.$queryRawUnsafe(`SELECT id FROM "Event" WHERE id = $1 FOR UPDATE`, booking.eventMongoId);
        const event = await tx.event.findUnique({ where: { id: booking.eventMongoId } });
        if (!event) throw new BookingHttpError(404, 'Event not found');

        const addOnPayload = asJsonObject<{
          ticketSpecs?: Array<{
            tierId?: string;
            tierName: string;
            seatLabel: string | null;
            priceInr: number;
          }>;
        }>(booking.addOnsJson);
        const ticketSpecs = addOnPayload?.ticketSpecs || [];

        const latestPay = booking.payments[booking.payments.length - 1];
        const nextMethod = (paymentMethod || latestPay?.method || 'UPI') as
          | 'UPI'
          | 'CARD'
          | 'NETBANKING'
          | 'WALLET';
        if (latestPay && latestPay.status !== 'FAILED') {
          await tx.payment.update({
            where: { id: latestPay.id },
            data: {
              method: nextMethod,
              provider: `Simulated Test Mode (${nextMethod})`,
              razorpayPaymentId: `pay_sandbox_${crypto.randomBytes(5).toString('hex')}`,
              utrReference: `UTR${Date.now().toString().slice(-8)}${crypto.randomInt(1000, 9999)}`,
              status: 'CAPTURED',
              isSimulated: true,
              isDemo: Boolean(event.isDemo),
              webhookConfirmedAt: new Date(),
              reconciliationStatus: 'MATCHED',
              reconciliationNotes: 'TEST / SIMULATED — Non-gateway sandbox confirmation',
            },
          });
        } else {
          await tx.payment.create({
            data: {
              bookingId: booking.id,
              userId: booking.userId,
              txnRef: `RZP_RETRY_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
              razorpayOrderId: latestPay?.razorpayOrderId || `order_sandbox_${booking.bookingCode}`,
              razorpayPaymentId: `pay_sandbox_${crypto.randomBytes(5).toString('hex')}`,
              utrReference: `UTR${Date.now().toString().slice(-8)}${crypto.randomInt(1000, 9999)}`,
              method: nextMethod,
              provider: `Simulated Test Mode (${nextMethod})`,
              amountInr: booking.totalInr,
              status: 'CAPTURED',
              isSimulated: true,
              isDemo: Boolean(event.isDemo),
              attemptNumber: (booking.payments.length || 0) + 1,
              retryOfPaymentId: latestPay?.id || null,
              webhookConfirmedAt: new Date(),
              reconciliationStatus: 'MATCHED',
              reconciliationNotes: 'TEST / SIMULATED — Non-gateway sandbox retry confirmation',
            },
          });
        }

        const updatedBooking = await tx.booking.update({
          where: { id: booking.id },
          data: { status: 'CONFIRMED' },
        });

        await finalizeConfirmedBookingInTx(tx, { booking: updatedBooking, event, ticketSpecs });

        return {
          booking: await tx.booking.findUnique({
            where: { id: booking.id },
            include: { tickets: true, payments: true },
          }),
          event,
        };
      },
      { maxWait: 15000, timeout: 60000 }
    );

    if (confirmed.booking && confirmed.event) {
      recordFunnelEvent({
        stage: 'PAYMENT_SUCCEEDED',
        eventId: confirmed.event.id,
        organizerPgId: confirmed.event.organizerPgId,
        city: confirmed.event.city,
        category: confirmed.event.category,
        utmSource: confirmed.booking.utmSource ?? 'direct',
        userPgId: req.user?.id ?? confirmed.booking.userId ?? null,
        orderRef: confirmed.booking.bookingCode,
        isDemo: Boolean(confirmed.event.isDemo),
      }).catch(() => {});
    }

    res.json({ booking: confirmed.booking });
  } catch (err) {
    if (err instanceof BookingHttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Sandbox payment failure recorder: keeps PENDING booking + seat hold intact for clean retry
router.post('/fail-test', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const { bookingCode, reason } = req.body;
    if (!bookingCode) {
      res.status(400).json({ error: 'bookingCode is required' });
      return;
    }
    const booking = await prisma.booking.findUnique({
      where: { bookingCode: String(bookingCode) },
      include: { payments: true },
    });
    if (!booking || booking.status !== 'PENDING') {
      res.status(404).json({ error: 'Pending booking not found' });
      return;
    }
    const latest = booking.payments[booking.payments.length - 1];
    if (latest && latest.status === 'PENDING') {
      await prisma.payment.update({
        where: { id: latest.id },
        data: {
          status: 'FAILED',
          failureCode: 'PAYMENT_DECLINED',
          failureReason: String(reason || 'Customer simulated payment failure'),
          plainFailureReason: 'Authorization was declined; your seats remain held briefly so you can retry.',
        },
      });
    }
    res.json({
      failed: true,
      bookingCode: booking.bookingCode,
      message: 'Payment attempt failed. Your booking details remain saved — choose another method or retry.',
    });
  } catch (err) {
    next(err);
  }
});

// Direct atomic booking endpoint (upgraded with idempotencyKey + FOR UPDATE seat/tier lock)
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
      holdToken,
      idempotencyKey,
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
      utmSource,
      utmCampaign,
      bannerSlot,
    } = req.body;

    if (!eventMongoId || !attendeeName || !attendeeEmail || !attendeePhone) {
      res.status(400).json({ error: 'Event and primary attendee contact details are required' });
      return;
    }

    const cleanKey = idempotencyKey ? String(idempotencyKey).trim() : null;
    if (cleanKey) {
      const existing = await prisma.booking.findUnique({
        where: { idempotencyKey: cleanKey },
        include: { tickets: true, payments: true },
      });
      if (existing) {
        res.status(200).json({ idempotentReplay: true, booking: existing });
        return;
      }
    }

    const selectedSeats: ValidatedSeatInput[] = Array.isArray(seats) ? seats : [];
    const selectedItems: ValidatedItemInput[] = Array.isArray(items) ? items : [];
    const selectedAddOns: ValidatedAddOnInput[] = Array.isArray(addOns) ? addOns : [];
    const attendeeList: Array<{ name?: string }> = Array.isArray(attendees) ? attendees : [];
    const platformCfg = await prisma.platformConfig.findUnique({ where: { key: 'default' } });

    const createdResult = await prisma.$transaction(
      async (tx) => {
        const ctx = await lockAndComputeOrder(tx, {
          eventMongoId: String(eventMongoId),
          sessionId: sessionId ? String(sessionId) : undefined,
          holdToken: holdToken ? String(holdToken) : undefined,
          seats: selectedSeats,
          items: selectedItems,
          addOns: selectedAddOns,
          promoCode: promoCode ? String(promoCode) : null,
          userId: req.user?.id ?? null,
          userRole: req.user?.role,
          platformCfg,
        });

        const bookingCode = `EG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const txnRef = `RZP_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

        const directSimulated = !isRazorpayConfigured();
        const booking = await tx.booking.create({
          data: {
            bookingCode,
            userId: req.user?.id ?? null,
            eventMongoId: ctx.event.id,
            organizerPgId: ctx.event.organizerPgId,
            eventTitle: ctx.event.title,
            city: ctx.event.city,
            venueName: ctx.event.venueName,
            sessionLabel:
              sessionLabel ||
              (Array.isArray(ctx.event.sessions)
                ? ((ctx.event.sessions[0] as { label?: string } | undefined)?.label ?? 'Main Session')
                : 'Main Session'),
            sessionDate: sessionDate || ctx.event.dateDisplay,
            status: 'CONFIRMED',
            isDemo: Boolean(ctx.event.isDemo),
            subtotalInr: ctx.subtotalInr,
            convenienceFeeInr: ctx.convenienceFeeInr,
            gstInr: ctx.gstInr,
            discountInr: ctx.discountInr,
            totalInr: ctx.totalInr,
            commissionRateApplied: ctx.commissionRateApplied,
            commissionInr: ctx.commissionInr,
            promoCode: ctx.appliedPromo,
            utmSource: utmSource ? String(utmSource) : 'direct',
            utmCampaign: utmCampaign ? String(utmCampaign) : null,
            bannerSlot: bannerSlot ? String(bannerSlot) : null,
            attendeeName: String(attendeeName),
            attendeeEmail: String(attendeeEmail),
            attendeePhone: String(attendeePhone),
            attendeesJson: attendeeList,
            addOnsJson: selectedAddOns as unknown as Prisma.InputJsonValue,
            idempotencyKey: cleanKey,
            sessionId: sessionId ? String(sessionId) : null,
            holdToken: holdToken ? String(holdToken) : null,
            payments: {
              create: {
                userId: req.user?.id ?? null,
                txnRef,
                razorpayOrderId: directSimulated
                  ? `order_sandbox_${bookingCode}`
                  : `order_${crypto.randomBytes(6).toString('hex')}`,
                razorpayPaymentId: directSimulated
                  ? `pay_sandbox_${crypto.randomBytes(5).toString('hex')}`
                  : `pay_${crypto.randomBytes(6).toString('hex')}`,
                utrReference: `UTR${Date.now().toString().slice(-8)}${crypto.randomInt(1000, 9999)}`,
                method: (paymentMethod || 'UPI') as 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET',
                provider: directSimulated
                  ? `Simulated Test Mode (${paymentMethod || 'UPI'})`
                  : paymentProvider || 'Razorpay UPI',
                amountInr: ctx.totalInr,
                status: 'CAPTURED',
                isSimulated: directSimulated,
                isDemo: Boolean(ctx.event.isDemo),
                webhookConfirmedAt: new Date(),
                reconciliationStatus: 'MATCHED',
                reconciliationNotes: directSimulated
                  ? 'TEST / SIMULATED — Direct sandbox checkout'
                  : null,
              },
            },
          },
          include: { payments: true },
        });

        await finalizeConfirmedBookingInTx(tx, {
          booking,
          event: ctx.event,
          ticketSpecs: ctx.ticketSpecs,
        });

        const fullBooking = await tx.booking.findUnique({
          where: { id: booking.id },
          include: { tickets: true, payments: true },
        });
        return { booking: fullBooking!, event: ctx.event };
      },
      { maxWait: 15000, timeout: 60000 }
    );

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    const priorBookingsCount = req.user?.id
      ? await prisma.booking.count({
          where: { userId: req.user.id, id: { not: createdResult.booking.id } },
        })
      : 0;
    const isReturning = priorBookingsCount > 0;
    const cleanUtmSource = utmSource ? String(utmSource) : 'direct';
    const cleanUtmCampaign = utmCampaign ? String(utmCampaign) : null;
    const cleanBannerSlot = bannerSlot ? String(bannerSlot) : null;

    for (const stage of ['CHECKOUT_STARTED', 'PAYMENT_ATTEMPTED', 'PAYMENT_SUCCEEDED'] as const) {
      recordFunnelEvent({
        stage,
        eventId: createdResult.event.id,
        organizerPgId: createdResult.event.organizerPgId,
        city: createdResult.event.city,
        category: createdResult.event.category,
        device,
        utmSource: cleanUtmSource,
        utmCampaign: cleanUtmCampaign,
        bannerSlot: cleanBannerSlot,
        isReturning,
        userPgId: req.user?.id ?? null,
        orderRef: createdResult.booking.bookingCode,
        isDemo: Boolean(createdResult.event.isDemo),
      }).catch(() => {});
    }

    res.status(201).json({ booking: createdResult.booking });
  } catch (err) {
    if (err instanceof BookingHttpError) {
      res.status(err.statusCode).json({ error: err.message, ...(err.extra || {}) });
      return;
    }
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
              startAt: true,
              refundPolicy: true,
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

/**
 * Free ticket transfer: rotates qrPayload atomically so the previous QR code
 * becomes permanently invalid at the gate scanner, updates holderName, and logs
 * an in-app notification receipt. Blocks used, cancelled, or post-showtime tickets.
 */
router.post('/tickets/:ticketId/transfer', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const ticketId = String(req.params.ticketId);
    const recipientName = String(req.body?.recipientName || '').trim();
    const recipientEmail = String(req.body?.recipientEmail || '')
      .trim()
      .toLowerCase();

    if (!recipientName || recipientName.length < 2) {
      res.status(400).json({ error: 'Valid recipient name is required' });
      return;
    }
    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      res.status(400).json({ error: 'Valid recipient email is required' });
      return;
    }

    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: { booking: true },
    });

    if (!ticket || (ticket.booking.userId !== req.user!.id && req.user!.role !== 'ADMIN')) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }

    if (ticket.status !== 'VALID' || ticket.checkedInAt) {
      res.status(400).json({ error: 'Used or cancelled tickets cannot be transferred' });
      return;
    }

    const event = await prisma.event.findUnique({
      where: { id: ticket.booking.eventMongoId },
      select: { startAt: true },
    });
    if (event?.startAt && new Date(event.startAt) <= new Date()) {
      res.status(400).json({ error: 'Transfer window has closed because the event has started' });
      return;
    }

    const oldQrPayload = ticket.qrPayload;
    const newQrPayload = `EG-TR-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        holderName: recipientName,
        qrPayload: newQrPayload,
      },
    });

    await prisma.notification.create({
      data: {
        userPgId: req.user!.id,
        roleScope: 'USER',
        type: 'BOOKING',
        title: `Ticket Transferred: ${ticket.ticketCode}`,
        message: `Pass for ${ticket.booking.eventTitle} transferred to ${recipientName} (${recipientEmail}). Previous QR code invalidated.`,
        actionLabel: 'View Pass',
        link: `/ticket/${ticket.booking.bookingCode}`,
      },
    });

    res.json({
      transferred: true,
      ticket: updated,
      previousQrInvalidated: oldQrPayload !== newQrPayload,
      recipientName,
      recipientEmail,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Itemized GST invoice snapshot matching detail -> cart -> checkout -> confirmation totals.
 */
router.get('/:bookingCode/invoice', async (req, res, next) => {
  try {
    const bookingCode = String(req.params.bookingCode);
    const booking = await prisma.booking.findUnique({
      where: { bookingCode },
      include: { tickets: true, payments: true },
    });
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    const event = await prisma.event.findUnique({
      where: { id: booking.eventMongoId },
      select: { refundPolicy: true, startAt: true },
    });
    const payment = booking.payments[0] || null;
    const isTestPayment = Boolean(
      payment?.txnRef?.startsWith('TEST-') ||
        payment?.provider?.toUpperCase().includes('TEST')
    );

    res.json({
      invoice: {
        invoiceNumber: `INV-${booking.bookingCode}`,
        bookingCode: booking.bookingCode,
        issuedAt: booking.createdAt.toISOString(),
        eventTitle: booking.eventTitle,
        venueName: booking.venueName,
        city: booking.city,
        sessionLabel: booking.sessionLabel,
        buyerName: booking.attendeeName,
        buyerEmail: booking.attendeeEmail,
        ticketCount: booking.tickets.length,
        subtotalInr: booking.subtotalInr,
        convenienceFeeInr: booking.convenienceFeeInr,
        gstInr: booking.gstInr,
        discountInr: booking.discountInr,
        totalInr: booking.totalInr,
        promoCode: booking.promoCode,
        status: booking.status,
        paymentMode: payment?.provider || (booking.totalInr === 0 ? 'FREE_PASS' : 'PENDING'),
        paymentTxnRef: payment?.txnRef || null,
        isTestPayment,
        refundPolicy: event?.refundPolicy || 'Free cancellation up to 24 hrs before showtime.',
        eventStartAt: event?.startAt?.toISOString() || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;

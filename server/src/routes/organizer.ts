import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { EventModel } from '../models/mongo/Event.js';
import { SeatReservationModel } from '../models/mongo/SeatReservation.js';
import { NotificationModel } from '../models/mongo/Notification.js';
import { ModerationReportModel } from '../models/mongo/ModerationReport.js';
import { ModerationStrikeModel } from '../models/mongo/ModerationStrike.js';
import { AnalyticsEventModel } from '../models/mongo/AnalyticsEvent.js';
import { isMaterialEdit } from '../services/eventApprovalService.js';
import { getOrganizerPayableSummary } from '../services/payoutService.js';

const router = Router();

const DOC_LABELS: Record<string, string> = {
  PAN: 'PAN Card',
  GSTIN: 'GST Registration Certificate',
  BUSINESS_REGISTRATION: 'Certificate of Incorporation / Business Proof',
  ADDRESS_PROOF: 'Registered Business Address Proof',
  BANK_PROOF: 'Cancelled Cheque / Bank Statement',
  AUTHORISED_PERSON_ID: 'Authorised Signatory ID Proof',
  SIGNED_AGREEMENT: 'Signed Organizer Platform Agreement',
};

router.get('/kyc/documents', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const profile = await prisma.organizerProfile.findUnique({
      where: { userId: req.user!.id },
      include: { documents: { orderBy: { createdAt: 'asc' } } },
    });
    res.json({ organizerProfile: profile, documents: profile?.documents ?? [] });
  } catch (err) {
    next(err);
  }
});

router.post('/kyc/documents', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { docType, documentNumber, fileName, mimeType, contentBase64, expiresAt } = req.body;
    const validTypes = [
      'PAN',
      'GSTIN',
      'BUSINESS_REGISTRATION',
      'ADDRESS_PROOF',
      'BANK_PROOF',
      'AUTHORISED_PERSON_ID',
      'SIGNED_AGREEMENT',
    ];
    if (!docType || !validTypes.includes(String(docType))) {
      res.status(400).json({ error: 'Valid document type is required' });
      return;
    }

    const profile = await prisma.organizerProfile.findUnique({
      where: { userId: req.user!.id },
    });
    if (!profile) {
      res.status(400).json({ error: 'Submit business KYC profile details before uploading documents' });
      return;
    }

    const typeKey = String(docType) as
      | 'PAN'
      | 'GSTIN'
      | 'BUSINESS_REGISTRATION'
      | 'ADDRESS_PROOF'
      | 'BANK_PROOF'
      | 'AUTHORISED_PERSON_ID'
      | 'SIGNED_AGREEMENT';
    const existing = await prisma.organizerKycDocument.findUnique({
      where: { organizerId_docType: { organizerId: profile.id, docType: typeKey } },
    });

    const previousVersionJson = existing
      ? {
          documentNumber: existing.documentNumber,
          fileName: existing.fileName,
          status: existing.status,
          rejectionReason: existing.rejectionReason,
          updatedAt: existing.updatedAt,
        }
      : undefined;

    const cleanFileName = String(fileName || `${typeKey.toLowerCase()}-upload.png`).slice(0, 120);
    const cleanMime = String(mimeType || 'image/png').slice(0, 80);
    const docNumber = documentNumber ? String(documentNumber).trim() : existing?.documentNumber ?? null;

    const doc = await prisma.organizerKycDocument.upsert({
      where: { organizerId_docType: { organizerId: profile.id, docType: typeKey } },
      update: {
        documentNumber: docNumber,
        fileName: cleanFileName,
        mimeType: cleanMime,
        storageKey: `private/kyc/${profile.id}/${typeKey.toLowerCase()}-${Date.now()}`,
        contentBase64: contentBase64 ? String(contentBase64) : existing?.contentBase64 ?? null,
        status: 'PENDING',
        rejectionReason: null,
        expiresAt: expiresAt ? new Date(expiresAt) : existing?.expiresAt ?? null,
        ...(previousVersionJson ? { previousVersionJson } : {}),
      },
      create: {
        organizerId: profile.id,
        docType: typeKey,
        label: DOC_LABELS[typeKey] || typeKey,
        documentNumber: docNumber,
        fileName: cleanFileName,
        mimeType: cleanMime,
        storageKey: `private/kyc/${profile.id}/${typeKey.toLowerCase()}-${Date.now()}`,
        contentBase64: contentBase64 ? String(contentBase64) : null,
        status: 'PENDING',
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      },
    });

    await prisma.organizerProfile.update({
      where: { id: profile.id },
      data: { kycStatus: 'PENDING', submittedAt: new Date() },
    });

    await NotificationModel.create({
      userPgId: 'ADMIN',
      roleScope: 'ADMIN',
      type: 'SYSTEM',
      title: `KYC Document Resubmitted: ${profile.brandName}`,
      message: `${profile.brandName} uploaded/updated ${DOC_LABELS[typeKey] || typeKey} for KYC verification.`,
      actionLabel: 'Review KYC',
      link: `/admin/organizers?kycStatus=PENDING`,
    });

    res.status(201).json({ document: doc });
  } catch (err) {
    next(err);
  }
});

router.post('/kyc', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const {
      brandName,
      legalName,
      city,
      categoryFocus,
      businessType,
      address,
      gstin,
      pan,
      bankName,
      bankHolderName,
      bankAccountNumber,
      bankAccountLast4,
      ifsc,
    } = req.body;
    if (!brandName || !legalName) {
      res.status(400).json({ error: 'Brand name and legal entity name are required' });
      return;
    }

    const existing = await prisma.organizerProfile.findUnique({
      where: { userId: req.user!.id },
    });

    const cleanAcctNum = bankAccountNumber ? String(bankAccountNumber).replace(/\s+/g, '') : null;
    const cleanLast4 = cleanAcctNum
      ? cleanAcctNum.slice(-4)
      : bankAccountLast4
        ? String(bankAccountLast4).slice(-4)
        : null;
    const cleanIfsc = ifsc ? String(ifsc).trim().toUpperCase() : null;
    const cleanBankName = bankName ? String(bankName).trim() : null;

    const bankChanged = Boolean(
      existing &&
        ((cleanLast4 && existing.bankAccountLast4 && cleanLast4 !== existing.bankAccountLast4) ||
          (cleanIfsc && existing.ifsc && cleanIfsc !== existing.ifsc) ||
          (cleanBankName && existing.bankName && cleanBankName !== existing.bankName))
    );

    const holdUntil = bankChanged ? new Date(Date.now() + 48 * 60 * 60 * 1000) : existing?.payoutHoldUntil ?? null;

    const previousKycSnapshot = existing
      ? {
          brandName: existing.brandName,
          legalName: existing.legalName,
          pan: existing.pan,
          gstin: existing.gstin,
          bankName: existing.bankName,
          bankAccountLast4: existing.bankAccountLast4,
          ifsc: existing.ifsc,
          updatedAt: existing.updatedAt,
        }
      : undefined;

    const profile = await prisma.organizerProfile.upsert({
      where: { userId: req.user!.id },
      update: {
        brandName: String(brandName),
        legalName: String(legalName),
        ...(city ? { city: String(city) } : {}),
        ...(categoryFocus ? { categoryFocus: String(categoryFocus) } : {}),
        ...(businessType ? { businessType: String(businessType) } : {}),
        ...(address !== undefined ? { address: address ? String(address) : null } : {}),
        gstin: gstin ? String(gstin).toUpperCase() : null,
        pan: pan ? String(pan).toUpperCase() : null,
        bankName: cleanBankName,
        ...(bankHolderName !== undefined ? { bankHolderName: bankHolderName ? String(bankHolderName) : null } : {}),
        ...(cleanAcctNum ? { bankAccountNumber: cleanAcctNum } : {}),
        bankAccountLast4: cleanLast4,
        ifsc: cleanIfsc,
        kycStatus: 'PENDING',
        submittedAt: new Date(),
        ...(bankChanged
          ? {
              bankVerified: false,
              payoutHoldUntil: holdUntil,
              bankChangeAlert: true,
            }
          : {}),
        ...(previousKycSnapshot ? { previousKycSnapshot } : {}),
      },
      create: {
        userId: req.user!.id,
        brandName: String(brandName),
        legalName: String(legalName),
        city: city ? String(city) : 'Chennai',
        categoryFocus: categoryFocus ? String(categoryFocus) : null,
        businessType: businessType ? String(businessType) : 'PRIVATE_LIMITED',
        address: address ? String(address) : null,
        gstin: gstin ? String(gstin).toUpperCase() : null,
        pan: pan ? String(pan).toUpperCase() : null,
        bankName: cleanBankName,
        bankHolderName: bankHolderName ? String(bankHolderName) : String(legalName),
        bankAccountNumber: cleanAcctNum,
        bankAccountLast4: cleanLast4,
        ifsc: cleanIfsc,
        kycStatus: 'PENDING',
      },
    });

    // Ensure baseline KYC document entries exist for verification workbench
    const defaultDocs: Array<{
      docType: 'PAN' | 'GSTIN' | 'BUSINESS_REGISTRATION' | 'ADDRESS_PROOF' | 'BANK_PROOF' | 'AUTHORISED_PERSON_ID';
      documentNumber: string | null;
      fileName: string;
    }> = [
      { docType: 'PAN', documentNumber: profile.pan, fileName: 'pan-card.pdf' },
      ...(profile.gstin
        ? [{ docType: 'GSTIN' as const, documentNumber: profile.gstin, fileName: 'gst-certificate.pdf' }]
        : []),
      { docType: 'BUSINESS_REGISTRATION', documentNumber: profile.legalName, fileName: 'incorporation-proof.pdf' },
      { docType: 'ADDRESS_PROOF', documentNumber: profile.address || profile.city, fileName: 'address-proof.pdf' },
      {
        docType: 'BANK_PROOF',
        documentNumber: profile.ifsc ? `${profile.ifsc} / ••••${profile.bankAccountLast4 || '0000'}` : null,
        fileName: 'cancelled-cheque.pdf',
      },
      { docType: 'AUTHORISED_PERSON_ID', documentNumber: req.user!.name, fileName: 'signatory-id.pdf' },
    ];

    for (const d of defaultDocs) {
      await prisma.organizerKycDocument.upsert({
        where: { organizerId_docType: { organizerId: profile.id, docType: d.docType } },
        update: {
          documentNumber: d.documentNumber,
          ...(bankChanged && d.docType === 'BANK_PROOF' ? { status: 'PENDING', rejectionReason: null } : {}),
        },
        create: {
          organizerId: profile.id,
          docType: d.docType,
          label: DOC_LABELS[d.docType],
          documentNumber: d.documentNumber,
          fileName: d.fileName,
          storageKey: `private/kyc/${profile.id}/${d.docType.toLowerCase()}.svg`,
          status: 'PENDING',
        },
      });
    }

    if (bankChanged) {
      await NotificationModel.create({
        userPgId: 'ADMIN',
        roleScope: 'ADMIN',
        type: 'SYSTEM',
        title: `Bank Account Changed: ${profile.brandName}`,
        message: `${profile.brandName} updated payout bank details (••••${cleanLast4 || ''}). 48h payout hold applied pending KYC re-verification.`,
        actionLabel: 'Verify Bank',
        link: `/admin/organizers?kycStatus=PENDING`,
      });
    }

    if (req.user!.role === 'USER') {
      await prisma.user.update({
        where: { id: req.user!.id },
        data: { role: 'ORGANIZER' },
      });
    }

    const withDocs = await prisma.organizerProfile.findUnique({
      where: { id: profile.id },
      include: { documents: { orderBy: { createdAt: 'asc' } } },
    });

    res.status(201).json({ organizerProfile: withDocs || profile, bankChanged });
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
      include: {
        payouts: { orderBy: { createdAt: 'desc' } },
        ledgerEntries: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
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

    // Phase 4 server-side rule: suspended organizers cannot submit/publish; unverified organizers cannot publish paid events (₹0 free community events allowed)
    if (publishMode !== 'DRAFT') {
      if (orgProfile?.status === 'SUSPENDED') {
        res.status(403).json({
          error: `Your organizer account is currently suspended${orgProfile.suspendedReason ? `: ${orgProfile.suspendedReason}` : ''}. New event submissions are blocked.`,
        });
        return;
      }
      if (minPriceInr > 0 && orgProfile?.kycStatus !== 'VERIFIED') {
        res.status(403).json({
          error:
            'Approved KYC verification is required to publish paid events. Complete your KYC verification or submit as a ₹0 free community event.',
        });
        return;
      }
    }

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
      startAt: req.body.startAt ? new Date(req.body.startAt) : null,
      status: publishMode === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL',
      submittedAt: new Date(),
      refundPolicy: req.body.refundPolicy || 'Free cancellation up to 24 hrs before showtime.',
      termsAndConditions: req.body.termsAndConditions || 'Standard Event Ghuru entry & venue safety terms apply.',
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

    if (event.status === 'PENDING_APPROVAL') {
      await NotificationModel.create({
        userPgId: 'ADMIN',
        roleScope: 'ADMIN',
        type: 'SYSTEM',
        title: `New Event Submitted: ${event.title}`,
        message: `${event.organizerName} submitted an event in ${event.city} for approval.`,
        actionLabel: 'Review Queue',
        link: '/admin/approvals?status=PENDING_APPROVAL',
      });
    }

    res.status(201).json({ event });
  } catch (err) {
    next(err);
  }
});

router.patch('/events/:eventId', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const eventId = String(req.params.eventId);
    const event = await EventModel.findById(eventId);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    if (req.user!.role !== 'ADMIN' && event.organizerPgId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const wasLive = event.status === 'LIVE' || event.status === 'SCHEDULED';
    const wasChangesRequested = event.status === 'CHANGES_REQUESTED';
    const materialCheck = wasLive ? isMaterialEdit(event.toObject(), req.body) : { material: false, changedFields: [] };

    if (wasLive && materialCheck.material && !event.previousSnapshot) {
      event.previousSnapshot = {
        title: event.title,
        subtitle: event.subtitle,
        category: event.category,
        city: event.city,
        venueName: event.venueName,
        address: event.address,
        dateDisplay: event.dateDisplay,
        minPriceInr: event.minPriceInr,
        refundPolicy: event.refundPolicy,
        coverImage: event.coverImage,
        ticketTiers: event.ticketTiers,
      };
    }

    const updatable = [
      'title',
      'subtitle',
      'category',
      'city',
      'neighborhood',
      'venueName',
      'address',
      'coverImage',
      'dateBadge',
      'dateDisplay',
      'description',
      'refundPolicy',
      'termsAndConditions',
    ] as const;

    for (const k of updatable) {
      if (req.body[k] !== undefined) {
        event.set(k, req.body[k]);
      }
    }
    if (req.body.startAt !== undefined) {
      event.startAt = req.body.startAt ? new Date(req.body.startAt) : undefined;
    }
    if (Array.isArray(req.body.ticketTiers)) {
      event.set('ticketTiers', req.body.ticketTiers);
      event.minPriceInr = Math.min(...req.body.ticketTiers.map((t: { priceInr: number }) => Number(t.priceInr) || 0));
    }

    let returnedForApproval = false;
    if ((wasLive && materialCheck.material) || (wasChangesRequested && req.body.resubmit !== false)) {
      if (req.user!.role !== 'ADMIN') {
        const orgProfile = await prisma.organizerProfile.findUnique({
          where: { userId: req.user!.id },
          select: { status: true, kycStatus: true },
        });
        if (orgProfile?.status === 'SUSPENDED') {
          res.status(403).json({ error: 'Suspended organizers cannot submit events for approval.' });
          return;
        }
        if (event.minPriceInr > 0 && orgProfile?.kycStatus !== 'VERIFIED') {
          res.status(403).json({ error: 'Approved KYC verification is required to publish paid events.' });
          return;
        }
      }
      event.status = 'PENDING_APPROVAL';
      event.submittedAt = new Date();
      returnedForApproval = true;
    }

    await event.save();

    if (returnedForApproval) {
      await NotificationModel.create({
        userPgId: 'ADMIN',
        roleScope: 'ADMIN',
        type: 'SYSTEM',
        title: wasChangesRequested
          ? `Event Resubmitted: ${event.title}`
          : `Material Edit Requires Re-Approval: ${event.title}`,
        message: wasChangesRequested
          ? `${event.organizerName} updated and resubmitted the event.`
          : `Changed fields: ${materialCheck.changedFields.join(', ')}`,
        actionLabel: 'Inspect Diff',
        link: '/admin/approvals?status=PENDING_APPROVAL',
      });
    }

    res.json({ event, returnedForApproval, changedFields: materialCheck.changedFields });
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

    let returnedForApproval = false;
    if (Array.isArray(ticketTiers)) {
      const wasLive = event.status === 'LIVE' || event.status === 'SCHEDULED';
      const check = wasLive ? isMaterialEdit(event.toObject(), { ticketTiers }) : { material: false, changedFields: [] };
      if (wasLive && check.material) {
        event.previousSnapshot = {
          title: event.title,
          minPriceInr: event.minPriceInr,
          ticketTiers: event.ticketTiers,
        };
        event.status = 'PENDING_APPROVAL';
        event.submittedAt = new Date();
        returnedForApproval = true;
      }

      event.set('ticketTiers', ticketTiers);
      event.minPriceInr = Math.min(...ticketTiers.map((t: { priceInr: number }) => Number(t.priceInr) || 0));
      await event.save();

      if (returnedForApproval) {
        await NotificationModel.create({
          userPgId: 'ADMIN',
          roleScope: 'ADMIN',
          type: 'SYSTEM',
          title: `Pricing Material Edit: ${event.title}`,
          message: `Ticket pricing/tiers changed (>10%) while LIVE — returned for re-approval.`,
          actionLabel: 'Inspect Event',
          link: '/admin/approvals?status=PENDING_APPROVAL',
        });
      }
    }

    res.json({ event, returnedForApproval });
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

    AnalyticsEventModel.create({
      stage: 'CHECKED_IN',
      eventId: updated.booking.eventMongoId,
      organizerPgId: updated.booking.organizerPgId ?? undefined,
      city: updated.booking.city,
    }).catch(() => {});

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
      include: {
        payouts: { orderBy: { createdAt: 'desc' } },
        ledgerEntries: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });

    const orgFilter = req.user!.role === 'ADMIN' ? {} : { organizerPgId: req.user!.id };
    const events = await EventModel.find(orgFilter).select('_id').lean();
    const eventIds = events.map((e) => String(e._id));

    const refunds = await prisma.refund.findMany({
      where: eventIds.length ? { booking: { eventMongoId: { in: eventIds } } } : { id: '__none__' },
      include: { booking: true, payment: true },
      orderBy: { requestedAt: 'desc' },
    });

    const payoutBlockedReason =
      orgProfile?.status === 'SUSPENDED'
        ? `Payouts paused while organizer account is suspended${orgProfile.suspendedReason ? ` (${orgProfile.suspendedReason})` : ''}`
        : orgProfile?.kycStatus !== 'VERIFIED'
          ? 'Payouts locked until organizer KYC is verified'
          : orgProfile?.payoutHoldUntil && orgProfile.payoutHoldUntil > new Date()
            ? `48-hour payout security hold active until ${orgProfile.payoutHoldUntil.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} due to recent bank account change`
            : null;

    const ledgerAdjustmentInr = (orgProfile?.ledgerEntries ?? []).reduce((s, l) => s + l.amountInr, 0);
    const payableBreakdown = orgProfile
      ? await getOrganizerPayableSummary(req.user!.id).catch(() => null)
      : null;

    res.json({
      refunds,
      payouts: orgProfile?.payouts ?? [],
      ledgerEntries: orgProfile?.ledgerEntries ?? [],
      ledgerAdjustmentInr,
      payableBreakdown,
      organizerProfile: orgProfile,
      payoutBlockedReason,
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

router.get('/moderation', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const org = await prisma.organizerProfile.findUnique({
      where: { userId: req.user!.id },
      select: { brandName: true },
    });
    const [reports, strikes] = await Promise.all([
      ModerationReportModel.find({
        $or: [
          { targetOwnerId: req.user!.id },
          ...(org?.brandName ? [{ organizerName: org.brandName }] : []),
        ],
      })
        .sort({ createdAt: -1 })
        .lean(),
      ModerationStrikeModel.find({ subjectType: 'ORGANIZER', subjectId: req.user!.id })
        .sort({ createdAt: -1 })
        .lean(),
    ]);
    res.json({ reports, strikes });
  } catch (err) {
    next(err);
  }
});

router.post('/appeals', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const { reportId, message } = req.body;
    if (!reportId || !message || !String(message).trim()) {
      res.status(400).json({ error: 'reportId and appeal message are required' });
      return;
    }
    const report = await ModerationReportModel.findById(String(reportId));
    if (!report) {
      res.status(404).json({ error: 'Moderation case not found' });
      return;
    }
    report.appealStatus = 'PENDING';
    report.appealMessage = String(message).trim();
    report.appealedAt = new Date();
    report.status = 'APPEALED';
    await report.save();

    await ModerationStrikeModel.updateMany(
      { reportId: String(report._id) },
      { $set: { appealStatus: 'PENDING', appealReason: String(message).trim(), appealedAt: new Date() } }
    );

    await NotificationModel.create({
      userPgId: 'ADMIN',
      roleScope: 'ADMIN',
      type: 'SYSTEM',
      title: `Organizer Appeal Submitted: ${report.targetTitle}`,
      message: `${req.user!.name} appealed case ${report.targetTitle}: ${report.appealMessage}`,
      actionLabel: 'Review Appeal',
      link: '/admin/moderation?status=APPEALED',
    });

    res.json({ report });
  } catch (err) {
    next(err);
  }
});

export default router;

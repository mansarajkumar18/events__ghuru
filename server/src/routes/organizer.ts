import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { isMaterialEdit, type EventLike } from '../services/eventApprovalService.js';
import { getOrganizerPayableSummary } from '../services/payoutService.js';
import { isEventLiveBookable, shouldExcludeDemoData } from '../services/catalogDefinition.js';
import { recordFunnelEvent } from '../services/funnelService.js';
import { withMongoId, withMongoIds } from '../utils/prismaCompat.js';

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

router.get('/kyc/documents', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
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

router.post('/kyc/documents', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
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

    await prisma.notification.create({
      data: {
        userPgId: 'ADMIN',
        roleScope: 'ADMIN',
        type: 'SYSTEM',
        title: `KYC Document Resubmitted: ${profile.brandName}`,
        message: `${profile.brandName} uploaded/updated ${DOC_LABELS[typeKey] || typeKey} for KYC verification.`,
        actionLabel: 'Review KYC',
        link: `/admin/organizers?kycStatus=PENDING`,
      },
    });

    res.status(201).json({ document: doc });
  } catch (err) {
    next(err);
  }
});

router.post('/kyc', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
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
      await prisma.notification.create({
        data: {
          userPgId: 'ADMIN',
          roleScope: 'ADMIN',
          type: 'SYSTEM',
          title: `Bank Account Changed: ${profile.brandName}`,
          message: `${profile.brandName} updated payout bank details (••••${cleanLast4 || ''}). 48h payout hold applied pending KYC re-verification.`,
          actionLabel: 'Verify Bank',
          link: `/admin/organizers?kycStatus=PENDING`,
        },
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
    const isAdmin = req.user!.role === 'ADMIN';
    const now = new Date();
    const excludeDemo = await shouldExcludeDemoData({ excludeDemoOverride: req.query.excludeDemo });
    const orgFilter = {
      ...(isAdmin ? {} : { organizerPgId: req.user!.id }),
      ...(excludeDemo ? { isDemo: false } : {}),
    };
    const [rawEvents, orgProfile] = await Promise.all([
      prisma.event.findMany({ where: orgFilter, orderBy: { createdAt: 'desc' } }),
      prisma.organizerProfile.findUnique({
        where: { userId: req.user!.id },
        include: {
          documents: { orderBy: { createdAt: 'asc' } },
          payouts: {
            where: excludeDemo ? { isDemo: false } : undefined,
            orderBy: { createdAt: 'desc' },
          },
          ledgerEntries: { orderBy: { createdAt: 'desc' }, take: 50 },
        },
      }),
    ]);
    const events = withMongoIds(rawEvents);
    const eventIds = events.map((e) => e.id);

    const [bookings, refunds, payableBreakdown] = await Promise.all([
      prisma.booking.findMany({
        where: eventIds.length
          ? { eventMongoId: { in: eventIds }, ...(excludeDemo ? { isDemo: false } : {}) }
          : { id: '__none__' },
        include: { tickets: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.refund.findMany({
        where: eventIds.length
          ? { booking: { eventMongoId: { in: eventIds } }, ...(excludeDemo ? { isDemo: false } : {}) }
          : { id: '__none__' },
        select: { id: true, status: true, amountInr: true },
      }),
      !isAdmin && orgProfile
        ? getOrganizerPayableSummary(req.user!.id).catch(() => null)
        : Promise.resolve(null),
    ]);

    const confirmedBookings = bookings.filter((b) => b.status === 'CONFIRMED');
    const grossTicketSalesInr = confirmedBookings.reduce((s, b) => s + b.subtotalInr, 0);
    const totalCollectedInr = confirmedBookings.reduce((s, b) => s + b.totalInr, 0);
    const ticketsSold = confirmedBookings.reduce((s, b) => s + b.tickets.length, 0);
    const checkedInCount = confirmedBookings.reduce(
      (s, b) => s + b.tickets.filter((t) => t.status === 'USED').length,
      0
    );
    const refundsProcessedInr = refunds
      .filter((r) => r.status === 'PROCESSED')
      .reduce((s, r) => s + r.amountInr, 0);
    const pendingRefundsCount = refunds.filter((r) => r.status === 'PENDING').length;

    // Daily confirmed sales series (IST YYYY-MM-DD, last 7 active days)
    const seriesMap = new Map<string, { dateKey: string; label: string; revenueInr: number; tickets: number; orders: number }>();
    for (const b of confirmedBookings) {
      const dt = new Date(b.createdAt);
      const dateKey = dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const label = dt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
      const cur = seriesMap.get(dateKey) || { dateKey, label, revenueInr: 0, tickets: 0, orders: 0 };
      cur.revenueInr += b.subtotalInr;
      cur.tickets += b.tickets.length;
      cur.orders += 1;
      seriesMap.set(dateKey, cur);
    }
    const salesSeries = Array.from(seriesMap.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .slice(-7);

    // Real action items for organizer dashboard
    const actionItems: Array<{ id: string; severity: 'HIGH' | 'MEDIUM' | 'INFO'; title: string; detail: string; link: string; ctaLabel: string }> = [];
    if (!orgProfile) {
      actionItems.push({
        id: 'kyc-missing',
        severity: 'HIGH',
        title: 'Complete Business KYC Verification',
        detail: 'Required before publishing paid events or unlocking bank payouts.',
        link: '/organizer/kyc',
        ctaLabel: 'Start KYC',
      });
    } else if (orgProfile.status === 'SUSPENDED') {
      actionItems.push({
        id: 'org-suspended',
        severity: 'HIGH',
        title: 'Account Suspended',
        detail: orgProfile.suspendedReason || 'New event submissions and payouts are paused.',
        link: '/contact',
        ctaLabel: 'Contact Support',
      });
    } else if (orgProfile.kycStatus !== 'VERIFIED') {
      actionItems.push({
        id: 'kyc-pending',
        severity: orgProfile.kycStatus === 'REJECTED' ? 'HIGH' : 'MEDIUM',
        title: orgProfile.kycStatus === 'REJECTED' ? 'KYC Rejected — Action Needed' : 'KYC Verification Pending',
        detail: orgProfile.kycNotes || 'Paid events and payouts unlock once Admin approves your verification.',
        link: '/organizer/kyc',
        ctaLabel: 'Review KYC',
      });
    }
    const reuploadDocs = (orgProfile?.documents ?? []).filter(
      (d) => d.status === 'REJECTED' || d.status === 'REUPLOAD_REQUIRED'
    );
    if (reuploadDocs.length > 0) {
      actionItems.push({
        id: 'kyc-docs',
        severity: 'HIGH',
        title: `${reuploadDocs.length} KYC Document${reuploadDocs.length === 1 ? '' : 's'} Need Re-upload`,
        detail: reuploadDocs.map((d) => d.label).join(', '),
        link: '/organizer/kyc',
        ctaLabel: 'Upload Docs',
      });
    }
    if (pendingRefundsCount > 0) {
      actionItems.push({
        id: 'refunds-pending',
        severity: 'MEDIUM',
        title: `${pendingRefundsCount} Refund Request${pendingRefundsCount === 1 ? '' : 's'} Pending`,
        detail: 'Review attendee cancellations against your event refund policy.',
        link: '/organizer/payouts',
        ctaLabel: 'Review Refunds',
      });
    }
    const changesRequestedEvents = events.filter((e) => e.status === 'CHANGES_REQUESTED');
    for (const ev of changesRequestedEvents.slice(0, 2)) {
      actionItems.push({
        id: `ev-changes-${ev.id}`,
        severity: 'HIGH',
        title: `Changes Requested: ${ev.title}`,
        detail: ev.approvalNotes || 'Update event details and resubmit for approval.',
        link: `/organizer/create-event?edit=${ev.id}`,
        ctaLabel: 'Edit Event',
      });
    }
    for (const ev of events.filter((e) => e.status === 'LIVE')) {
      const tiers = Array.isArray(ev.ticketTiers)
        ? (ev.ticketTiers as Array<{ name?: string; capacity?: number; sold?: number }>)
        : [];
      for (const t of tiers) {
        const cap = Number(t.capacity) || 0;
        const sold = Number(t.sold) || 0;
        const rem = Math.max(0, cap - sold);
        if (cap > 0 && (rem === 0 || rem <= Math.max(5, Math.floor(cap * 0.15)))) {
          actionItems.push({
            id: `low-inv-${ev.id}-${t.name}`,
            severity: rem === 0 ? 'HIGH' : 'MEDIUM',
            title: rem === 0 ? `Sold Out Tier: ${t.name}` : `Low Inventory: ${t.name} (${rem} left)`,
            detail: ev.title,
            link: '/organizer/pricing',
            ctaLabel: 'Manage Tiers',
          });
          break;
        }
      }
    }

    const payoutBlockedReason =
      orgProfile?.status === 'SUSPENDED'
        ? `Payouts paused while organizer account is suspended${orgProfile.suspendedReason ? ` (${orgProfile.suspendedReason})` : ''}`
        : orgProfile?.kycStatus !== 'VERIFIED'
          ? 'Payouts locked until organizer KYC is verified'
          : orgProfile?.payoutHoldUntil && orgProfile.payoutHoldUntil > new Date()
            ? `48-hour payout security hold active until ${orgProfile.payoutHoldUntil.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`
            : null;

    const scheduledPayout = orgProfile?.payouts.find((p) => p.status === 'SCHEDULED') ?? null;
    const netPayableInr = payableBreakdown?.netPayableInr ?? 0;
    const nextPayout = scheduledPayout
      ? {
          payoutRef: scheduledPayout.payoutRef,
          amountInr: scheduledPayout.amountInr,
          periodLabel: scheduledPayout.periodLabel,
          status: scheduledPayout.status,
        }
      : {
          payoutRef: netPayableInr > 0 ? 'ELIGIBLE-LEDGER' : 'NONE',
          amountInr: payoutBlockedReason ? 0 : netPayableInr,
          periodLabel: payoutBlockedReason
            ? payoutBlockedReason
            : payableBreakdown?.belowThreshold
              ? `Carried forward (below ₹${payableBreakdown.policy.minimumPayoutThresholdInr} min)`
              : netPayableInr > 0
                ? 'Eligible Net Payable (matches Admin Finance)'
                : 'No settled balance payable yet',
          status: payoutBlockedReason ? 'LOCKED' : netPayableInr > 0 ? 'ELIGIBLE' : 'NONE',
        };

    res.json({
      organizerProfile: orgProfile,
      kpis: {
        totalRevenueInr: grossTicketSalesInr,
        totalCollectedInr,
        ticketsSold,
        totalBookings: confirmedBookings.length,
        checkedInCount,
        liveEventsCount: events.filter((e) => isEventLiveBookable(e, now, excludeDemo)).length,
        endedLiveCount: events.filter(
          (e) => e.status === 'LIVE' && !(excludeDemo && (e as { isDemo?: boolean }).isDemo) && !isEventLiveBookable(e, now, excludeDemo)
        ).length,
        pendingApprovalCount: events.filter((e) => e.status === 'PENDING_APPROVAL').length,
        refundsProcessedInr,
        pendingRefundsCount,
        netPayableInr,
      },
      payableBreakdown,
      payoutBlockedReason,
      salesSeries,
      actionItems,
      events,
      recentBookings: confirmedBookings.slice(0, 12),
      nextPayout,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/events/:eventId', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const event = await prisma.event.findUnique({ where: { id: String(req.params.eventId) } });
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    if (req.user!.role !== 'ADMIN' && event.organizerPgId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json({ event: withMongoId(event) });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/media/upload',
  authenticate,
  requireRole('ORGANIZER', 'ADMIN'),
  async (req: AuthRequest, res, next) => {
    try {
      const { mimeType, dataBase64, width, height, altText } = req.body as {
        mimeType?: string;
        dataBase64?: string;
        width?: number;
        height?: number;
        altText?: string;
      };
      const allowedTypes = ['image/webp', 'image/jpeg', 'image/png'];
      if (!mimeType || !allowedTypes.includes(mimeType)) {
        res.status(400).json({ error: 'Only WebP, JPEG, or PNG images are supported.' });
        return;
      }
      if (!dataBase64 || typeof dataBase64 !== 'string') {
        res.status(400).json({ error: 'Image data is required.' });
        return;
      }
      const cleanB64 = dataBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length === 0 || buf.length > 900_000) {
        res.status(400).json({ error: 'Uploaded image must be non-empty and under 900 KB after resize.' });
        return;
      }
      const asset = await prisma.mediaAsset.create({
        data: {
          ownerId: req.user!.id,
          mimeType,
          dataBase64: cleanB64,
          width: Number(width) || 1200,
          height: Number(height) || 750,
          altText: altText ? String(altText).trim().slice(0, 200) : '',
        },
        select: { id: true, width: true, height: true, altText: true },
      });
      res.status(201).json({
        id: asset.id,
        url: `/api/events/media/${asset.id}`,
        width: asset.width,
        height: asset.height,
        altText: asset.altText,
      });
    } catch (err) {
      next(err);
    }
  }
);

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

    if (!title || String(title).trim().length < 3 || !category || !city || !venueName || String(venueName).trim().length < 2 || !description || String(description).trim().length < 20) {
      res.status(400).json({ error: 'Title (min 3 chars), category, city, venue, and description (min 20 chars) are required' });
      return;
    }

    if (req.body.startAt) {
      const parsedStart = new Date(req.body.startAt);
      if (Number.isNaN(parsedStart.getTime())) {
        res.status(400).json({ error: 'Invalid event start date/time' });
        return;
      }
      if (publishMode !== 'DRAFT' && parsedStart.getTime() < Date.now()) {
        res.status(400).json({ error: 'Event start date/time must be in the future before submitting for approval' });
        return;
      }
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

    const tiers = (
      Array.isArray(ticketTiers) && ticketTiers.length > 0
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
          ]
    ).map((t: Record<string, unknown>, idx: number) => ({
      ...t,
      tierId: String(t.tierId || `tier-${idx + 1}`),
      name: String(t.name || `Tier ${idx + 1}`).trim(),
      priceInr: Math.max(0, Number(t.priceInr) || 0),
      capacity: Math.max(1, Number(t.capacity) || 100),
      sold: Math.max(0, Number(t.sold) || 0),
    }));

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

    const rawEvent = await prisma.event.create({
      data: {
        slug,
        title: String(title),
        subtitle: subtitle ? String(subtitle) : '',
        category: String(category),
        moodTags: ['This Weekend'],
        city: String(city),
        neighborhood: neighborhood ? String(neighborhood) : String(city),
        venueName: String(venueName),
        address: address ? String(address) : `${venueName}, ${city}`,
        coverImage:
          coverImage ||
          (category === 'Comedy'
            ? '/media/events/comedy.jpg'
            : category === 'Food Festivals'
              ? '/media/events/food.jpg'
              : category === 'Sports'
                ? '/media/events/sports.jpg'
                : category === 'Workshops'
                  ? '/media/events/workshop.jpg'
                  : category === 'Tech & Meetups'
                    ? '/media/events/tech.jpg'
                    : category === 'Arts & Culture'
                      ? '/media/events/indie.jpg'
                      : '/media/events/concerts.jpg'),
        dateBadge: dateBadge ? String(dateBadge) : 'SAT • 26 DEC',
        dateDisplay: dateDisplay ? String(dateDisplay) : 'Sat, 26 Dec 2026 • 7:00 PM IST',
        startAt: req.body.startAt ? new Date(req.body.startAt) : null,
        status: publishMode === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL',
        submittedAt: new Date(),
        refundPolicy: req.body.refundPolicy
          ? String(req.body.refundPolicy)
          : 'Free cancellation up to 24 hrs before showtime.',
        termsAndConditions: req.body.termsAndConditions
          ? String(req.body.termsAndConditions)
          : 'Standard Event Ghuru entry & venue safety terms apply.',
        minPriceInr,
        organizerPgId: req.user!.id,
        organizerName: orgProfile?.brandName || req.user!.name,
        organizerVerified: orgProfile?.kycStatus === 'VERIFIED',
        description: String(description),
        highlights: Array.isArray(highlights)
          ? highlights.map(String)
          : ['Instant QR ticket', 'Verified organizer'],
        sessions: eventSessions as unknown as object,
        ticketTiers: tiers as unknown as object,
        addOns: (Array.isArray(addOns) ? addOns : []) as unknown as object,
      },
    });
    const event = withMongoId(rawEvent);

    // Generate default seat map for session 1
    const seatDocs: Array<{
      eventId: string;
      sessionId: string;
      seatId: string;
      section: string;
      tierId: string;
      row: string;
      number: number;
      priceInr: number;
      status: string;
    }> = [];
    const rows = ['A', 'B', 'C', 'D'];
    for (const r of rows) {
      const isVip = r === 'A';
      const tier = isVip && tiers[1] ? tiers[1] : tiers[0];
      for (let num = 1; num <= 10; num++) {
        seatDocs.push({
          eventId: rawEvent.id,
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
    await prisma.seatReservation.createMany({ data: seatDocs });

    if (event.status === 'PENDING_APPROVAL') {
      await prisma.notification.create({
        data: {
          userPgId: 'ADMIN',
          roleScope: 'ADMIN',
          type: 'SYSTEM',
          title: `New Event Submitted: ${event.title}`,
          message: `${event.organizerName} submitted an event in ${event.city} for approval.`,
          actionLabel: 'Review Queue',
          link: '/admin/approvals?status=PENDING_APPROVAL',
        },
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
    const event = await prisma.event.findUnique({ where: { id: eventId } });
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
    const materialCheck = wasLive
      ? isMaterialEdit(event as unknown as EventLike, req.body)
      : { material: false, changedFields: [] };

    const updateData: Record<string, unknown> = {};
    if (wasLive && materialCheck.material && !event.previousSnapshot) {
      updateData.previousSnapshot = {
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
        updateData[k] = req.body[k];
      }
    }
    if (req.body.startAt !== undefined) {
      updateData.startAt = req.body.startAt ? new Date(req.body.startAt) : null;
    }
    let nextMinPrice = event.minPriceInr;
    if (Array.isArray(req.body.ticketTiers)) {
      updateData.ticketTiers = req.body.ticketTiers;
      nextMinPrice = Math.min(...req.body.ticketTiers.map((t: { priceInr: number }) => Number(t.priceInr) || 0));
      updateData.minPriceInr = nextMinPrice;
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
        if (nextMinPrice > 0 && orgProfile?.kycStatus !== 'VERIFIED') {
          res.status(403).json({ error: 'Approved KYC verification is required to publish paid events.' });
          return;
        }
      }
      updateData.status = 'PENDING_APPROVAL';
      updateData.submittedAt = new Date();
      returnedForApproval = true;
    }

    const updatedEvent = await prisma.event.update({
      where: { id: event.id },
      data: updateData,
    });

    if (returnedForApproval) {
      await prisma.notification.create({
        data: {
          userPgId: 'ADMIN',
          roleScope: 'ADMIN',
          type: 'SYSTEM',
          title: wasChangesRequested
            ? `Event Resubmitted: ${updatedEvent.title}`
            : `Material Edit Requires Re-Approval: ${updatedEvent.title}`,
          message: wasChangesRequested
            ? `${updatedEvent.organizerName} updated and resubmitted the event.`
            : `Changed fields: ${materialCheck.changedFields.join(', ')}`,
          actionLabel: 'Inspect Diff',
          link: '/admin/approvals?status=PENDING_APPROVAL',
        },
      });
    }

    res.json({
      event: withMongoId(updatedEvent),
      returnedForApproval,
      changedFields: materialCheck.changedFields,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/events/:eventId/pricing', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const eventId = String(req.params.eventId);
    const { ticketTiers } = req.body;
    const event = await prisma.event.findUnique({ where: { id: eventId } });
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    if (req.user!.role !== 'ADMIN' && event.organizerPgId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    let returnedForApproval = false;
    let finalEvent = event;
    if (Array.isArray(ticketTiers)) {
      const wasLive = event.status === 'LIVE' || event.status === 'SCHEDULED';
      const check = wasLive
        ? isMaterialEdit(event as unknown as EventLike, { ticketTiers })
        : { material: false, changedFields: [] };
      const updateData: Record<string, unknown> = {
        ticketTiers,
        minPriceInr: Math.min(...ticketTiers.map((t: { priceInr: number }) => Number(t.priceInr) || 0)),
      };
      if (wasLive && check.material) {
        updateData.previousSnapshot = {
          title: event.title,
          minPriceInr: event.minPriceInr,
          ticketTiers: event.ticketTiers,
        };
        updateData.status = 'PENDING_APPROVAL';
        updateData.submittedAt = new Date();
        returnedForApproval = true;
      }

      finalEvent = await prisma.event.update({
        where: { id: event.id },
        data: updateData,
      });

      if (returnedForApproval) {
        await prisma.notification.create({
          data: {
            userPgId: 'ADMIN',
            roleScope: 'ADMIN',
            type: 'SYSTEM',
            title: `Pricing Material Edit: ${finalEvent.title}`,
            message: `Ticket pricing/tiers changed (>10%) while LIVE — returned for re-approval.`,
            actionLabel: 'Inspect Event',
            link: '/admin/approvals?status=PENDING_APPROVAL',
          },
        });
      }
    }

    res.json({ event: withMongoId(finalEvent), returnedForApproval });
  } catch (err) {
    next(err);
  }
});

router.get('/promos', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const orgProfile = await prisma.organizerProfile.findUnique({ where: { userId: req.user!.id } });
    const whereClause =
      req.user!.role === 'ADMIN'
        ? orgProfile
          ? { organizerId: orgProfile.id }
          : {}
        : { organizerId: orgProfile?.id ?? '__none__' };
    const promos = await prisma.promoCode.findMany({
      where: whereClause,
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
    const cleanCode = String(code || '').trim().toUpperCase();
    const numericVal = Number(discountValue);
    const kind = discountType === 'FLAT' ? 'FLAT' : 'PERCENT';
    if (cleanCode.length < 3) {
      res.status(400).json({ error: 'Promo code must be at least 3 characters' });
      return;
    }
    if (!Number.isFinite(numericVal) || numericVal <= 0) {
      res.status(400).json({ error: 'Discount value must be greater than 0' });
      return;
    }
    if (kind === 'PERCENT' && numericVal > 90) {
      res.status(400).json({ error: 'Percentage discount cannot exceed 90%' });
      return;
    }
    if (eventMongoId && req.user!.role !== 'ADMIN') {
      const ev = await prisma.event.findUnique({ where: { id: String(eventMongoId) }, select: { organizerPgId: true } });
      if (!ev || ev.organizerPgId !== req.user!.id) {
        res.status(403).json({ error: 'Cannot create promo code for an event you do not own' });
        return;
      }
    }
    const orgProfile = await prisma.organizerProfile.findUnique({ where: { userId: req.user!.id } });
    const promo = await prisma.promoCode.create({
      data: {
        code: cleanCode,
        eventMongoId: eventMongoId || null,
        organizerId: orgProfile?.id || null,
        discountType: kind,
        discountValue: numericVal,
        maxDiscountInr: maxDiscountInr ? Number(maxDiscountInr) : null,
        usageLimit: Math.max(1, Number(usageLimit) || 500),
      },
    });
    res.status(201).json({ promo });
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
      res.status(400).json({ error: 'A promo code with that name already exists' });
      return;
    }
    next(err);
  }
});

router.patch('/promos/:promoId', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const promo = await prisma.promoCode.findUnique({ where: { id: String(req.params.promoId) } });
    if (!promo) {
      res.status(404).json({ error: 'Promo code not found' });
      return;
    }
    if (req.user!.role !== 'ADMIN') {
      const orgProfile = await prisma.organizerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!orgProfile || promo.organizerId !== orgProfile.id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
    }
    const updated = await prisma.promoCode.update({
      where: { id: promo.id },
      data: { active: req.body.active !== undefined ? Boolean(req.body.active) : !promo.active },
    });
    res.json({ promo: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/attendees', authenticate, requireRole('ORGANIZER', 'ADMIN'), async (req: AuthRequest, res, next) => {
  try {
    const orgFilter = req.user!.role === 'ADMIN' ? {} : { organizerPgId: req.user!.id };
    const events = withMongoIds(
      await prisma.event.findMany({
        where: orgFilter,
        select: { id: true, title: true },
      })
    );
    const eventIds = events.map((e) => e.id);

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

    const isAdmin = req.user!.role === 'ADMIN';
    let targetEventIds: string[];
    if (eventId) {
      const ev = await prisma.event.findUnique({ where: { id: String(eventId) }, select: { id: true, organizerPgId: true } });
      if (!ev || (!isAdmin && ev.organizerPgId !== req.user!.id)) {
        res.status(403).json({ error: 'Forbidden — event does not belong to your organizer account' });
        return;
      }
      targetEventIds = [ev.id];
    } else {
      const orgEvents = await prisma.event.findMany({
        where: isAdmin ? {} : { organizerPgId: req.user!.id },
        select: { id: true },
      });
      targetEventIds = orgEvents.map((e) => e.id);
    }

    const bookings = await prisma.booking.findMany({
      where: targetEventIds.length ? { eventMongoId: { in: targetEventIds }, status: 'CONFIRMED' } : { id: '__none__' },
      select: { userId: true },
    });

    const userIds = [...new Set(bookings.map((b) => b.userId).filter(Boolean))] as string[];
    if (userIds.length > 0) {
      await prisma.notification.createMany({
        data: userIds.map((uid) => ({
          userPgId: uid,
          roleScope: 'USER',
          type: 'ORGANIZER',
          title: String(title).trim().slice(0, 140),
          message: String(message).trim().slice(0, 500),
          actionLabel: 'My Bookings',
          link: '/my-bookings',
        })),
      });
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

    if (req.user!.role !== 'ADMIN' && ticket.booking.organizerPgId !== req.user!.id) {
      res.status(403).json({
        valid: false,
        status: 'WRONG_ORGANIZER',
        message: 'This ticket belongs to a different organizer event',
      });
      return;
    }

    if (ticket.booking.status !== 'CONFIRMED' || ticket.status === 'CANCELLED') {
      res.status(400).json({
        valid: false,
        status: 'CANCELLED',
        message: 'Ticket is not active (booking cancelled, refunded, or unpaid)',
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

    recordFunnelEvent({
      stage: 'CHECKED_IN',
      eventId: updated.booking.eventMongoId,
      organizerPgId: updated.booking.organizerPgId ?? null,
      city: updated.booking.city,
      orderRef: updated.ticketCode,
      userPgId: updated.booking.userId ?? null,
      isDemo: Boolean(updated.booking.isDemo),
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
    const events = await prisma.event.findMany({ where: orgFilter, select: { id: true } });
    const eventIds = events.map((e) => e.id);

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
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      res.status(400).json({ error: 'Decision must be APPROVE or REJECT' });
      return;
    }
    const existing = await prisma.refund.findUnique({
      where: { id: refundId },
      include: { booking: { select: { organizerPgId: true } } },
    });
    if (!existing) {
      res.status(404).json({ error: 'Refund request not found' });
      return;
    }
    if (req.user!.role !== 'ADMIN' && existing.booking.organizerPgId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden — refund does not belong to your event' });
      return;
    }
    if (existing.status !== 'PENDING') {
      res.status(400).json({ error: `Refund is already ${existing.status}` });
      return;
    }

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
      prisma.moderationReport
        .findMany({
          where: {
            OR: [
              { targetOwnerId: req.user!.id },
              ...(org?.brandName ? [{ organizerName: org.brandName }] : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
        })
        .then(withMongoIds),
      prisma.moderationStrike
        .findMany({
          where: { subjectType: 'ORGANIZER', subjectId: req.user!.id },
          orderBy: { createdAt: 'desc' },
        })
        .then(withMongoIds),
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
    const existing = await prisma.moderationReport.findUnique({ where: { id: String(reportId) } });
    if (!existing) {
      res.status(404).json({ error: 'Moderation case not found' });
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

    await prisma.moderationStrike.updateMany({
      where: { reportId: report.id },
      data: { appealStatus: 'PENDING', appealReason: appealMsg, appealedAt: new Date() },
    });

    await prisma.notification.create({
      data: {
        userPgId: 'ADMIN',
        roleScope: 'ADMIN',
        type: 'SYSTEM',
        title: `Organizer Appeal Submitted: ${report.targetTitle}`,
        message: `${req.user!.name} appealed case ${report.targetTitle}: ${appealMsg}`,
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

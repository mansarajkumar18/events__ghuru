import { prisma } from '../config/postgres.js';
import { asJsonArray, withMongoId } from '../utils/prismaCompat.js';

export interface ChecklistItem {
  key: string;
  label: string;
  passed: boolean;
  severity: 'BLOCKER' | 'WARN';
  evidence: string;
}

export interface RiskFactor {
  code: string;
  label: string;
  points: number;
  detail: string;
}

export interface RiskEvaluation {
  score: number;
  level: 'LOW' | 'MEDIUM' | 'HIGH';
  requiresSeniorPermission: boolean;
  factors: RiskFactor[];
}

export interface EventDiffItem {
  field: string;
  label: string;
  before: string;
  after: string;
}

const BANNED_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'External payment/UPI link', regex: /(upi:\/\/|paytm\.me|razorpay\.me|gpay\.app)/i },
  { name: 'External messaging redirect', regex: /(wa\.me\/|chat\.whatsapp\.com|t\.me\/)/i },
  { name: 'Direct phone solicitation', regex: /(?:\+91[\s-]?)?[6-9]\d{9}/ },
  { name: 'Prohibited/scalping keyword', regex: /\b(resale|black\s*ticket|cash\s*only|unofficial\s*entry)\b/i },
];

export interface EventLike {
  _id?: unknown;
  title: string;
  subtitle?: string;
  description: string;
  category: string;
  city: string;
  venueName: string;
  address?: string;
  lat?: number;
  lng?: number;
  coverImage?: string;
  galleryImages?: string[];
  dateDisplay?: string;
  startAt?: Date | string | null;
  minPriceInr?: number;
  refundPolicy?: string;
  termsAndConditions?: string;
  highlights?: string[];
  imageModerationStatus?: string;
  organizerPgId: string;
  organizerName: string;
  organizerVerified?: boolean;
  ticketTiers?: Array<{
    tierId?: string;
    name: string;
    priceInr: number;
    capacity: number;
    sold?: number;
  }>;
  submittedAt?: Date | string | null;
  createdAt?: Date | string | null;
}

export interface OrganizerHistorySummary {
  kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'NONE';
  brandName: string;
  gstinPresent: boolean;
  panPresent: boolean;
  pastEventsCount: number;
  liveEventsCount: number;
  avgRating: number | null;
  totalBookings: number;
  refundsCount: number;
  refundRatePct: number;
  openReportsCount: number;
}

export function evaluateAutoChecklist(params: {
  event: EventLike;
  organizer: OrganizerHistorySummary;
  duplicateMatches: Array<{ title: string; dateDisplay?: string }>;
  platformConfig: { commissionPercent: number; convenienceFeePercent: number; gstPercent: number };
  openImageReports: number;
  now?: Date;
}): ChecklistItem[] {
  const { event, organizer, duplicateMatches, platformConfig, openImageReports } = params;
  const now = params.now ?? new Date();
  const tiers = event.ticketTiers || [];
  const totalCapacity = tiers.reduce((s, t) => s + (Number(t.capacity) || 0), 0);

  const hasValidCover = Boolean(
    event.coverImage && /^https?:\/\/.+/.test(event.coverImage.trim())
  );

  const paidPricingBad = tiers.some(
    (t) => Number(t.priceInr) < 0 || Number(t.priceInr) > 100000
  );
  const suspiciousZeroPaidTier =
    tiers.length > 1 && tiers.some((t) => Number(t.priceInr) === 0 && !/free|community/i.test(t.name));

  let startDateValid = false;
  let startEvidence = 'No structured startAt timestamp set';
  if (event.startAt) {
    const dt = new Date(event.startAt);
    startDateValid = !Number.isNaN(dt.getTime()) && dt.getTime() > now.getTime();
    startEvidence = startDateValid
      ? `Scheduled ${dt.toISOString()}`
      : `Date ${dt.toISOString()} is in the past`;
  } else if (event.dateDisplay) {
    startEvidence = `Display only ("${event.dateDisplay}") — structured startAt missing`;
  }

  const combinedText = `${event.title} ${event.subtitle || ''} ${event.description || ''}`;
  const matchedBan = BANNED_PATTERNS.find((p) => p.regex.test(combinedText));

  const hasRefundPolicy = Boolean(
    (event.refundPolicy && event.refundPolicy.trim().length > 10) ||
      event.highlights?.some((h) => /refund|cancellation/i.test(h))
  );

  const taxValid =
    platformConfig.commissionPercent >= 0 &&
    platformConfig.convenienceFeePercent >= 0 &&
    platformConfig.gstPercent >= 0;

  const imgFlagged = event.imageModerationStatus === 'FLAGGED' || openImageReports > 0;

  return [
    {
      key: 'kyc_approved',
      label: 'Organizer KYC approved',
      passed: organizer.kycStatus === 'VERIFIED',
      severity: 'BLOCKER',
      evidence: `KYC status: ${organizer.kycStatus} (${organizer.brandName})`,
    },
    {
      key: 'venue_set',
      label: 'Venue, city & address set',
      passed: Boolean(event.venueName?.trim() && event.city?.trim() && event.address?.trim()),
      severity: 'BLOCKER',
      evidence: event.address
        ? `${event.venueName}, ${event.city} (${event.address})`
        : `${event.venueName || 'Missing venue'}, ${event.city || 'Missing city'} (no full address)`,
    },
    {
      key: 'images_ok',
      label: 'Cover image URL present & valid',
      passed: hasValidCover,
      severity: 'BLOCKER',
      evidence: hasValidCover
        ? `Cover URL valid (${(event.galleryImages?.length || 0) + 1} total image(s))`
        : 'Missing or invalid cover image URL',
    },
    {
      key: 'pricing_sane',
      label: 'Ticket tiers & pricing sane',
      passed: tiers.length > 0 && !paidPricingBad && !suspiciousZeroPaidTier,
      severity: 'BLOCKER',
      evidence:
        tiers.length === 0
          ? 'No ticket tiers configured'
          : paidPricingBad
            ? 'Tier price outside ₹0–₹1,00,000 range'
            : suspiciousZeroPaidTier
              ? 'Paid event has an unlabeled ₹0 tier'
              : `${tiers.length} tier(s), min ₹${Math.min(...tiers.map((t) => t.priceInr))}`,
    },
    {
      key: 'dates_future',
      label: 'Event start date in future',
      passed: startDateValid,
      severity: 'WARN',
      evidence: startEvidence,
    },
    {
      key: 'capacity_set',
      label: 'Ticket capacity configured (>0)',
      passed: totalCapacity > 0,
      severity: 'BLOCKER',
      evidence: `Total capacity: ${totalCapacity} across ${tiers.length} tier(s)`,
    },
    {
      key: 'refund_policy',
      label: 'Refund / cancellation policy present',
      passed: hasRefundPolicy,
      severity: 'WARN',
      evidence: hasRefundPolicy
        ? event.refundPolicy || 'Specified in highlights'
        : 'No refund/cancellation policy text provided',
    },
    {
      key: 'tax_commission',
      label: 'Platform GST & commission config valid',
      passed: taxValid,
      severity: 'BLOCKER',
      evidence: `Commission ${platformConfig.commissionPercent}%, Conv Fee ${platformConfig.convenienceFeePercent}%, GST ${platformConfig.gstPercent}%`,
    },
    {
      key: 'no_duplicate',
      label: 'No duplicate event detected',
      passed: duplicateMatches.length === 0,
      severity: 'WARN',
      evidence:
        duplicateMatches.length === 0
          ? 'No matching organizer + title/venue duplicates found'
          : `Potential duplicate(s): ${duplicateMatches.map((d) => d.title).join(', ')}`,
    },
    {
      key: 'clean_description',
      label: 'No phone numbers, external payment links, or banned terms',
      passed: !matchedBan,
      severity: 'BLOCKER',
      evidence: matchedBan
        ? `Matched policy rule: ${matchedBan.name}`
        : 'Description & title passed prohibited content scan',
    },
    {
      key: 'image_moderation',
      label: 'Image moderation clear',
      passed: !imgFlagged,
      severity: 'BLOCKER',
      evidence: imgFlagged
        ? `Image flagged (status=${event.imageModerationStatus}, open reports=${openImageReports})`
        : `Moderation status: ${event.imageModerationStatus || 'UNCHECKED'}`,
    },
  ];
}

export function computeRiskScore(params: {
  event: EventLike;
  organizer: OrganizerHistorySummary;
  checklist: ChecklistItem[];
  duplicateCount: number;
  now?: Date;
}): RiskEvaluation {
  const { event, organizer, checklist, duplicateCount } = params;
  const now = params.now ?? new Date();
  const factors: RiskFactor[] = [];

  if (organizer.pastEventsCount === 0) {
    factors.push({
      code: 'NEW_ORGANIZER',
      label: 'First-time organizer',
      points: 20,
      detail: 'Organizer has 0 previously published events on Event Ghuru.',
    });
  }

  if (organizer.kycStatus !== 'VERIFIED') {
    factors.push({
      code: 'UNVERIFIED_KYC',
      label: `KYC is ${organizer.kycStatus}`,
      points: 30,
      detail: 'Business PAN/GSTIN & settlement bank account are not verified.',
    });
  }

  const maxTierPrice = Math.max(0, ...(event.ticketTiers || []).map((t) => Number(t.priceInr) || 0));
  if (maxTierPrice >= 5000) {
    factors.push({
      code: 'HIGH_TICKET_PRICE',
      label: `High-value ticket tier (₹${maxTierPrice.toLocaleString('en-IN')})`,
      points: 15,
      detail: 'High ticket face value increases chargeback & refund exposure.',
    });
  }

  if (duplicateCount > 0) {
    factors.push({
      code: 'DUPLICATE_SIGNAL',
      label: `${duplicateCount} duplicate signal(s)`,
      points: 20,
      detail: 'Another event shares the same organizer and similar title/venue.',
    });
  }

  if (organizer.openReportsCount > 0 || organizer.refundRatePct > 10) {
    factors.push({
      code: 'PAST_ISSUES',
      label: 'Prior reports or elevated refund rate',
      points: 20,
      detail: `Open reports: ${organizer.openReportsCount}, organizer refund rate: ${organizer.refundRatePct}%`,
    });
  }

  if (event.startAt) {
    const hrsUntilStart = (new Date(event.startAt).getTime() - now.getTime()) / 3600000;
    if (hrsUntilStart >= 0 && hrsUntilStart <= 48) {
      factors.push({
        code: 'LAST_MINUTE_EVENT',
        label: `Last-minute event (${Math.round(hrsUntilStart)}h to start)`,
        points: 15,
        detail: 'Event begins within 48 hours of submission.',
      });
    }
  }

  const failedContent = checklist.find((c) => c.key === 'clean_description' && !c.passed);
  if (failedContent) {
    factors.push({
      code: 'PROHIBITED_CONTENT',
      label: 'Prohibited link/contact in description',
      points: 25,
      detail: failedContent.evidence,
    });
  }

  const failedImg = checklist.find((c) => c.key === 'image_moderation' && !c.passed);
  if (failedImg) {
    factors.push({
      code: 'IMAGE_FLAGGED',
      label: 'Poster/image moderation flag',
      points: 30,
      detail: failedImg.evidence,
    });
  }

  const score = Math.min(100, factors.reduce((s, f) => s + f.points, 0));
  const level: 'LOW' | 'MEDIUM' | 'HIGH' =
    score >= 50 ? 'HIGH' : score >= 25 ? 'MEDIUM' : 'LOW';

  return {
    score,
    level,
    requiresSeniorPermission: level === 'HIGH',
    factors,
  };
}

export function computeEventDiff(
  prev: Record<string, unknown> | null | undefined,
  curr: EventLike
): EventDiffItem[] {
  if (!prev) return [];
  const fields: Array<{ key: keyof EventLike; label: string }> = [
    { key: 'title', label: 'Event Title' },
    { key: 'subtitle', label: 'Subtitle' },
    { key: 'category', label: 'Category' },
    { key: 'city', label: 'City' },
    { key: 'venueName', label: 'Venue' },
    { key: 'address', label: 'Address' },
    { key: 'dateDisplay', label: 'Date / Time Display' },
    { key: 'minPriceInr', label: 'Starting Price (₹)' },
    { key: 'refundPolicy', label: 'Refund Policy' },
    { key: 'coverImage', label: 'Cover Poster' },
  ];

  const diffs: EventDiffItem[] = [];
  for (const f of fields) {
    const b = prev[f.key] !== undefined && prev[f.key] !== null ? String(prev[f.key]) : '';
    const a = curr[f.key] !== undefined && curr[f.key] !== null ? String(curr[f.key]) : '';
    if (b !== a) {
      diffs.push({ field: String(f.key), label: f.label, before: b || '—', after: a || '—' });
    }
  }

  const prevTiers = JSON.stringify(prev.ticketTiers ?? []);
  const currTiers = JSON.stringify(curr.ticketTiers ?? []);
  if (prevTiers !== currTiers) {
    diffs.push({
      field: 'ticketTiers',
      label: 'Ticket Tiers / Pricing',
      before: `${Array.isArray(prev.ticketTiers) ? prev.ticketTiers.length : 0} tier(s)`,
      after: `${Array.isArray(curr.ticketTiers) ? curr.ticketTiers.length : 0} tier(s)`,
    });
  }

  return diffs;
}

/**
 * Material Edit Rule:
 * Editing an already-LIVE or SCHEDULED event returns it to PENDING_APPROVAL if:
 * - title, city, venueName, address, dateDisplay, or startAt changes, OR
 * - ticket tiers are added/removed or any tier price changes by >10%.
 */
export function isMaterialEdit(
  existing: EventLike,
  patch: Partial<EventLike>
): { material: boolean; changedFields: string[] } {
  const changedFields: string[] = [];
  const checkKeys: Array<keyof EventLike> = [
    'title',
    'city',
    'venueName',
    'address',
    'dateDisplay',
  ];
  for (const k of checkKeys) {
    if (patch[k] !== undefined && String(patch[k]) !== String(existing[k] ?? '')) {
      changedFields.push(String(k));
    }
  }
  if (
    patch.startAt !== undefined &&
    String(patch.startAt || '') !== String(existing.startAt || '')
  ) {
    changedFields.push('startAt');
  }

  if (Array.isArray(patch.ticketTiers)) {
    const oldTiers = existing.ticketTiers || [];
    if (patch.ticketTiers.length !== oldTiers.length) {
      changedFields.push('ticketTiersCount');
    } else {
      for (let i = 0; i < patch.ticketTiers.length; i++) {
        const oldP = Number(oldTiers[i]?.priceInr) || 0;
        const newP = Number(patch.ticketTiers[i]?.priceInr) || 0;
        if (oldP === 0 ? newP > 0 : Math.abs(newP - oldP) / oldP > 0.1) {
          changedFields.push(`ticketTiers[${i}].priceInr`);
          break;
        }
      }
    }
  }

  return { material: changedFields.length > 0, changedFields };
}

export async function inspectEventForApproval(eventId: string) {
  const rawEvent = await prisma.event.findUnique({ where: { id: eventId } });
  if (!rawEvent) return null;
  const event = withMongoId(rawEvent);

  const [orgProfile, orgEvents, orgBookingsCount, orgRefundsCount, openReports, duplicateMatches, cfg] =
    await Promise.all([
      prisma.organizerProfile.findUnique({
        where: { userId: event.organizerPgId },
        include: { user: { select: { name: true, email: true, phone: true } } },
      }),
      prisma.event.findMany({
        where: { organizerPgId: event.organizerPgId },
        select: { id: true, title: true, status: true, ratingAvg: true, ratingCount: true },
      }),
      prisma.booking.count({
        where: { organizerPgId: event.organizerPgId, status: { in: ['CONFIRMED', 'REFUNDED'] } },
      }),
      prisma.refund.count({
        where: {
          status: 'PROCESSED',
          booking: { organizerPgId: event.organizerPgId },
        },
      }),
      prisma.moderationReport.count({
        where: {
          status: 'OPEN',
          OR: [{ targetId: event.id }, { organizerName: event.organizerName }],
        },
      }),
      prisma.event.findMany({
        where: {
          id: { not: event.id },
          organizerPgId: event.organizerPgId,
          OR: [
            { title: event.title },
            { AND: [{ venueName: event.venueName }, { dateDisplay: event.dateDisplay }] },
          ],
        },
        select: { title: true, dateDisplay: true },
        take: 5,
      }),
      prisma.platformConfig.findUnique({ where: { key: 'default' } }),
    ]);

  const liveEvents = orgEvents.filter((e) => e.status === 'LIVE');
  const rated = orgEvents.filter((e) => (e.ratingCount || 0) > 0);
  const avgRating =
    rated.length > 0
      ? Number((rated.reduce((s, e) => s + (e.ratingAvg || 0), 0) / rated.length).toFixed(1))
      : null;

  const organizerSummary: OrganizerHistorySummary = {
    kycStatus: orgProfile?.kycStatus ?? 'NONE',
    brandName: orgProfile?.brandName ?? event.organizerName,
    gstinPresent: Boolean(orgProfile?.gstin),
    panPresent: Boolean(orgProfile?.pan),
    pastEventsCount: orgEvents.filter((e) => e.id !== event.id).length,
    liveEventsCount: liveEvents.length,
    avgRating,
    totalBookings: orgBookingsCount,
    refundsCount: orgRefundsCount,
    refundRatePct:
      orgBookingsCount > 0 ? Number(((orgRefundsCount / orgBookingsCount) * 100).toFixed(1)) : 0,
    openReportsCount: openReports,
  };

  const platformConfig = {
    commissionPercent: cfg?.commissionPercent ?? 8.0,
    convenienceFeePercent: cfg?.convenienceFeePercent ?? 6.5,
    gstPercent: cfg?.gstPercent ?? 18.0,
  };

  const eventLike: EventLike = {
    ...event,
    lineup: asJsonArray(event.lineup),
    sessions: asJsonArray(event.sessions),
    ticketTiers: asJsonArray(event.ticketTiers),
  } as unknown as EventLike;

  const checklist = evaluateAutoChecklist({
    event: eventLike,
    organizer: organizerSummary,
    duplicateMatches,
    platformConfig,
    openImageReports: openReports,
  });

  const risk = computeRiskScore({
    event: eventLike,
    organizer: organizerSummary,
    checklist,
    duplicateCount: duplicateMatches.length,
  });

  const diff = computeEventDiff(
    event.previousSnapshot as Record<string, unknown> | null,
    eventLike
  );

  return {
    event,
    organizer: {
      ...organizerSummary,
      contactName: orgProfile?.user?.name ?? event.organizerName,
      contactEmail: orgProfile?.user?.email ?? null,
      contactPhone: orgProfile?.user?.phone ?? null,
    },
    checklist,
    risk,
    diff,
  };
}

import { prisma } from '../config/postgres.js';
import { withMongoId, withMongoIds } from '../utils/prismaCompat.js';

export function resolveEffectiveCommissionRate(params: {
  globalPercent: number;
  categoryCommissions?: Array<{ category?: string | null; commissionPercent?: number | null }>;
  category?: string | null;
  organizerRate?: number | null;
  customOrganizerOverride?: boolean;
}): { rate: number; source: 'ORGANIZER_OVERRIDE' | 'CATEGORY_OVERRIDE' | 'GLOBAL_DEFAULT' } {
  if (params.customOrganizerOverride && typeof params.organizerRate === 'number') {
    return { rate: params.organizerRate, source: 'ORGANIZER_OVERRIDE' };
  }
  if (params.category && Array.isArray(params.categoryCommissions)) {
    const match = params.categoryCommissions.find(
      (c) =>
        c.category &&
        c.category.toLowerCase() === params.category!.toLowerCase() &&
        typeof c.commissionPercent === 'number'
    );
    if (match && typeof match.commissionPercent === 'number') {
      return { rate: match.commissionPercent, source: 'CATEGORY_OVERRIDE' };
    }
  }
  return { rate: params.globalPercent, source: 'GLOBAL_DEFAULT' };
}

export function computeOrderFeeSnapshot(params: {
  subtotalInr: number;
  commissionPercent: number;
  convenienceFeePercent: number;
  gstPercent: number;
}) {
  const subtotal = Math.max(0, Math.round(params.subtotalInr));
  const commissionInr = Math.round((subtotal * params.commissionPercent) / 100);
  const convenienceFeeInr = subtotal > 0 ? Math.round((subtotal * params.convenienceFeePercent) / 100) : 0;
  const gstInr = convenienceFeeInr > 0 ? Math.round((convenienceFeeInr * params.gstPercent) / 100) : 0;
  return {
    subtotalInr: subtotal,
    commissionRateApplied: params.commissionPercent,
    commissionInr,
    convenienceFeeInr,
    gstInr,
    totalBeforeDiscountInr: subtotal + convenienceFeeInr + gstInr,
  };
}

export function isBannerScheduledActive(
  banner: {
    active?: boolean | null;
    startAt?: Date | string | null;
    endAt?: Date | string | null;
    city?: string | null;
    category?: string | null;
    audience?: string | null;
  },
  now = new Date(),
  filter?: { city?: string; category?: string; audience?: string }
): boolean {
  if (banner.active === false) return false;
  if (banner.startAt && new Date(banner.startAt) > now) return false;
  if (banner.endAt && new Date(banner.endAt) < now) return false;
  if (filter?.city && filter.city !== 'All' && banner.city && banner.city !== 'All' && banner.city !== filter.city) {
    return false;
  }
  if (
    filter?.category &&
    filter.category !== 'All' &&
    banner.category &&
    banner.category !== 'All' &&
    banner.category !== filter.category
  ) {
    return false;
  }
  if (
    filter?.audience &&
    banner.audience &&
    banner.audience !== 'ALL' &&
    banner.audience !== filter.audience
  ) {
    return false;
  }
  return true;
}

export function isHighImpactSettingsChange(
  body: Record<string, unknown>,
  before: Record<string, unknown> | null
): boolean {
  if (body.commissionPercent !== undefined && Number(body.commissionPercent) !== Number(before?.commissionPercent)) {
    return true;
  }
  if (
    body.convenienceFeePercent !== undefined &&
    Number(body.convenienceFeePercent) !== Number(before?.convenienceFeePercent)
  ) {
    return true;
  }
  if (body.gstPercent !== undefined && Number(body.gstPercent) !== Number(before?.gstPercent)) {
    return true;
  }
  if (
    body.highValueRefundThresholdInr !== undefined &&
    Number(body.highValueRefundThresholdInr) !== Number(before?.highValueRefundThresholdInr)
  ) {
    return true;
  }
  if (Array.isArray(body.categoryCommissions)) {
    return true;
  }
  if (body.maintenanceMode !== undefined) {
    return true;
  }
  return false;
}

export function validatePromoEligibility(params: {
  promo: {
    active: boolean;
    startsAt?: Date | null;
    expiresAt?: Date | null;
    usedCount: number;
    usageLimit: number;
    perUserLimit: number;
    minOrderInr: number;
    eventMongoId?: string | null;
    applicableCategory?: string | null;
    applicableOrganizerId?: string | null;
  };
  subtotalInr: number;
  eventId?: string;
  category?: string;
  organizerPgId?: string | null;
  userPastUsageCount?: number;
  now?: Date;
}): { valid: boolean; error?: string } {
  const now = params.now ?? new Date();
  const { promo } = params;
  if (!promo.active) return { valid: false, error: 'Promo code is inactive' };
  if (promo.startsAt && promo.startsAt > now) {
    return { valid: false, error: 'This promo code is not active yet' };
  }
  if (promo.expiresAt && promo.expiresAt < now) {
    return { valid: false, error: 'This promo code has expired' };
  }
  if (promo.usedCount >= promo.usageLimit) {
    return { valid: false, error: 'Promo code global redemption limit reached' };
  }
  if ((params.userPastUsageCount ?? 0) >= promo.perUserLimit) {
    return {
      valid: false,
      error: `Per-user promo limit (${promo.perUserLimit}) reached for this account`,
    };
  }
  if (promo.eventMongoId && params.eventId && promo.eventMongoId !== params.eventId) {
    return { valid: false, error: 'Promo code does not apply to this event' };
  }
  if (
    promo.applicableCategory &&
    params.category &&
    promo.applicableCategory.toLowerCase() !== params.category.toLowerCase()
  ) {
    return {
      valid: false,
      error: `Promo code only applies to ${promo.applicableCategory} events`,
    };
  }
  if (
    promo.applicableOrganizerId &&
    params.organizerPgId &&
    promo.applicableOrganizerId !== params.organizerPgId
  ) {
    return { valid: false, error: 'Promo code does not apply to this organizer' };
  }
  if (params.subtotalInr < promo.minOrderInr) {
    return { valid: false, error: `Minimum order of ₹${promo.minOrderInr} required` };
  }
  return { valid: true };
}

export async function getCityOrCategoryImpact(kind: 'CITY' | 'CATEGORY', name: string) {
  const where = kind === 'CITY' ? { city: name } : { category: name };
  const [totalEvents, liveEvents, matchingEvents] = await Promise.all([
    prisma.event.count({ where }),
    prisma.event.count({ where: { ...where, status: 'LIVE' } }),
    prisma.event.findMany({ where, select: { id: true } }),
  ]);
  const eventIds = matchingEvents.map((e) => e.id);
  const confirmedBookings = eventIds.length
    ? await prisma.booking.count({
        where: { eventMongoId: { in: eventIds }, status: 'CONFIRMED' },
      })
    : 0;
  return {
    kind,
    name,
    liveEvents,
    totalEvents,
    confirmedBookings,
    warning:
      liveEvents > 0 || confirmedBookings > 0
        ? `${liveEvents} live event(s) (${totalEvents} total) and ${confirmedBookings} confirmed booking(s) use this ${kind.toLowerCase()}. Deactivating hides it from new discovery while preserving existing events & bookings.`
        : `No live events currently depend on ${name}. Safe to deactivate or hide.`,
  };
}

export async function getSettingsOverview() {
  const [rawConfig, rawVersions, coupons, organizers, liveCounts] = await Promise.all([
    prisma.platformConfig.findUnique({ where: { key: 'default' } }),
    prisma.settingsVersion.findMany({
      where: { configKey: 'default' },
      orderBy: { version: 'desc' },
      take: 20,
    }),
    prisma.promoCode.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.organizerProfile.findMany({ select: { id: true, userId: true, brandName: true } }),
    prisma.event.groupBy({
      by: ['city', 'category'],
      where: { status: 'LIVE' },
      _count: { _all: true },
    }),
  ]);

  const cityLiveMap = new Map<string, number>();
  const catLiveMap = new Map<string, number>();
  for (const row of liveCounts) {
    if (row.city) cityLiveMap.set(row.city, (cityLiveMap.get(row.city) || 0) + row._count._all);
    if (row.category)
      catLiveMap.set(row.category, (catLiveMap.get(row.category) || 0) + row._count._all);
  }

  return {
    config: rawConfig ? withMongoId(rawConfig) : null,
    versions: withMongoIds(rawVersions),
    coupons,
    organizers,
    liveCounts: {
      byCity: Object.fromEntries(cityLiveMap),
      byCategory: Object.fromEntries(catLiveMap),
    },
  };
}

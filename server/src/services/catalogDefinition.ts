import type { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';
import { asJsonObject } from '../utils/prismaCompat.js';

export interface PlatformFeatureFlags {
  verifiedReviewsOnly: boolean;
  allowWalletRefunds: boolean;
  autoModerationFilter: boolean;
  strictKycPaidEvents: boolean;
  bannerAttributionTracking: boolean;
  excludeDemoData: boolean;
  ownerComplianceSignedOff: boolean;
}

export const DEFAULT_FEATURE_FLAGS: PlatformFeatureFlags = {
  verifiedReviewsOnly: true,
  allowWalletRefunds: true,
  autoModerationFilter: true,
  strictKycPaidEvents: true,
  bannerAttributionTracking: true,
  excludeDemoData: false,
  ownerComplianceSignedOff: false,
};

export function parseFeatureFlags(raw: unknown): PlatformFeatureFlags {
  const obj = asJsonObject<Partial<PlatformFeatureFlags>>(raw);
  return {
    verifiedReviewsOnly: obj?.verifiedReviewsOnly ?? DEFAULT_FEATURE_FLAGS.verifiedReviewsOnly,
    allowWalletRefunds: obj?.allowWalletRefunds ?? DEFAULT_FEATURE_FLAGS.allowWalletRefunds,
    autoModerationFilter: obj?.autoModerationFilter ?? DEFAULT_FEATURE_FLAGS.autoModerationFilter,
    strictKycPaidEvents: obj?.strictKycPaidEvents ?? DEFAULT_FEATURE_FLAGS.strictKycPaidEvents,
    bannerAttributionTracking:
      obj?.bannerAttributionTracking ?? DEFAULT_FEATURE_FLAGS.bannerAttributionTracking,
    excludeDemoData: obj?.excludeDemoData ?? DEFAULT_FEATURE_FLAGS.excludeDemoData,
    ownerComplianceSignedOff:
      obj?.ownerComplianceSignedOff ?? DEFAULT_FEATURE_FLAGS.ownerComplianceSignedOff,
  };
}

/**
 * Single source of truth determining whether `isDemo = true` seed/demo records
 * should be excluded from customer discovery, organizer stats, and admin KPIs.
 * Query override (?excludeDemo=true|false or ?includeDemo=true|false) takes precedence for admin/testing probes.
 */
export async function shouldExcludeDemoData(options?: {
  excludeDemoOverride?: unknown;
  includeDemoOverride?: unknown;
  configFlags?: unknown;
}): Promise<boolean> {
  if (options?.excludeDemoOverride === 'true' || options?.excludeDemoOverride === true) {
    return true;
  }
  if (options?.excludeDemoOverride === 'false' || options?.excludeDemoOverride === false) {
    return false;
  }
  if (options?.includeDemoOverride === 'true' || options?.includeDemoOverride === true) {
    return false;
  }
  if (options?.includeDemoOverride === 'false' || options?.includeDemoOverride === false) {
    return true;
  }

  if (options?.configFlags !== undefined) {
    return parseFeatureFlags(options.configFlags).excludeDemoData;
  }

  const cfg = await prisma.platformConfig.findUnique({
    where: { key: 'default' },
    select: { featureFlags: true },
  });
  return parseFeatureFlags(cfg?.featureFlags).excludeDemoData;
}

/**
 * Authoritative live bookable event predicate used consistently across:
 * 1. Customer discovery (/api/events, /api/events/meta, /api/events/suggestions, sitemap)
 * 2. Organizer live counts (/api/organizer/dashboard)
 * 3. Admin inventory KPIs & approvals (/api/admin/dashboard, /api/admin/approvals)
 */
export function isEventLiveBookable(
  ev: { status: string; startAt?: Date | string | null; isDemo?: boolean | null },
  now = new Date(),
  excludeDemo = false
): boolean {
  if (ev.status !== 'LIVE') return false;
  if (excludeDemo && ev.isDemo) return false;
  if (ev.startAt) {
    const startMs = new Date(ev.startAt).getTime();
    if (Number.isFinite(startMs) && startMs <= now.getTime()) return false;
  }
  return true;
}

/**
 * Authoritative Prisma `Event` where filter for live bookable customer catalogue
 * and cross-surface inventory counts.
 */
export function buildLiveEventWhere(options?: {
  now?: Date;
  includeEnded?: boolean;
  excludeDemo?: boolean;
  city?: string;
  category?: string;
  organizerPgId?: string;
}): Prisma.EventWhereInput {
  const now = options?.now ?? new Date();
  const where: Prisma.EventWhereInput = {
    status: 'LIVE',
  };

  if (options?.excludeDemo) {
    where.isDemo = false;
  }
  if (options?.city && options.city !== 'All') {
    where.city = options.city;
  }
  if (options?.category && options.category !== 'All') {
    where.category = options.category;
  }
  if (options?.organizerPgId && options.organizerPgId !== 'All') {
    where.organizerPgId = options.organizerPgId;
  }
  if (!options?.includeEnded) {
    where.OR = [{ startAt: null }, { startAt: { gt: now } }];
  }

  return where;
}

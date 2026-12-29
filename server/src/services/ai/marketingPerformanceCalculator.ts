// AI 6 – Marketing Performance & Attribution Calculator
// Pure deterministic TypeScript — zero DB/LLM calls, zero PII, zero fabricated metrics.

export interface MarketingBookingInput {
  id: string;
  eventMongoId: string;
  status: 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REFUNDED';
  subtotalInr: number;
  discountInr: number;
  promoCode: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  bannerSlot: string | null;
  isDemo: boolean;
  ticketCount: number;
  createdAt: Date;
}

export interface MarketingAnalyticsEventInput {
  stage: string;
  eventId: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  bannerSlot: string | null;
  isDemo: boolean;
}

export interface MarketingPromoInput {
  code: string;
  eventMongoId: string | null;
  discountType: 'PERCENT' | 'FLAT';
  discountValue: number;
  usedCount: number;
  usageLimit: number;
  active: boolean;
  expiresAt: Date | null;
}

export interface ChannelAttributionRow {
  source: string;
  isUntracked: boolean;
  viewsCount: number;
  confirmedBookingsCount: number;
  confirmedTicketsSold: number;
  grossRevenueInr: number;
  discountGivenInr: number;
  conversionPct: number | null;
  shareOfBookingsPct: number;
}

export interface CampaignAttributionRow {
  campaign: string;
  source: string;
  confirmedBookingsCount: number;
  confirmedTicketsSold: number;
  grossRevenueInr: number;
  viewsCount: number;
  conversionPct: number | null;
}

export interface PromoPerformanceRow {
  code: string;
  discountLabel: string;
  active: boolean;
  usedCount: number;
  usageLimit: number;
  confirmedBookingsCount: number;
  grossRevenueInr: number;
  discountGivenInr: number;
}

export interface MarketingPerformanceSummary {
  generatedAt: string;
  hasBookingData: boolean;
  hasAttributionData: boolean;
  demoMode: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  totals: {
    confirmedBookingsCount: number;
    confirmedTicketsSold: number;
    grossRevenueInr: number;
    totalDiscountInr: number;
    trackedBookingsCount: number;
    untrackedBookingsCount: number;
    totalViewsCount: number | null;
    overallConversionPct: number | null;
  };
  channels: ChannelAttributionRow[];
  campaigns: CampaignAttributionRow[];
  bannerSlots: Array<{ slot: string; viewsCount: number; confirmedBookingsCount: number; grossRevenueInr: number }>;
  promos: PromoPerformanceRow[];
  topChannel: string | null;
  limitations: string[];
}

function normalizeLabel(val: string | null | undefined, fallback: string): string {
  const clean = String(val || '').trim();
  return clean ? clean.slice(0, 80) : fallback;
}

export function computeMarketingPerformance(params: {
  bookings: MarketingBookingInput[];
  analyticsEvents: MarketingAnalyticsEventInput[];
  promos: MarketingPromoInput[];
  demoMeta: {
    excludeDemoApplied: boolean;
    hasRealRecords: boolean;
    hasDemoRecords: boolean;
    demoRecordsExcludedCount: number;
  };
  now?: Date;
}): MarketingPerformanceSummary {
  const now = params.now ?? new Date();

  // Deduplicate bookings strictly by id
  const bookingMap = new Map<string, MarketingBookingInput>();
  for (const b of params.bookings) {
    if (!bookingMap.has(b.id)) bookingMap.set(b.id, b);
  }
  const confirmed = Array.from(bookingMap.values()).filter((b) => b.status === 'CONFIRMED');

  const channelMap = new Map<
    string,
    { source: string; isUntracked: boolean; views: number; bookings: number; tickets: number; gross: number; discount: number }
  >();
  const campaignMap = new Map<
    string,
    { campaign: string; source: string; views: number; bookings: number; tickets: number; gross: number }
  >();
  const slotMap = new Map<
    string,
    { slot: string; views: number; bookings: number; gross: number }
  >();
  const promoUsageMap = new Map<string, { bookings: number; gross: number; discount: number }>();

  let totalViews = 0;
  for (const ae of params.analyticsEvents) {
    const st = String(ae.stage || '').toUpperCase();
    const isView = st === 'VIEW' || st === 'EVENT_VIEW' || st === 'PAGE_VIEW';
    if (!isView) continue;
    totalViews += 1;

    const rawSource = String(ae.utmSource || '').trim();
    const source = rawSource ? rawSource.slice(0, 80) : 'Direct / Untracked';
    const isUntracked = !rawSource || source.toLowerCase() === 'direct';
    const sk = source.toLowerCase();
    const cRec = channelMap.get(sk) || {
      source,
      isUntracked,
      views: 0,
      bookings: 0,
      tickets: 0,
      gross: 0,
      discount: 0,
    };
    cRec.views += 1;
    channelMap.set(sk, cRec);

    if (ae.utmCampaign && ae.utmCampaign.trim()) {
      const camp = ae.utmCampaign.trim().slice(0, 80);
      const ck = `${camp.toLowerCase()}|${sk}`;
      const campRec = campaignMap.get(ck) || {
        campaign: camp,
        source,
        views: 0,
        bookings: 0,
        tickets: 0,
        gross: 0,
      };
      campRec.views += 1;
      campaignMap.set(ck, campRec);
    }

    if (ae.bannerSlot && ae.bannerSlot.trim()) {
      const slot = ae.bannerSlot.trim().slice(0, 60);
      const slk = slot.toLowerCase();
      const sRec = slotMap.get(slk) || { slot, views: 0, bookings: 0, gross: 0 };
      sRec.views += 1;
      slotMap.set(slk, sRec);
    }
  }

  let confirmedTicketsSold = 0;
  let grossRevenueInr = 0;
  let totalDiscountInr = 0;
  let trackedBookingsCount = 0;
  let untrackedBookingsCount = 0;

  for (const b of confirmed) {
    const sub = Math.max(0, Math.round(Number(b.subtotalInr) || 0));
    const disc = Math.max(0, Math.round(Number(b.discountInr) || 0));
    const tks = Math.max(0, Math.round(Number(b.ticketCount) || 0));

    confirmedTicketsSold += tks;
    grossRevenueInr += sub;
    totalDiscountInr += disc;

    const rawSource = String(b.utmSource || '').trim();
    const isUntracked = !rawSource;
    if (isUntracked) untrackedBookingsCount += 1;
    else trackedBookingsCount += 1;

    const source = normalizeLabel(b.utmSource, 'Direct / Untracked');
    const sk = source.toLowerCase();
    const cRec = channelMap.get(sk) || {
      source,
      isUntracked,
      views: 0,
      bookings: 0,
      tickets: 0,
      gross: 0,
      discount: 0,
    };
    cRec.bookings += 1;
    cRec.tickets += tks;
    cRec.gross += sub;
    cRec.discount += disc;
    channelMap.set(sk, cRec);

    if (b.utmCampaign && b.utmCampaign.trim()) {
      const camp = b.utmCampaign.trim().slice(0, 80);
      const ck = `${camp.toLowerCase()}|${sk}`;
      const campRec = campaignMap.get(ck) || {
        campaign: camp,
        source,
        views: 0,
        bookings: 0,
        tickets: 0,
        gross: 0,
      };
      campRec.bookings += 1;
      campRec.tickets += tks;
      campRec.gross += sub;
      campaignMap.set(ck, campRec);
    }

    if (b.bannerSlot && b.bannerSlot.trim()) {
      const slot = b.bannerSlot.trim().slice(0, 60);
      const slk = slot.toLowerCase();
      const sRec = slotMap.get(slk) || { slot, views: 0, bookings: 0, gross: 0 };
      sRec.bookings += 1;
      sRec.gross += sub;
      slotMap.set(slk, sRec);
    }

    if (b.promoCode && b.promoCode.trim()) {
      const pk = b.promoCode.trim().toUpperCase();
      const pRec = promoUsageMap.get(pk) || { bookings: 0, gross: 0, discount: 0 };
      pRec.bookings += 1;
      pRec.gross += sub;
      pRec.discount += disc;
      promoUsageMap.set(pk, pRec);
    }
  }

  const confirmedBookingsCount = confirmed.length;
  const channels: ChannelAttributionRow[] = Array.from(channelMap.values())
    .map((c) => ({
      source: c.source,
      isUntracked: c.isUntracked,
      viewsCount: c.views,
      confirmedBookingsCount: c.bookings,
      confirmedTicketsSold: c.tickets,
      grossRevenueInr: c.gross,
      discountGivenInr: c.discount,
      conversionPct: c.views > 0 ? Number(Math.min(100, (c.bookings / c.views) * 100).toFixed(2)) : null,
      shareOfBookingsPct:
        confirmedBookingsCount > 0
          ? Number(((c.bookings / confirmedBookingsCount) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.grossRevenueInr - a.grossRevenueInr || b.confirmedBookingsCount - a.confirmedBookingsCount);

  const campaigns: CampaignAttributionRow[] = Array.from(campaignMap.values())
    .map((c) => ({
      campaign: c.campaign,
      source: c.source,
      confirmedBookingsCount: c.bookings,
      confirmedTicketsSold: c.tickets,
      grossRevenueInr: c.gross,
      viewsCount: c.views,
      conversionPct: c.views > 0 ? Number(Math.min(100, (c.bookings / c.views) * 100).toFixed(2)) : null,
    }))
    .sort((a, b) => b.grossRevenueInr - a.grossRevenueInr);

  const bannerSlots = Array.from(slotMap.values())
    .map((s) => ({
      slot: s.slot,
      viewsCount: s.views,
      confirmedBookingsCount: s.bookings,
      grossRevenueInr: s.gross,
    }))
    .sort((a, b) => b.grossRevenueInr - a.grossRevenueInr);

  const promos: PromoPerformanceRow[] = params.promos.map((p) => {
    const key = p.code.trim().toUpperCase();
    const usage = promoUsageMap.get(key) || { bookings: 0, gross: 0, discount: 0 };
    return {
      code: key,
      discountLabel: p.discountType === 'PERCENT' ? `${p.discountValue}% off` : `₹${p.discountValue} off`,
      active: p.active,
      usedCount: p.usedCount,
      usageLimit: p.usageLimit,
      confirmedBookingsCount: usage.bookings,
      grossRevenueInr: usage.gross,
      discountGivenInr: usage.discount,
    };
  });

  const trackedChannels = channels.filter((c) => !c.isUntracked && c.confirmedBookingsCount > 0);
  const topChannel = trackedChannels.length > 0 ? trackedChannels[0].source : null;

  const limitations: string[] = [
    'External ad spend, impressions, CTR, and ROAS (Meta/Google Ads) are not connected; metrics reflect on-platform attribution only.',
  ];
  if (untrackedBookingsCount > 0) {
    limitations.push(
      `${untrackedBookingsCount} confirmed booking(s) lack UTM tags and are grouped under "Direct / Untracked".`
    );
  }
  if (totalViews === 0) {
    limitations.push('No page-view analytics events found for conversion rate calculation.');
  }
  if (params.demoMeta.hasDemoRecords && !params.demoMeta.excludeDemoApplied) {
    limitations.push('Demo records are included because demo exclusion is disabled.');
  }

  return {
    generatedAt: now.toISOString(),
    hasBookingData: confirmedBookingsCount > 0,
    hasAttributionData: trackedBookingsCount > 0 || campaigns.length > 0 || totalViews > 0,
    demoMode: params.demoMeta,
    totals: {
      confirmedBookingsCount,
      confirmedTicketsSold,
      grossRevenueInr,
      totalDiscountInr,
      trackedBookingsCount,
      untrackedBookingsCount,
      totalViewsCount: totalViews > 0 ? totalViews : null,
      overallConversionPct:
        totalViews > 0 ? Number(Math.min(100, (confirmedBookingsCount / totalViews) * 100).toFixed(2)) : null,
    },
    channels,
    campaigns,
    bannerSlots,
    promos,
    topChannel,
    limitations,
  };
}

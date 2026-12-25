import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';
import { authenticate, optionalAuth, type AuthRequest } from '../middleware/auth.js';
import { isBannerScheduledActive, computeOrderFeeSnapshot } from '../services/settingsService.js';
import { asJsonArray, asJsonObject, withMongoId, withMongoIds } from '../utils/prismaCompat.js';
import {
  buildLiveEventWhere,
  isEventLiveBookable,
  shouldExcludeDemoData,
} from '../services/catalogDefinition.js';
import { deriveAnonymousVisitorId, recordFunnelEvent } from '../services/funnelService.js';
import { buildHomeInsights } from '../services/homeInsightsService.js';
import { parseNaturalSearchQuery } from '../utils/searchParser.js';

const router = Router();

interface TierShape {
  tierId: string;
  name: string;
  description?: string;
  priceInr: number;
  originalPriceInr?: number;
  capacity: number;
  sold: number;
  perks?: string[];
  status?: string;
  saleWindow?: string;
}

function hydrateTicketTiers(
  ticketTiers: unknown,
  feeCfg: { commissionPercent: number; convenienceFeePercent: number; gstPercent: number }
) {
  return asJsonArray<TierShape>(ticketTiers).map((t) => {
    const cap = Number(t.capacity) || 0;
    const sold = Number(t.sold) || 0;
    const remaining = Math.max(0, cap - sold);
    const priceInr = Number(t.priceInr) || 0;
    const snap =
      priceInr > 0
        ? computeOrderFeeSnapshot({
            subtotalInr: priceInr,
            commissionPercent: feeCfg.commissionPercent,
            convenienceFeePercent: feeCfg.convenienceFeePercent,
            gstPercent: feeCfg.gstPercent,
          })
        : { convenienceFeeInr: 0, gstInr: 0, totalBeforeDiscountInr: 0 };
    return {
      ...t,
      remaining,
      convenienceFeeInr: snap.convenienceFeeInr,
      gstInr: snap.gstInr,
      allInPriceInr: snap.totalBeforeDiscountInr,
      status: remaining <= 0 ? 'SOLD_OUT' : t.status || 'AVAILABLE',
    };
  });
}

function computeRemainingCapacity(ticketTiers: unknown): number {
  const tiers = asJsonArray<{ capacity?: number; sold?: number }>(ticketTiers);
  return tiers.reduce((sum, t) => sum + Math.max(0, (Number(t.capacity) || 0) - (Number(t.sold) || 0)), 0);
}

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

function istDayStartUtc(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day) - IST_OFFSET_MS);
}

export function resolveDateFilterWindow(preset?: string, dateFrom?: string, dateTo?: string): { gte: Date; lte: Date } | null {
  if (dateFrom || dateTo) {
    const gte = dateFrom ? new Date(`${dateFrom}T00:00:00+05:30`) : new Date(0);
    const lte = dateTo ? new Date(`${dateTo}T23:59:59.999+05:30`) : new Date('2099-12-31T23:59:59+05:30');
    if (!Number.isNaN(gte.getTime()) && !Number.isNaN(lte.getTime())) {
      return { gte, lte };
    }
  }
  if (!preset) return null;
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();
  const dow = istNow.getUTCDay(); // 0=Sun .. 6=Sat

  if (preset === 'TODAY' || preset === 'TONIGHT') {
    const gte = istDayStartUtc(y, m, d);
    return { gte, lte: new Date(gte.getTime() + 86400000 - 1) };
  }
  if (preset === 'TOMORROW') {
    const gte = istDayStartUtc(y, m, d + 1);
    return { gte, lte: new Date(gte.getTime() + 86400000 - 1) };
  }
  if (preset === 'THIS_WEEKEND') {
    const daysToSat = dow === 6 ? 0 : dow === 0 ? -1 : 6 - dow;
    const satStart = istDayStartUtc(y, m, d + daysToSat);
    const sunEnd = new Date(istDayStartUtc(y, m, d + daysToSat + 2).getTime() - 1);
    return { gte: new Date(Math.max(Date.now(), satStart.getTime())), lte: sunEnd };
  }
  if (preset === 'THIS_MONTH') {
    const gte = istDayStartUtc(y, m, d);
    const monthEnd = new Date(istDayStartUtc(y, m + 1, 1).getTime() - 1);
    return { gte, lte: monthEnd };
  }
  return null;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function matchesFuzzyQuery(ev: {
  title: string;
  subtitle?: string;
  category: string;
  venueName: string;
  neighborhood?: string;
  city: string;
  organizerName: string;
}, query: string): boolean {
  const qLower = query.trim().toLowerCase();
  if (qLower.length < 3) return false;
  const haystack = `${ev.title} ${ev.category} ${ev.venueName} ${ev.neighborhood || ''} ${ev.city} ${ev.organizerName}`.toLowerCase();
  if (haystack.includes(qLower)) return true;
  const words = haystack.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const qWords = qLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (qWords.length === 0) return false;
  const maxDist = qLower.length <= 4 ? 1 : 2;
  return qWords.every((qw) =>
    words.some((w) => w.startsWith(qw) || levenshtein(qw, w) <= maxDist)
  );
}

router.get('/meta', async (req, res, next) => {
  try {
    const now = new Date();
    const config = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
    const excludeDemo = await shouldExcludeDemoData({
      excludeDemoOverride: req.query.excludeDemo,
      includeDemoOverride: req.query.includeDemo,
      configFlags: config?.featureFlags,
    });
    const liveEvents = await prisma.event.findMany({
      where: buildLiveEventWhere({ now, excludeDemo }),
      select: { city: true, category: true },
    });

    const cityCountMap = new Map<string, number>();
    const categoryCountMap = new Map<string, number>();
    for (const ev of liveEvents) {
      cityCountMap.set(ev.city, (cityCountMap.get(ev.city) || 0) + 1);
      categoryCountMap.set(ev.category, (categoryCountMap.get(ev.category) || 0) + 1);
    }

    const filterCity = typeof req.query.city === 'string' ? req.query.city : undefined;
    const filterCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
    const filterAudience = typeof req.query.audience === 'string' ? req.query.audience : undefined;

    const cities = asJsonArray<{
      name?: string;
      launchState?: string;
      active?: boolean;
      displayOrder?: number;
      eventCount?: number;
    }>(config?.activeCities)
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
      .map((c) => ({
        ...c,
        eventCount: c.name ? cityCountMap.get(c.name) ?? 0 : 0,
      }));

    const categories = asJsonArray<{
      name?: string;
      launchState?: string;
      active?: boolean;
      displayOrder?: number;
      count?: number;
    }>(config?.activeCategories)
      .filter((c) => c.launchState !== 'HIDDEN' && c.active !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
      .map((c) => ({
        ...c,
        count: c.name ? categoryCountMap.get(c.name) ?? 0 : 0,
      }));

    const featuredBanners = asJsonArray<{
      active?: boolean | null;
      startAt?: Date | string | null;
      endAt?: Date | string | null;
      city?: string | null;
      category?: string | null;
      audience?: string | null;
      displayOrder?: number;
    }>(config?.featuredBannerSlots)
      .filter((b) =>
        isBannerScheduledActive(b, now, {
          city: filterCity,
          category: filterCategory,
          audience: filterAudience,
        })
      )
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

    const announcementBar = asJsonObject<{
      active?: boolean;
      startAt?: string;
      endAt?: string;
    }>(config?.announcementBar);

    const announcementActive =
      Boolean(announcementBar?.active) &&
      (!announcementBar?.startAt || new Date(announcementBar.startAt) <= now) &&
      (!announcementBar?.endAt || new Date(announcementBar.endAt) >= now);

    const cmsPages = asJsonArray<{ slug?: string; title?: string; body?: string }>(config?.cmsPages);

    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({
      cities,
      categories,
      totalLiveEvents: liveEvents.length,
      counts: {
        totalLiveBookable: liveEvents.length,
        byCity: Object.fromEntries(cityCountMap),
        byCategory: Object.fromEntries(categoryCountMap),
        excludeDemoApplied: excludeDemo,
      },
      featuredBanners,
      announcementBar: announcementActive ? announcementBar : null,
      featureFlags: config?.featureFlags ?? null,
      maintenanceMode: config?.maintenanceMode ?? { enabled: false },
      cmsPages: cmsPages.map((p) => ({ slug: p.slug, title: p.title, body: p.body })),
      commissionPercent: config?.commissionPercent ?? 8.0,
      convenienceFeePercent: config?.convenienceFeePercent ?? 6.5,
      gstPercent: config?.gstPercent ?? 18.0,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/home-insights', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const insights = await buildHomeInsights({
      userId: req.user?.id ?? null,
      excludeDemoOverride: req.query.excludeDemo,
      includeDemoOverride: req.query.includeDemo,
    });
    // Public snapshot is cached in-memory server-side; prevent stale guest responses after login/logout
    res.set('Cache-Control', 'no-store');
    res.set('Vary', 'Authorization');
    res.json(insights);
  } catch (err) {
    next(err);
  }
});

router.post('/alerts', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const email = String(req.body?.email || req.user?.email || '')
      .trim()
      .toLowerCase();
    const alertCity = req.body?.city ? String(req.body.city).trim() : 'All';
    const category = req.body?.category ? String(req.body.category).trim() : null;
    const mood = req.body?.mood ? String(req.body.mood).trim() : null;
    const queryText = req.body?.queryText ? String(req.body.queryText).trim().slice(0, 120) : null;
    const rawMax = req.body?.maxPriceInr !== undefined && req.body?.maxPriceInr !== '' ? Number(req.body.maxPriceInr) : null;
    const maxPriceInr = rawMax !== null && Number.isFinite(rawMax) && rawMax >= 0 ? Math.round(rawMax) : null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid email address is required for event alerts' });
      return;
    }

    const existingAlert = await prisma.savedSearchAlert.findFirst({
      where: {
        email,
        city: alertCity,
        category,
        mood,
        maxPriceInr,
      },
    });
    const alert =
      existingAlert ??
      (await prisma.savedSearchAlert.create({
        data: {
          userId: req.user?.id ?? null,
          email,
          city: alertCity,
          category,
          mood,
          queryText,
          maxPriceInr,
        },
      }));

    res.status(existingAlert ? 200 : 201).json({
      saved: true,
      deduplicated: Boolean(existingAlert),
      alert: {
        id: alert.id,
        city: alert.city,
        category: alert.category,
        mood: alert.mood,
        maxPriceInr: alert.maxPriceInr,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/alerts/my', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const email = req.user!.email.toLowerCase();
    const alerts = await prisma.savedSearchAlert.findMany({
      where: {
        OR: [{ userId: req.user!.id }, { email }],
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    res.json({ alerts });
  } catch (err) {
    next(err);
  }
});

router.delete('/alerts/:id', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const alertId = String(req.params.id);
    const email = req.user!.email.toLowerCase();
    const existing = await prisma.savedSearchAlert.findUnique({ where: { id: alertId } });
    if (!existing) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    if (existing.userId !== req.user!.id && existing.email !== email) {
      res.status(403).json({ error: 'Not authorized to remove this alert' });
      return;
    }
    await prisma.savedSearchAlert.delete({ where: { id: alertId } });
    res.json({ deleted: true, id: alertId });
  } catch (err) {
    next(err);
  }
});

function xmlEscape(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function buildSitemapXml(origin: string): Promise<string> {
  const base = origin.replace(/\/+$/, '');
  const now = new Date();
  const cfg = await prisma.platformConfig
    .findUnique({
      where: { key: 'default' },
      select: { activeCities: true, activeCategories: true, featureFlags: true },
    })
    .catch(() => null);
  const excludeDemo = await shouldExcludeDemoData({ configFlags: cfg?.featureFlags });
  const liveEvents = await prisma.event.findMany({
    where: buildLiveEventWhere({ now, excludeDemo }),
    select: { slug: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
    take: 250,
  });

  const staticPaths = [
    { path: '/', priority: '1.0', changefreq: 'daily' },
    { path: '/explore', priority: '0.9', changefreq: 'daily' },
    { path: '/categories', priority: '0.8', changefreq: 'weekly' },
    { path: '/map', priority: '0.8', changefreq: 'daily' },
    { path: '/reviews', priority: '0.7', changefreq: 'weekly' },
    { path: '/for-organizers', priority: '0.7', changefreq: 'weekly' },
    { path: '/about', priority: '0.5', changefreq: 'monthly' },
    { path: '/contact', priority: '0.5', changefreq: 'monthly' },
    { path: '/help', priority: '0.6', changefreq: 'monthly' },
    { path: '/terms', priority: '0.4', changefreq: 'monthly' },
    { path: '/privacy', priority: '0.4', changefreq: 'monthly' },
    { path: '/refund-policy', priority: '0.4', changefreq: 'monthly' },
  ];

  const cities = asJsonArray<{ name?: string; active?: boolean; launchState?: string }>(cfg?.activeCities)
    .filter((c) => c.name && c.launchState !== 'HIDDEN' && c.active !== false)
    .map((c) => `/explore?city=${encodeURIComponent(c.name!)}`);
  const cats = asJsonArray<{ name?: string; active?: boolean; launchState?: string }>(cfg?.activeCategories)
    .filter((c) => c.name && c.launchState !== 'HIDDEN' && c.active !== false)
    .map((c) => `/explore?category=${encodeURIComponent(c.name!)}`);

  const urls: string[] = [];
  for (const s of staticPaths) {
    urls.push(
      `  <url><loc>${xmlEscape(`${base}${s.path}`)}</loc><changefreq>${s.changefreq}</changefreq><priority>${s.priority}</priority></url>`
    );
  }
  for (const p of [...cities, ...cats]) {
    urls.push(
      `  <url><loc>${xmlEscape(`${base}${p}`)}</loc><changefreq>daily</changefreq><priority>0.7</priority></url>`
    );
  }
  for (const ev of liveEvents) {
    urls.push(
      `  <url><loc>${xmlEscape(`${base}/events/${ev.slug}`)}</loc><lastmod>${ev.updatedAt.toISOString()}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
}

router.get('/sitemap.xml', async (req, res, next) => {
  try {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('x-forwarded-host') || req.get('host') || 'eventghuru.in';
    const xml = await buildSitemapXml(`${proto}://${host}`);
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=900');
    res.send(xml);
  } catch (err) {
    next(err);
  }
});

router.get('/suggestions', async (req, res, next) => {
  try {
    const qRaw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const cityRaw = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const now = new Date();
    const excludeDemo = await shouldExcludeDemoData({
      excludeDemoOverride: req.query.excludeDemo,
      includeDemoOverride: req.query.includeDemo,
    });
    const where: Prisma.EventWhereInput = buildLiveEventWhere({
      now,
      excludeDemo,
      city: cityRaw,
    });

    const candidates = await prisma.event.findMany({
      where,
      select: {
        id: true,
        slug: true,
        title: true,
        category: true,
        city: true,
        venueName: true,
        neighborhood: true,
        organizerName: true,
        minPriceInr: true,
        featured: true,
        trending: true,
      },
      orderBy: [{ featured: 'desc' }, { ratingCount: 'desc' }],
      take: 40,
    });

    const trending = candidates
      .filter((e) => e.featured || e.trending)
      .slice(0, 5)
      .map((e) => ({ id: e.id, slug: e.slug, title: e.title, category: e.category, city: e.city }));

    if (!qRaw) {
      const topCategories = Array.from(new Set(candidates.map((c) => c.category))).slice(0, 5);
      res.json({ suggestions: candidates.slice(0, 5), categories: topCategories, trending });
      return;
    }

    const qLower = qRaw.toLowerCase();
    const parsedIntent = parseNaturalSearchQuery(qRaw);
    let matched = candidates.filter((e) =>
      `${e.title} ${e.category} ${e.venueName} ${e.neighborhood} ${e.city} ${e.organizerName}`
        .toLowerCase()
        .includes(qLower)
    );
    let typoCorrected = false;
    if (matched.length === 0 && parsedIntent.hasStructuredIntent) {
      matched = candidates.filter((e) => {
        if (parsedIntent.city && e.city !== parsedIntent.city) return false;
        if (parsedIntent.category && e.category !== parsedIntent.category) return false;
        if (parsedIntent.freeOnly && e.minPriceInr > 0) return false;
        if (parsedIntent.priceMax !== undefined) {
          if (parsedIntent.priceMaxStrict ? e.minPriceInr >= parsedIntent.priceMax : e.minPriceInr > parsedIntent.priceMax) {
            return false;
          }
        }
        if (parsedIntent.cleanKeyword) {
          const hay = `${e.title} ${e.venueName} ${e.neighborhood} ${e.organizerName}`.toLowerCase();
          return hay.includes(parsedIntent.cleanKeyword.toLowerCase());
        }
        return true;
      });
    }
    if (matched.length === 0 && qRaw.length >= 3) {
      matched = candidates.filter((e) => matchesFuzzyQuery(e, qRaw));
      typoCorrected = matched.length > 0;
    }

    const categories = Array.from(
      new Set(
        candidates
          .map((c) => c.category)
          .filter((cat) => cat.toLowerCase().includes(qLower) || (qLower.length >= 3 && levenshtein(qLower, cat.toLowerCase()) <= 2))
      )
    ).slice(0, 4);

    const venues = Array.from(
      new Set(
        matched
          .filter((e) => e.venueName.toLowerCase().includes(qLower) || matched.length <= 4)
          .map((e) => `${e.venueName}, ${e.city}`)
      )
    ).slice(0, 4);

    const organizers = Array.from(
      new Set(
        matched
          .filter((e) => e.organizerName.toLowerCase().includes(qLower) || matched.length <= 4)
          .map((e) => e.organizerName)
      )
    ).slice(0, 4);

    res.json({
      suggestions: matched.slice(0, 6),
      categories,
      venues,
      organizers,
      trending,
      typoCorrected,
      parsedIntent: parsedIntent.hasStructuredIntent ? parsedIntent : null,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const {
      city,
      cities,
      category,
      q,
      mood,
      timeBucket,
      dateFrom,
      dateTo,
      priceMax,
      allInPriceMax,
      priceMaxStrict,
      freeOnly,
      verifiedOnly,
      featured,
      trending,
      includeEnded,
      excludeDemo: excludeDemoQ,
      includeDemo: includeDemoQ,
      userLat,
      userLng,
      radiusKm,
      sort = 'popular',
      limit = '50',
    } = req.query;

    const now = new Date();
    const cfgForFlag = await prisma.platformConfig.findUnique({
      where: { key: 'default' },
      select: { featureFlags: true },
    });
    const excludeDemo = await shouldExcludeDemoData({
      excludeDemoOverride: excludeDemoQ,
      includeDemoOverride: includeDemoQ,
      configFlags: cfgForFlag?.featureFlags,
    });
    const where: Prisma.EventWhereInput = {
      status: 'LIVE',
      ...(excludeDemo ? { isDemo: false } : {}),
    };
    const andClauses: Prisma.EventWhereInput[] = [];
    if (includeEnded !== 'true') {
      andClauses.push({ OR: [{ startAt: null }, { startAt: { gt: now } }] });
    }

    const parsedCities =
      typeof cities === 'string' && cities.trim()
        ? cities
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s && s !== 'All')
        : [];
    if (parsedCities.length > 0) {
      where.city = { in: parsedCities };
    } else if (city && city !== 'All') {
      where.city = String(city);
    }
    if (category && category !== 'All') {
      where.category = String(category);
    }
    if (mood) {
      where.moodTags = { has: String(mood) };
    }
    if (verifiedOnly === 'true') {
      where.organizerVerified = true;
    }

    const dateFromStr = typeof dateFrom === 'string' && dateFrom ? dateFrom : undefined;
    const dateToStr = typeof dateTo === 'string' && dateTo ? dateTo : undefined;
    const bucketStr = typeof timeBucket === 'string' && timeBucket ? timeBucket : undefined;
    const dateWindow = resolveDateFilterWindow(bucketStr, dateFromStr, dateToStr);

    if (dateFromStr || dateToStr) {
      if (dateWindow) {
        andClauses.push({ startAt: { gte: dateWindow.gte, lte: dateWindow.lte } });
      }
    } else if (bucketStr && bucketStr !== 'ALL') {
      const legacyBucket = bucketStr === 'TODAY' ? 'TONIGHT' : bucketStr;
      if (dateWindow) {
        andClauses.push({
          OR: [
            { startAt: { gte: dateWindow.gte, lte: dateWindow.lte } },
            { timeBucket: legacyBucket },
          ],
        });
      } else {
        where.timeBucket = legacyBucket;
      }
    }

    if (freeOnly === 'true') {
      where.minPriceInr = 0;
    } else if (priceMax) {
      const cap = Number(priceMax);
      if (Number.isFinite(cap)) {
        where.minPriceInr = priceMaxStrict === 'true' ? { lt: cap } : { lte: cap };
      }
    }
    if (featured === 'true') {
      where.featured = true;
    }
    if (trending === 'true') {
      where.trending = true;
    }

    const baseWhere: Prisma.EventWhereInput = {
      ...where,
      ...(andClauses.length > 0 ? { AND: [...andClauses] } : {}),
    };

    const qStr = typeof q === 'string' ? q.trim() : '';
    if (qStr) {
      andClauses.push({
        OR: [
          { title: { contains: qStr, mode: 'insensitive' } },
          { subtitle: { contains: qStr, mode: 'insensitive' } },
          { category: { contains: qStr, mode: 'insensitive' } },
          { venueName: { contains: qStr, mode: 'insensitive' } },
          { neighborhood: { contains: qStr, mode: 'insensitive' } },
          { city: { contains: qStr, mode: 'insensitive' } },
          { organizerName: { contains: qStr, mode: 'insensitive' } },
        ],
      });
    }
    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    let orderBy: Prisma.EventOrderByWithRelationInput = { ratingCount: 'desc' };
    if (sort === 'price_asc') orderBy = { minPriceInr: 'asc' };
    if (sort === 'price_desc') orderBy = { minPriceInr: 'desc' };
    if (sort === 'rating') orderBy = { ratingAvg: 'desc' };
    if (sort === 'newest') orderBy = { createdAt: 'desc' };
    if (sort === 'soonest') orderBy = { startAt: 'asc' };

    let [rawEvents, cfg] = await Promise.all([
      prisma.event.findMany({
        where,
        orderBy,
        take: Math.min(Number(limit) || 50, 100),
      }),
      prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { commissionPercent: true, convenienceFeePercent: true, gstPercent: true },
      }),
    ]);

    let typoCorrectedFrom: string | null = null;
    if (qStr && qStr.length >= 3 && rawEvents.length === 0) {
      const candidates = await prisma.event.findMany({
        where: baseWhere,
        orderBy,
        take: 60,
      });
      const fuzzy = candidates.filter((ev) => matchesFuzzyQuery(ev, qStr));
      if (fuzzy.length > 0) {
        rawEvents = fuzzy;
        typoCorrectedFrom = qStr;
      } else {
        const parsed = parseNaturalSearchQuery(qStr);
        if (parsed.hasStructuredIntent) {
          const nlpWhere = buildLiveEventWhere({
            now,
            excludeDemo,
            city: parsed.city || (city && city !== 'All' ? String(city) : undefined),
            category: parsed.category || (category && category !== 'All' ? String(category) : undefined),
          });
          const nlpRows = await prisma.event.findMany({
            where: nlpWhere,
            orderBy,
            take: 60,
          });
          const filteredNlp = nlpRows.filter((ev) => {
            if (parsed.freeOnly && ev.minPriceInr > 0) return false;
            if (parsed.priceMax !== undefined) {
              if (parsed.priceMaxStrict ? ev.minPriceInr >= parsed.priceMax : ev.minPriceInr > parsed.priceMax) {
                return false;
              }
            }
            if (parsed.mood && !ev.moodTags.includes(parsed.mood)) return false;
            if (parsed.cleanKeyword) {
              const hay = `${ev.title} ${ev.subtitle} ${ev.venueName} ${ev.organizerName}`.toLowerCase();
              if (!hay.includes(parsed.cleanKeyword.toLowerCase())) return false;
            }
            return true;
          });
          if (filteredNlp.length > 0) {
            rawEvents = filteredNlp;
          }
        }
      }
    }

    const convenienceFeePercent = cfg?.convenienceFeePercent ?? 6.5;
    const gstPercent = cfg?.gstPercent ?? 18.0;

    const eventIds = rawEvents.map((e) => e.id);
    const reviewAggs =
      eventIds.length > 0
        ? await prisma.review.groupBy({
            by: ['eventId'],
            where: {
              eventId: { in: eventIds },
              moderationStatus: 'PUBLISHED',
              ...(excludeDemo ? { isDemo: false } : {}),
            },
            _count: { _all: true },
            _avg: { rating: true },
          })
        : [];
    const revStatsByEvent = new Map(reviewAggs.map((r) => [r.eventId, r]));

    const parsedUserLat = userLat !== undefined && userLat !== '' ? Number(userLat) : NaN;
    const parsedUserLng = userLng !== undefined && userLng !== '' ? Number(userLng) : NaN;
    const hasUserCoords = Number.isFinite(parsedUserLat) && Number.isFinite(parsedUserLng);
    const maxRadius = radiusKm !== undefined && radiusKm !== '' ? Number(radiusKm) : NaN;

    let events = withMongoIds(rawEvents).map((ev) => {
      const stat = revStatsByEvent.get(ev.id);
      const realCount = stat?._count._all ?? 0;
      const realAvg = stat?._avg.rating ? Number(stat._avg.rating.toFixed(1)) : 0;
      const remainingCapacity = computeRemainingCapacity(ev.ticketTiers);
      const isEnded = Boolean(ev.startAt && new Date(ev.startAt) <= now);
      const isSoldOut = ev.availabilityStatus === 'SOLD_OUT' || remainingCapacity <= 0;
      const minAllInPriceInr =
        ev.minPriceInr > 0
          ? computeOrderFeeSnapshot({
              subtotalInr: ev.minPriceInr,
              commissionPercent: cfg?.commissionPercent ?? 8.0,
              convenienceFeePercent,
              gstPercent,
            }).totalBeforeDiscountInr
          : 0;
      const computedDist =
        hasUserCoords && Number.isFinite(ev.lat) && Number.isFinite(ev.lng)
          ? haversineKm(parsedUserLat, parsedUserLng, ev.lat, ev.lng)
          : null;
      return {
        ...ev,
        distanceKm: computedDist,
        ratingCount: realCount,
        ratingAvg: realAvg,
        remainingCapacity,
        isEnded,
        isSoldOut,
        minAllInPriceInr,
      };
    });

    const parsedAllInMax =
      allInPriceMax !== undefined && allInPriceMax !== '' ? Number(allInPriceMax) : NaN;
    if (Number.isFinite(parsedAllInMax) && parsedAllInMax >= 0) {
      events = events.filter((ev) => ev.minAllInPriceInr <= parsedAllInMax);
    }
    if (hasUserCoords && Number.isFinite(maxRadius) && maxRadius > 0) {
      events = events.filter((ev) => ev.distanceKm !== null && ev.distanceKm <= maxRadius);
    }
    if (sort === 'distance' && hasUserCoords) {
      events.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
    } else if (sort === 'recommended') {
      const preferredCity = typeof city === 'string' && city !== 'All' ? city : parsedCities[0] || '';
      const score = (ev: (typeof events)[number]) => {
        let s = 0;
        if (preferredCity && ev.city === preferredCity) s += 25;
        if (ev.startAt) {
          const daysOut = (new Date(ev.startAt).getTime() - now.getTime()) / 86400000;
          if (daysOut >= 0 && daysOut <= 7) s += 20;
          else if (daysOut <= 21) s += 10;
        }
        if (ev.organizerVerified) s += 10;
        if (ev.trending) s += 8;
        if (ev.featured) s += 6;
        if (ev.ratingCount > 0) s += ev.ratingAvg * 2;
        if (ev.minAllInPriceInr === 0 || ev.minAllInPriceInr <= 600) s += 5;
        return s;
      };
      events.sort((a, b) => score(b) - score(a));
    } else if (sort === 'soonest') {
      events.sort((a, b) => {
        const ta = a.startAt ? new Date(a.startAt).getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.startAt ? new Date(b.startAt).getTime() : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
    } else if (sort === 'rating') {
      events.sort((a, b) => b.ratingAvg - a.ratingAvg || b.ratingCount - a.ratingCount);
    }

    const rankingExplanation =
      sort === 'recommended'
        ? 'Ranked by city match, date proximity, verified organizer trust, trending activity, verified rating, and price fit. No paid placement.'
        : null;

    // Live facet counts reconciled against the active live bookable catalogue
    const allLiveForFacets = await prisma.event.findMany({
      where: buildLiveEventWhere({ now, excludeDemo }),
      select: { city: true, category: true, moodTags: true, minPriceInr: true, organizerVerified: true },
    });
    const cityCounts: Record<string, number> = {};
    const categoryCounts: Record<string, number> = {};
    const moodCounts: Record<string, number> = {};
    let freeCount = 0;
    let verifiedCount = 0;
    for (const row of allLiveForFacets) {
      cityCounts[row.city] = (cityCounts[row.city] || 0) + 1;
      categoryCounts[row.category] = (categoryCounts[row.category] || 0) + 1;
      for (const m of row.moodTags) {
        moodCounts[m] = (moodCounts[m] || 0) + 1;
      }
      if (row.minPriceInr === 0) freeCount += 1;
      if (row.organizerVerified) verifiedCount += 1;
    }

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    const utmSource = typeof req.query.utm_source === 'string' ? req.query.utm_source : 'direct';
    const sessionVisitor =
      req.header('x-session-id') || deriveAnonymousVisitorId(req.ip, ua);

    if (q && String(q).trim() && events.length === 0) {
      recordFunnelEvent({
        stage: 'SEARCH_ZERO_RESULTS',
        searchQuery: String(q).trim().toLowerCase(),
        city: city && city !== 'All' ? String(city) : 'All',
        category: category && category !== 'All' ? String(category) : 'All',
        device,
        utmSource,
        sessionId: sessionVisitor,
        userPgId: req.user?.id ?? null,
      }).catch(() => {});
    } else if (events.length > 0) {
      recordFunnelEvent({
        stage: 'EVENT_VIEW',
        city: city && city !== 'All' ? String(city) : null,
        category: category && category !== 'All' ? String(category) : null,
        device,
        utmSource,
        sessionId: sessionVisitor,
        userPgId: req.user?.id ?? null,
        isDemo: excludeDemo ? false : events.every((e) => Boolean((e as { isDemo?: boolean }).isDemo)),
      }).catch(() => {});
    }

    res.json({
      events,
      total: events.length,
      typoCorrectedFrom,
      rankingExplanation,
      facetCounts: {
        totalLive: allLiveForFacets.length,
        byCity: cityCounts,
        byCategory: categoryCounts,
        byMood: moodCounts,
        freeCount,
        verifiedCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/track', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const {
      stage,
      eventId,
      city,
      category,
      utmSource,
      utmCampaign,
      bannerSlot,
      isReturning,
      sessionId,
      orderRef,
    } = req.body;
    const allowed = [
      'EVENT_VIEW',
      'EVENT_DETAIL',
      'CHECKOUT_STARTED',
      'PAYMENT_ATTEMPTED',
      'PAYMENT_SUCCEEDED',
      'PAYMENT_SUCCESSFUL',
      'BANNER_CLICK',
    ];
    if (!stage || !allowed.includes(String(stage))) {
      res.status(400).json({ error: 'Invalid tracking stage' });
      return;
    }
    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    const trackRes = await recordFunnelEvent({
      stage: String(stage),
      eventId: eventId ? String(eventId) : null,
      city: city ? String(city) : null,
      category: category ? String(category) : null,
      device,
      utmSource: utmSource ? String(utmSource) : 'direct',
      utmCampaign: utmCampaign ? String(utmCampaign) : null,
      bannerSlot: bannerSlot ? String(bannerSlot) : null,
      isReturning: Boolean(isReturning),
      sessionId: sessionId ? String(sessionId) : deriveAnonymousVisitorId(req.ip, ua),
      userPgId: req.user?.id ?? null,
      orderRef: orderRef ? String(orderRef) : null,
    });
    res.status(201).json({ tracked: true, deduplicated: trackRes.deduplicated });
  } catch (err) {
    next(err);
  }
});

router.get('/media/:id', async (req, res, next) => {
  try {
    const asset = await prisma.mediaAsset.findUnique({
      where: { id: String(req.params.id) },
      select: { mimeType: true, dataBase64: true },
    });
    if (!asset) {
      res.status(404).json({ error: 'Media asset not found' });
      return;
    }
    const cleanB64 = asset.dataBase64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(cleanB64, 'base64');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/organizer/:organizerUserId', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const organizerUserId = String(req.params.organizerUserId);
    const now = new Date();
    const excludeDemo = await shouldExcludeDemoData({
      excludeDemoOverride: req.query.excludeDemo,
      includeDemoOverride: req.query.includeDemo,
    });
    const [profile, orgEvents, followerCount, existingFollow, cfg] = await Promise.all([
      prisma.organizerProfile.findUnique({
        where: { userId: organizerUserId },
        select: {
          userId: true,
          brandName: true,
          city: true,
          categoryFocus: true,
          kycStatus: true,
          gstin: true,
          bankVerified: true,
          status: true,
          isDemo: true,
        },
      }),
      prisma.event.findMany({
        where: buildLiveEventWhere({
          now,
          includeEnded: true,
          excludeDemo,
          organizerPgId: organizerUserId,
        }),
        orderBy: [{ startAt: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.organizerFollow.count({ where: { organizerUserId } }),
      req.user?.id
        ? prisma.organizerFollow.findUnique({
            where: { userId_organizerUserId: { userId: req.user.id, organizerUserId } },
            select: { id: true },
          })
        : Promise.resolve(null),
      prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { commissionPercent: true, convenienceFeePercent: true, gstPercent: true },
      }),
    ]);

    if (!profile && orgEvents.length === 0) {
      res.status(404).json({ error: 'Organizer not found' });
      return;
    }

    const eventIds = orgEvents.map((e) => e.id);
    const reviews =
      eventIds.length > 0
        ? await prisma.review.findMany({
            where: { eventId: { in: eventIds }, moderationStatus: 'PUBLISHED' },
            select: { eventId: true, rating: true },
          })
        : [];

    const revByEvent = new Map<string, { count: number; sum: number }>();
    for (const r of reviews) {
      const cur = revByEvent.get(r.eventId) || { count: 0, sum: 0 };
      cur.count += 1;
      cur.sum += r.rating;
      revByEvent.set(r.eventId, cur);
    }

    const feeCfg = {
      commissionPercent: cfg?.commissionPercent ?? 8.0,
      convenienceFeePercent: cfg?.convenienceFeePercent ?? 6.5,
      gstPercent: cfg?.gstPercent ?? 18.0,
    };

    const hydrated = withMongoIds(orgEvents).map((ev) => {
      const st = revByEvent.get(ev.id);
      const ratingCount = st?.count ?? 0;
      const ratingAvg = ratingCount > 0 ? Number(((st?.sum ?? 0) / ratingCount).toFixed(1)) : 0;
      const remainingCapacity = computeRemainingCapacity(ev.ticketTiers);
      const isEnded = Boolean(ev.startAt && new Date(ev.startAt) <= now);
      const isSoldOut = ev.availabilityStatus === 'SOLD_OUT' || remainingCapacity <= 0;
      const minAllInPriceInr =
        ev.minPriceInr > 0
          ? computeOrderFeeSnapshot({ subtotalInr: ev.minPriceInr, ...feeCfg }).totalBeforeDiscountInr
          : 0;
      return {
        ...ev,
        distanceKm: null,
        ratingCount,
        ratingAvg,
        remainingCapacity,
        isEnded,
        isSoldOut,
        minAllInPriceInr,
      };
    });

    const upcomingEvents = hydrated.filter((e) => !e.isEnded);
    const pastEvents = hydrated.filter((e) => e.isEnded);
    const totalReviews = reviews.length;
    const avgRating =
      totalReviews > 0
        ? Number((reviews.reduce((s, r) => s + r.rating, 0) / totalReviews).toFixed(1))
        : 0;

    res.json({
      organizer: {
        userId: organizerUserId,
        brandName: profile?.brandName || orgEvents[0]?.organizerName || 'Event Organizer',
        city: profile?.city || orgEvents[0]?.city || 'Chennai',
        categoryFocus: profile?.categoryFocus || orgEvents[0]?.category || 'Live Events',
        kycVerified: profile?.kycStatus === 'VERIFIED',
        gstVerified: Boolean(profile?.gstin),
        bankVerified: Boolean(profile?.bankVerified),
        followerCount,
        isFollowing: Boolean(existingFollow),
        liveEventCount: upcomingEvents.length,
        pastEventCount: pastEvents.length,
        ratingAvg: avgRating,
        ratingCount: totalReviews,
      },
      upcomingEvents,
      pastEvents,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:idOrSlug', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const idOrSlug = String(req.params.idOrSlug);
    const excludeDemo = await shouldExcludeDemoData({
      excludeDemoOverride: req.query.excludeDemo,
      includeDemoOverride: req.query.includeDemo,
    });
    const rawEvent = await prisma.event.findFirst({
      where: {
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
        ...(excludeDemo ? { isDemo: false } : {}),
      },
    });

    if (!rawEvent) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    const event = withMongoId(rawEvent);

    const now = new Date();
    const [
      rawReviews,
      cfg,
      orgProfile,
      followerCount,
      orgEventsMeta,
      rawRelated,
      existingFollow,
      existingWishlist,
      verifiedBooking,
    ] = await Promise.all([
      prisma.review.findMany({
        where: {
          eventId: rawEvent.id,
          moderationStatus: 'PUBLISHED',
          ...(excludeDemo ? { isDemo: false } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { commissionPercent: true, convenienceFeePercent: true, gstPercent: true },
      }),
      prisma.organizerProfile.findUnique({
        where: { userId: rawEvent.organizerPgId },
        select: {
          brandName: true,
          city: true,
          categoryFocus: true,
          kycStatus: true,
          gstin: true,
          bankVerified: true,
          updatedAt: true,
        },
      }),
      prisma.organizerFollow.count({ where: { organizerUserId: rawEvent.organizerPgId } }),
      prisma.event.findMany({
        where: buildLiveEventWhere({
          now,
          includeEnded: true,
          excludeDemo,
          organizerPgId: rawEvent.organizerPgId,
        }),
        select: { id: true, status: true, startAt: true, isDemo: true },
      }),
      prisma.event.findMany({
        where: {
          ...buildLiveEventWhere({ now, excludeDemo }),
          id: { not: rawEvent.id },
          AND: [
            { OR: [{ startAt: null }, { startAt: { gt: now } }] },
            { OR: [{ category: rawEvent.category }, { city: rawEvent.city }] },
          ],
        },
        orderBy: [{ featured: 'desc' }, { startAt: 'asc' }],
        take: 3,
      }),
      req.user?.id
        ? prisma.organizerFollow.findUnique({
            where: {
              userId_organizerUserId: {
                userId: req.user.id,
                organizerUserId: rawEvent.organizerPgId,
              },
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      req.user?.id
        ? prisma.wishlistItem.findUnique({
            where: {
              userId_eventMongoId: {
                userId: req.user.id,
                eventMongoId: rawEvent.id,
              },
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      req.user?.id
        ? prisma.booking.findFirst({
            where: {
              userId: req.user.id,
              eventMongoId: rawEvent.id,
              status: 'CONFIRMED',
            },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    const feeCfg = {
      commissionPercent: cfg?.commissionPercent ?? 8.0,
      convenienceFeePercent: cfg?.convenienceFeePercent ?? 6.5,
      gstPercent: cfg?.gstPercent ?? 18.0,
    };

    const hydratedTiers = hydrateTicketTiers(rawEvent.ticketTiers, feeCfg);
    const minAllInPriceInr =
      rawEvent.minPriceInr > 0
        ? computeOrderFeeSnapshot({ subtotalInr: rawEvent.minPriceInr, ...feeCfg })
            .totalBeforeDiscountInr
        : 0;

    const reviews = withMongoIds(rawReviews).map((r) => ({
      ...r,
      organizerReply: r.organizerReplyHidden ? undefined : r.organizerReply,
    }));

    const reviewBreakdown: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const r of reviews) {
      const star = Math.min(5, Math.max(1, Math.round(r.rating)));
      reviewBreakdown[star] = (reviewBreakdown[star] || 0) + 1;
    }

    const realRatingCount = reviews.length;
    const realRatingAvg =
      realRatingCount > 0
        ? Number((reviews.reduce((s, r) => s + r.rating, 0) / realRatingCount).toFixed(1))
        : 0;
    const remainingCapacity = computeRemainingCapacity(rawEvent.ticketTiers);
    const isEnded = Boolean(rawEvent.startAt && new Date(rawEvent.startAt) <= now);
    const isSoldOut = rawEvent.availabilityStatus === 'SOLD_OUT' || remainingCapacity <= 0;

    const pLat = typeof req.query.userLat === 'string' ? Number(req.query.userLat) : NaN;
    const pLng = typeof req.query.userLng === 'string' ? Number(req.query.userLng) : NaN;
    const computedDist =
      Number.isFinite(pLat) && Number.isFinite(pLng) && Number.isFinite(rawEvent.lat) && Number.isFinite(rawEvent.lng)
        ? haversineKm(pLat, pLng, rawEvent.lat, rawEvent.lng)
        : null;

    // Organizer portfolio & Trust Passport aggregates across real bookings/refunds/reviews
    const orgEventIds = orgEventsMeta.map((e) => e.id);
    const demoFilter = excludeDemo ? { isDemo: false } : {};
    const [orgReviewStats, orgOrdersCount, eventOrdersCount, orgRefunds] = await Promise.all([
      orgEventIds.length > 0
        ? prisma.review.aggregate({
            where: { eventId: { in: orgEventIds }, moderationStatus: 'PUBLISHED', ...demoFilter },
            _count: { _all: true },
            _avg: { rating: true },
          })
        : Promise.resolve({ _count: { _all: 0 }, _avg: { rating: null } }),
      prisma.booking.count({
        where: { organizerPgId: rawEvent.organizerPgId, status: { in: ['CONFIRMED', 'REFUNDED'] }, ...demoFilter },
      }),
      prisma.booking.count({
        where: { eventMongoId: rawEvent.id, status: 'CONFIRMED', ...demoFilter },
      }),
      prisma.refund.findMany({
        where: {
          booking: { organizerPgId: rawEvent.organizerPgId, ...demoFilter },
        },
        select: { status: true, requestedAt: true, creditedAt: true },
      }),
    ]);

    const processedHours = orgRefunds
      .filter((r) => r.status === 'PROCESSED' && r.creditedAt)
      .map((r) => Math.max(0.5, (new Date(r.creditedAt!).getTime() - new Date(r.requestedAt).getTime()) / 3600000))
      .sort((a, b) => a - b);
    const medianRefundHours =
      processedHours.length > 0
        ? Math.round(processedHours[Math.floor(processedHours.length / 2)])
        : null;
    const refundRatePct =
      orgOrdersCount > 0 ? Number(((orgRefunds.length / orgOrdersCount) * 100).toFixed(1)) : null;

    const orgLiveCount = orgEventsMeta.filter((e) =>
      isEventLiveBookable(e, now, excludeDemo)
    ).length;
    const orgPastCount = orgEventsMeta.length - orgLiveCount;

    // Hydrate related events using real ratings + all-in pricing
    const relIds = rawRelated.map((r) => r.id);
    const relRevStats =
      relIds.length > 0
        ? await prisma.review.groupBy({
            by: ['eventId'],
            where: {
              eventId: { in: relIds },
              moderationStatus: 'PUBLISHED',
              ...(excludeDemo ? { isDemo: false } : {}),
            },
            _count: { _all: true },
            _avg: { rating: true },
          })
        : [];
    const relStatMap = new Map(relRevStats.map((r) => [r.eventId, r]));
    const relatedEvents = withMongoIds(rawRelated).map((rel) => {
      const st = relStatMap.get(rel.id);
      const rCount = st?._count._all ?? 0;
      const rAvg = st?._avg.rating ? Number(st._avg.rating.toFixed(1)) : 0;
      const remCap = computeRemainingCapacity(rel.ticketTiers);
      return {
        ...rel,
        reasonTag:
          rel.organizerPgId === rawEvent.organizerPgId
            ? 'Same verified organizer'
            : rel.category === rawEvent.category
              ? `Similar ${rel.category}`
              : `Also in ${rawEvent.city}`,
        distanceKm: null,
        ratingCount: rCount,
        ratingAvg: rAvg,
        remainingCapacity: remCap,
        isEnded: false,
        isSoldOut: rel.availabilityStatus === 'SOLD_OUT' || remCap <= 0,
        minAllInPriceInr:
          rel.minPriceInr > 0
            ? computeOrderFeeSnapshot({ subtotalInr: rel.minPriceInr, ...feeCfg })
                .totalBeforeDiscountInr
            : 0,
      };
    });

    const eventWithRealMetrics = {
      ...event,
      ticketTiers: hydratedTiers,
      distanceKm: computedDist,
      ratingCount: realRatingCount,
      ratingAvg: realRatingAvg,
      remainingCapacity,
      isEnded,
      isSoldOut,
      minAllInPriceInr,
      convenienceFeePercent: feeCfg.convenienceFeePercent,
      gstPercent: feeCfg.gstPercent,
    };

    const ua = req.header('user-agent') || '';
    const device = /mobile|android|iphone/i.test(ua)
      ? 'MOBILE'
      : /ipad|tablet/i.test(ua)
        ? 'TABLET'
        : 'DESKTOP';
    recordFunnelEvent({
      stage: 'EVENT_DETAIL',
      eventId: rawEvent.id,
      organizerPgId: rawEvent.organizerPgId,
      city: rawEvent.city,
      category: rawEvent.category,
      device,
      utmSource: typeof req.query.utm_source === 'string' ? req.query.utm_source : 'direct',
      utmCampaign: typeof req.query.utm_campaign === 'string' ? req.query.utm_campaign : null,
      bannerSlot: typeof req.query.banner === 'string' ? req.query.banner : null,
      sessionId: req.header('x-session-id') || deriveAnonymousVisitorId(req.ip, ua),
      userPgId: req.user?.id ?? null,
      isDemo: rawEvent.isDemo,
    }).catch(() => {});

    const kycVerifiedBool = orgProfile ? orgProfile.kycStatus === 'VERIFIED' : rawEvent.organizerVerified;
    const trustPassport = {
      brandName: orgProfile?.brandName || rawEvent.organizerName,
      kycVerified: kycVerifiedBool,
      kycVerifiedSince: kycVerifiedBool && orgProfile?.updatedAt ? orgProfile.updatedAt.toISOString() : null,
      gstVerified: Boolean(orgProfile?.gstin),
      bankVerified: Boolean(orgProfile?.bankVerified),
      payoutStanding: orgProfile?.bankVerified && kycVerifiedBool ? 'VERIFIED' : 'PENDING',
      liveEventCount: orgLiveCount,
      eventsCompleted: orgPastCount,
      ordersCount: orgOrdersCount,
      refundCount: orgRefunds.length,
      refundRatePct,
      medianRefundHours,
      ratingAvg: orgReviewStats._avg.rating ? Number(orgReviewStats._avg.rating.toFixed(1)) : 0,
      ratingCount: orgReviewStats._count._all,
      followerCount,
      eventSignals: {
        instantQr: true,
        allInPricing: true,
        refundPolicyClear: Boolean(rawEvent.refundPolicy && rawEvent.refundPolicy.trim().length > 0),
      },
      definitions: {
        kyc: 'Government ID (PAN) and business documents verified by Event Ghuru before paid ticket sales.',
        refundRate: 'Percentage of total organizer bookings with a refund request recorded.',
        medianRefundTime: 'Median hours between refund request and completion across processed refunds.',
        rating: 'Average rating across published, verified-attendee reviews for this organizer.',
      },
    };

    res.json({
      event: eventWithRealMetrics,
      eventStats: {
        confirmedOrdersCount: eventOrdersCount,
      },
      reviews,
      reviewBreakdown,
      canReview: Boolean(verifiedBooking),
      isWishlisted: Boolean(existingWishlist),
      organizer: {
        userId: rawEvent.organizerPgId,
        brandName: orgProfile?.brandName || rawEvent.organizerName,
        city: orgProfile?.city || rawEvent.city,
        categoryFocus: orgProfile?.categoryFocus || rawEvent.category,
        kycVerified: kycVerifiedBool,
        gstVerified: Boolean(orgProfile?.gstin),
        bankVerified: Boolean(orgProfile?.bankVerified),
        followerCount,
        isFollowing: Boolean(existingFollow),
        liveEventCount: orgLiveCount,
        pastEventCount: orgPastCount,
        ratingAvg: orgReviewStats._avg.rating ? Number(orgReviewStats._avg.rating.toFixed(1)) : 0,
        ratingCount: orgReviewStats._count._all,
      },
      trustPassport,
      relatedEvents,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/waitlist', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const eventId = String(req.params.id);
    const email = String(req.body?.email || req.user?.email || '')
      .trim()
      .toLowerCase();
    const tierId = req.body?.tierId ? String(req.body.tierId) : null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid email address is required to join waitlist' });
      return;
    }

    const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true } });
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    await prisma.eventWaitlist.upsert({
      where: { eventId_email: { eventId, email } },
      create: { eventId, userId: req.user?.id ?? null, email, tierId },
      update: { userId: req.user?.id ?? undefined, tierId: tierId ?? undefined },
    });

    const count = await prisma.eventWaitlist.count({ where: { eventId } });
    res.status(201).json({ joined: true, waitlistCount: count });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/seats', async (req, res, next) => {
  try {
    const { id } = req.params;
    const sessionId = String(req.query.sessionId || 'sess-1');
    const now = new Date();

    await prisma.seatReservation.updateMany({
      where: { eventId: id, sessionId, status: 'HELD', heldUntil: { lt: now } },
      data: { status: 'AVAILABLE', heldBySession: null, heldUntil: null },
    });

    const seats = await prisma.seatReservation.findMany({
      where: { eventId: id, sessionId },
      orderBy: [{ section: 'asc' }, { row: 'asc' }, { number: 'asc' }],
    });

    res.json({ seats: withMongoIds(seats) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/seats/hold', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const { sessionId, seatIds, holdToken } = req.body;
    if (!sessionId || !Array.isArray(seatIds) || seatIds.length === 0) {
      res.status(400).json({ error: 'sessionId and seatIds are required' });
      return;
    }

    const ev = await prisma.event.findUnique({
      where: { id },
      select: { status: true, startAt: true, availabilityStatus: true },
    });
    if (!ev || ev.status !== 'LIVE') {
      res.status(400).json({ error: 'Event is not currently open for booking' });
      return;
    }
    if (ev.startAt && new Date(ev.startAt) <= new Date()) {
      res.status(400).json({ error: 'This event has ended and seats can no longer be held' });
      return;
    }
    if (ev.availabilityStatus === 'SOLD_OUT') {
      res.status(409).json({ error: 'This event is sold out' });
      return;
    }

    const uniqueSeatIds = [...new Set(seatIds.map(String))];
    const callerToken = holdToken ? String(holdToken) : 'guest';
    const sessStr = String(sessionId);
    const now = new Date();
    const heldUntil = new Date(now.getTime() + 10 * 60 * 1000);

    const outcome = await prisma.$transaction(
      async (tx) => {
        // 1. Release expired holds and any seats previously held by this caller no longer selected
        await tx.seatReservation.updateMany({
          where: {
            eventId: id,
            sessionId: sessStr,
            status: 'HELD',
            OR: [
              { heldUntil: { lt: now } },
              { heldBySession: callerToken, seatId: { notIn: uniqueSeatIds } },
            ],
          },
          data: { status: 'AVAILABLE', heldBySession: null, heldUntil: null },
        });

        // 2. Conditionally lock requested seats only if AVAILABLE or already HELD by same callerToken
        const result = await tx.seatReservation.updateMany({
          where: {
            eventId: id,
            sessionId: sessStr,
            seatId: { in: uniqueSeatIds },
            OR: [{ status: 'AVAILABLE' }, { status: 'HELD', heldBySession: callerToken }],
          },
          data: {
            status: 'HELD',
            heldBySession: callerToken,
            heldUntil,
          },
        });

        return result.count;
      },
      { maxWait: 10000, timeout: 25000 }
    );

    if (outcome !== uniqueSeatIds.length) {
      res.status(409).json({
        error: 'One or more selected seats are currently held or booked by another attendee.',
        heldCount: outcome,
      });
      return;
    }

    res.json({ heldCount: outcome, heldUntil, holdToken: callerToken });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/seats/release', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const { sessionId, holdToken, seatIds } = req.body || {};
    if (!sessionId || !holdToken) {
      res.status(400).json({ error: 'sessionId and holdToken are required' });
      return;
    }
    const result = await prisma.seatReservation.updateMany({
      where: {
        eventId: id,
        sessionId: String(sessionId),
        status: 'HELD',
        heldBySession: String(holdToken),
        ...(Array.isArray(seatIds) && seatIds.length > 0
          ? { seatId: { in: seatIds.map(String) } }
          : {}),
      },
      data: { status: 'AVAILABLE', heldBySession: null, heldUntil: null },
    });
    res.json({ releasedCount: result.count });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/track', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const id = String(req.params.id);
    const { stage, sessionId, orderRef } = req.body;
    const allowed = [
      'EVENT_VIEW',
      'EVENT_DETAIL',
      'CHECKOUT_STARTED',
      'PAYMENT_ATTEMPTED',
      'PAYMENT_SUCCEEDED',
      'PAYMENT_SUCCESSFUL',
    ];
    if (!allowed.includes(String(stage))) {
      res.status(400).json({ error: 'Invalid tracking stage' });
      return;
    }
    const event = await prisma.event.findUnique({
      where: { id },
      select: { city: true, category: true, organizerPgId: true, isDemo: true },
    });
    const ua = req.header('user-agent') || '';
    const resTrack = await recordFunnelEvent({
      stage: String(stage),
      eventId: id,
      organizerPgId: event?.organizerPgId ?? null,
      city: event?.city ?? null,
      category: event?.category ?? null,
      sessionId: sessionId ? String(sessionId) : deriveAnonymousVisitorId(req.ip, ua),
      userPgId: req.user?.id ?? null,
      orderRef: orderRef ? String(orderRef) : null,
      isDemo: Boolean(event?.isDemo),
    });
    res.status(201).json({ tracked: true, deduplicated: resTrack.deduplicated });
  } catch (err) {
    next(err);
  }
});

export default router;

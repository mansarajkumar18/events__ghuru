import { Router } from 'express';
import { prisma } from '../config/postgres.js';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus } from '../services/ai/assistantService.js';
import {
  analyzeCategoryPerformance,
  calculateRevenueScenarios,
  DEFAULT_FEE_RATES,
  validateBookingPercentages,
  validateTierInputs,
} from '../services/ai/pricingCalculator.js';
import {
  getOrganizerHistoricalPricingSummary,
  runPricingAdvisor,
} from '../services/ai/pricingAdvisorService.js';
import {
  PRICING_ADVISOR_ACTIONS,
  type PricingAdvisorAction,
  type PricingAdvisorContext,
} from '../services/ai/pricingAdvisorTemplates.js';

const router = Router();

// All Pricing Advisor routes require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

// GET /api/organizer/pricing-advisor/status — Shared provider status & quota (zero secrets)
router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

// POST /api/organizer/pricing-advisor/scenarios — Deterministic revenue math (does NOT consume AI quota)
router.post('/scenarios', async (req: AuthRequest, res) => {
  const body = (req.body || {}) as {
    tiers?: unknown;
    bookingPcts?: unknown;
    scenarioLabels?: unknown;
    totalCostInr?: unknown;
  };

  const tierCheck = validateTierInputs(body.tiers);
  if (!tierCheck.valid) {
    res.status(400).json({ errorCode: 'INVALID_TIERS', error: tierCheck.error });
    return;
  }

  const pctCheck = validateBookingPercentages(body.bookingPcts);
  if (!pctCheck.valid) {
    res.status(400).json({ errorCode: 'INVALID_PERCENTAGES', error: pctCheck.error });
    return;
  }

  let totalCostInr: number | null = null;
  if (body.totalCostInr !== undefined && body.totalCostInr !== null && body.totalCostInr !== '') {
    const costNum = Number(body.totalCostInr);
    if (!Number.isFinite(costNum) || costNum < 0 || costNum > 100_000_000) {
      res.status(400).json({ errorCode: 'INVALID_COST', error: 'Event cost must be a non-negative number.' });
      return;
    }
    totalCostInr = costNum;
  }

  // Try loading live PlatformConfig commission/GST rates; safely fall back to defaults if offline
  let commissionPercent = DEFAULT_FEE_RATES.commissionPercent;
  try {
    const cfg = await prisma.platformConfig.findUnique({
      where: { key: 'default' },
      select: { commissionPercent: true },
    });
    if (cfg && typeof cfg.commissionPercent === 'number') {
      commissionPercent = cfg.commissionPercent;
    }
  } catch {
    // keep default rates when DB is unavailable
  }

  const scenarioLabels = Array.isArray(body.scenarioLabels)
    ? body.scenarioLabels.map((l) => String(l || '').trim().slice(0, 32))
    : undefined;

  const result = calculateRevenueScenarios({
    tiers: tierCheck.tiers,
    bookingPcts: pctCheck.pcts,
    scenarioLabels,
    totalCostInr,
    feeRates: {
      commissionPercent,
      gstOnCommissionPercent: DEFAULT_FEE_RATES.gstOnCommissionPercent,
      tdsPercent: DEFAULT_FEE_RATES.tdsPercent,
    },
  });

  res.json(result);
});

// GET /api/organizer/pricing-advisor/performance/:eventId — Real verified category performance (own event only)
router.get('/performance/:eventId', async (req: AuthRequest, res, next) => {
  try {
    const event = await prisma.event.findUnique({
      where: { id: String(req.params.eventId) },
      select: { id: true, title: true, organizerPgId: true, ticketTiers: true },
    });
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    if (req.user!.role !== 'ADMIN' && event.organizerPgId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot access another organizer\'s event data.' });
      return;
    }
    const rawTiers = Array.isArray(event.ticketTiers)
      ? (event.ticketTiers as Array<{ name?: string; priceInr?: number; capacity?: number; sold?: number }>)
      : [];
    const perf = analyzeCategoryPerformance(
      rawTiers.map((t) => ({
        name: String(t.name || 'Tier'),
        priceInr: Number(t.priceInr) || 0,
        capacity: Number(t.capacity) || 0,
        sold: Number(t.sold) || 0,
      }))
    );
    res.json({ eventId: event.id, eventTitle: event.title, ...perf });
  } catch (err) {
    next(err);
  }
});

// POST /api/organizer/pricing-advisor/recommend — AI pricing recommendations (never auto-updates prices)
router.post('/recommend', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      action?: string;
      eventId?: string;
      context?: PricingAdvisorContext;
    };

    const action = String(body.action || '').trim().toUpperCase() as PricingAdvisorAction;
    if (!(PRICING_ADVISOR_ACTIONS as readonly string[]).includes(action)) {
      res.status(400).json({
        error: `Invalid action. Supported actions: ${PRICING_ADVISOR_ACTIONS.join(', ')}`,
      });
      return;
    }

    let hydratedContext: PricingAdvisorContext =
      body.context && typeof body.context === 'object' ? { ...body.context } : {};

    if (body.eventId) {
      const event = await prisma.event.findUnique({
        where: { id: String(body.eventId) },
        select: {
          id: true,
          organizerPgId: true,
          title: true,
          category: true,
          city: true,
          venueName: true,
          minPriceInr: true,
          ticketTiers: true,
          status: true,
        },
      });
      if (!event) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      if (req.user!.role !== 'ADMIN' && event.organizerPgId !== req.user!.id) {
        res.status(403).json({
          error: 'Forbidden: you can only request pricing advice for your own events.',
        });
        return;
      }
      const tiersArr = Array.isArray(event.ticketTiers)
        ? (event.ticketTiers as Array<{ name?: string; priceInr?: number; capacity?: number; sold?: number }>)
        : [];
      const totalCap = tiersArr.reduce((s, t) => s + (Number(t.capacity) || 0), 0);
      hydratedContext = {
        ...hydratedContext,
        title: event.title,
        category: event.category,
        city: event.city,
        venueName: event.venueName,
        currentMinPriceInr: event.minPriceInr,
        totalCapacity: totalCap > 0 ? totalCap : hydratedContext.totalCapacity,
        currentTiers: tiersArr.map((t) => ({
          name: String(t.name || 'Tier'),
          priceInr: Number(t.priceInr) || 0,
          capacity: Number(t.capacity) || 1,
          sold: Number(t.sold) || 0,
        })),
        isLiveEvent: event.status === 'LIVE' || event.status === 'SCHEDULED',
      };
    }

    // Strict organizer-scoped historical summary (never exposes another organizer's data)
    hydratedContext.historical = await getOrganizerHistoricalPricingSummary(req.user!.id);

    const result = await runPricingAdvisor({
      organizerId: req.user!.id,
      action,
      context: hydratedContext,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({
        errorCode: result.errorCode,
        error: result.error,
        quota: result.quota,
      });
      return;
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /api/organizer/pricing-advisor/feedback — Non-blocking telemetry
router.post('/feedback', (req: AuthRequest, res) => {
  const { action, helpful } = (req.body || {}) as { action?: string; helpful?: boolean };
  if (typeof helpful !== 'boolean') {
    res.status(400).json({ error: 'Boolean helpful field is required' });
    return;
  }
  console.info('[AI Pricing Advisor Feedback]', {
    organizerId: req.user!.id,
    action: String(action || '').slice(0, 40),
    helpful,
  });
  res.status(202).json({ recorded: true });
});

export default router;

import { Router } from 'express';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus } from '../services/ai/assistantService.js';
import { validateAssumptionOverrides } from '../services/ai/revenuePredictorCalculator.js';
import { buildRevenueAnalytics } from '../services/ai/revenueAnalyticsCalculator.js';
import {
  fetchOrganizerRevenueData,
  generateOrganizerRevenueForecast,
  runRevenuePredictorExplanation,
} from '../services/ai/revenuePredictorService.js';

const router = Router();

// All AI 5 Revenue Predictor routes require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

function parseOptionalCost(raw: unknown): { valid: true; value: number | null } | { valid: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null };
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100_000_000) {
    return { valid: false, error: 'Event cost must be a non-negative number (up to ₹10,00,00,000).' };
  }
  return { valid: true, value: Math.round(num) };
}

// GET /api/organizer/revenue-predictor/status — Shared provider readiness & daily quota (zero secrets)
router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

// GET /api/organizer/revenue-predictor/data — Verified event-wise & ticket-category revenue data (paginated, zero PII)
router.get('/data', async (req: AuthRequest, res, next) => {
  try {
    const rawPage = req.query.page !== undefined ? Number(req.query.page) : 1;
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 20;
    if (!Number.isFinite(rawPage) || !Number.isInteger(rawPage) || rawPage < 1) {
      res.status(400).json({ errorCode: 'INVALID_PAGE', error: 'page must be a positive integer.' });
      return;
    }
    if (!Number.isFinite(rawLimit) || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 50) {
      res.status(400).json({ errorCode: 'INVALID_LIMIT', error: 'limit must be an integer between 1 and 50.' });
      return;
    }

    const eventId =
      typeof req.query.eventId === 'string' && req.query.eventId.trim()
        ? req.query.eventId.trim()
        : undefined;
    const excludeDemo =
      req.query.excludeDemo === 'true'
        ? true
        : req.query.excludeDemo === 'false'
          ? false
          : undefined;

    const result = await fetchOrganizerRevenueData({
      organizerId: req.user!.id,
      role: req.user!.role,
      eventId,
      excludeDemo,
      page: rawPage,
      limit: rawLimit,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/organizer/revenue-predictor/analytics — Chart-ready scenario analytics & comparisons (reuses Phase 2 & 3)
router.get('/analytics', async (req: AuthRequest, res, next) => {
  try {
    const costCheck = parseOptionalCost(req.query.totalCostInr);
    if (!costCheck.valid) {
      res.status(400).json({ errorCode: 'INVALID_COST', error: costCheck.error });
      return;
    }

    const overrideCheck = validateAssumptionOverrides({
      conservativePct: req.query.conservativePct,
      expectedPct: req.query.expectedPct,
      optimisticPct: req.query.optimisticPct,
    });
    if (!overrideCheck.valid) {
      res.status(400).json({ errorCode: 'INVALID_OVERRIDES', error: overrideCheck.error });
      return;
    }

    const eventId =
      typeof req.query.eventId === 'string' && req.query.eventId.trim()
        ? req.query.eventId.trim()
        : undefined;
    const excludeDemo =
      req.query.excludeDemo === 'true'
        ? true
        : req.query.excludeDemo === 'false'
          ? false
          : undefined;

    const [forecastRes, dataRes] = await Promise.all([
      generateOrganizerRevenueForecast({
        organizerId: req.user!.id,
        role: req.user!.role,
        eventId,
        totalCostInr: costCheck.value,
        excludeDemo,
        overrides: overrideCheck.overrides,
      }),
      fetchOrganizerRevenueData({
        organizerId: req.user!.id,
        role: req.user!.role,
        eventId,
        excludeDemo,
        page: 1,
        limit: 50,
      }),
    ]);

    if (!forecastRes.ok) {
      res.status(forecastRes.statusCode).json({ error: forecastRes.error });
      return;
    }
    if (!dataRes.ok) {
      res.status(dataRes.statusCode).json({ error: dataRes.error });
      return;
    }

    const analytics = buildRevenueAnalytics({
      forecast: forecastRes.forecast,
      revenueData: dataRes.data,
    });

    res.json({ ok: true, analytics });
  } catch (err) {
    next(err);
  }
});

// POST /api/organizer/revenue-predictor/forecast — Deterministic forecast from real DB records (no AI quota used)
router.post('/forecast', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      eventId?: unknown;
      totalCostInr?: unknown;
      excludeDemo?: unknown;
      overrides?: unknown;
    };

    const costCheck = parseOptionalCost(body.totalCostInr);
    if (!costCheck.valid) {
      res.status(400).json({ errorCode: 'INVALID_COST', error: costCheck.error });
      return;
    }

    const overrideCheck = validateAssumptionOverrides(body.overrides);
    if (!overrideCheck.valid) {
      res.status(400).json({ errorCode: 'INVALID_OVERRIDES', error: overrideCheck.error });
      return;
    }

    const eventId =
      typeof body.eventId === 'string' && body.eventId.trim()
        ? body.eventId.trim()
        : undefined;
    const excludeDemo =
      typeof body.excludeDemo === 'boolean' ? body.excludeDemo : undefined;

    const result = await generateOrganizerRevenueForecast({
      organizerId: req.user!.id,
      role: req.user!.role,
      eventId,
      totalCostInr: costCheck.value,
      excludeDemo,
      overrides: overrideCheck.overrides,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /api/organizer/revenue-predictor/explain — Grounded AI explanation of assumptions, risks & confidence
router.post('/explain', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      eventId?: unknown;
      totalCostInr?: unknown;
      excludeDemo?: unknown;
      overrides?: unknown;
    };

    const costCheck = parseOptionalCost(body.totalCostInr);
    if (!costCheck.valid) {
      res.status(400).json({ errorCode: 'INVALID_COST', error: costCheck.error });
      return;
    }

    const overrideCheck = validateAssumptionOverrides(body.overrides);
    if (!overrideCheck.valid) {
      res.status(400).json({ errorCode: 'INVALID_OVERRIDES', error: overrideCheck.error });
      return;
    }

    const eventId =
      typeof body.eventId === 'string' && body.eventId.trim()
        ? body.eventId.trim()
        : undefined;
    const excludeDemo =
      typeof body.excludeDemo === 'boolean' ? body.excludeDemo : undefined;

    const forecastRes = await generateOrganizerRevenueForecast({
      organizerId: req.user!.id,
      role: req.user!.role,
      eventId,
      totalCostInr: costCheck.value,
      excludeDemo,
      overrides: overrideCheck.overrides,
    });

    if (!forecastRes.ok) {
      res.status(forecastRes.statusCode).json({ error: forecastRes.error });
      return;
    }

    const aiRes = await runRevenuePredictorExplanation({
      organizerId: req.user!.id,
      forecast: forecastRes.forecast,
    });

    if (!aiRes.ok) {
      res.status(aiRes.statusCode).json({
        errorCode: aiRes.errorCode,
        error: aiRes.error,
        quota: aiRes.quota,
      });
      return;
    }

    res.json({
      ...aiRes,
      forecast: forecastRes.forecast,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/organizer/revenue-predictor/feedback — Lightweight non-blocking telemetry
router.post('/feedback', (req: AuthRequest, res) => {
  const { helpful } = (req.body || {}) as { helpful?: boolean };
  if (typeof helpful !== 'boolean') {
    res.status(400).json({ error: 'Boolean helpful field is required' });
    return;
  }
  console.info('[AI Revenue Predictor Feedback]', { organizerId: req.user!.id, helpful });
  res.status(202).json({ recorded: true });
});

export default router;

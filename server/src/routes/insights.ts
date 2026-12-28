import { Router } from 'express';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus } from '../services/ai/assistantService.js';
import {
  fetchOrganizerInsightsSummary,
  runAiInsightsExplanation,
} from '../services/ai/insightsService.js';

const router = Router();

// All AI Audience & Booking Insights routes require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

// GET /api/organizer/insights/status — Shared provider status & quota (zero secrets)
router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

// GET /api/organizer/insights/summary — Deterministic anonymized metrics (no AI quota used)
router.get('/summary', async (req: AuthRequest, res, next) => {
  try {
    const result = await fetchOrganizerInsightsSummary({
      organizerId: req.user!.id,
      role: req.user!.role,
      range: typeof req.query.range === 'string' ? req.query.range : '30d',
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      tierName: typeof req.query.tierName === 'string' ? req.query.tierName : undefined,
      eventCategory: typeof req.query.eventCategory === 'string' ? req.query.eventCategory : undefined,
      eventId: typeof req.query.eventId === 'string' && req.query.eventId.trim()
        ? req.query.eventId.trim()
        : undefined,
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

// POST /api/organizer/insights/explain — AI explanation grounded strictly in anonymized summary
router.post('/explain', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      range?: string;
      from?: string;
      to?: string;
      status?: string;
      tierName?: string;
      eventCategory?: string;
      eventId?: string;
    };
    const fetched = await fetchOrganizerInsightsSummary({
      organizerId: req.user!.id,
      role: req.user!.role,
      range: body.range,
      from: body.from,
      to: body.to,
      status: body.status,
      tierName: body.tierName,
      eventCategory: body.eventCategory,
      eventId: body.eventId ? String(body.eventId).trim() : undefined,
    });
    if (!fetched.ok) {
      res.status(fetched.statusCode).json({ error: fetched.error });
      return;
    }

    const aiRes = await runAiInsightsExplanation({
      organizerId: req.user!.id,
      summary: fetched.summary,
    });
    if (!aiRes.ok) {
      res.status(aiRes.statusCode).json({
        errorCode: aiRes.errorCode,
        error: aiRes.error,
        quota: aiRes.quota,
      });
      return;
    }
    res.json(aiRes);
  } catch (err) {
    next(err);
  }
});

// POST /api/organizer/insights/feedback — Lightweight non-blocking telemetry
router.post('/feedback', (req: AuthRequest, res) => {
  const { helpful } = (req.body || {}) as { helpful?: boolean };
  if (typeof helpful !== 'boolean') {
    res.status(400).json({ error: 'Boolean helpful field is required' });
    return;
  }
  console.info('[AI Insights Feedback]', { organizerId: req.user!.id, helpful });
  res.status(202).json({ recorded: true });
});

export default router;

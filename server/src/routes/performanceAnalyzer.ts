import { Router } from 'express';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus } from '../services/ai/assistantService.js';
import {
  deletePerformanceReportAuthorized,
  fetchEventPerformanceMetrics,
  fetchOrganizerEventsPerformanceList,
  generateEventPerformanceReport,
  getPerformanceReportAuthorized,
  listPerformanceReports,
} from '../services/ai/performanceAnalyzerService.js';
import {
  compareOrganizerEvents,
  computeHistoricalPerformanceTrends,
} from '../services/ai/performanceComparisonCalculator.js';
import type { EventPerformanceMetrics } from '../services/ai/performanceMetricsCalculator.js';

const router = Router();

// All AI 7 Event Performance Analyzer routes require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

// GET /api/organizer/performance-analyzer/status — Shared provider status & quota (zero secrets)
router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

// GET /api/organizer/performance-analyzer/events/metrics — Paginated list for logged-in organizer's events
router.get('/events/metrics', async (req: AuthRequest, res, next) => {
  try {
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : 10;
    if (!Number.isFinite(page) || !Number.isInteger(page) || page < 1) {
      res.status(400).json({ error: 'page must be a positive integer.' });
      return;
    }
    if (!Number.isFinite(limit) || !Number.isInteger(limit) || limit < 1 || limit > 30) {
      res.status(400).json({ error: 'limit must be an integer between 1 and 30.' });
      return;
    }
    const excludeDemo =
      req.query.excludeDemo === 'true'
        ? true
        : req.query.excludeDemo === 'false'
          ? false
          : undefined;
    const result = await fetchOrganizerEventsPerformanceList({
      organizerId: req.user!.id,
      excludeDemo,
      page,
      limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/organizer/performance-analyzer/events/:eventId/metrics — Deterministic zero-PII scorecard
router.get('/events/:eventId/metrics', async (req: AuthRequest, res, next) => {
  try {
    const excludeDemo =
      req.query.excludeDemo === 'true'
        ? true
        : req.query.excludeDemo === 'false'
          ? false
          : undefined;
    const result = await fetchEventPerformanceMetrics({
      eventId: String(req.params.eventId),
      organizerId: req.user!.id,
      role: req.user!.role,
      excludeDemo,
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

// POST /api/organizer/performance-analyzer/events/:eventId/analyze — AI performance report generation
router.post('/events/:eventId/analyze', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as { excludeDemo?: boolean; forceRefresh?: boolean };
    const result = await generateEventPerformanceReport({
      eventId: String(req.params.eventId),
      organizerId: req.user!.id,
      role: req.user!.role,
      excludeDemo: typeof body.excludeDemo === 'boolean' ? body.excludeDemo : undefined,
      forceRefresh: typeof body.forceRefresh === 'boolean' ? body.forceRefresh : undefined,
    });
    if (!result.ok) {
      res.status(result.statusCode).json({
        errorCode: result.errorCode,
        error: result.error,
        quota: result.quota,
      });
      return;
    }
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// POST /api/organizer/performance-analyzer/compare — Compare 2..10 authorized own events
router.post('/compare', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as { eventIds?: unknown; excludeDemo?: boolean };
    const rawIds = Array.isArray(body.eventIds)
      ? Array.from(new Set(body.eventIds.map((id) => String(id || '').trim()).filter(Boolean)))
      : [];
    if (rawIds.length < 2 || rawIds.length > 10) {
      res.status(400).json({ error: 'Provide between 2 and 10 unique eventIds to compare.' });
      return;
    }

    const metricsList: EventPerformanceMetrics[] = [];
    for (const evId of rawIds) {
      const mRes = await fetchEventPerformanceMetrics({
        eventId: evId,
        organizerId: req.user!.id,
        role: req.user!.role,
        excludeDemo: typeof body.excludeDemo === 'boolean' ? body.excludeDemo : undefined,
      });
      if (!mRes.ok) {
        res.status(mRes.statusCode).json({ error: mRes.error });
        return;
      }
      metricsList.push(mRes.metrics);
    }

    res.json({ ok: true, comparison: compareOrganizerEvents(metricsList) });
  } catch (err) {
    next(err);
  }
});

// GET /api/organizer/performance-analyzer/trends — Historical trends & category rollups for own events
router.get('/trends', async (req: AuthRequest, res, next) => {
  try {
    const excludeDemo =
      req.query.excludeDemo === 'true'
        ? true
        : req.query.excludeDemo === 'false'
          ? false
          : undefined;
    const categoryFilter =
      typeof req.query.category === 'string' && req.query.category.trim()
        ? req.query.category.trim().toLowerCase()
        : null;

    const listRes = await fetchOrganizerEventsPerformanceList({
      organizerId: req.user!.id,
      excludeDemo,
      page: 1,
      limit: 30,
    });
    const filtered = categoryFilter
      ? listRes.items.filter((m) => m.overview.category.toLowerCase() === categoryFilter)
      : listRes.items;
    // Chronological order (oldest → newest) for trend computation
    const chronological = [...filtered].reverse();
    res.json({ ok: true, trends: computeHistoricalPerformanceTrends(chronological) });
  } catch (err) {
    next(err);
  }
});

// Report History (organizer-isolated, IN_MEMORY_SESSION)
router.get('/reports', (req: AuthRequest, res) => {
  const eventId =
    typeof req.query.eventId === 'string' && req.query.eventId.trim()
      ? req.query.eventId.trim()
      : undefined;
  res.json({
    ok: true,
    persistenceMode: 'IN_MEMORY_SESSION',
    reports: listPerformanceReports(req.user!.id, req.user!.role, eventId),
  });
});

router.get('/reports/:reportId', (req: AuthRequest, res) => {
  const auth = getPerformanceReportAuthorized(String(req.params.reportId), req.user!.id, req.user!.role);
  if (!auth.ok) {
    res.status(auth.statusCode).json({ error: auth.error });
    return;
  }
  res.json({ ok: true, report: auth.report });
});

router.delete('/reports/:reportId', (req: AuthRequest, res) => {
  const result = deletePerformanceReportAuthorized(String(req.params.reportId), req.user!.id, req.user!.role);
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ ok: true, deletedId: result.deletedId });
});

// POST /api/organizer/performance-analyzer/feedback
router.post('/feedback', (req: AuthRequest, res) => {
  const { helpful } = (req.body || {}) as { helpful?: boolean };
  if (typeof helpful !== 'boolean') {
    res.status(400).json({ error: 'Boolean helpful field is required' });
    return;
  }
  console.info('[AI Performance Analyzer Feedback]', { organizerId: req.user!.id, helpful });
  res.status(202).json({ recorded: true });
});

export default router;

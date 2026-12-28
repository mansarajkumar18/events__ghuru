import { Router } from 'express';
import { prisma } from '../config/postgres.js';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus, runAiAssistant } from '../services/ai/assistantService.js';
import { AI_ACTIONS, type AiAction, type AiEventContext } from '../services/ai/templates.js';

const router = Router();

// All AI Event Assistant endpoints require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

// GET /api/organizer/ai/status — Safe configuration & quota info (never exposes API keys)
router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

// POST /api/organizer/ai/assist — Run any of the 9 typed AI Event Assistant actions
router.post('/assist', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      action?: string;
      eventId?: string;
      context?: AiEventContext;
    };

    const action = String(body.action || '').trim().toUpperCase() as AiAction;
    if (!(AI_ACTIONS as readonly string[]).includes(action)) {
      res.status(400).json({
        error: `Invalid AI action. Supported actions: ${AI_ACTIONS.join(', ')}`,
      });
      return;
    }

    // Enforce organizer-level isolation when referencing an existing event
    if (body.eventId && req.user!.role !== 'ADMIN') {
      const event = await prisma.event.findUnique({
        where: { id: String(body.eventId) },
        select: { organizerPgId: true },
      });
      if (!event) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      if (event.organizerPgId !== req.user!.id) {
        res.status(403).json({ error: 'Forbidden: you can only use AI Assistant on your own events.' });
        return;
      }
    }

    const result = await runAiAssistant({
      organizerId: req.user!.id,
      action,
      context: body.context && typeof body.context === 'object' ? body.context : {},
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

// POST /api/organizer/ai/feedback — Lightweight organizer feedback telemetry (non-blocking)
router.post('/feedback', (req: AuthRequest, res) => {
  const { action, helpful, reason } = (req.body || {}) as {
    action?: string;
    helpful?: boolean;
    reason?: string;
  };
  if (typeof helpful !== 'boolean') {
    res.status(400).json({ error: 'Boolean helpful field is required' });
    return;
  }
  console.info('[AI Feedback]', {
    organizerId: req.user!.id,
    action: String(action || '').slice(0, 40),
    helpful,
    reason: reason ? String(reason).slice(0, 200) : undefined,
  });
  res.status(202).json({ recorded: true });
});

export default router;

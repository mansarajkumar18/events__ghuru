import { Router } from 'express';
import { prisma } from '../config/postgres.js';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus } from '../services/ai/assistantService.js';
import { runContentStudio } from '../services/ai/contentStudioService.js';
import {
  CONTENT_STUDIO_ACTIONS,
  type ContentStudioAction,
  type ContentStudioContext,
} from '../services/ai/contentStudioTemplates.js';

const router = Router();

// All AI Content Studio endpoints require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

// GET /api/organizer/content-studio/status — Shared provider status & quota (zero secrets)
router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

// POST /api/organizer/content-studio/generate — Generate copy or poster creative briefs
router.post('/generate', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      action?: string;
      eventId?: string;
      context?: ContentStudioContext;
    };

    const action = String(body.action || '').trim().toUpperCase() as ContentStudioAction;
    if (!(CONTENT_STUDIO_ACTIONS as readonly string[]).includes(action)) {
      res.status(400).json({
        error: `Invalid action. Supported actions: ${CONTENT_STUDIO_ACTIONS.join(', ')}`,
      });
      return;
    }

    let hydratedContext: ContentStudioContext =
      body.context && typeof body.context === 'object' ? { ...body.context } : {};

    // Hydrate ground truth from DB & enforce organizer-level isolation when eventId is supplied
    if (body.eventId) {
      const event = await prisma.event.findUnique({
        where: { id: String(body.eventId) },
        select: {
          id: true,
          slug: true,
          organizerPgId: true,
          organizerName: true,
          title: true,
          subtitle: true,
          category: true,
          city: true,
          neighborhood: true,
          venueName: true,
          address: true,
          dateDisplay: true,
          minPriceInr: true,
          description: true,
          highlights: true,
          refundPolicy: true,
        },
      });
      if (!event) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      if (req.user!.role !== 'ADMIN' && event.organizerPgId !== req.user!.id) {
        res.status(403).json({
          error: 'Forbidden: you can only generate promotional content for your own events.',
        });
        return;
      }
      hydratedContext = {
        ...hydratedContext,
        title: event.title,
        subtitle: event.subtitle,
        category: event.category,
        city: event.city,
        neighborhood: event.neighborhood,
        venueName: event.venueName,
        address: event.address,
        dateDisplay: event.dateDisplay,
        minPriceInr: event.minPriceInr,
        description: event.description,
        highlights: event.highlights,
        refundPolicy: event.refundPolicy,
        organizerName: event.organizerName,
        bookingUrl: hydratedContext.bookingUrl || `/events/${event.slug || event.id}`,
      };
    }

    const result = await runContentStudio({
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

// POST /api/organizer/content-studio/feedback — Lightweight feedback telemetry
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
  console.info('[AI Content Studio Feedback]', {
    organizerId: req.user!.id,
    action: String(action || '').slice(0, 40),
    helpful,
    reason: reason ? String(reason).slice(0, 200) : undefined,
  });
  res.status(202).json({ recorded: true });
});

export default router;

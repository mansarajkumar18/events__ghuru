import { Router } from 'express';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus } from '../services/ai/assistantService.js';
import {
  MARKETING_ACTIONS,
  type MarketingAction,
  type MarketingEventContext,
} from '../services/ai/marketingAssistantTemplates.js';
import {
  fetchOrganizerMarketingPerformance,
  runMarketingAssistant,
} from '../services/ai/marketingAssistantService.js';
import {
  addActivityToCampaign,
  buildCalendarViews,
  createCampaign,
  deleteActivityFromCampaign,
  deleteCampaign,
  getCampaignAuthorized,
  listCampaignsForOrganizer,
  updateActivityInCampaign,
  updateCampaignMeta,
} from '../services/ai/marketingCalendarStore.js';
import {
  deleteSavedPromoContent,
  generatePromoContent,
  listSavedPromoContent,
  PROMO_CONTENT_TYPES,
  PROMO_LENGTHS,
  PROMO_PLATFORMS,
  PROMO_TONES,
  savePromoContent,
  updateSavedPromoContent,
  type PromoContentType,
  type PromoLength,
  type PromoPlatform,
  type PromoTone,
} from '../services/ai/marketingContentService.js';

const router = Router();

// All AI 6 Marketing Assistant routes require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

// GET /api/organizer/marketing-assistant/status — Shared provider status & quota (zero secrets)
router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

// GET /api/organizer/marketing-assistant/performance — Verified zero-PII UTM, campaign & promo metrics
router.get('/performance', async (req: AuthRequest, res, next) => {
  try {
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

    const result = await fetchOrganizerMarketingPerformance({
      organizerId: req.user!.id,
      role: req.user!.role,
      eventId,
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

// POST /api/organizer/marketing-assistant/strategy — Convenience endpoint delegating to STRATEGY engine
router.post('/strategy', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      eventId?: string;
      excludeDemo?: boolean;
      context?: MarketingEventContext;
    };
    const result = await runMarketingAssistant({
      organizerId: req.user!.id,
      role: req.user!.role,
      action: 'STRATEGY',
      eventId: typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : undefined,
      excludeDemo: typeof body.excludeDemo === 'boolean' ? body.excludeDemo : undefined,
      context: body.context && typeof body.context === 'object' ? body.context : undefined,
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

// POST /api/organizer/marketing-assistant/generate — Strategy, Campaign Plan, Calendar, Performance Advice
router.post('/generate', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      action?: string;
      eventId?: string;
      excludeDemo?: boolean;
      context?: MarketingEventContext;
    };

    const action = String(body.action || '').trim().toUpperCase() as MarketingAction;
    if (!(MARKETING_ACTIONS as readonly string[]).includes(action)) {
      res.status(400).json({
        error: `Invalid action. Supported actions: ${MARKETING_ACTIONS.join(', ')}`,
      });
      return;
    }

    const eventId =
      typeof body.eventId === 'string' && body.eventId.trim()
        ? body.eventId.trim()
        : undefined;

    const result = await runMarketingAssistant({
      organizerId: req.user!.id,
      role: req.user!.role,
      action,
      eventId,
      excludeDemo: typeof body.excludeDemo === 'boolean' ? body.excludeDemo : undefined,
      context: body.context && typeof body.context === 'object' ? body.context : undefined,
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

// POST /api/organizer/marketing-assistant/feedback — Lightweight non-blocking telemetry
router.post('/feedback', (req: AuthRequest, res) => {
  const { action, helpful } = (req.body || {}) as { action?: string; helpful?: boolean };
  if (typeof helpful !== 'boolean') {
    res.status(400).json({ error: 'Boolean helpful field is required' });
    return;
  }
  console.info('[AI Marketing Assistant Feedback]', {
    organizerId: req.user!.id,
    action: String(action || '').slice(0, 40),
    helpful,
  });
  res.status(202).json({ recorded: true });
});

// ===================== PHASE 3: CAMPAIGN CALENDAR MANAGEMENT =====================

router.get('/campaigns', (req: AuthRequest, res) => {
  const eventId =
    typeof req.query.eventId === 'string' && req.query.eventId.trim()
      ? req.query.eventId.trim()
      : undefined;
  const campaigns = listCampaignsForOrganizer(req.user!.id, req.user!.role, eventId);
  res.json({ ok: true, campaigns });
});

router.post('/campaigns', (req: AuthRequest, res) => {
  const body = (req.body || {}) as {
    eventId?: string;
    title?: string;
    cadenceSummary?: string;
    eventDate?: string;
    activities?: Array<{
      stage?: string;
      scheduledDate: string;
      dayLabel?: string;
      channel: string;
      activityType?: string;
      topic: string;
      description?: string;
      objective?: string;
      ai2SuggestedAction?: string;
    }>;
  };
  const result = createCampaign({
    organizerId: req.user!.id,
    eventId: body.eventId,
    title: body.title || '',
    cadenceSummary: body.cadenceSummary,
    eventDate: body.eventDate,
    activities: Array.isArray(body.activities) ? body.activities : [],
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.status(201).json({
    ok: true,
    campaign: result.campaign,
    duplicatesRemoved: result.duplicatesRemoved,
    views: buildCalendarViews(result.campaign),
  });
});

router.get('/campaigns/:id', (req: AuthRequest, res) => {
  const auth = getCampaignAuthorized(String(req.params.id), req.user!.id, req.user!.role);
  if (!auth.ok) {
    res.status(auth.statusCode).json({ error: auth.error });
    return;
  }
  res.json({ ok: true, campaign: auth.campaign, views: buildCalendarViews(auth.campaign) });
});

router.patch('/campaigns/:id', (req: AuthRequest, res) => {
  const body = (req.body || {}) as { title?: string; status?: string };
  const result = updateCampaignMeta({
    campaignId: String(req.params.id),
    organizerId: req.user!.id,
    role: req.user!.role,
    title: body.title,
    status: body.status,
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ ok: true, campaign: result.campaign, views: buildCalendarViews(result.campaign) });
});

router.delete('/campaigns/:id', (req: AuthRequest, res) => {
  const result = deleteCampaign(String(req.params.id), req.user!.id, req.user!.role);
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ ok: true, deletedId: result.deletedId });
});

router.post('/campaigns/:id/activities', (req: AuthRequest, res) => {
  const result = addActivityToCampaign({
    campaignId: String(req.params.id),
    organizerId: req.user!.id,
    role: req.user!.role,
    activity: req.body || {},
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.status(201).json({
    ok: true,
    activity: result.activity,
    campaign: result.campaign,
    views: buildCalendarViews(result.campaign),
  });
});

router.patch('/campaigns/:id/activities/:activityId', (req: AuthRequest, res) => {
  const result = updateActivityInCampaign({
    campaignId: String(req.params.id),
    activityId: String(req.params.activityId),
    organizerId: req.user!.id,
    role: req.user!.role,
    patch: req.body || {},
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    activity: result.activity,
    campaign: result.campaign,
    views: buildCalendarViews(result.campaign),
  });
});

router.delete('/campaigns/:id/activities/:activityId', (req: AuthRequest, res) => {
  const result = deleteActivityFromCampaign({
    campaignId: String(req.params.id),
    activityId: String(req.params.activityId),
    organizerId: req.user!.id,
    role: req.user!.role,
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ ok: true, campaign: result.campaign, views: buildCalendarViews(result.campaign) });
});

// ===================== PHASE 4: PROMOTIONAL CONTENT GENERATION & MANAGEMENT =====================

router.post('/content/generate', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const platform = String(body.platform || '').trim().toUpperCase() as PromoPlatform;
    const contentType = String(body.contentType || 'EVENT_ANNOUNCEMENT').trim().toUpperCase() as PromoContentType;

    if (!(PROMO_PLATFORMS as readonly string[]).includes(platform)) {
      res.status(400).json({ error: `Invalid platform. Supported: ${PROMO_PLATFORMS.join(', ')}` });
      return;
    }
    if (!(PROMO_CONTENT_TYPES as readonly string[]).includes(contentType)) {
      res.status(400).json({ error: `Invalid contentType. Supported: ${PROMO_CONTENT_TYPES.join(', ')}` });
      return;
    }

    const rawTone = String(body.tone || 'FRIENDLY').trim().toUpperCase() as PromoTone;
    const rawLength = String(body.length || 'MEDIUM').trim().toUpperCase() as PromoLength;

    const result = await generatePromoContent({
      organizerId: req.user!.id,
      role: req.user!.role,
      eventId: typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : undefined,
      campaignId: typeof body.campaignId === 'string' && body.campaignId.trim() ? body.campaignId.trim() : undefined,
      activityId: typeof body.activityId === 'string' && body.activityId.trim() ? body.activityId.trim() : undefined,
      platform,
      contentType,
      tone: (PROMO_TONES as readonly string[]).includes(rawTone) ? rawTone : 'FRIENDLY',
      length: (PROMO_LENGTHS as readonly string[]).includes(rawLength) ? rawLength : 'MEDIUM',
      language: typeof body.language === 'string' ? body.language : 'English',
      targetAudience: typeof body.targetAudience === 'string' ? body.targetAudience : undefined,
      objective: typeof body.objective === 'string' ? body.objective : undefined,
      customNotes: typeof body.customNotes === 'string' ? body.customNotes : undefined,
      eventTitle: typeof body.eventTitle === 'string' ? body.eventTitle : undefined,
      eventDescription: typeof body.eventDescription === 'string' ? body.eventDescription : undefined,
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

router.get('/content', (req: AuthRequest, res) => {
  const items = listSavedPromoContent({
    organizerId: req.user!.id,
    role: req.user!.role,
    eventId: typeof req.query.eventId === 'string' ? req.query.eventId : undefined,
    campaignId: typeof req.query.campaignId === 'string' ? req.query.campaignId : undefined,
    activityId: typeof req.query.activityId === 'string' ? req.query.activityId : undefined,
  });
  res.json({ ok: true, items, persistenceMode: 'IN_MEMORY_SESSION' });
});

router.post('/content', (req: AuthRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const platform = String(body.platform || 'INSTAGRAM_POST').trim().toUpperCase() as PromoPlatform;
  const contentType = String(body.contentType || 'EVENT_ANNOUNCEMENT').trim().toUpperCase() as PromoContentType;
  if (!(PROMO_PLATFORMS as readonly string[]).includes(platform)) {
    res.status(400).json({ error: `Invalid platform. Supported: ${PROMO_PLATFORMS.join(', ')}` });
    return;
  }
  if (!(PROMO_CONTENT_TYPES as readonly string[]).includes(contentType)) {
    res.status(400).json({ error: `Invalid contentType. Supported: ${PROMO_CONTENT_TYPES.join(', ')}` });
    return;
  }
  const result = savePromoContent({
    organizerId: req.user!.id,
    role: req.user!.role,
    eventId: typeof body.eventId === 'string' ? body.eventId : null,
    campaignId: typeof body.campaignId === 'string' ? body.campaignId : null,
    activityId: typeof body.activityId === 'string' ? body.activityId : null,
    platform,
    contentType,
    tone: typeof body.tone === 'string' ? (body.tone.toUpperCase() as PromoTone) : undefined,
    language: typeof body.language === 'string' ? body.language : undefined,
    length: typeof body.length === 'string' ? (body.length.toUpperCase() as PromoLength) : undefined,
    headline: String(body.headline || ''),
    body: String(body.body || ''),
    cta: typeof body.cta === 'string' ? body.cta : undefined,
    hashtags: Array.isArray(body.hashtags) ? body.hashtags.map(String) : undefined,
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.status(201).json({ ok: true, content: result.content });
});

router.patch('/content/:contentId', (req: AuthRequest, res) => {
  const result = updateSavedPromoContent({
    contentId: String(req.params.contentId),
    organizerId: req.user!.id,
    role: req.user!.role,
    patch: req.body || {},
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ ok: true, content: result.content });
});

router.delete('/content/:contentId', (req: AuthRequest, res) => {
  const result = deleteSavedPromoContent(String(req.params.contentId), req.user!.id, req.user!.role);
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ ok: true, deletedId: result.deletedId });
});

export default router;

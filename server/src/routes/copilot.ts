import { Router } from 'express';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth.js';
import { getOrganizerAiStatus } from '../services/ai/assistantService.js';
import {
  createConversation,
  deleteConversationAuthorized,
  getConversationAuthorized,
  listConversationsForOrganizer,
} from '../services/ai/copilotConversationStore.js';
import { confirmCopilotAction, handleCopilotChat } from '../services/ai/copilotOrchestrator.js';

const router = Router();

// All AI 8 Copilot routes require authenticated ORGANIZER or ADMIN
router.use(authenticate, requireRole('ORGANIZER', 'ADMIN'));

router.get('/status', (req: AuthRequest, res) => {
  res.json(getOrganizerAiStatus(req.user!.id));
});

router.get('/conversations', (req: AuthRequest, res) => {
  res.json({
    ok: true,
    persistenceMode: 'IN_MEMORY_SESSION',
    conversations: listConversationsForOrganizer(req.user!.id, req.user!.role).map((c) => ({
      id: c.id,
      title: c.title,
      messageCount: c.messages.length,
      updatedAt: c.updatedAt,
    })),
  });
});

router.post('/conversations', (req: AuthRequest, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
  const convo = createConversation(req.user!.id, title);
  res.status(201).json({ ok: true, conversation: convo });
});

router.get('/conversations/:id', (req: AuthRequest, res) => {
  const auth = getConversationAuthorized(String(req.params.id), req.user!.id, req.user!.role);
  if (!auth.ok) {
    res.status(auth.statusCode).json({ error: auth.error });
    return;
  }
  res.json({ ok: true, conversation: auth.conversation });
});

router.delete('/conversations/:id', (req: AuthRequest, res) => {
  const resDel = deleteConversationAuthorized(String(req.params.id), req.user!.id, req.user!.role);
  if (!resDel.ok) {
    res.status(resDel.statusCode).json({ error: resDel.error });
    return;
  }
  res.json({ ok: true, deletedId: resDel.deletedId });
});

router.post('/chat', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as {
      message?: string;
      conversationId?: string;
      eventId?: string;
    };
    const result = await handleCopilotChat({
      organizerId: req.user!.id,
      role: req.user!.role,
      message: String(body.message || ''),
      conversationId: typeof body.conversationId === 'string' && body.conversationId.trim() ? body.conversationId.trim() : undefined,
      eventId: typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : undefined,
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

router.post('/actions/confirm', async (req: AuthRequest, res, next) => {
  try {
    const body = (req.body || {}) as { type?: string; eventId?: string };
    const result = await confirmCopilotAction({
      organizerId: req.user!.id,
      role: req.user!.role,
      type: String(body.type || ''),
      eventId: typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : undefined,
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

router.post('/feedback', (req: AuthRequest, res) => {
  const { helpful } = (req.body || {}) as { helpful?: boolean };
  if (typeof helpful !== 'boolean') {
    res.status(400).json({ error: 'Boolean helpful field is required' });
    return;
  }
  console.info('[AI Copilot Feedback]', { organizerId: req.user!.id, helpful });
  res.status(202).json({ recorded: true });
});

export default router;

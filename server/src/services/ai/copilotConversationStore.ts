// AI 8 – Ghuru AI Organiser Copilot Conversation Store
// Organizer-isolated in-memory thread history (zero DB schema migrations required for MVP).

import crypto from 'node:crypto';
import type { CopilotIntent } from './copilotIntentRouter.js';

export interface CopilotDataCard {
  label: string;
  value: string;
  hint?: string;
}

export interface CopilotLink {
  label: string;
  to: string;
}

export interface CopilotPendingAction {
  actionId: string;
  type: 'GENERATE_PERFORMANCE_REPORT' | 'GENERATE_MARKETING_STRATEGY' | 'GENERATE_REVENUE_FORECAST';
  title: string;
  summary: string;
  eventId?: string;
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  intent?: CopilotIntent;
  dataCards?: CopilotDataCard[];
  suggestedLinks?: CopilotLink[];
  pendingAction?: CopilotPendingAction | null;
  createdAt: string;
}

export interface CopilotConversation {
  id: string;
  organizerId: string;
  title: string;
  messages: CopilotMessage[];
  createdAt: string;
  updatedAt: string;
}

const conversationStore = new Map<string, CopilotConversation>();
const MAX_MESSAGES_PER_CONVO = 40;
const MAX_CONVERSATIONS = 200;

export function createConversation(organizerId: string, title?: string): CopilotConversation {
  if (conversationStore.size >= MAX_CONVERSATIONS) {
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [k, v] of conversationStore.entries()) {
      const ts = Date.parse(v.updatedAt);
      if (ts < oldestTs) {
        oldestTs = ts;
        oldestKey = k;
      }
    }
    if (oldestKey) conversationStore.delete(oldestKey);
  }
  const nowIso = new Date().toISOString();
  const convo: CopilotConversation = {
    id: `cpl_${crypto.randomBytes(5).toString('hex')}`,
    organizerId,
    title: String(title || 'New Copilot Chat').trim().slice(0, 80) || 'New Copilot Chat',
    messages: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  conversationStore.set(convo.id, convo);
  return convo;
}

export function listConversationsForOrganizer(organizerId: string, role: string): CopilotConversation[] {
  const out: CopilotConversation[] = [];
  for (const c of conversationStore.values()) {
    if (role !== 'ADMIN' && c.organizerId !== organizerId) continue;
    out.push(c);
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getConversationAuthorized(
  conversationId: string,
  organizerId: string,
  role: string
): { ok: true; conversation: CopilotConversation } | { ok: false; statusCode: number; error: string } {
  const found = conversationStore.get(conversationId);
  if (!found) return { ok: false, statusCode: 404, error: 'Conversation not found.' };
  if (role !== 'ADMIN' && found.organizerId !== organizerId) {
    return { ok: false, statusCode: 403, error: 'Forbidden: cannot access another organizer\'s conversation.' };
  }
  return { ok: true, conversation: found };
}

export function deleteConversationAuthorized(conversationId: string, organizerId: string, role: string) {
  const auth = getConversationAuthorized(conversationId, organizerId, role);
  if (!auth.ok) return auth;
  conversationStore.delete(conversationId);
  return { ok: true as const, deletedId: conversationId };
}

export function appendMessageToConversation(
  convo: CopilotConversation,
  msg: Omit<CopilotMessage, 'id' | 'createdAt'>
): CopilotMessage {
  const record: CopilotMessage = {
    ...msg,
    id: `msg_${crypto.randomBytes(4).toString('hex')}`,
    createdAt: new Date().toISOString(),
  };
  convo.messages.push(record);
  if (convo.messages.length > MAX_MESSAGES_PER_CONVO) {
    convo.messages = convo.messages.slice(-MAX_MESSAGES_PER_CONVO);
  }
  if (convo.title === 'New Copilot Chat' && msg.role === 'user') {
    convo.title = msg.content.trim().slice(0, 56) || 'Copilot Chat';
  }
  convo.updatedAt = record.createdAt;
  return record;
}

export function getRecentContextWindow(convo: CopilotConversation, limit = 6) {
  return convo.messages.slice(-limit).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 300),
  }));
}

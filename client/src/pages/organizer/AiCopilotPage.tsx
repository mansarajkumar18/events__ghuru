import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import type { EventDoc } from '../../types';

interface CopilotDataCard {
  label: string;
  value: string;
  hint?: string;
}

interface CopilotLink {
  label: string;
  to: string;
}

interface PendingAction {
  actionId: string;
  type: string;
  title: string;
  summary: string;
  eventId?: string;
}

interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  intent?: string;
  dataCards?: CopilotDataCard[];
  suggestedLinks?: CopilotLink[];
  pendingAction?: PendingAction | null;
  createdAt: string;
}

interface ConversationSummary {
  id: string;
  title: string;
  messageCount: number;
  updatedAt: string;
}

interface AiStatusResp {
  configured: boolean;
  provider: string;
  dailyLimit: number;
  remainingToday: number;
}

const STARTER_PROMPTS = [
  'Show my upcoming events',
  'What is my total collected revenue?',
  'How many tickets have I sold?',
  'Summarise my recent bookings',
  'How are my events performing?',
  'Predict my revenue',
  'Help me create a marketing strategy',
  'What should I price my tickets?',
];

export function AiCopilotPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState<AiStatusResp | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'up' | 'down'>>({});
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [dash, convResp, st] = await Promise.all([
          apiFetch<{ events: EventDoc[] }>('/organizer/dashboard'),
          apiFetch<{ conversations: ConversationSummary[] }>('/organizer/copilot/conversations').catch(() => ({ conversations: [] })),
          apiFetch<AiStatusResp>('/organizer/copilot/status').catch(() => null),
        ]);
        if (!active) return;
        setEvents(Array.isArray(dash.events) ? dash.events : []);
        setConversations(convResp.conversations || []);
        if (st) setStatus(st);
      } catch {
        if (active) setEvents([]);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function loadConversation(id: string) {
    setErrorMsg('');
    try {
      const resp = await apiFetch<{ conversation: { id: string; messages: CopilotMessage[] } }>(
        `/organizer/copilot/conversations/${id}`
      );
      setActiveConvoId(resp.conversation.id);
      setMessages(resp.conversation.messages || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load conversation.');
    }
  }

  async function handleNewChat() {
    setActiveConvoId(null);
    setMessages([]);
    setErrorMsg('');
  }

  async function handleDeleteConvo(id: string) {
    if (!window.confirm('Delete this conversation?')) return;
    try {
      await apiFetch(`/organizer/copilot/conversations/${id}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConvoId === id) {
        setActiveConvoId(null);
        setMessages([]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function sendFeedback(msgId: string, helpful: boolean) {
    setFeedbackMap((prev) => ({ ...prev, [msgId]: helpful ? 'up' : 'down' }));
    await apiFetch('/organizer/copilot/feedback', {
      method: 'POST',
      body: JSON.stringify({ helpful }),
    }).catch(() => {});
  }

  async function sendMessage(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setSending(true);
    setErrorMsg('');
    if (!textOverride) setInput('');
    try {
      const resp = await apiFetch<{
        conversationId: string;
        conversationTitle: string;
        message: CopilotMessage;
      }>('/organizer/copilot/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          conversationId: activeConvoId || undefined,
          eventId: selectedEventId || undefined,
        }),
      });
      setActiveConvoId(resp.conversationId);
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', content: text, createdAt: new Date().toISOString() },
        resp.message,
      ]);
      setConversations((prev) => {
        const rest = prev.filter((c) => c.id !== resp.conversationId);
        return [
          { id: resp.conversationId, title: resp.conversationTitle, messageCount: messages.length + 2, updatedAt: new Date().toISOString() },
          ...rest,
        ];
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to get response.');
    } finally {
      setSending(false);
    }
  }

  async function handleConfirmAction(action: PendingAction) {
    setConfirming(true);
    setErrorMsg('');
    try {
      await apiFetch('/organizer/copilot/actions/confirm', {
        method: 'POST',
        body: JSON.stringify({ type: action.type, eventId: action.eventId }),
      });
      setNotice('Action completed successfully.');
      setTimeout(() => setNotice(''), 3000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setConfirming(false);
    }
  }

  return (
    <OrganizerLayout>
      <div className="max-w-7xl mx-auto flex flex-col gap-md pb-xl overflow-x-hidden">
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-sm">
          <div>
            <div className="inline-flex items-center gap-xs px-sm py-xxs rounded-full bg-brand-primary/10 text-brand-primary text-xs font-semibold mb-xxs">
              <span className="material-symbols-outlined text-[15px]">smart_toy</span>
              AI 8 • Ghuru AI Copilot
            </div>
            <h1 className="text-h1 font-extrabold text-text-primary tracking-tight">Ghuru AI Organiser Copilot</h1>
            <p className="text-xs text-text-secondary">Ask about your events, ticket sales, collected revenue, reviews, forecasts, pricing, and marketing — powered by verified data.</p>
          </div>
          <div className="flex flex-wrap items-center gap-xs shrink-0">
            {status && (
              <span
                className={`inline-flex items-center px-sm py-1 rounded-full text-xs font-semibold border ${
                  status.configured
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {status.configured ? `AI Ready • ${status.remainingToday}/${status.dailyLimit} left` : 'Data-Only Mode'}
              </span>
            )}
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              aria-label="Filter event context"
              className="h-9 px-sm rounded-md border border-border-line bg-white text-xs shrink-0"
            >
              <option value="">All My Events (Context)</option>
              {events.map((ev) => {
                const id = ev._id || (ev as unknown as { id?: string }).id || '';
                return <option key={id} value={id}>{ev.title}</option>;
              })}
            </select>
          </div>
        </header>

        {errorMsg && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-md py-sm text-xs text-amber-900">{errorMsg}</div>}
        {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-md py-sm text-xs text-emerald-800">{notice}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-md">
          {/* Sidebar Conversations */}
          <aside className="rounded-xl border border-border-line bg-white p-sm flex flex-col gap-xs h-fit">
            <button
              type="button"
              onClick={() => void handleNewChat()}
              className="w-full h-9 rounded-md bg-brand-primary text-white text-xs font-semibold cursor-pointer hover:opacity-90"
            >
              + New Conversation
            </button>
            <div className="text-[11px] font-bold uppercase text-text-secondary mt-xs px-1">History</div>
            {conversations.length === 0 ? (
              <p className="text-[11px] text-text-secondary px-1">No conversations yet.</p>
            ) : (
              <ul className="flex flex-col gap-1 max-h-96 overflow-y-auto">
                {conversations.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-1 rounded px-2 py-1.5 text-xs hover:bg-bg-soft">
                    <button
                      type="button"
                      onClick={() => void loadConversation(c.id)}
                      className={`truncate text-left flex-1 cursor-pointer ${activeConvoId === c.id ? 'font-bold text-brand-primary' : 'text-text-primary'}`}
                    >
                      {c.title}
                    </button>
                    <button type="button" onClick={() => void handleDeleteConvo(c.id)} className="text-[10px] text-red-700 hover:underline cursor-pointer">×</button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          {/* Main Chat Window */}
          <section className="lg:col-span-3 rounded-xl border border-border-line bg-white flex flex-col min-h-[520px] shadow-sm">
            <div className="flex-1 p-md overflow-y-auto flex flex-col gap-md">
              {messages.length === 0 ? (
                <div className="my-auto text-center flex flex-col items-center gap-md">
                  <span className="material-symbols-outlined text-4xl text-brand-primary">smart_toy</span>
                  <p className="text-sm font-semibold text-text-primary">How can I help with your events today?</p>
                  <div className="flex flex-wrap justify-center gap-xs max-w-2xl">
                    {STARTER_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void sendMessage(q)}
                        className="px-sm py-1.5 rounded-full border border-border-line bg-bg-soft/60 text-xs text-text-primary hover:border-brand-primary cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className={`flex flex-col gap-xs ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[90%] rounded-xl px-md py-sm text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-brand-primary text-white'
                          : 'bg-bg-soft text-text-primary border border-border-line'
                      }`}
                    >
                      {m.content}
                    </div>
                    {m.dataCards && m.dataCards.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-xs w-full max-w-[95%]">
                        {m.dataCards.map((dc, i) => (
                          <div key={i} className="rounded-lg border border-border-line bg-white px-sm py-xs">
                            <div className="text-[10px] text-text-secondary">{dc.label}</div>
                            <div className="text-sm font-extrabold text-text-primary">{dc.value}</div>
                          </div>
                        ))}
                      </div>
                    )}
                    {m.pendingAction && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-sm text-xs max-w-[90%] flex flex-wrap items-center justify-between gap-sm">
                        <div>
                          <div className="font-bold text-amber-900">{m.pendingAction.title}</div>
                          <div className="text-amber-800">{m.pendingAction.summary}</div>
                        </div>
                        <button
                          type="button"
                          disabled={confirming}
                          onClick={() => void handleConfirmAction(m.pendingAction!)}
                          className="px-sm py-1 rounded bg-brand-primary text-white font-semibold text-xs cursor-pointer"
                        >
                          {confirming ? 'Running...' : 'Confirm Action'}
                        </button>
                      </div>
                    )}
                    {m.suggestedLinks && m.suggestedLinks.length > 0 && (
                      <div className="flex flex-wrap gap-xs">
                        {m.suggestedLinks.map((lnk) => (
                          <Link key={lnk.to} to={lnk.to} className="px-sm py-1 rounded-full border border-brand-primary/30 text-brand-primary text-[11px] font-semibold hover:bg-brand-primary/5">
                            {lnk.label} →
                          </Link>
                        ))}
                      </div>
                    )}
                    {m.role === 'assistant' && (
                      <div className="flex items-center gap-xs text-[10px] text-text-secondary">
                        <span>Helpful?</span>
                        <button
                          type="button"
                          onClick={() => void sendFeedback(m.id, true)}
                          className={`px-1.5 py-0.5 rounded border cursor-pointer ${feedbackMap[m.id] === 'up' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'border-border-line'}`}
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => void sendFeedback(m.id, false)}
                          className={`px-1.5 py-0.5 rounded border cursor-pointer ${feedbackMap[m.id] === 'down' ? 'bg-red-50 border-red-300 text-red-800' : 'border-border-line'}`}
                        >
                          No
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => { e.preventDefault(); void sendMessage(); }}
              className="p-sm border-t border-border-line flex gap-xs"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Ghuru AI about your events, revenue, tickets, or marketing..."
                className="flex-1 h-10 px-sm rounded-md border border-border-line text-xs"
                disabled={sending}
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="h-10 px-md rounded-md bg-brand-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer"
              >
                {sending ? 'Sending...' : 'Send'}
              </button>
            </form>
          </section>
        </div>
      </div>
    </OrganizerLayout>
  );
}

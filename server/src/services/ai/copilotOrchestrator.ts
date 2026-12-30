// AI 8 – Ghuru AI Organiser Copilot Orchestrator
// Routes verified natural-language queries to existing AI 1–7 services & zero-PII Prisma reads.
// Never duplicates AI 1–7 prompt logic. Never exposes another organizer's data or PII.

import crypto from 'node:crypto';
import { prisma } from '../../config/postgres.js';
import { callAiModel, getAiProviderConfig } from './provider.js';
import { detectPromptInjection, redactPii, sanitizeString } from './safety.js';
import {
  checkOrganizerRateAndQuota,
  getOrganizerAiStatus,
  recordAiUsage,
} from './assistantService.js';
import { fetchOrganizerInsightsSummary } from './insightsService.js';
import {
  fetchOrganizerRevenueData,
  generateOrganizerRevenueForecast,
} from './revenuePredictorService.js';
import {
  fetchOrganizerMarketingPerformance,
  runMarketingAssistant,
} from './marketingAssistantService.js';
import {
  fetchEventPerformanceMetrics,
  fetchOrganizerEventsPerformanceList,
  generateEventPerformanceReport,
} from './performanceAnalyzerService.js';
import { classifyCopilotIntent, type CopilotIntent } from './copilotIntentRouter.js';
import {
  appendMessageToConversation,
  createConversation,
  getConversationAuthorized,
  getRecentContextWindow,
  type CopilotDataCard,
  type CopilotLink,
  type CopilotPendingAction,
} from './copilotConversationStore.js';

function fmtInr(n: number): string {
  return `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
}

export async function handleCopilotChat(params: {
  organizerId: string;
  role: string;
  message: string;
  conversationId?: string;
  eventId?: string;
}) {
  const cleanMsg = redactPii(sanitizeString(params.message, 1200));
  if (!cleanMsg || cleanMsg.trim().length < 2) {
    return { ok: false as const, statusCode: 400, error: 'Please enter a question (2+ characters).' };
  }
  if (detectPromptInjection(cleanMsg)) {
    return {
      ok: false as const,
      statusCode: 400,
      error: 'Your message contains disallowed instruction-like phrasing. Please ask a normal event business question.',
    };
  }

  // Authorize or create conversation
  let convo;
  if (params.conversationId) {
    const auth = getConversationAuthorized(params.conversationId, params.organizerId, params.role);
    if (!auth.ok) return { ok: false as const, statusCode: auth.statusCode, error: auth.error };
    convo = auth.conversation;
  } else {
    convo = createConversation(params.organizerId);
  }

  // Optional event ownership check upfront
  if (params.eventId) {
    const ev = await prisma.event
      .findUnique({ where: { id: params.eventId }, select: { id: true, organizerPgId: true } })
      .catch(() => null);
    if (!ev) return { ok: false as const, statusCode: 404, error: 'Selected event not found.' };
    if (params.role !== 'ADMIN' && ev.organizerPgId !== params.organizerId) {
      return {
        ok: false as const,
        statusCode: 403,
        error: 'Forbidden: cannot query data for another organizer\'s event.',
      };
    }
  }

  appendMessageToConversation(convo, { role: 'user', content: cleanMsg });

  const { intent } = classifyCopilotIntent(cleanMsg);
  const dataCards: CopilotDataCard[] = [];
  const suggestedLinks: CopilotLink[] = [];
  let pendingAction: CopilotPendingAction | null = null;
  let answerText = '';
  let contextJson: Record<string, unknown> = {};

  if (intent === 'UNSUPPORTED') {
    answerText =
      'I can only access your own authorized Events Ghuru data and cannot view other organizers’ records, run destructive database actions, or automatically send messages/ads. Try asking about your events, ticket sales, collected revenue, reviews, or marketing strategy.';
  } else if (intent === 'UPCOMING_EVENTS') {
    const evs = await prisma.event
      .findMany({
        where: { organizerPgId: params.organizerId },
        select: { id: true, title: true, city: true, dateDisplay: true, status: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      })
      .catch(() => []);
    contextJson = { eventsCount: evs.length, events: evs };
    dataCards.push({ label: 'Authorized Events', value: String(evs.length) });
    answerText =
      evs.length === 0
        ? 'You do not have any events yet. Create your first event to start tracking bookings and performance.'
        : `Here are your latest ${evs.length} event(s): ${evs.map((e) => `${e.title} (${e.city}, ${e.status})`).join('; ')}.`;
    suggestedLinks.push({ label: 'Open Dashboard', to: '/organizer/dashboard' });
    suggestedLinks.push({ label: 'Create Event', to: '/organizer/create-event' });
  } else if (intent === 'TICKET_SALES' || intent === 'REVENUE_SUMMARY') {
    const rev = await fetchOrganizerRevenueData({
      organizerId: params.organizerId,
      role: params.role,
      eventId: params.eventId,
      page: 1,
      limit: 20,
    }).catch(() => null);
    if (rev && rev.ok) {
      const t = rev.data.totals;
      contextJson = { totals: t };
      dataCards.push(
        { label: 'Tickets Sold', value: String(t.confirmedTicketsSold) },
        { label: 'Gross Booking Value', value: fmtInr(t.grossBookingValueInr) },
        { label: 'Collected Revenue', value: fmtInr(t.actualCollectedRevenueInr) },
        { label: 'Realized Net Revenue', value: fmtInr(t.realizedNetRevenueInr) }
      );
      answerText = `Across ${t.eventsCount} event(s), you have sold ${t.confirmedTicketsSold} confirmed ticket(s). Gross booking value is ${fmtInr(t.grossBookingValueInr)}, actual collected payments are ${fmtInr(t.actualCollectedRevenueInr)}, completed refund adjustments are ${fmtInr(t.refundAdjustmentInr)}, and realized net revenue is ${fmtInr(t.realizedNetRevenueInr)}.`;
    } else {
      answerText = 'I could not retrieve your verified revenue records right now (database unavailable).';
    }
    suggestedLinks.push({ label: 'Open Revenue Predictor (AI 5)', to: '/organizer/revenue-predictor' });
  } else if (intent === 'BOOKING_SUMMARY') {
    const ins = await fetchOrganizerInsightsSummary({
      organizerId: params.organizerId,
      role: params.role,
      range: '30d',
      eventId: params.eventId,
    }).catch(() => null);
    if (ins && ins.ok) {
      const o = ins.summary.overview;
      contextJson = { overview: o };
      dataCards.push(
        { label: 'Total Bookings (30d)', value: String(o.totalBookings) },
        { label: 'Confirmed', value: String(o.confirmedBookings) },
        { label: 'Pending', value: String(o.pendingBookings) },
        { label: 'Cancelled', value: String(o.cancelledBookings) }
      );
      answerText = `In the last 30 days: ${o.confirmedBookings} confirmed, ${o.pendingBookings} pending, and ${o.cancelledBookings} cancelled bookings (${o.paidTickets} paid tickets).`;
    } else {
      answerText = 'Booking insights could not be loaded right now (database unavailable).';
    }
    suggestedLinks.push({ label: 'Open AI Insights (AI 4)', to: '/organizer/insights' });
  } else if (intent === 'REFUND_PAYMENTS' || intent === 'CUSTOMER_FEEDBACK' || intent === 'EVENT_PERFORMANCE') {
    if (params.eventId) {
      const pm = await fetchEventPerformanceMetrics({
        eventId: params.eventId,
        organizerId: params.organizerId,
        role: params.role,
      }).catch(() => null);
      if (pm && pm.ok) {
        const m = pm.metrics;
        contextJson = { tickets: m.tickets, revenue: m.revenue, feedback: m.feedback };
        dataCards.push(
          { label: 'Sold / Capacity', value: `${m.tickets.confirmedSold}/${m.tickets.totalCapacity}` },
          { label: 'Net Revenue', value: fmtInr(m.revenue.netRevenueInr) },
          { label: 'Completed Refunds', value: fmtInr(m.revenue.completedRefundAmountInr) },
          { label: 'Avg Rating', value: m.feedback.averageRating !== null ? `${m.feedback.averageRating}/5` : 'No Reviews' }
        );
        answerText = `${m.overview.title}: ${m.tickets.confirmedSold}/${m.tickets.totalCapacity} tickets sold (${m.tickets.sellThroughPct}%), net revenue ${fmtInr(m.revenue.netRevenueInr)}, completed refunds ${fmtInr(m.revenue.completedRefundAmountInr)} (${fmtInr(m.revenue.pendingRefundAmountInr)} pending not subtracted), and ${m.feedback.totalPublishedReviews} published review(s).`;
        pendingAction = {
          actionId: `act_${crypto.randomBytes(4).toString('hex')}`,
          type: 'GENERATE_PERFORMANCE_REPORT',
          title: 'Generate Full AI Performance Report',
          summary: `Run AI 7 deep-dive report for "${m.overview.title}" using verified metrics.`,
          eventId: m.overview.eventId,
        };
      } else {
        answerText = 'Performance metrics could not be loaded right now.';
      }
    } else {
      const list = await fetchOrganizerEventsPerformanceList({
        organizerId: params.organizerId,
        page: 1,
        limit: 5,
      }).catch(() => null);
      if (list && list.ok && list.items.length > 0) {
        const first = list.items[0];
        dataCards.push({ label: 'Events Analyzed', value: String(list.items.length) });
        answerText = `Latest event snapshot — ${first.overview.title}: ${first.tickets.confirmedSold}/${first.tickets.totalCapacity} sold, net revenue ${fmtInr(first.revenue.netRevenueInr)}, completed refunds ${fmtInr(first.revenue.completedRefundAmountInr)}. Select an event for a full scorecard.`;
      } else {
        answerText = 'No event performance records are available yet (or database is offline).';
      }
    }
    suggestedLinks.push({ label: 'Open Performance Analyzer (AI 7)', to: '/organizer/performance-analyzer' });
  } else if (intent === 'REVENUE_PREDICTION') {
    const fc = await generateOrganizerRevenueForecast({
      organizerId: params.organizerId,
      role: params.role,
      eventId: params.eventId,
    }).catch(() => null);
    if (fc && fc.ok) {
      const exp = fc.forecast.scenarios.find((s) => s.key === 'expected');
      contextJson = { confidence: fc.forecast.confidence, scenarios: fc.forecast.scenarios };
      if (exp) {
        dataCards.push(
          { label: 'Actual Gross', value: fmtInr(fc.forecast.actuals.actualGrossSalesInr) },
          { label: 'Expected Final (Est.)', value: fmtInr(exp.projectedGrossRevenueInr) },
          { label: 'Confidence', value: fc.forecast.confidence }
        );
      }
      answerText = `Forecast (${fc.forecast.confidence}): Expected scenario projects ${exp ? `${exp.projectedTotalTickets} tickets and ${fmtInr(exp.projectedGrossRevenueInr)} gross revenue (estimate only)` : 'no projection yet'}.`;
    } else {
      answerText = 'Revenue forecasts are temporarily unavailable (database offline).';
    }
    suggestedLinks.push({ label: 'Open Revenue Predictor (AI 5)', to: '/organizer/revenue-predictor' });
  } else if (intent === 'PRICING_ADVICE') {
    answerText =
      'For tier-by-tier pricing suggestions, break-even ticket counts, and fee-aware net payout modeling, open the AI Ticket Pricing Advisor (AI 3).';
    suggestedLinks.push({ label: 'Open AI Pricing Advisor (AI 3)', to: '/organizer/pricing-advisor' });
  } else if (intent === 'MARKETING_STRATEGY') {
    const mp = await fetchOrganizerMarketingPerformance({
      organizerId: params.organizerId,
      role: params.role,
      eventId: params.eventId,
    }).catch(() => null);
    if (mp && mp.ok) {
      dataCards.push(
        { label: 'Confirmed Bookings', value: String(mp.performance.totals.confirmedBookingsCount) },
        { label: 'Top Tracked Channel', value: mp.performance.topChannel || 'N/A' }
      );
      answerText = `On-platform marketing snapshot: ${mp.performance.totals.confirmedBookingsCount} confirmed bookings (${mp.performance.totals.trackedBookingsCount} UTM-tracked, ${mp.performance.totals.untrackedBookingsCount} direct/untracked). Open AI 6 Marketing Assistant to generate a strategy and campaign calendar.`;
    } else {
      answerText = 'Open AI 6 Marketing Assistant to build an event-specific strategy, campaign calendar, and promotional drafts.';
    }
    suggestedLinks.push({ label: 'Open AI Marketing Assistant (AI 6)', to: '/organizer/marketing-assistant' });
  } else if (intent === 'PROMO_CONTENT') {
    answerText =
      'To generate WhatsApp, Instagram, Facebook, Email copy, taglines, or poster concepts without duplicating work, jump straight into AI 2 Content Studio or AI 6 Marketing Assistant.';
    suggestedLinks.push({ label: 'Open AI Content Studio (AI 2)', to: '/organizer/content-studio' });
    suggestedLinks.push({ label: 'Open AI Marketing Assistant (AI 6)', to: '/organizer/marketing-assistant' });
  } else {
    // GENERAL_ORGANIZER — use configured LLM if available; otherwise return helpful navigation guidance honestly
    const cfg = getAiProviderConfig();
    if (cfg.configured) {
      const limit = checkOrganizerRateAndQuota(params.organizerId);
      if (limit.allowed) {
        const recent = getRecentContextWindow(convo, 6);
        const call = await callAiModel({
          systemPrompt:
            'You are Ghuru AI, the Events Ghuru organizer assistant. Answer concisely and practically. NEVER invent ticket counts, revenue, or customer data. Return JSON: { "reply": "string" }.',
          userPrompt: JSON.stringify({ question: cleanMsg, recentHistory: recent, context: contextJson }),
          maxOutputTokens: 500,
        });
        if (call.ok) {
          recordAiUsage(params.organizerId, call.tokensIn, call.tokensOut, call.estimatedCostUsd);
          try {
            const parsed = JSON.parse(call.rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
            answerText = sanitizeString((parsed as { reply?: string }).reply, 900) || call.rawText.slice(0, 900);
          } catch {
            answerText = call.rawText.slice(0, 900);
          }
        }
      }
    }
    if (!answerText) {
      answerText =
        'I can help you check upcoming events, ticket sales, collected revenue, refunds, customer reviews, revenue forecasts, pricing advice, marketing strategy, and event performance. Ask a specific question or open one of the AI tools below.';
    }
    suggestedLinks.push(
      { label: 'AI Insights (AI 4)', to: '/organizer/insights' },
      { label: 'Revenue Predictor (AI 5)', to: '/organizer/revenue-predictor' },
      { label: 'Marketing Assistant (AI 6)', to: '/organizer/marketing-assistant' },
      { label: 'Performance Analyzer (AI 7)', to: '/organizer/performance-analyzer' }
    );
  }

  const assistantMessage = appendMessageToConversation(convo, {
    role: 'assistant',
    content: answerText,
    intent,
    dataCards,
    suggestedLinks,
    pendingAction,
  });

  return {
    ok: true as const,
    conversationId: convo.id,
    conversationTitle: convo.title,
    intent,
    message: assistantMessage,
    quota: getOrganizerAiStatus(params.organizerId),
    persistenceMode: 'IN_MEMORY_SESSION' as const,
  };
}

export async function confirmCopilotAction(params: {
  organizerId: string;
  role: string;
  type: string;
  eventId?: string;
}) {
  const type = String(params.type || '').toUpperCase();
  if (type === 'GENERATE_PERFORMANCE_REPORT') {
    if (!params.eventId) {
      return { ok: false as const, statusCode: 400, error: 'eventId is required for performance report action.' };
    }
    return generateEventPerformanceReport({
      eventId: params.eventId,
      organizerId: params.organizerId,
      role: params.role,
    });
  }
  if (type === 'GENERATE_MARKETING_STRATEGY') {
    if (!params.eventId) {
      return { ok: false as const, statusCode: 400, error: 'eventId is required for marketing strategy action.' };
    }
    return runMarketingAssistant({
      organizerId: params.organizerId,
      role: params.role,
      action: 'STRATEGY',
      eventId: params.eventId,
    });
  }
  if (type === 'GENERATE_REVENUE_FORECAST') {
    return generateOrganizerRevenueForecast({
      organizerId: params.organizerId,
      role: params.role,
      eventId: params.eventId,
    });
  }
  return { ok: false as const, statusCode: 400, error: 'Unsupported or disallowed action type.' };
}

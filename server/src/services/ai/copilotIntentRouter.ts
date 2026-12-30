// AI 8 – Ghuru AI Organiser Copilot Deterministic Intent Router
// Classifies natural-language organizer queries without spending an extra LLM call.

export type CopilotIntent =
  | 'UPCOMING_EVENTS'
  | 'TICKET_SALES'
  | 'REVENUE_SUMMARY'
  | 'BOOKING_SUMMARY'
  | 'REFUND_PAYMENTS'
  | 'CUSTOMER_FEEDBACK'
  | 'EVENT_PERFORMANCE'
  | 'REVENUE_PREDICTION'
  | 'PRICING_ADVICE'
  | 'MARKETING_STRATEGY'
  | 'PROMO_CONTENT'
  | 'GENERAL_ORGANIZER'
  | 'UNSUPPORTED';

export interface IntentClassification {
  intent: CopilotIntent;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  reason: string;
}

export function classifyCopilotIntent(rawMessage: string): IntentClassification {
  const text = String(rawMessage || '').trim().toLowerCase();
  if (!text) {
    return { intent: 'GENERAL_ORGANIZER', confidence: 'LOW', reason: 'Empty message' };
  }

  // Explicitly refuse cross-organizer / destructive / unsupported external actions
  if (
    /other organizer|another organizer|competitor(?:'s)? private|delete (?:all|database|table)|drop table|meta ads roas|google ads spend|auto[- ]?publish|send (?:whatsapp|email) to all/i.test(
      text
    )
  ) {
    return {
      intent: 'UNSUPPORTED',
      confidence: 'HIGH',
      reason: 'Cross-organizer access, destructive operations, and external ad/messaging automation are not permitted.',
    };
  }

  if (/\b(refunds?|chargebacks?|failed payments?|payment failures?|payouts?|pending payments?)\b/i.test(text)) {
    return { intent: 'REFUND_PAYMENTS', confidence: 'HIGH', reason: 'Matched payment/refund keywords' };
  }
  if (/\b(predict|forecast|projection|optimistic|conservative|expected revenue)\b/i.test(text)) {
    return { intent: 'REVENUE_PREDICTION', confidence: 'HIGH', reason: 'Matched revenue prediction keywords' };
  }
  if (/\b(price|pricing|ticket prices?|early bird prices?|tier prices?|discount math)\b/i.test(text)) {
    return { intent: 'PRICING_ADVICE', confidence: 'HIGH', reason: 'Matched pricing keywords' };
  }
  if (/\b(instagram|captions?|whatsapp|facebook|email copy|taglines?|hashtags?|posters?|content studio)\b/i.test(text)) {
    return { intent: 'PROMO_CONTENT', confidence: 'HIGH', reason: 'Matched promotional content keywords' };
  }
  if (/\b(marketing|promote|promotion|campaigns?|calendars?|utm|more promotion)\b/i.test(text)) {
    return { intent: 'MARKETING_STRATEGY', confidence: 'HIGH', reason: 'Matched marketing strategy keywords' };
  }
  if (/\b(reviews?|ratings?|feedback|stars?|complaints?|satisfied|satisfaction)\b/i.test(text)) {
    return { intent: 'CUSTOMER_FEEDBACK', confidence: 'HIGH', reason: 'Matched customer feedback keywords' };
  }
  if (/\b(perform|performance|compare|comparison|trends?|improve|next event|check-in|attendance|scorecards?)\b/i.test(text)) {
    return { intent: 'EVENT_PERFORMANCE', confidence: 'HIGH', reason: 'Matched performance keywords' };
  }
  if (/\b(revenue|collected|earned|gross|net revenue|income|money|sales value)\b/i.test(text)) {
    return { intent: 'REVENUE_SUMMARY', confidence: 'HIGH', reason: 'Matched revenue keywords' };
  }
  if (/\b(how many tickets|tickets sold|ticket sales|sell[- ]?through|remaining capacity|seats left)\b/i.test(text)) {
    return { intent: 'TICKET_SALES', confidence: 'HIGH', reason: 'Matched ticket sales keywords' };
  }
  if (/\b(recent bookings?|bookings?|summarise.*bookings?|summarize.*bookings?|booking trends?|repeat buyers?)\b/i.test(text)) {
    return { intent: 'BOOKING_SUMMARY', confidence: 'HIGH', reason: 'Matched booking summary keywords' };
  }
  if (/\b(upcoming|my events|live events|show.*events|list.*events|scheduled events)\b/i.test(text)) {
    return { intent: 'UPCOMING_EVENTS', confidence: 'HIGH', reason: 'Matched upcoming events keywords' };
  }

  return {
    intent: 'GENERAL_ORGANIZER',
    confidence: 'LOW',
    reason: 'No specific domain keyword matched; using general organizer assistant.',
  };
}

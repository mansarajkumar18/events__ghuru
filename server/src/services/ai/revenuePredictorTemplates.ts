// AI 5 – Revenue Predictor Prompt Templates & Strict Output Validation
// Only anonymized aggregate forecast numbers are sent to the LLM.
// The LLM explains assumptions, confidence limitations, risks & levers — never invents numbers.

import { sanitizeString } from './safety.js';
import type { RevenueForecastResult } from './revenuePredictorCalculator.js';

function parseAiJson(rawText: string): unknown {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

export function buildRevenuePredictorPrompts(forecast: RevenueForecastResult) {
  const systemPrompt = [
    'You are the Events Ghuru AI Revenue Predictor analyst for event organizers in India.',
    'You receive VERIFIED, deterministic booking metrics and pre-computed Conservative / Expected / Optimistic revenue scenarios.',
    'CRITICAL RULES:',
    '- NEVER invent booking counts, ticket sales, competitor prices, market benchmarks, or guaranteed revenue claims.',
    '- Quote numbers ONLY verbatim from the provided forecast JSON.',
    '- Clearly distinguish verified actuals from projected estimates.',
    '- Honestly highlight confidence limitations (especially when confidence is LOW or INSUFFICIENT_DATA).',
    '- Never include personal customer data.',
    '- Respond with strictly valid JSON matching the requested schema.',
  ].join('\n');

  const anonymizedInput = {
    scope: forecast.scope,
    eventTitle: forecast.eventTitle,
    eventCategory: forecast.eventCategory,
    eventCity: forecast.eventCity,
    eventStatus: forecast.eventStatus,
    projectionBasis: forecast.projectionBasis,
    confidence: forecast.confidence,
    confidenceReason: forecast.confidenceReason,
    feeRates: forecast.feeRates,
    totalCostInr: forecast.totalCostInr,
    breakEvenTickets: forecast.breakEvenTickets,
    actuals: forecast.actuals,
    pacing: forecast.pacing,
    scenarios: forecast.scenarios,
    assumptions: forecast.assumptions,
    limitations: forecast.limitations,
    demoMode: forecast.demoMode,
  };

  const userPrompt = [
    'Analyze this verified event revenue forecast and return JSON with this exact shape:',
    '{',
    '  "executiveSummary": "2-3 concise sentences summarizing realized performance and the 3-scenario outlook",',
    '  "scenarioCommentary": {',
    '    "conservative": "1-2 sentences interpreting the Conservative scenario",',
    '    "expected": "1-2 sentences interpreting the Expected scenario",',
    '    "optimistic": "1-2 sentences interpreting the Optimistic scenario"',
    '  },',
    '  "keyAssumptions": ["string (up to 5 grounded assumptions)"],',
    '  "confidenceNotes": ["string (up to 4 honest notes on data sufficiency and accuracy limits)"],',
    '  "risks": ["string (up to 4 practical downside risks grounded in the data)"],',
    '  "recommendedActions": [',
    '    { "title": "string", "reason": "string citing forecast data", "impactArea": "PRICING|MARKETING|INVENTORY|COSTS" }',
    '  ]',
    '}',
    '',
    'FORECAST_JSON:',
    JSON.stringify(anonymizedInput),
  ].join('\n');

  return { systemPrompt, userPrompt, maxOutputTokens: 1100 };
}

export interface ValidatedRevenueInsight {
  executiveSummary: string;
  scenarioCommentary: {
    conservative: string;
    expected: string;
    optimistic: string;
  };
  keyAssumptions: string[];
  confidenceNotes: string[];
  risks: string[];
  recommendedActions: Array<{
    title: string;
    reason: string;
    impactArea: 'PRICING' | 'MARKETING' | 'INVENTORY' | 'COSTS';
  }>;
}

function cleanStringList(raw: unknown, maxItems: number, maxLen = 280): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => sanitizeString(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function validateRevenuePredictorOutput(
  rawText: string
): { valid: true; data: ValidatedRevenueInsight } | { valid: false; error: string } {
  const parsed = parseAiJson(rawText);
  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'AI returned invalid JSON for revenue forecast explanation.' };
  }
  const obj = parsed as Record<string, unknown>;
  const executiveSummary = sanitizeString(obj.executiveSummary, 600);
  if (!executiveSummary) {
    return { valid: false, error: 'AI response missing executiveSummary.' };
  }

  const rawComm = (obj.scenarioCommentary && typeof obj.scenarioCommentary === 'object'
    ? obj.scenarioCommentary
    : {}) as Record<string, unknown>;

  const validImpact = new Set(['PRICING', 'MARKETING', 'INVENTORY', 'COSTS']);
  const recommendedActions = Array.isArray(obj.recommendedActions)
    ? obj.recommendedActions
        .slice(0, 5)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const rec = item as Record<string, unknown>;
          const title = sanitizeString(rec.title, 120);
          const reason = sanitizeString(rec.reason, 280);
          if (!title || !reason) return null;
          const rawArea = String(rec.impactArea || 'MARKETING').toUpperCase();
          const impactArea = (validImpact.has(rawArea) ? rawArea : 'MARKETING') as
            | 'PRICING'
            | 'MARKETING'
            | 'INVENTORY'
            | 'COSTS';
          return { title, reason, impactArea };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];

  return {
    valid: true,
    data: {
      executiveSummary,
      scenarioCommentary: {
        conservative: sanitizeString(rawComm.conservative, 320),
        expected: sanitizeString(rawComm.expected, 320),
        optimistic: sanitizeString(rawComm.optimistic, 320),
      },
      keyAssumptions: cleanStringList(obj.keyAssumptions, 5),
      confidenceNotes: cleanStringList(obj.confidenceNotes, 4),
      risks: cleanStringList(obj.risks, 4),
      recommendedActions,
    },
  };
}

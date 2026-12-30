// AI 7 – Event Performance Analyzer Prompt Templates & Output Validator
// Strictly separates verified database facts from AI-generated interpretations.

import { sanitizeString } from './safety.js';
import type { EventPerformanceMetrics } from './performanceMetricsCalculator.js';

export function buildPerformanceAnalyzerPrompts(
  metrics: EventPerformanceMetrics,
  analysisStage: 'PRELIMINARY' | 'FINAL' = 'FINAL'
) {
  const systemPrompt = [
    'You are the Events Ghuru AI Event Performance Analyzer for event organizers in India.',
    'STRICT RULES:',
    '- Base EVERY claim strictly on the provided verified metrics and anonymized review excerpts.',
    '- NEVER invent ticket counts, revenue, ratings, reviews, costs, or competitor benchmarks.',
    '- Clearly separate verified facts from AI interpretations. Mark any possible explanation without direct evidence as isHypothesis: true.',
    analysisStage === 'PRELIMINARY'
      ? '- THIS EVENT IS NOT COMPLETED YET: explicitly frame your summary as a PRELIMINARY analysis.'
      : '- This event is completed: provide a FINAL post-event performance analysis.',
    '- Never reveal or speculate about individual customer identities.',
    '- Return strictly valid JSON matching the requested schema.',
  ].join('\n');

  const userPrompt = [
    `Analysis Stage: ${analysisStage}`,
    'Analyze this verified event performance scorecard and return JSON with this exact shape:',
    '{',
    '  "executiveSummary": "2-4 concise sentences summarizing overall event performance",',
    '  "ticketAnalysis": "1-2 plain-language sentences on ticket sales, sell-through, and check-in attendance",',
    '  "revenueAnalysis": "1-2 plain-language sentences distinguishing gross booking value, actual collected revenue, refunds, and net revenue",',
    '  "feedbackAnalysis": "1-2 plain-language sentences on published reviews/ratings (or explicitly note no reviews yet)",',
    '  "strengths": [ { "title": "string", "evidenceMetric": "verbatim metric from JSON", "explanation": "string", "isHypothesis": false } ],',
    '  "weaknesses": [ { "title": "string", "evidenceMetric": "verbatim metric from JSON", "explanation": "string", "isHypothesis": false } ],',
    '  "anomaliesExplained": [ { "code": "string", "interpretation": "string" } ],',
    '  "feedbackThemes": { "positive": ["string"], "negative": ["string"] },',
    '  "futureRecommendations": [',
    '    { "priority": "HIGH|MEDIUM|LOW", "area": "PRICING|MARKETING|OPERATIONS|EXPERIENCE|PAYMENTS", "action": "string", "evidenceReason": "string" }',
    '  ],',
    '  "dataLimitations": ["string"]',
    '}',
    '',
    'VERIFIED_METRICS_JSON:',
    JSON.stringify(metrics),
  ].join('\n');

  return { systemPrompt, userPrompt, maxOutputTokens: 1300 };
}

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

function cleanStrList(raw: unknown, max: number, maxLen = 220): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => sanitizeString(x, maxLen)).filter(Boolean).slice(0, max);
}

export function validatePerformanceAnalyzerOutput(
  rawText: string
): { valid: true; data: Record<string, unknown> } | { valid: false; error: string } {
  const parsed = parseAiJson(rawText);
  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'AI returned invalid JSON for performance report.' };
  }
  const obj = parsed as Record<string, unknown>;
  const executiveSummary = sanitizeString(obj.executiveSummary, 800);
  if (!executiveSummary) {
    return { valid: false, error: 'AI performance report missing executiveSummary.' };
  }

  const mapFinding = (raw: unknown) =>
    Array.isArray(raw)
      ? raw
          .slice(0, 5)
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const r = item as Record<string, unknown>;
            const title = sanitizeString(r.title, 120);
            if (!title) return null;
            return {
              title,
              evidenceMetric: sanitizeString(r.evidenceMetric, 140),
              explanation: sanitizeString(r.explanation, 280),
              isHypothesis: Boolean(r.isHypothesis),
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : [];

  const rawThemes = (obj.feedbackThemes && typeof obj.feedbackThemes === 'object'
    ? obj.feedbackThemes
    : {}) as Record<string, unknown>;

  const validPriorities = new Set(['HIGH', 'MEDIUM', 'LOW']);
  const validAreas = new Set(['PRICING', 'MARKETING', 'OPERATIONS', 'EXPERIENCE', 'PAYMENTS']);
  const futureRecommendations = Array.isArray(obj.futureRecommendations)
    ? obj.futureRecommendations
        .slice(0, 6)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const r = item as Record<string, unknown>;
          const action = sanitizeString(r.action, 200);
          if (!action) return null;
          const p = String(r.priority || 'MEDIUM').toUpperCase();
          const a = String(r.area || 'EXPERIENCE').toUpperCase();
          return {
            priority: validPriorities.has(p) ? p : 'MEDIUM',
            area: validAreas.has(a) ? a : 'EXPERIENCE',
            action,
            evidenceReason: sanitizeString(r.evidenceReason, 260),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];

  const anomaliesExplained = Array.isArray(obj.anomaliesExplained)
    ? obj.anomaliesExplained
        .slice(0, 6)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const r = item as Record<string, unknown>;
          const code = sanitizeString(r.code, 60);
          const interpretation = sanitizeString(r.interpretation, 280);
          if (!code || !interpretation) return null;
          return { code, interpretation };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];

  return {
    valid: true,
    data: {
      executiveSummary,
      ticketAnalysis: sanitizeString(obj.ticketAnalysis, 400),
      revenueAnalysis: sanitizeString(obj.revenueAnalysis, 400),
      feedbackAnalysis: sanitizeString(obj.feedbackAnalysis, 400),
      strengths: mapFinding(obj.strengths),
      weaknesses: mapFinding(obj.weaknesses),
      anomaliesExplained,
      feedbackThemes: {
        positive: cleanStrList(rawThemes.positive, 5),
        negative: cleanStrList(rawThemes.negative, 5),
      },
      futureRecommendations,
      dataLimitations: cleanStrList(obj.dataLimitations, 5),
      disclaimer:
        'AI-generated interpretations grounded in verified database records. Verify operational context before acting on recommendations.',
    },
  };
}

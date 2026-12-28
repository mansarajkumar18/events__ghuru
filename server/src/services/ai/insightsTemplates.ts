// Prompt template & strict JSON validator for AI 4 – Audience & Booking Insights
// Receives ONLY anonymized, pre-computed aggregate JSON (zero PII, zero raw userIds).

const BASE_INSIGHTS_SYSTEM_PROMPT = [
  'You are the Events Ghuru AI Audience & Booking Insights analyst helping Indian event organizers understand verified aggregate performance.',
  'STRICT RULES:',
  '1. Respond ONLY with valid JSON matching the exact schema. No markdown fences or prose outside JSON.',
  '2. NEVER invent statistics, booking counts, revenue numbers, demographics, or campaign results not present in the provided JSON.',
  '3. NEVER mention individual customers or infer sensitive attributes (religion, politics, health, income, age, gender).',
  '4. NEVER claim causation when the data only shows correlation.',
  '5. Frame all recommended actions strictly as optional suggestions — never claim guaranteed sales or profit.',
  '6. When data is insufficient for a specific observation, set confidence="INSUFFICIENT_DATA" and supportingMetric="Not enough data to generate this insight.".',
].join('\n');

export function buildInsightsPrompts(anonymizedSummary: Record<string, unknown>): {
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens: number;
} {
  return {
    systemPrompt: `${BASE_INSIGHTS_SYSTEM_PROMPT}\nSchema: { "summaryHeadline": string (1 crisp sentence), "insights": [{ "category": "BOOKING_TREND" | "AUDIENCE" | "EVENT_PERFORMANCE" | "TICKET_CATEGORY" | "RECOMMENDATION", "priority": "HIGH" | "MEDIUM" | "LOW", "title": string, "explanation": string, "supportingMetric": string (exact verified metric from JSON), "dateRange": string, "reason": string, "suggestedAction": string, "expectedBenefit": string (practical non-guaranteed benefit), "confidence": "HIGH" | "MEDIUM" | "LOW" | "INSUFFICIENT_DATA" }] (3–6 structured evidence-based insights), "keyFindings": string[] (2–4 brief bullets), "attentionAreas": string[] (1–3 watchouts), "recommendedActions": string[] (2–4 optional actions), "dataLimitations": string[] (1–3 honest caveats) }.`,
    userPrompt: `Analyze this anonymized, pre-calculated Events Ghuru aggregate booking & audience summary and produce structured, evidence-based insights and optional recommendations:\n${JSON.stringify(anonymizedSummary, null, 2)}`,
    maxOutputTokens: 1300,
  };
}

function safeParseJson(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function cleanStr(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function cleanStrArr(val: unknown, maxItems: number, maxLen = 240): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((s) => s.trim().slice(0, maxLen))
    .slice(0, maxItems);
}

export function validateInsightsOutput(
  rawText: string
): { valid: true; data: Record<string, unknown> } | { valid: false; error: string } {
  const obj = safeParseJson(rawText);
  if (!obj) return { valid: false, error: 'AI response could not be parsed as valid JSON.' };
  const summaryHeadline = cleanStr(obj.summaryHeadline, 220);
  const keyFindings = cleanStrArr(obj.keyFindings, 6, 260);
  const validCategories = ['BOOKING_TREND', 'AUDIENCE', 'EVENT_PERFORMANCE', 'TICKET_CATEGORY', 'RECOMMENDATION'];
  const validPriorities = ['HIGH', 'MEDIUM', 'LOW'];
  const validConfidence = ['HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT_DATA'];
  const rawInsights = Array.isArray(obj.insights) ? obj.insights : [];
  const insights = rawInsights
    .map((item) => {
      const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
      if (!rec) return null;
      const title = cleanStr(rec.title, 120);
      const explanation = cleanStr(rec.explanation, 360);
      if (!title || !explanation) return null;
      const cat = String(rec.category || '').toUpperCase();
      const pri = String(rec.priority || '').toUpperCase();
      const conf = String(rec.confidence || '').toUpperCase();
      return {
        category: validCategories.includes(cat) ? cat : 'RECOMMENDATION',
        priority: validPriorities.includes(pri) ? pri : 'MEDIUM',
        title,
        explanation,
        supportingMetric: cleanStr(rec.supportingMetric, 220) || 'Not enough data to generate this insight.',
        dateRange: cleanStr(rec.dateRange, 80),
        reason: cleanStr(rec.reason, 260),
        suggestedAction: cleanStr(rec.suggestedAction, 260),
        expectedBenefit: cleanStr(rec.expectedBenefit, 200),
        confidence: validConfidence.includes(conf) ? conf : 'LOW',
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 8);

  if (!summaryHeadline && keyFindings.length === 0 && insights.length === 0) {
    return { valid: false, error: 'AI returned no actionable insights.' };
  }
  return {
    valid: true,
    data: {
      summaryHeadline: summaryHeadline || 'Aggregate booking summary analyzed.',
      insights,
      keyFindings,
      attentionAreas: cleanStrArr(obj.attentionAreas, 5, 240),
      recommendedActions: cleanStrArr(obj.recommendedActions, 6, 260),
      dataLimitations: cleanStrArr(obj.dataLimitations, 4, 220),
    },
  };
}

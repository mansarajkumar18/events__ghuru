// Zero-dependency AI provider adapter (Gemini primary, OpenAI optional fallback)
// Strictly server-side: never logs or returns API keys; never fabricates responses.

export type AiProviderName = 'gemini' | 'openai' | 'unconfigured';

export interface AiProviderConfig {
  provider: AiProviderName;
  model: string;
  configured: boolean;
  apiKey: string;
}

export interface AiCallResult {
  ok: boolean;
  provider: AiProviderName;
  model: string;
  rawText: string;
  tokensIn: number;
  tokensOut: number;
  estimatedCostUsd: number;
  latencyMs: number;
  errorCode?: string;
  errorMessage?: string;
}

export function getAiProviderConfig(): AiProviderConfig {
  const requested = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const openaiKey = (process.env.OPENAI_API_KEY || '').trim();
  const customModel = (process.env.AI_MODEL || '').trim();

  if (requested === 'openai' && openaiKey) {
    return {
      provider: 'openai',
      model: customModel || 'gpt-4o-mini',
      configured: true,
      apiKey: openaiKey,
    };
  }
  if (requested === 'gemini' && geminiKey) {
    return {
      provider: 'gemini',
      model: customModel || 'gemini-2.5-flash',
      configured: true,
      apiKey: geminiKey,
    };
  }
  if (geminiKey) {
    return {
      provider: 'gemini',
      model: customModel || 'gemini-2.5-flash',
      configured: true,
      apiKey: geminiKey,
    };
  }
  if (openaiKey) {
    return {
      provider: 'openai',
      model: customModel || 'gpt-4o-mini',
      configured: true,
      apiKey: openaiKey,
    };
  }
  return {
    provider: 'unconfigured',
    model: '',
    configured: false,
    apiKey: '',
  };
}

function estimateCostUsd(provider: AiProviderName, tokensIn: number, tokensOut: number): number {
  // Approximate per-1M token list pricing for flash/mini tiers (for telemetry only)
  const inRate = provider === 'gemini' ? 0.15 : 0.15;
  const outRate = provider === 'gemini' ? 0.6 : 0.6;
  return Number((((tokensIn * inRate) + (tokensOut * outRate)) / 1_000_000).toFixed(6));
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function callAiModel(params: {
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<AiCallResult> {
  const cfg = getAiProviderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      provider: 'unconfigured',
      model: '',
      rawText: '',
      tokensIn: 0,
      tokensOut: 0,
      estimatedCostUsd: 0,
      latencyMs: 0,
      errorCode: 'AI_PROVIDER_UNCONFIGURED',
      errorMessage:
        'AI Event Assistant is not configured on this server yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) to server environment variables to enable generation.',
    };
  }

  const maxOutputTokens = params.maxOutputTokens ?? 900;
  const temperature = params.temperature ?? 0.4;
  // 18s per attempt keeps total runtime well under Vercel maxDuration: 30s
  const timeoutMs = params.timeoutMs ?? 18_000;
  const maxAttempts = 2; // 1 retry only for transient network/429/5xx

  const start = Date.now();
  let lastErrorCode = 'AI_REQUEST_FAILED';
  let lastErrorMessage = 'AI provider request failed. Please try again.';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      let res: Response;
      if (cfg.provider === 'gemini') {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: params.systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
              generationConfig: {
                temperature,
                maxOutputTokens,
                responseMimeType: 'application/json',
              },
            }),
          },
          timeoutMs
        );
      } else {
        res = await fetchWithTimeout(
          'https://api.openai.com/v1/chat/completions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cfg.apiKey}`,
            },
            body: JSON.stringify({
              model: cfg.model,
              temperature,
              max_tokens: maxOutputTokens,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: params.systemPrompt },
                { role: 'user', content: params.userPrompt },
              ],
            }),
          },
          timeoutMs
        );
      }

      if (!res.ok) {
        const retryable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        lastErrorCode = res.status === 429 ? 'AI_RATE_LIMITED' : `AI_HTTP_${res.status}`;
        lastErrorMessage =
          res.status === 429
            ? 'AI provider is temporarily rate-limited. Please retry in a few seconds.'
            : res.status === 401 || res.status === 403
              ? 'AI provider authentication failed. Verify the server API key.'
              : `AI provider returned an error (HTTP ${res.status}).`;
        if (retryable && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        return {
          ok: false,
          provider: cfg.provider,
          model: cfg.model,
          rawText: '',
          tokensIn: 0,
          tokensOut: 0,
          estimatedCostUsd: 0,
          latencyMs: Date.now() - start,
          errorCode: lastErrorCode,
          errorMessage: lastErrorMessage,
        };
      }

      const json = (await res.json()) as Record<string, unknown>;
      let rawText = '';
      let tokensIn = 0;
      let tokensOut = 0;

      if (cfg.provider === 'gemini') {
        const candidates = (json.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>) || [];
        rawText = candidates[0]?.content?.parts?.[0]?.text || '';
        const usage = (json.usageMetadata as { promptTokenCount?: number; candidatesTokenCount?: number }) || {};
        tokensIn = Number(usage.promptTokenCount || 0);
        tokensOut = Number(usage.candidatesTokenCount || 0);
      } else {
        const choices = (json.choices as Array<{ message?: { content?: string } }>) || [];
        rawText = choices[0]?.message?.content || '';
        const usage = (json.usage as { prompt_tokens?: number; completion_tokens?: number }) || {};
        tokensIn = Number(usage.prompt_tokens || 0);
        tokensOut = Number(usage.completion_tokens || 0);
      }

      if (!rawText.trim()) {
        return {
          ok: false,
          provider: cfg.provider,
          model: cfg.model,
          rawText: '',
          tokensIn,
          tokensOut,
          estimatedCostUsd: estimateCostUsd(cfg.provider, tokensIn, tokensOut),
          latencyMs: Date.now() - start,
          errorCode: 'AI_EMPTY_RESPONSE',
          errorMessage: 'AI provider returned an empty response. Please retry.',
        };
      }

      return {
        ok: true,
        provider: cfg.provider,
        model: cfg.model,
        rawText,
        tokensIn,
        tokensOut,
        estimatedCostUsd: estimateCostUsd(cfg.provider, tokensIn, tokensOut),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastErrorCode = isAbort ? 'AI_TIMEOUT' : 'AI_NETWORK_ERROR';
      lastErrorMessage = isAbort
        ? 'AI generation timed out. Please try again with shorter input.'
        : 'Unable to reach AI provider. Please retry shortly.';
      if (!isAbort && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    }
  }

  return {
    ok: false,
    provider: cfg.provider,
    model: cfg.model,
    rawText: '',
    tokensIn: 0,
    tokensOut: 0,
    estimatedCostUsd: 0,
    latencyMs: Date.now() - start,
    errorCode: lastErrorCode,
    errorMessage: lastErrorMessage,
  };
}

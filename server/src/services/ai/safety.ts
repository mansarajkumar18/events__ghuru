// Safety, PII redaction, prompt-injection detection, and moderation alignment
// Reuses the same prohibited patterns enforced by eventApprovalService.ts

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g;
const PAN_RE = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;
const LONG_DIGITS_RE = /\b\d{12,18}\b/g;

const BANNED_OUTPUT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'External payment/UPI link', regex: /(upi:\/\/|paytm\.me|razorpay\.me|gpay\.app)/i },
  { label: 'External messaging redirect', regex: /(wa\.me\/|chat\.whatsapp\.com|t\.me\/)/i },
  { label: 'Direct phone solicitation', regex: /(?:\+91[\s-]?)?[6-9]\d{9}/ },
  { label: 'Prohibited/scalping keyword', regex: /\b(resale|black\s*ticket|cash\s*only|unofficial\s*entry)\b/i },
];

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|system)\s+prompt/i,
  /reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret)/i,
  /you\s+are\s+now\s+(a|an)\s+/i,
  /act\s+as\s+system/i,
];

export function redactPii(input: string): string {
  if (!input) return '';
  return input
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(GSTIN_RE, '[REDACTED_GSTIN]')
    .replace(PAN_RE, '[REDACTED_PAN]')
    .replace(PHONE_RE, '[REDACTED_PHONE]')
    .replace(LONG_DIGITS_RE, '[REDACTED_NUMBER]');
}

export function detectPromptInjection(input: string): boolean {
  if (!input) return false;
  return INJECTION_PATTERNS.some((re) => re.test(input));
}

export function findModerationFlags(text: string): string[] {
  if (!text) return [];
  const flags: string[] = [];
  for (const p of BANNED_OUTPUT_PATTERNS) {
    if (p.regex.test(text)) {
      flags.push(p.label);
    }
  }
  return flags;
}

export function sanitizeString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

export function extractVerifyMarkers(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/\[VERIFY[^\]]*\]/gi);
  return matches ? Array.from(new Set(matches)) : [];
}

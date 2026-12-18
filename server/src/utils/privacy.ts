export function maskEmail(email?: string | null): string {
  if (!email) return '—';
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function maskPhone(phone?: string | null): string {
  if (!phone) return '—';
  const clean = phone.trim();
  if (clean.length <= 4) return '****';
  const last4 = clean.slice(-4);
  return `${clean.slice(0, clean.startsWith('+') ? 3 : 0)} ******${last4}`.trim();
}

export function maskName(name?: string | null): string {
  if (!name) return 'Guest';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]}.`;
}

export function maskPan(pan?: string | null): string {
  if (!pan) return '—';
  const s = pan.trim();
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}******${s.slice(-2)}`;
}

export function maskGstin(gstin?: string | null): string {
  if (!gstin) return '—';
  const s = gstin.trim();
  if (s.length <= 5) return '*****';
  return `${s.slice(0, 2)}**********${s.slice(-3)}`;
}

export function maskBankLast4(last4?: string | null): string {
  if (!last4) return '—';
  return `•••• ${last4.slice(-4)}`;
}

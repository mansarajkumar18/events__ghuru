import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(length = 20): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += BASE32_ALPHABET[bytes[i] % 32];
  }
  return out;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/**
 * Standard RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30-second window)
 */
export function generateTotpCode(secret: string, timestampMs = Date.now(), stepOffset = 0): string {
  const counter = Math.floor(timestampMs / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const key = decodeBase32(secret);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secret: string,
  submittedCode: string,
  timestampMs = Date.now(),
  windowSteps = 1
): boolean {
  const clean = submittedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const expected = generateTotpCode(secret, timestampMs, offset);
    if (
      expected.length === clean.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))
    ) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secret: string, issuer = 'EventGhuruAdmin'): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function generateRecoveryCodes(count = 8): {
  plaintext: string[];
  hashes: string[];
} {
  const plaintext: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    plaintext.push(raw);
    hashes.push(hashRecoveryCode(raw));
  }
  return { plaintext, hashes };
}

export function hashRecoveryCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

export function consumeRecoveryCode(
  storedHashes: string[],
  submittedCode: string
): { matched: boolean; remainingHashes: string[] } {
  const target = hashRecoveryCode(submittedCode);
  const idx = storedHashes.findIndex((h) => h === target);
  if (idx === -1) return { matched: false, remainingHashes: storedHashes };
  const remainingHashes = [...storedHashes.slice(0, idx), ...storedHashes.slice(idx + 1)];
  return { matched: true, remainingHashes };
}

// In-memory IP attempt limiter for /api/auth/admin-login
const ipAttemptState = new Map<string, { count: number; resetAt: number }>();

export function checkAdminLoginIpThrottle(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = ipAttemptState.get(ip);
  if (!entry || entry.resetAt <= now) return { allowed: true };
  if (entry.count >= 10) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordAdminLoginIpFailure(ip: string) {
  const now = Date.now();
  const cur = ipAttemptState.get(ip);
  if (!cur || cur.resetAt <= now) {
    ipAttemptState.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    cur.count += 1;
    ipAttemptState.set(ip, cur);
  }
}

export function clearAdminLoginIpFailure(ip: string) {
  ipAttemptState.delete(ip);
}

export function isIpAllowedForSuperAdmin(params: {
  ip: string;
  ipAllowlistEnabled: boolean;
  superAdminIpAllowlist: string[];
}): boolean {
  if (!params.ipAllowlistEnabled || params.superAdminIpAllowlist.length === 0) return true;
  const cleanIp = params.ip.replace(/^::ffff:/, '').trim();
  return params.superAdminIpAllowlist.some((allowed) => allowed.trim() === cleanIp);
}

export function formatIpLocationHint(ip?: string | null): string {
  if (!ip) return 'Unknown IP';
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '127.0.0.1' || clean === '::1') return 'Localhost / Loopback';
  if (
    clean.startsWith('10.') ||
    clean.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)
  ) {
    return 'Private LAN';
  }
  return 'External Network (GeoIP lookup not configured)';
}

export interface AuditLogFilters {
  q?: string;
  actor?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export async function queryAdminAuditLogs(filters: AuditLogFilters) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(100, Math.max(1, filters.limit || 25));

  const where: Record<string, unknown> = {};
  if (filters.action && filters.action !== 'ALL') {
    where.action = { contains: filters.action, mode: 'insensitive' };
  }
  if (filters.targetType && filters.targetType !== 'ALL') {
    where.targetType = filters.targetType;
  }
  if (filters.targetId && filters.targetId.trim()) {
    where.targetId = { contains: filters.targetId.trim(), mode: 'insensitive' };
  }
  if (filters.actor && filters.actor.trim()) {
    const a = filters.actor.trim();
    where.OR = [
      { actorEmail: { contains: a, mode: 'insensitive' } },
      { actorName: { contains: a, mode: 'insensitive' } },
      { actorUserId: { contains: a, mode: 'insensitive' } },
    ];
  }
  if (filters.from || filters.to) {
    const createdFilter: Record<string, Date> = {};
    if (filters.from) createdFilter.gte = new Date(`${filters.from}T00:00:00+05:30`);
    if (filters.to) createdFilter.lte = new Date(`${filters.to}T23:59:59+05:30`);
    where.createdAt = createdFilter;
  }
  if (filters.q && filters.q.trim()) {
    const qt = filters.q.trim();
    where.OR = [
      { action: { contains: qt, mode: 'insensitive' } },
      { actorEmail: { contains: qt, mode: 'insensitive' } },
      { actorName: { contains: qt, mode: 'insensitive' } },
      { targetId: { contains: qt, mode: 'insensitive' } },
      { reason: { contains: qt, mode: 'insensitive' } },
    ];
  }

  const [logs, total] = await Promise.all([
    prisma.adminAuditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.adminAuditLog.count({ where }),
  ]);

  return {
    logs,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    immutable: true,
  };
}

export async function buildAuditLogsCsv(filters: AuditLogFilters): Promise<string> {
  const { logs } = await queryAdminAuditLogs({ ...filters, page: 1, limit: 100 });
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'Audit ID',
    'Timestamp (IST)',
    'Actor Name',
    'Actor Email',
    'Actor Role',
    'Action',
    'Module / Target Type',
    'Target ID',
    'Reason',
    'IP Address',
    'Before JSON',
    'After JSON',
  ];
  const rows = logs.map((l) =>
    [
      l.id,
      l.createdAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      l.actorName,
      l.actorEmail,
      l.actorRole,
      l.action,
      l.targetType,
      l.targetId || '',
      l.reason || '',
      l.ipAddress || '',
      l.beforeJson ? JSON.stringify(l.beforeJson) : '',
      l.afterJson ? JSON.stringify(l.afterJson) : '',
    ]
      .map(esc)
      .join(',')
  );
  return [headers.map(esc).join(','), ...rows].join('\r\n');
}

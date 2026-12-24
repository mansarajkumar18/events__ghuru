/**
 * TEMPORARY TESTING PHASE CREDENTIALS
 * ------------------------------------------------------------
 * Added strictly during pre-launch QA / testing per owner request.
 * REMOVE this file and its imports in LoginPage.tsx & AdminLoginPage.tsx
 * before final production launch, and rotate Neon passwords / 2FA secrets.
 */

export const TESTING_DEMO_ACCOUNTS = {
  customer: {
    label: 'Customer',
    email: 'aarav@eventghuru.in',
    password: 'DemoUser@2026',
  },
  organizer: {
    label: 'Organizer',
    email: 'organizer@eventghuru.in',
    password: 'DemoUser@2026',
  },
  admin: {
    label: 'Super Admin',
    email: 'admin@eventghuru.in',
    password: 'DemoAdmin@2026',
    totpSecret: 'EGDEMOTOTPSECRET2345',
  },
} as const;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(input: string): Uint8Array {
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
  return new Uint8Array(out);
}

export async function computeTestingTotpCode(
  base32Secret: string,
  timestampMs = Date.now()
): Promise<string> {
  const keyBytes = decodeBase32(base32Secret);
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const cryptoKey = await window.crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await window.crypto.subtle.sign('HMAC', cryptoKey, counterBuf));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function getTotpSecondsRemaining(timestampMs = Date.now()): number {
  return 30 - (Math.floor(timestampMs / 1000) % 30);
}

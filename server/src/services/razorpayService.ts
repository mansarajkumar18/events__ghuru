import crypto from 'node:crypto';

export interface RazorpayGatewayPayment {
  id: string;
  order_id?: string;
  amount: number; // paise
  currency: string;
  status: string; // 'created' | 'authorized' | 'captured' | 'refunded' | 'failed'
  method?: string;
  bank?: string;
  wallet?: string;
  acquirer_data?: {
    rrn?: string;
    upi_transaction_id?: string;
    bank_transaction_id?: string;
  };
  error_code?: string;
  error_description?: string;
}

export function isRazorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function isRazorpayWebhookSecretConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);
}

export async function createRazorpayOrder(params: {
  amountInr: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<{
  configured: boolean;
  ok: boolean;
  orderId?: string;
  keyId?: string;
  amountPaise: number;
  error?: string;
}> {
  const amountPaise = Math.max(100, Math.round(params.amountInr * 100));
  if (!isRazorpayConfigured()) {
    return {
      configured: false,
      ok: false,
      amountPaise,
      error: 'Razorpay API keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.',
    };
  }
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString('base64');

  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt: params.receipt.slice(0, 40),
      notes: params.notes || {},
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    error?: { description?: string };
  };
  if (!res.ok || !data.id) {
    return {
      configured: true,
      ok: false,
      amountPaise,
      error: data.error?.description || `Razorpay order creation returned HTTP ${res.status}`,
    };
  }
  return {
    configured: true,
    ok: true,
    orderId: data.id,
    keyId: process.env.RAZORPAY_KEY_ID,
    amountPaise,
  };
}

export function verifyRazorpayPaymentSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): { configured: boolean; verified: boolean } {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) {
    return { configured: false, verified: false };
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(params.razorpaySignature || '').trim(), 'utf8');
  if (a.length !== b.length) {
    return { configured: true, verified: false };
  }
  return { configured: true, verified: crypto.timingSafeEqual(a, b) };
}

export function verifyRazorpayWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader?: string
): { configured: boolean; verified: boolean } {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    return { configured: false, verified: false };
  }
  if (!signatureHeader) {
    return { configured: true, verified: false };
  }
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader.trim(), 'utf8');
  if (a.length !== b.length) {
    return { configured: true, verified: false };
  }
  return { configured: true, verified: crypto.timingSafeEqual(a, b) };
}

export async function fetchRazorpayPaymentById(
  razorpayPaymentId: string
): Promise<{ configured: boolean; ok: boolean; payment?: RazorpayGatewayPayment; error?: string }> {
  if (!isRazorpayConfigured()) {
    return {
      configured: false,
      ok: false,
      error: 'Razorpay API keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on this server.',
    };
  }
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString('base64');

  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpayPaymentId)}`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  const data = (await res.json().catch(() => ({}))) as RazorpayGatewayPayment & {
    error?: { description?: string };
  };
  if (!res.ok) {
    return {
      configured: true,
      ok: false,
      error: data.error?.description || `Razorpay API returned HTTP ${res.status}`,
    };
  }
  return { configured: true, ok: true, payment: data };
}

export async function fetchRazorpayOrderPayments(
  razorpayOrderId: string
): Promise<{ configured: boolean; ok: boolean; payments?: RazorpayGatewayPayment[]; error?: string }> {
  if (!isRazorpayConfigured()) {
    return {
      configured: false,
      ok: false,
      error: 'Razorpay API keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on this server.',
    };
  }
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString('base64');

  const res = await fetch(
    `https://api.razorpay.com/v1/orders/${encodeURIComponent(razorpayOrderId)}/payments`,
    {
      headers: { Authorization: `Basic ${auth}` },
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    items?: RazorpayGatewayPayment[];
    error?: { description?: string };
  };
  if (!res.ok) {
    return {
      configured: true,
      ok: false,
      error: data.error?.description || `Razorpay API returned HTTP ${res.status}`,
    };
  }
  return { configured: true, ok: true, payments: data.items ?? [] };
}

export function mapFailureReasonPlainLanguage(
  failureCode?: string | null,
  rawReason?: string | null
): string {
  const code = (failureCode || '').toUpperCase();
  const text = (rawReason || '').toLowerCase();

  if (text.includes('insufficient') || code.includes('INSUFFICIENT')) {
    return 'Customer bank account or card had insufficient balance at the time of payment.';
  }
  if (text.includes('upi') && (text.includes('pin') || text.includes('timeout') || text.includes('expired'))) {
    return 'Customer did not approve the UPI collect request or enter UPI PIN before it timed out.';
  }
  if (text.includes('limit') || text.includes('exceed')) {
    return 'Transaction exceeded the customer’s bank daily UPI or card spending limit.';
  }
  if (text.includes('downtime') || code === 'GATEWAY_ERROR' || text.includes('issuer')) {
    return 'Issuing bank or NPCI UPI switch experienced temporary downtime during authorization.';
  }
  if (text.includes('otp') || text.includes('3ds') || text.includes('authentication')) {
    return 'Card 3D-Secure / OTP authentication was cancelled or failed.';
  }
  if (text.includes('risk') || text.includes('fraud') || text.includes('blocked')) {
    return 'Blocked by Razorpay or issuing bank automated fraud/risk controls.';
  }
  if (code === 'BAD_REQUEST_ERROR') {
    return rawReason || 'Payment input or customer authorization step was invalid or cancelled.';
  }
  if (code === 'SERVER_ERROR') {
    return 'Upstream payment gateway error; customer can safely retry.';
  }
  return rawReason || 'Payment authorization did not complete at the gateway.';
}

export interface RazorpayGatewayRefund {
  id: string;
  entity?: string;
  amount: number; // paise
  currency: string;
  payment_id: string;
  status: string; // 'pending' | 'processed' | 'failed'
  speed_processed?: string;
  speed_requested?: string;
  acquirer_data?: {
    rrn?: string;
    arn?: string;
  };
  notes?: Record<string, string>;
}

export async function createRazorpayRefund(params: {
  razorpayPaymentId: string;
  amountInr: number;
  idempotencyKey: string;
  notes?: Record<string, string>;
}): Promise<{
  configured: boolean;
  ok: boolean;
  refund?: RazorpayGatewayRefund;
  error?: string;
}> {
  if (!isRazorpayConfigured()) {
    return {
      configured: false,
      ok: false,
      error:
        'Razorpay API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured. Configure Razorpay test/live keys to execute original-payment refunds.',
    };
  }

  if (!params.razorpayPaymentId || !params.razorpayPaymentId.startsWith('pay_')) {
    return {
      configured: true,
      ok: false,
      error:
        'Missing a valid Razorpay payment ID (pay_...) on the original payment record.',
    };
  }

  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString('base64');

  const res = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.razorpayPaymentId)}/refund`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
        'X-Razorpay-Idempotency-Key': params.idempotencyKey,
      },
      body: JSON.stringify({
        amount: Math.round(params.amountInr * 100),
        speed: 'normal',
        notes: params.notes || {},
      }),
    }
  );

  const data = (await res.json().catch(() => ({}))) as RazorpayGatewayRefund & {
    error?: { description?: string; reason?: string };
  };

  if (!res.ok) {
    return {
      configured: true,
      ok: false,
      error:
        data.error?.description ||
        data.error?.reason ||
        `Razorpay refund API returned HTTP ${res.status}`,
    };
  }

  return { configured: true, ok: true, refund: data };
}

export function isRazorpayXConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET &&
      process.env.RAZORPAYX_ACCOUNT_NUMBER
  );
}

export async function createRazorpayXPayout(params: {
  fundAccountId?: string | null;
  amountInr: number;
  idempotencyKey: string;
  referenceId: string;
  narration: string;
}): Promise<{
  configured: boolean;
  ok: boolean;
  payoutId?: string;
  status?: string;
  utr?: string | null;
  error?: string;
}> {
  if (!isRazorpayXConfigured()) {
    return {
      configured: false,
      ok: false,
      error:
        'RazorpayX credentials (RAZORPAYX_ACCOUNT_NUMBER + RAZORPAY_KEY_ID/SECRET) are not configured. Generate manual NEFT/IMPS bank transfer CSV instead.',
    };
  }
  if (!params.fundAccountId) {
    return {
      configured: true,
      ok: false,
      error: 'Organizer RazorpayX fund_account_id missing; use manual bank transfer CSV.',
    };
  }

  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString('base64');

  const res = await fetch('https://api.razorpay.com/v1/payouts', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
      'X-Payout-Idempotency': params.idempotencyKey,
    },
    body: JSON.stringify({
      account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
      fund_account_id: params.fundAccountId,
      amount: Math.round(params.amountInr * 100),
      currency: 'INR',
      mode: 'NEFT',
      purpose: 'vendor_bill',
      queue_if_low_balance: true,
      reference_id: params.referenceId,
      narration: params.narration.slice(0, 30),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    utr?: string | null;
    error?: { description?: string };
  };

  if (!res.ok) {
    return {
      configured: true,
      ok: false,
      error: data.error?.description || `RazorpayX API returned HTTP ${res.status}`,
    };
  }

  return {
    configured: true,
    ok: true,
    payoutId: data.id,
    status: data.status,
    utr: data.utr ?? null,
  };
}

export async function fetchRazorpayRefundById(
  razorpayRefundId: string
): Promise<{
  configured: boolean;
  ok: boolean;
  refund?: RazorpayGatewayRefund;
  error?: string;
}> {
  if (!isRazorpayConfigured()) {
    return {
      configured: false,
      ok: false,
      error: 'Razorpay API credentials are not configured.',
    };
  }
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString('base64');
  const res = await fetch(
    `https://api.razorpay.com/v1/refunds/${encodeURIComponent(razorpayRefundId)}`,
    { headers: { Authorization: `Basic ${auth}` } }
  );
  const data = (await res.json().catch(() => ({}))) as RazorpayGatewayRefund & {
    error?: { description?: string };
  };
  if (!res.ok) {
    return {
      configured: true,
      ok: false,
      error: data.error?.description || `Razorpay API returned HTTP ${res.status}`,
    };
  }
  return { configured: true, ok: true, refund: data };
}

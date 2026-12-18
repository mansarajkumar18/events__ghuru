export interface EmailDeliveryResult {
  configured: boolean;
  delivered: boolean;
  provider: 'EMAIL_WEBHOOK' | 'SMTP_PENDING_PACKAGE' | 'NOT_CONFIGURED';
  message: string;
}

export function getEmailProviderStatus(): {
  configured: boolean;
  provider: 'EMAIL_WEBHOOK' | 'SMTP_PENDING_PACKAGE' | 'NOT_CONFIGURED';
  label: string;
} {
  if (process.env.EMAIL_WEBHOOK_URL) {
    return {
      configured: true,
      provider: 'EMAIL_WEBHOOK',
      label: 'Configured (Email Relay Webhook)',
    };
  }
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      configured: false,
      provider: 'SMTP_PENDING_PACKAGE',
      label: 'SMTP credentials present; configure EMAIL_WEBHOOK_URL or install nodemailer in deployment',
    };
  }
  return {
    configured: false,
    provider: 'NOT_CONFIGURED',
    label: 'Not configured (set EMAIL_WEBHOOK_URL or SMTP_* env vars)',
  };
}

export async function dispatchReportEmail(params: {
  recipients: string[];
  subject: string;
  summaryText: string;
  attachmentName: string;
  attachmentMime: string;
  attachmentBase64: string;
  totals: Record<string, unknown>;
  customSender?: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
}): Promise<EmailDeliveryResult> {
  if (params.customSender) {
    try {
      const res = await params.customSender(params);
      return {
        configured: true,
        delivered: res.ok,
        provider: 'EMAIL_WEBHOOK',
        message: res.ok ? 'Delivered via configured sender' : res.error || 'Delivery rejected',
      };
    } catch (err) {
      return {
        configured: true,
        delivered: false,
        provider: 'EMAIL_WEBHOOK',
        message: err instanceof Error ? err.message : 'Delivery threw error',
      };
    }
  }

  const webhookUrl = process.env.EMAIL_WEBHOOK_URL;
  if (!webhookUrl) {
    return {
      configured: false,
      delivered: false,
      provider: getEmailProviderStatus().provider,
      message: 'Email transport is not configured (EMAIL_WEBHOOK_URL not set).',
    };
  }

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.EMAIL_WEBHOOK_SECRET
          ? { 'X-Webhook-Secret': process.env.EMAIL_WEBHOOK_SECRET }
          : {}),
      },
      body: JSON.stringify({
        to: params.recipients,
        from: process.env.EMAIL_FROM || 'reports@eventghuru.in',
        subject: params.subject,
        text: params.summaryText,
        totals: params.totals,
        attachment: {
          filename: params.attachmentName,
          contentType: params.attachmentMime,
          contentBase64: params.attachmentBase64,
        },
      }),
    });
    if (!res.ok) {
      return {
        configured: true,
        delivered: false,
        provider: 'EMAIL_WEBHOOK',
        message: `Email webhook returned HTTP ${res.status}`,
      };
    }
    return {
      configured: true,
      delivered: true,
      provider: 'EMAIL_WEBHOOK',
      message: `Dispatched to ${params.recipients.length} recipient(s)`,
    };
  } catch (err) {
    return {
      configured: true,
      delivered: false,
      provider: 'EMAIL_WEBHOOK',
      message: err instanceof Error ? err.message : 'Network error dispatching email',
    };
  }
}

import nodemailer, { type Transporter } from 'nodemailer';
import { HttpError } from '../http.js';

/**
 * Outgoing email, used to send one-time sign-up codes. Providers, in the order they are tried:
 *   1. Brevo over HTTPS   BREVO_API_KEY + EMAIL_FROM   (free, no card, 300 emails a day, works on every free host)
 *   2. Resend over HTTPS  RESEND_API_KEY + EMAIL_FROM  (free, no card; without a verified domain it only mails its owner)
 *   3. SMTP               SMTP_HOST + SMTP_FROM (+ SMTP_USER, SMTP_PASS, SMTP_PORT, SMTP_SECURE)
 *
 * HTTPS providers are preferred because free hosts (Render, Hugging Face, Koyeb...) block outgoing SMTP ports.
 * For testing without any provider, set OTP_DEV_FALLBACK=true: the code is then logged on the server and returned to the app.
 */

type Provider = 'brevo' | 'resend' | 'smtp';

const fromAddress = () => process.env.EMAIL_FROM || process.env.SMTP_FROM || '';

export function activeProvider(): Provider | null {
  if (process.env.BREVO_API_KEY && fromAddress()) return 'brevo';
  if (process.env.RESEND_API_KEY && fromAddress()) return 'resend';
  if (process.env.SMTP_HOST && process.env.SMTP_FROM) return 'smtp';
  return null;
}

export function emailConfigured(): boolean {
  return activeProvider() !== null;
}

/** Kept for older callers. */
export const smtpConfigured = emailConfigured;

/** True when sign-up codes may be shown in the app and the server log instead of emailed. For testing only. */
export function devOtpFallbackEnabled(): boolean {
  return process.env.OTP_DEV_FALLBACK === 'true';
}

/** Non-secret settings, for the admin console and the health check. Keys and passwords are never returned. */
export function smtpSummary() {
  const provider = activeProvider();
  return {
    configured: provider !== null,
    provider,
    host: provider === 'smtp' ? (process.env.SMTP_HOST ?? null) : provider,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
    from: fromAddress() || null,
    authenticated: provider === 'smtp' ? Boolean(process.env.SMTP_USER) : provider !== null,
    devFallback: devOtpFallbackEnabled(),
  };
}

/** Splits `Name <a@b.c>` or `a@b.c` into its parts. */
function parseFrom(value: string): { name: string; email: string } {
  const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(value);
  return match ? { name: match[1]!.trim() || 'ElderCare', email: match[2]!.trim() } : { name: 'ElderCare', email: value.trim() };
}

let transporter: Transporter | undefined;

function getTransporter(): Transporter {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT ?? 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' } : undefined,
      // A blocked port must fail in seconds, not hang for minutes.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transporter;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new Error(`HTTP ${response.status} ${detail}`);
  }
}

/**
 * Sends one plain-text email. Throws 503 when no provider is configured and 502 when the provider refuses or cannot be reached.
 * The real reason is logged on the server; the person only sees a plain message.
 */
export async function sendEmail(input: { to: string; subject: string; text: string }): Promise<void> {
  const provider = activeProvider();
  if (!provider) {
    throw new HttpError(503, 'Email is not set up on the server. Add BREVO_API_KEY and EMAIL_FROM (or SMTP settings) and restart.');
  }
  try {
    if (provider === 'brevo') {
      const sender = parseFrom(fromAddress());
      await postJson('https://api.brevo.com/v3/smtp/email', { 'api-key': process.env.BREVO_API_KEY! }, {
        sender,
        to: [{ email: input.to }],
        subject: input.subject,
        textContent: input.text,
      });
    } else if (provider === 'resend') {
      await postJson('https://api.resend.com/emails', { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, {
        from: fromAddress(),
        to: [input.to],
        subject: input.subject,
        text: input.text,
      });
    } else {
      await getTransporter().sendMail({ from: process.env.SMTP_FROM, to: input.to, subject: input.subject, text: input.text });
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[email] ${provider} send to ${input.to.replace(/^(.).*(@.*)$/, '$1***$2')} failed: ${reason}`);
    throw new HttpError(502, 'We could not send the verification email right now. Check the address and try again in a minute.');
  }
}

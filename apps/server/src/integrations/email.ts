import nodemailer, { type Transporter } from 'nodemailer';
import { HttpError } from '../http.js';

/**
 * Outgoing email over SMTP, used to email one-time sign-up codes to the people who sign up.
 * Configure in apps/server/.env (see .env.example):
 *   SMTP_HOST, SMTP_PORT (default 587), SMTP_SECURE (true for port 465),
 *   SMTP_USER, SMTP_PASS (optional for relays that need no login), SMTP_FROM (the From address).
 */

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

/** Non-secret settings, for the admin console. The password is never returned. */
export function smtpSummary() {
  return {
    configured: smtpConfigured(),
    host: process.env.SMTP_HOST ?? null,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
    from: process.env.SMTP_FROM ?? null,
    authenticated: Boolean(process.env.SMTP_USER),
  };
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
    });
  }
  return transporter;
}

/** Sends one plain-text email. Throws a 503 when SMTP is not configured and a 502 when the server refuses the message. */
export async function sendEmail(input: { to: string; subject: string; text: string }): Promise<void> {
  if (!smtpConfigured()) {
    throw new HttpError(503, 'Email is not set up. Add SMTP_HOST and SMTP_FROM to apps/server/.env, then restart the server.');
  }
  try {
    await getTransporter().sendMail({ from: process.env.SMTP_FROM, to: input.to, subject: input.subject, text: input.text });
  } catch (error) {
    throw new HttpError(502, `The email could not be sent: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

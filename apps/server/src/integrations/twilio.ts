import { HttpError } from '../http.js';

/**
 * Twilio voice calls for the caregiver escalation cascade.
 *
 * Real calls are placed only when ALL of these are set:
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER
 *   EMERGENCY_CALLS_ENABLED=true
 * Otherwise the cascade is recorded in the incident timeline as simulated.
 *
 * This module never dials 911. The 911 call is placed by the rider's or senior's
 * own phone (tel:911), after a person confirms it.
 */

export function twilioEnabled(): boolean {
  return (
    process.env.EMERGENCY_CALLS_ENABLED === 'true' &&
    Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER)
  );
}

function xmlEscape(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export async function placeVoiceCall(to: string, message: string): Promise<{ sid: string; status: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const from = process.env.TWILIO_FROM_NUMBER!;
  const twiml = `<Response><Say voice="alice">${xmlEscape(message)}</Say><Pause length="1"/><Say voice="alice">${xmlEscape(message)}</Say></Response>`;

  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: from, Twiml: twiml }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => ({}))) as { sid?: string; status?: string; message?: string };
  if (!response.ok || !payload.sid) {
    throw new HttpError(502, `Twilio could not place the call: ${payload.message ?? response.status}`);
  }
  return { sid: payload.sid, status: payload.status ?? 'queued' };
}

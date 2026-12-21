import { HttpError } from '../http.js';

/**
 * Reads a photographed receipt with Claude vision. Enabled only when ANTHROPIC_API_KEY is set.
 * The rider always sees and can correct the result before it is saved, so a misread never moves money.
 */

export interface ReceiptReading {
  vendor: string | null;
  total: number | null;
  currency: string | null;
}

const MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export function receiptOcrEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function readReceipt(imageBase64: string, mediaType: string): Promise<ReceiptReading> {
  if (!receiptOcrEnabled()) {
    throw new HttpError(409, 'Automatic receipt reading is not set up on this server. Enter the total by hand.');
  }
  if (!MEDIA_TYPES.has(mediaType)) throw new HttpError(400, 'Use a JPG, PNG or WebP photo of the receipt');
  if (!/^[A-Za-z0-9+/=]+$/.test(imageBase64) || imageBase64.length < 100) throw new HttpError(400, 'The receipt photo could not be read');

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      max_tokens: 300,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
            {
              type: 'text',
              text:
                'This is a photo of a store, pharmacy or utility receipt. Reply with only a JSON object: ' +
                '{"vendor": string or null, "total": number or null, "currency": 3-letter code or null}. ' +
                '"total" is the final amount paid, after tax and discounts, not a subtotal or change. ' +
                'Use null when it cannot be read with confidence. No other text.',
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (response.status === 401) throw new HttpError(502, 'The receipt reading key is invalid. Check ANTHROPIC_API_KEY on the server.');
  if (!response.ok) throw new HttpError(502, 'Receipt reading is unavailable right now. Enter the total by hand.');
  const payload = (await response.json().catch(() => null)) as { content?: Array<{ type: string; text?: string }> } | null;
  const text = payload?.content?.find((part) => part.type === 'text')?.text ?? '';
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { vendor: null, total: null, currency: null };
  try {
    const parsed = JSON.parse(match[0]) as { vendor?: unknown; total?: unknown; currency?: unknown };
    const total = typeof parsed.total === 'number' && Number.isFinite(parsed.total) && parsed.total > 0 ? Math.round(parsed.total * 100) / 100 : null;
    return {
      vendor: typeof parsed.vendor === 'string' && parsed.vendor.trim() ? parsed.vendor.trim().slice(0, 80) : null,
      total,
      currency: typeof parsed.currency === 'string' ? parsed.currency.toUpperCase().slice(0, 3) : null,
    };
  } catch {
    return { vendor: null, total: null, currency: null };
  }
}

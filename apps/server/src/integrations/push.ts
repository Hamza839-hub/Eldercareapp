import { db } from '../db.js';
import { emitToUser } from '../emitter.js';

/**
 * Sends a push notification through Expo's push service to every phone the account registered.
 * It never throws and never blocks a request: a failed push only means the person sees it next time they open the app.
 */
export function sendPush(userId: string, title: string, body: string, data: Record<string, unknown> = {}): void {
  // The same notice reaches an open app at once, whether or not the phone registered for push.
  emitToUser(userId, 'notify', { ...data, title, body });
  const tokens = db.pushTokens.filter((item) => item.userId === userId).map((item) => item.token);
  if (tokens.length === 0) return;
  const messages = tokens.map((to) => ({ to, title, body, data, sound: 'default', channelId: 'default' }));
  void fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(8000),
  })
    .then(async (response) => {
      // Tokens Expo says are dead are dropped so they are not tried again.
      const payload = (await response.json().catch(() => null)) as { data?: Array<{ status: string; details?: { error?: string } }> } | null;
      payload?.data?.forEach((ticket, index) => {
        if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
          db.pushTokens = db.pushTokens.filter((item) => item.token !== tokens[index]);
        }
      });
    })
    .catch(() => undefined);
}

export function registerPushToken(userId: string, token: string, platform: string): void {
  if (!/^(Expo|Exponent)PushToken\[.+\]$/.test(token)) return;
  const existing = db.pushTokens.find((item) => item.token === token);
  if (existing) {
    existing.userId = userId;
    existing.platform = platform;
    existing.updatedAt = new Date().toISOString();
    return;
  }
  db.pushTokens.push({ userId, token, platform, updatedAt: new Date().toISOString() });
}

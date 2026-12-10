import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';

interface SystemStatusPayload {
  payments: 'simulated' | 'test' | 'live' | 'unknown';
  calls: 'simulated' | 'live';
}

const paymentLabel: Record<SystemStatusPayload['payments'], string> = {
  simulated: 'Payments simulated',
  test: 'Stripe test mode',
  live: 'Stripe live',
  unknown: 'Stripe (unknown key)',
};

/** Tells staff whether payments and emergency calls are real or simulated. */
export function SystemStatus() {
  const [status, setStatus] = useState<SystemStatusPayload | null>(null);

  useEffect(() => {
    void apiRequest<SystemStatusPayload>('GET', '/system/status').then(setStatus);
  }, []);

  if (!status) return <span>Checking services…</span>;
  return (
    <span>
      {paymentLabel[status.payments]} · {status.calls === 'live' ? 'Twilio calls live' : 'Emergency calls simulated'}
    </span>
  );
}

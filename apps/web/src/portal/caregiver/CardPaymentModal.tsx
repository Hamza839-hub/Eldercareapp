import { useEffect, useRef, useState } from 'react';
import { apiCall } from '../../api/client';
import { Button, Sheet } from '../../components/mui';

/**
 * Card entry for approving a concierge request.
 *
 * On the phone this is a WebView. On the web the same Stripe card field is mounted straight into the page with
 * Stripe.js (loaded from js.stripe.com), so card details are typed into Stripe's own iframe and never reach this
 * app or the ElderCare server. The server then reads the PaymentIntent back from Stripe before approving.
 * When the server is in simulated mode, the same "Approve (simulated)" path as the phone is shown.
 */

interface RequestSummary {
  id: string;
  title: string;
  estimatedAmount: number;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'card'; clientSecret: string; publishableKey: string; mode: string }
  | { kind: 'simulated' }
  | { kind: 'error'; message: string };

const money = (value: number) => `$${value.toFixed(2)}`;

/* Minimal typing for the parts of Stripe.js used here. */
interface StripeCardElement { mount: (target: HTMLElement) => void; destroy: () => void }
interface StripeInstance {
  elements: () => { create: (type: 'card', options: unknown) => StripeCardElement };
  confirmCardPayment: (
    secret: string,
    data: { payment_method: { card: StripeCardElement } },
  ) => Promise<{ error?: { message?: string }; paymentIntent?: { id: string; status: string } }>;
}
type StripeFactory = (key: string) => StripeInstance;

let stripeScript: Promise<StripeFactory> | null = null;
function loadStripe(): Promise<StripeFactory> {
  const existing = (window as unknown as { Stripe?: StripeFactory }).Stripe;
  if (existing) return Promise.resolve(existing);
  if (!stripeScript) {
    stripeScript = new Promise<StripeFactory>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://js.stripe.com/v3/';
      script.onload = () => {
        const factory = (window as unknown as { Stripe?: StripeFactory }).Stripe;
        if (factory) resolve(factory);
        else reject(new Error('Stripe did not load.'));
      };
      script.onerror = () => { stripeScript = null; reject(new Error('Could not reach Stripe.')); };
      document.head.appendChild(script);
    });
  }
  return stripeScript;
}

/** Stripe's card field plus the pay button. Reports the outcome through callbacks. */
function StripeCardForm({ publishableKey, clientSecret, amountLabel, onResult, onError }: {
  publishableKey: string;
  clientSecret: string;
  amountLabel: string;
  onResult: (id: string, status: string) => void;
  onError: (message: string) => void;
}) {
  const target = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<StripeInstance | null>(null);
  const cardRef = useRef<StripeCardElement | null>(null);
  const [ready, setReady] = useState(false);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadStripe().then((Stripe) => {
      if (cancelled || !target.current) return;
      const stripe = Stripe(publishableKey);
      const card = stripe.elements().create('card', { hidePostalCode: true, style: { base: { fontSize: '16px', color: '#17293b' } } });
      card.mount(target.current);
      stripeRef.current = stripe;
      cardRef.current = card;
      setReady(true);
    }).catch(() => onError('Could not reach Stripe. Check the connection and try again.'));
    return () => {
      cancelled = true;
      cardRef.current?.destroy();
      cardRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishableKey]);

  const pay = async () => {
    if (!stripeRef.current || !cardRef.current) return;
    setPaying(true);
    try {
      const result = await stripeRef.current.confirmCardPayment(clientSecret, { payment_method: { card: cardRef.current } });
      if (result.error || !result.paymentIntent) onError(result.error?.message || 'The card was not accepted.');
      else onResult(result.paymentIntent.id, result.paymentIntent.status);
    } catch {
      onError('Could not reach Stripe. Check the connection and try again.');
    }
    setPaying(false);
  };

  return (
    <>
      <p className="m-label" style={{ marginTop: 0 }}>Card for {amountLabel} hold</p>
      <div ref={target} className="m-stripe-el" />
      <Button title={`Place hold of ${amountLabel}`} onPress={() => void pay()} disabled={!ready || paying} />
      <p className="m-sub">The amount is held on the card and charged only after the receipt total is confirmed. Unused funds are released.</p>
    </>
  );
}

export function CardPaymentModal({
  request,
  onClose,
  onApproved,
}: {
  request: RequestSummary | null;
  onClose: () => void;
  onApproved: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // Start a payment intent each time the sheet opens for a request.
  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    setPhase({ kind: 'loading' });
    setProblem('');
    (async () => {
      const config = await apiCall<{ mode: string; publishableKey: string | null }>('GET', '/payments/config');
      if (cancelled) return;
      if (config.error || !config.data) {
        setPhase({ kind: 'error', message: config.error ?? 'Could not reach the payment service.' });
        return;
      }
      if (config.data.mode === 'simulated' || !config.data.publishableKey) {
        setPhase({ kind: 'simulated' });
        return;
      }
      const intent = await apiCall<{ clientSecret: string }>('POST', '/payments/intent', {
        requestId: request.id,
        amount: request.estimatedAmount,
      });
      if (cancelled) return;
      if (intent.error || !intent.data) {
        setPhase({ kind: 'error', message: intent.error ?? 'Could not start the card hold.' });
        return;
      }
      setPhase({
        kind: 'card',
        clientSecret: intent.data.clientSecret,
        publishableKey: config.data.publishableKey,
        mode: config.data.mode,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [request]);

  const finishApproval = async (body: Record<string, unknown>) => {
    if (!request) return;
    setBusy(true);
    const result = await apiCall('POST', `/concierge/requests/${request.id}/approve`, body);
    setBusy(false);
    if (result.error) {
      setProblem(result.error);
      return;
    }
    onApproved();
  };

  if (!request) return null;
  return (
    <Sheet title="Approve request" onClose={onClose}>
      <p className="m-sub" style={{ marginTop: 0, marginBottom: 10 }}>{request.title}</p>
      <div className="m-amountbox">
        <small>Estimated hold</small>
        <strong>{money(request.estimatedAmount)}</strong>
      </div>

      {phase.kind === 'loading' && <p className="m-sub" style={{ textAlign: 'center', padding: '20px 0' }}>Preparing secure card form…</p>}

      {phase.kind === 'card' && (
        <>
          <StripeCardForm
            publishableKey={phase.publishableKey}
            clientSecret={phase.clientSecret}
            amountLabel={money(request.estimatedAmount)}
            onError={setProblem}
            onResult={(id, status) => {
              if (status === 'requires_capture') void finishApproval({ paymentIntentId: id });
              else setProblem(`The card hold is not complete (status: ${status || 'unknown'}). Try another card.`);
            }}
          />
          {phase.mode === 'test' && <p className="m-sub">Test mode: use card 4242 4242 4242 4242, any future date and any CVC.</p>}
        </>
      )}

      {phase.kind === 'simulated' && (
        <>
          <p className="m-sub">Card payments are not connected on this server, so this approval is simulated. Add Stripe keys to take real holds.</p>
          <Button
            title={busy ? 'Approving…' : 'Approve (simulated)'}
            onPress={() => void finishApproval({ amount: request.estimatedAmount })}
            disabled={busy}
          />
        </>
      )}

      {phase.kind === 'error' && <p className="m-err">{phase.message}</p>}
      {problem ? <p className="m-err">{problem}</p> : null}
      {busy && phase.kind === 'card' ? <p className="m-sub">Confirming the hold with the server…</p> : null}

      <Button title="Close" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

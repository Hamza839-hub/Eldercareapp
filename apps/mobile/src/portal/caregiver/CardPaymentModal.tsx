import { themed } from '../../theme';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { Button } from '../../components/ui';
import { colors } from '../../styles';

/**
 * Card entry for approving a concierge request.
 *
 * The card number is typed into Stripe's own form, which runs inside a WebView and is
 * served from js.stripe.com. Card details never reach this app or the ElderCare server.
 * The server then reads the PaymentIntent back from Stripe before approving the request.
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

/** HTML for the Stripe card form. Values are JSON-encoded so nothing is interpolated unsafely. */
function stripePage(publishableKey: string, clientSecret: string, amountLabel: string): string {
  return `<!doctype html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<script src="https://js.stripe.com/v3/"></script>
<style>
  body { font-family: -apple-system, Roboto, Arial, sans-serif; margin: 0; padding: 14px; color: #17293b; background: #fff; }
  label { font-size: 13px; font-weight: 600; color: #35506a; display: block; margin-bottom: 8px; }
  #card-element { border: 1px solid #d5e0ec; border-radius: 10px; padding: 14px; background: #fbfdff; }
  #card-element.StripeElement--focus { border-color: #2b6cb0; box-shadow: 0 0 0 3px rgba(43,108,176,0.15); }
  button { margin-top: 14px; width: 100%; padding: 14px; border: 0; border-radius: 12px; background: #2b6cb0; color: #fff; font-size: 16px; font-weight: 700; }
  button:disabled { opacity: 0.6; }
  #error { color: #b3261e; font-size: 13px; margin-top: 10px; min-height: 18px; }
  .note { color: #6c7d90; font-size: 12px; margin-top: 10px; line-height: 1.4; }
</style>
</head><body>
<label for="card-element">Card for ${amountLabel} hold</label>
<div id="card-element"></div>
<button id="pay">Place hold of ${amountLabel}</button>
<div id="error"></div>
<p class="note">The amount is held on the card and charged only after the receipt total is confirmed. Unused funds are released.</p>
<script>
  var post = function (payload) { window.ReactNativeWebView.postMessage(JSON.stringify(payload)); };
  var stripe = Stripe(${JSON.stringify(publishableKey)});
  var elements = stripe.elements();
  var card = elements.create('card', { hidePostalCode: true, style: { base: { fontSize: '16px', color: colors.text } } });
  card.mount('#card-element');
  var button = document.getElementById('pay');
  var errorBox = document.getElementById('error');
  button.addEventListener('click', function () {
    button.disabled = true;
    errorBox.textContent = '';
    stripe.confirmCardPayment(${JSON.stringify(clientSecret)}, { payment_method: { card: card } })
      .then(function (result) {
        if (result.error) {
          errorBox.textContent = result.error.message || 'The card was not accepted.';
          button.disabled = false;
          post({ type: 'error', message: errorBox.textContent });
          return;
        }
        post({ type: 'result', id: result.paymentIntent.id, status: result.paymentIntent.status });
      })
      .catch(function (error) {
        errorBox.textContent = 'Could not reach Stripe. Check the connection and try again.';
        button.disabled = false;
        post({ type: 'error', message: String(error) });
      });
  });
</script>
</body></html>`;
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

  const onMessage = (event: WebViewMessageEvent) => {
    let message: { type?: string; id?: string; status?: string; message?: string };
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === 'error') {
      setProblem(message.message ?? 'The card was not accepted.');
      return;
    }
    if (message.type === 'result') {
      if (message.status === 'requires_capture' && message.id) {
        void finishApproval({ paymentIntentId: message.id });
      } else {
        setProblem(`The card hold is not complete (status: ${message.status ?? 'unknown'}). Try another card.`);
      }
    }
  };

  return (
    <Modal visible={request !== null} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Approve request</Text>
              <Text style={styles.subtitle}>{request?.title}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <MaterialIcons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>

          <View style={styles.amountBox}>
            <Text style={styles.amountLabel}>Estimated hold</Text>
            <Text style={styles.amount}>{request ? money(request.estimatedAmount) : ''}</Text>
          </View>

          {phase.kind === 'loading' && (
            <View style={styles.center}>
              <ActivityIndicator color={colors.blue} />
              <Text style={styles.hint}>Preparing secure card form…</Text>
            </View>
          )}

          {phase.kind === 'card' && (
            <>
              <View style={styles.webWrap}>
                <WebView
                  originWhitelist={['*']}
                  source={{
                    html: request ? stripePage(phase.publishableKey, phase.clientSecret, money(request.estimatedAmount)) : '',
                    baseUrl: 'https://eldercare.app',
                  }}
                  onMessage={onMessage}
                  javaScriptEnabled
                  domStorageEnabled
                  style={styles.web}
                />
              </View>
              {phase.mode === 'test' && (
                <Text style={styles.hint}>Test mode: use card 4242 4242 4242 4242, any future date and any CVC.</Text>
              )}
            </>
          )}

          {phase.kind === 'simulated' && (
            <>
              <Text style={styles.hint}>
                Card payments are not connected on this server, so this approval is simulated. Add Stripe keys to take real holds.
              </Text>
              <Button
                title={busy ? 'Approving…' : 'Approve (simulated)'}
                onPress={() => void finishApproval({ amount: request?.estimatedAmount ?? 0 })}
                disabled={busy}
              />
            </>
          )}

          {phase.kind === 'error' && <Text style={styles.error}>{phase.message}</Text>}
          {problem ? <Text style={styles.error}>{problem}</Text> : null}
          {busy && phase.kind === 'card' ? <Text style={styles.hint}>Confirming the hold with the server…</Text> : null}

          <Button title="Close" variant="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 14, color: colors.muted, marginTop: 2 },
  amountBox: { backgroundColor: colors.blueSoft, borderRadius: 14, padding: 14 },
  amountLabel: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  amount: { fontSize: 28, fontWeight: '800', color: colors.text, marginTop: 2 },
  center: { alignItems: 'center', paddingVertical: 28, gap: 10 },
  webWrap: { height: 230, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  web: { flex: 1, backgroundColor: colors.card },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
}));

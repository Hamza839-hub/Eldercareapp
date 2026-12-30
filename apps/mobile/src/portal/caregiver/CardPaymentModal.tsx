import { themed } from '../../theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { Button } from '../../components/ui';
import { colors, rd } from '../../styles';

/**
 * Pays for a concierge request with Stripe Checkout.
 *
 * Stripe's own payment page opens inside a WebView (in a new tab on the web build), so the card number is typed on
 * stripe.com and never reaches this app or the ElderCare server. The app then asks the server, by the Checkout
 * session id, whether the card was held. The server reads the session back from Stripe before it approves anything.
 * No webhook is involved.
 */

interface RequestSummary {
  id: string;
  title: string;
  estimatedAmount: number;
  /** Paying a rider's bill, which is charged at once. */
  bill?: boolean;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'ready'; sessionId: string; url: string; mode: string }
  | { kind: 'simulated' }
  | { kind: 'error'; message: string };

interface Verdict { state: 'pending' | 'paid' | 'expired' | 'failed'; message?: string }

const money = (value: number) => `$${value.toFixed(2)}`;
const POLL_MS = 3000;
const isReturnPage = (url: string) => url.includes('/payments/return');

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
  const [paying, setPaying] = useState(false);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const approved = useRef(false);
  const isWeb = Platform.OS === 'web';

  // A new Checkout session each time the sheet opens for a request (or the caregiver starts again).
  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    approved.current = false;
    setPhase({ kind: 'loading' });
    setProblem('');
    setPaying(false);
    (async () => {
      const config = await apiCall<{ mode: string; publishableKey: string | null }>('GET', '/payments/config');
      if (cancelled) return;
      if (config.error || !config.data) return setPhase({ kind: 'error', message: config.error ?? 'Could not reach the payment service.' });
      if (config.data.mode === 'simulated') return setPhase({ kind: 'simulated' });
      const session = await apiCall<{ sessionId?: string; url?: string; alreadyPaid?: boolean }>('POST', '/payments/checkout', { requestId: request.id });
      if (cancelled) return;
      if (session.error || !session.data) return setPhase({ kind: 'error', message: session.error ?? 'Could not start the payment.' });
      // The card was already held in an earlier attempt that was never confirmed: the server approved it just now.
      if (session.data.alreadyPaid) {
        approved.current = true;
        return onApproved();
      }
      if (!session.data.sessionId || !session.data.url) return setPhase({ kind: 'error', message: 'Could not start the payment.' });
      setPhase({ kind: 'ready', sessionId: session.data.sessionId, url: session.data.url, mode: config.data.mode });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, attempt]);

  /** Asks the server whether this session was paid. Returns true when the request is now approved. */
  const check = useCallback(async (sessionId: string): Promise<boolean> => {
    if (approved.current) return true;
    const result = await apiCall<Verdict>('POST', '/payments/checkout/verify', { sessionId });
    if (result.error || !result.data) {
      setProblem(result.error ?? 'Could not check the payment.');
      return false;
    }
    const verdict = result.data;
    if (verdict.state === 'paid') {
      approved.current = true;
      setPaying(false);
      onApproved();
      return true;
    }
    if (verdict.state === 'expired' || verdict.state === 'failed') {
      setPaying(false);
      setPhase({ kind: 'error', message: verdict.message ?? 'The payment was not completed.' });
    }
    return false;
  }, [onApproved]);

  // Web build only: the Stripe page is in another tab, so keep asking the server until the card is held.
  useEffect(() => {
    if (!isWeb || !paying || phase.kind !== 'ready') return;
    const timer = setInterval(() => void check(phase.sessionId), POLL_MS);
    return () => clearInterval(timer);
  }, [isWeb, paying, phase, check]);

  const startPayment = () => {
    if (phase.kind !== 'ready') return;
    setProblem('');
    if (isWeb) {
      const tab = window.open(phase.url, '_blank');
      if (!tab) return setProblem('Your browser blocked the Stripe page. Allow pop-ups for this site and try again.');
      tab.opener = null;
    }
    setPaying(true);
  };

  /** The WebView reached the page Stripe redirects to. Confirm with the server, a few times if Stripe is a moment slow. */
  const onNavigate = (event: WebViewNavigation) => {
    if (phase.kind !== 'ready' || !isReturnPage(event.url) || busy) return;
    const cancelled = event.url.includes('result=cancel');
    setPaying(false);
    if (cancelled) return setProblem('The payment was not completed. No money was taken.');
    setBusy(true);
    void (async () => {
      for (let tries = 0; tries < 5; tries += 1) {
        if (await check(phase.sessionId)) break;
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      setBusy(false);
    })();
  };

  const checkNow = async () => {
    if (phase.kind !== 'ready') return;
    setBusy(true);
    setProblem('');
    const paid = await check(phase.sessionId);
    setBusy(false);
    if (!paid) setProblem('The payment is not complete yet. Finish it on the Stripe page, then check again.');
  };

  const approveSimulated = async () => {
    if (!request) return;
    setBusy(true);
    const result = await apiCall('POST', `/concierge/requests/${request.id}/${request.bill ? 'bill/approve' : 'approve'}`, { amount: request.estimatedAmount, method: 'card' });
    setBusy(false);
    if (result.error) return setProblem(result.error);
    onApproved();
  };

  const showWebView = paying && !isWeb && phase.kind === 'ready';
  return (
    <Modal visible={request !== null} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, showWebView && styles.sheetTall]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Pay by card</Text>
              <Text style={styles.subtitle}>{request?.title}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <MaterialIcons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>

          {!showWebView && (
            <View style={styles.amountBox}>
              <Text style={styles.amountLabel}>Estimated hold</Text>
              <Text style={styles.amount}>{request ? money(request.estimatedAmount) : ''}</Text>
            </View>
          )}

          {phase.kind === 'loading' && (
            <View style={styles.center}>
              <ActivityIndicator color={colors.blue} />
              <Text style={styles.hint}>Preparing secure payment…</Text>
            </View>
          )}

          {showWebView && phase.kind === 'ready' && (
            <View style={styles.webWrap}>
              <WebView
                source={{ uri: phase.url }}
                onNavigationStateChange={onNavigate}
                javaScriptEnabled
                domStorageEnabled
                startInLoadingState
                style={styles.web}
              />
            </View>
          )}

          {phase.kind === 'ready' && !showWebView && (
            <>
              <Button title={paying ? 'Reopen Stripe payment page' : `Pay ${request ? money(request.estimatedAmount) : ''}${request?.bill ? '' : ' hold'} with Stripe`} onPress={startPayment} disabled={busy} />
              {isWeb && paying && <Text style={styles.hint}>Waiting for your payment on the Stripe page. This sheet updates by itself once the card is held.</Text>}
              {isWeb && paying && <Button title={busy ? 'Checking…' : 'I have paid: check now'} variant="secondary" onPress={() => void checkNow()} disabled={busy} />}
              {busy && !isWeb && <Text style={styles.hint}>Confirming the hold with the server…</Text>}
              <Text style={styles.hint}>The amount is held on the card and charged only after the receipt total is confirmed. Unused funds are released.</Text>
              {phase.mode === 'test' && <Text style={styles.hint}>Test mode: use card 4242 4242 4242 4242, any future date and any CVC.</Text>}
            </>
          )}

          {phase.kind === 'simulated' && (
            <>
              <Text style={styles.hint}>
                Card payments are not connected on this server, so this approval is simulated. Add Stripe keys to take real holds.
              </Text>
              <Button title={busy ? 'Approving…' : 'Approve (simulated)'} onPress={() => void approveSimulated()} disabled={busy} />
            </>
          )}

          {phase.kind === 'error' && (
            <>
              <Text style={styles.error} accessibilityRole="alert">{phase.message}</Text>
              <Button title="Try again" variant="secondary" onPress={() => setAttempt((n) => n + 1)} />
            </>
          )}
          {problem && phase.kind !== 'error' ? <Text style={styles.error} accessibilityRole="alert">{problem}</Text> : null}

          <Button title="Close" variant="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(22), borderTopRightRadius: rd(22), padding: 20, gap: 12 },
  sheetTall: { height: '92%' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 14, color: colors.muted, marginTop: 2 },
  amountBox: { backgroundColor: colors.blueSoft, borderRadius: rd(14), padding: 14 },
  amountLabel: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  amount: { fontSize: 28, fontWeight: '800', color: colors.text, marginTop: 2 },
  center: { alignItems: 'center', paddingVertical: 28, gap: 10 },
  webWrap: { flex: 1, borderRadius: rd(12), overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  web: { flex: 1, backgroundColor: colors.card },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
}));

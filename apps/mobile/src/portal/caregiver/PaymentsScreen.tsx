import { BillCard, stageOf } from '../../components/BillCard';
import { themed } from '../../theme';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { Badge, Button, Card, Screen, SectionTitle, StatRow } from '../../components/ui';
import { colors } from '../../styles';

interface LedgerResponse {
  mode: string | null;
  entries: Array<{
    id: string;
    title: string;
    seniorId: string;
    estimatedAmount: number;
    capturedAmount: number;
    releasedAmount: number;
    status: string;
  }>;
  totals: { captured: number; released: number };
}

/** What was held, charged and released for concierge requests. Only payers and approvers can open it. */
export function PaymentsScreen() {
  const { data, online } = useMobile();
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiCall<LedgerResponse>('GET', '/payments/ledger');
    setLoading(false);
    if (result.error || !result.data) {
      setProblem(result.error ?? 'Could not load payments.');
      return;
    }
    setProblem('');
    setLedger(result.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load, online]);

  const pending = data.requests.filter((item) => ['HOLD_AUTHORIZED', 'RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY', 'PAYMENT_CAPTURING'].includes(item.status));
  const holdTotal = pending.reduce((sum, item) => sum + item.estimatedAmount, 0);
  const nameOf = (seniorId: string) => data.seniors.find((item) => item.id === seniorId)?.name.split(' ')[0] ?? seniorId;

  return (
    <Screen title="Payments" subtitle={ledger?.mode === 'simulated' ? 'Simulated holds · no real money moves' : 'Card holds and charges'}>
      {problem ? (
        <Card>
          <Text style={styles.strong}>Payments are not available to you</Text>
          <Text style={styles.hint}>{problem}</Text>
          <Button title="Try again" variant="secondary" onPress={() => void load()} />
        </Card>
      ) : null}
      {ledger ? (
        <>
          <Card>
            <StatRow label="Charged so far" value={`$${ledger.totals.captured.toFixed(2)}`} />
            <StatRow label="Released back to your card" value={`$${ledger.totals.released.toFixed(2)}`} />
            <StatRow label="Currently on hold" value={`$${holdTotal.toFixed(2)}`} hint={`${pending.length} open request(s)`} />
          </Card>
          {data.requests.some((item) => item.bill) ? <SectionTitle title="Order bills" hint="Receipt, price and how it was paid" /> : null}
          {data.requests.filter((item) => item.bill).map((item) => (
            <Card key={item.id}>
              <Text style={styles.strong}>{item.title} · {stageOf(item)}</Text>
              <BillCard request={item} />
            </Card>
          ))}
          <SectionTitle title="Completed charges" hint="Each charge is the exact receipt total" />
          {ledger.entries.map((entry) => (
            <Card key={entry.id}>
              <View style={styles.rowBetween}>
                <Text style={[styles.strong, { flex: 1 }]}>{entry.title}</Text>
                <Badge label={`$${entry.capturedAmount.toFixed(2)}`} tone="green" />
              </View>
              <Text style={styles.hint}>
                {entry.id} · {nameOf(entry.seniorId)} · held ${entry.estimatedAmount.toFixed(2)} · released ${entry.releasedAmount.toFixed(2)}
              </Text>
            </Card>
          ))}
          {ledger.entries.length === 0 ? <Card><Text style={styles.hint}>No charges yet. They appear here when a rider finishes a job.</Text></Card> : null}
        </>
      ) : loading ? <Card><Text style={styles.hint}>Loading…</Text></Card> : null}
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  strong: { fontSize: 16, fontWeight: '800', color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: 4 },
}));

import { useCallback, useEffect, useState } from 'react';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/useMobile';
import { Badge, Button, Card, Screen, SectionTitle, StatRow } from '../../components/mui';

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
          <p className="m-strong">Payments are not available to you</p>
          <p className="m-sub">{problem}</p>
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
          <SectionTitle title="Completed charges" hint="Each charge is the exact receipt total" />
          <div className="m-grid">
            {ledger.entries.map((entry) => (
              <Card key={entry.id}>
                <div className="m-rowb">
                  <p className="m-strong m-grow">{entry.title}</p>
                  <Badge label={`$${entry.capturedAmount.toFixed(2)}`} tone="green" />
                </div>
                <p className="m-sub">
                  {entry.id} · {nameOf(entry.seniorId)} · held ${entry.estimatedAmount.toFixed(2)} · released ${entry.releasedAmount.toFixed(2)}
                </p>
              </Card>
            ))}
          </div>
          {ledger.entries.length === 0 ? <Card><p className="m-sub">No charges yet. They appear here when a rider finishes a job.</p></Card> : null}
        </>
      ) : loading ? <Card><p className="m-sub">Loading…</p></Card> : null}
    </Screen>
  );
}

import { useEffect, useState } from 'react';
import { useMobile } from '../../state/useMobile';
import { Button, Field, Sheet } from '../../components/mui';

/** The caregiver did the errand. They enter what it cost; that exact amount is charged and the rest of the hold is released. */
export function FinishErrandModal({ request, onClose }: { request: { id: string; title: string; estimatedAmount: number } | null; onClose: () => void }) {
  const { call } = useMobile();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (request) setAmount(request.estimatedAmount.toFixed(2));
  }, [request]);

  const submit = async () => {
    if (!request) return;
    setBusy(true);
    const result = await call('POST', `/concierge/requests/${request.id}/fulfil`, { amount: Number(amount) });
    setBusy(false);
    if (result) onClose();
  };

  if (!request) return null;
  return (
    <Sheet title={`Finish: ${request.title}`} onClose={onClose}>
      <p className="m-sub" style={{ marginBottom: 10 }}>Enter what it actually cost. That exact amount is charged and the rest of the hold is released.</p>
      <Field label="Total cost (USD)" value={amount} onChange={setAmount} numeric />
      <Button title={busy ? 'Saving…' : 'Mark done and charge'} variant="success" disabled={busy || !Number(amount)} onPress={() => void submit()} />
      <Button title="Not yet" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

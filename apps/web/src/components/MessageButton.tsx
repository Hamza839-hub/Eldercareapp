import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { DmPerson, DmRole } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { useDm } from '../state/dm';
import { Button, Field, Sheet } from './mui';

/**
 * A small "Message" button for any care-team person. Finds them in the people list by id, or by role and name
 * (screens often only know a rider or senior record id, not the account id). Opens the chat, or asks for a first message.
 */
export function MessageButton({ personId, role, name, label = 'Message' }: { personId?: string; role?: DmRole; name?: string; label?: string }) {
  const { openChat, refresh } = useDm();
  const [person, setPerson] = useState<DmPerson | null>(null);
  const [sheet, setSheet] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const press = async () => {
    setBusy(true); setProblem('');
    const result = await apiCall<{ people: DmPerson[] }>('GET', '/dm/people');
    setBusy(false);
    const people = result.data?.people ?? [];
    const first = (value?: string) => (value ?? '').trim().toLowerCase().split(' ')[0];
    const found =
      people.find((item) => personId && item.id === personId) ??
      people.find((item) => (!role || item.role === role) && name && item.name.trim().toLowerCase() === name.trim().toLowerCase()) ??
      people.find((item) => (!role || item.role === role) && name && first(item.name) === first(name));
    if (!found) { setPerson(null); setProblem(result.error ?? 'This person is not on your care team yet.'); setSheet(true); return; }
    if (found.connectionId && (found.status === 'accepted' || found.status === 'pending')) { openChat(found.connectionId); return; }
    setPerson(found); setSheet(true);
  };

  const send = async () => {
    if (!person || !text.trim()) return;
    setBusy(true); setProblem('');
    const result = await apiCall<{ connectionId: string }>('POST', '/dm/requests', { receiverId: person.id, text: text.trim() });
    setBusy(false);
    if (result.error || !result.data) { setProblem(result.error ?? 'Could not send'); return; }
    setSheet(false); setText('');
    await refresh();
    openChat(result.data.connectionId);
  };

  return (
    <>
      <button type="button" className="m-btn m-btn-secondary m-msg-btn" onClick={() => void press()} disabled={busy}>
        <MessageCircle size={16} aria-hidden="true" /> {label}
      </button>
      {sheet ? (
        <Sheet title={person ? `Message ${person.name}` : 'Message'} onClose={() => setSheet(false)}>
          {person ? (
            <>
              <p className="m-hint">Your first message is sent as a request. {person.name} can accept it to start chatting.</p>
              <Field label="First message" value={text} onChange={setText} multiline placeholder="Write a message" />
              {problem ? <p className="m-error">{problem}</p> : null}
              <Button title={busy ? 'Sending…' : 'Send request'} disabled={busy || !text.trim()} onPress={() => void send()} />
            </>
          ) : <p className="m-hint">{problem}</p>}
        </Sheet>
      ) : null}
    </>
  );
}

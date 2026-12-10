import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, MapPin, MessageCircle, Send, Sparkles } from 'lucide-react';
import type { ChatMessage } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { useApp } from '../state/AppProvider';
import { Button, Empty, PageHeader } from '../components/ui';
import { shareChatLocation } from '../components/LiveMap';
import { mapsLink } from '../lib/gps';

const POLL_MS = 2500;
type Person = { name: string; role: ChatMessage['senderRole'] };
const ROLE_LABEL: Record<ChatMessage['senderRole'], string> = { caregiver: 'Caregiver', senior: 'Senior', rider: 'Rider', assistant: 'Assistant' };
const ASK = [
  { label: 'Where is my rider?', text: '@assistant status' },
  { label: 'How much will it cost?', text: '@assistant cost' },
  { label: 'How does the PIN work?', text: '@assistant pin' },
];

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/**
 * The care chat for one senior: caregivers, the senior and their riders in one thread, plus an assistant
 * that answers from the real errand records when asked. Checks for new messages every few seconds while open.
 */
export function ChatPanel({ seniorId, height = 420 }: { seniorId: string; height?: number }) {
  const { session, data, call, refresh } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  const lastId = useRef('');
  const isRider = session?.role === 'rider';

  const load = useCallback(async (full: boolean) => {
    const after = full ? '' : lastId.current;
    const result = await apiCall<{ messages: ChatMessage[]; people: Person[] }>('GET', `/chat/${encodeURIComponent(seniorId)}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`);
    if (result.error || !result.data) return;
    setPeople(result.data.people);
    const incoming = result.data.messages;
    if (full) {
      setMessages(incoming);
    } else if (incoming.length > 0) {
      setMessages((current) => [...current, ...incoming.filter((item) => !current.some((known) => known.id === item.id))]);
    }
    if (incoming.length > 0) lastId.current = incoming[incoming.length - 1]!.id;
  }, [seniorId]);

  useEffect(() => {
    lastId.current = '';
    setMessages([]);
    void load(true);
    let tick = 0;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void load(false);
      // Errand state (for example a rider arriving at the door) refreshes a little slower than the messages.
      tick += 1;
      if (tick % 2 === 0) void refresh();
    }, POLL_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages.length]);

  const send = async (body: string) => {
    const value = body.trim();
    if (!value || sending) return;
    setSending(true);
    setProblem('');
    const result = await apiCall<{ message: ChatMessage; reply: ChatMessage | null }>('POST', `/chat/${encodeURIComponent(seniorId)}/messages`, { text: value });
    setSending(false);
    if (result.error) { setProblem(result.error); return; }
    setText('');
    await load(false);
  };

  const submit = (event: FormEvent) => { event.preventDefault(); void send(text); };

  const shareHere = async () => {
    setProblem('');
    const error = await shareChatLocation(seniorId);
    if (error) setProblem(error);
    else await load(false);
  };

  // A rider at the door: the senior or a caregiver can send them the PIN from here.
  const atDoor = isRider ? [] : data.requests.filter((item) => item.seniorId === seniorId && item.status === 'RECEIPT_PENDING_VERIFY' && item.riderId);
  const riderName = (id?: string) => data.riders.find((item) => item.id === id)?.name ?? 'The rider';

  return (
    <div className="chat">
      <div className="chat-people" aria-label="Who is in this chat">
        <span className="muted">In this chat:</span>
        {people.map((person) => (
          <span key={`${person.role}:${person.name}`} className={`role-chip role-${person.role}`}>
            {person.name}<small>{ROLE_LABEL[person.role]}{person.name === session?.name ? ' (you)' : ''}</small>
          </span>
        ))}
        <span className="role-chip role-assistant">ElderCare Assistant<small>Helper</small></span>
      </div>

      {atDoor.map((request) => (
        <div className="chat-door" key={request.id}>
          <KeyRound size={18} aria-hidden="true" />
          <span><strong>{riderName(request.riderId)}</strong> is at the door for “{request.title}”.</span>
          <Button size="sm" onClick={() => void call('POST', `/chat/${encodeURIComponent(seniorId)}/share-pin`, { requestId: request.id }).then(() => load(false))}>Share PIN</Button>
        </div>
      ))}

      <div className="chat-log" ref={logRef} role="log" aria-live="polite" aria-label="Messages" style={{ height }}>
        {messages.length === 0 ? (
          <Empty icon={<MessageCircle size={32} aria-hidden="true" />} title="No messages yet" hint="Say hello, or ask the assistant where a rider is." />
        ) : messages.map((message) => {
          const mine = message.senderId === session?.id;
          const cls = `bubble role-${message.senderRole}${message.kind === 'pin' ? ' pin' : ''}${message.kind === 'location' ? ' place' : ''}${mine ? ' mine' : ''}`;
          return (
            <div key={message.id} className={`chat-row${mine ? ' mine' : ''}`}>
              <div className={cls}>
                <div className="chat-meta">
                  {message.senderRole === 'assistant' && <Sparkles size={13} aria-hidden="true" />}
                  <strong>{mine ? 'You' : message.senderName}</strong>
                  <span className={`role-tag role-${message.senderRole}`}>{ROLE_LABEL[message.senderRole]}</span>
                  <time dateTime={message.at}>{timeOf(message.at)}</time>
                </div>
                {message.kind === 'location' && message.location ? (
                  <a className="place-link" target="_blank" rel="noreferrer" href={mapsLink(message.location)}>
                    <MapPin size={18} aria-hidden="true" />
                    <span><strong>Shared a location</strong><small>{message.location.lat.toFixed(4)}, {message.location.lng.toFixed(4)} · Open in Maps</small></span>
                  </a>
                ) : (
                  <p>{message.text}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="chat-ask" aria-label="Ask the assistant">
        {ASK.map((item) => (
          <button key={item.text} type="button" className="chip" onClick={() => void send(item.text)}>{item.label}</button>
        ))}
      </div>
      {problem && <p className="notice error-banner" role="alert">{problem}</p>}
      <form className="chat-form" onSubmit={submit}>
        <input aria-label="Message" value={text} maxLength={500} placeholder="Write a message. Add @assistant to ask the assistant." onChange={(event) => setText(event.target.value)} />
        <Button type="button" variant="secondary" onClick={() => void shareHere()} aria-label="Share my location"><MapPin size={18} aria-hidden="true" /> Location</Button>
        <Button type="submit" disabled={sending || !text.trim()}><Send size={18} aria-hidden="true" /> Send</Button>
      </form>
    </div>
  );
}

/** A full page around the chat, for the caregiver and rider portals. */
export function ChatPage({ seniorId, seniorName }: { seniorId: string; seniorName: string }) {
  return (
    <div className="stack">
      <PageHeader title="Chat" text={`Talk with everyone looking after ${seniorName}. Ask the assistant about errands, ETAs and the PIN.`} />
      <ChatPanel seniorId={seniorId} height={460} />
    </div>
  );
}

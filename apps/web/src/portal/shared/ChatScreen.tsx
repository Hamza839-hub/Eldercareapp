import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyRound, MapPin, Send } from 'lucide-react';
import type { ChatMessage } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/useMobile';
import { Button, Screen } from '../../components/mui';
import { currentPosition, mapsLink } from '../../lib/gps';

const POLL_MS = 2500;
type Person = { name: string; role: ChatMessage['senderRole'] };
const ROLE_LABEL: Record<ChatMessage['senderRole'], string> = { caregiver: 'Caregiver', senior: 'Senior', rider: 'Rider', assistant: 'Assistant' };
const ROLE_TINT: Record<ChatMessage['senderRole'], { bg: string; fg: string }> = {
  caregiver: { bg: '#e6f0fa', fg: '#174f8e' },
  senior: { bg: '#e3f4ec', fg: '#0f5039' },
  rider: { bg: '#f0eafb', fg: '#4b2a8a' },
  assistant: { bg: '#eef1f5', fg: '#3a4a5c' },
};
const ASK = [
  { label: 'Where is my rider?', text: '@assistant status' },
  { label: 'How much will it cost?', text: '@assistant cost' },
  { label: 'How does the PIN work?', text: '@assistant pin' },
];

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * The care chat for one senior: caregivers, the senior and their riders in one thread, plus an assistant that
 * answers from the real errand records when asked. Checks for new messages every few seconds while open.
 */
export function ChatScreen() {
  const { data, user, role, activeSeniorId, refresh } = useMobile();
  const [picked, setPicked] = useState('');
  const seniorId = role === 'rider' ? picked || data.seniors[0]?.id || '' : activeSeniorId;
  const senior = data.seniors.find((item) => item.id === seniorId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  const lastId = useRef('');

  const load = useCallback(
    async (full: boolean) => {
      if (!seniorId) return;
      const after = full ? '' : lastId.current;
      const result = await apiCall<{ messages: ChatMessage[]; people: Person[] }>('GET', `/chat/${encodeURIComponent(seniorId)}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`);
      if (result.error || !result.data) return;
      setPeople(result.data.people);
      const incoming = result.data.messages;
      if (full) setMessages(incoming);
      else if (incoming.length > 0) setMessages((current) => [...current, ...incoming.filter((item) => !current.some((known) => known.id === item.id))]);
      if (incoming.length > 0) lastId.current = incoming[incoming.length - 1]!.id;
    },
    [seniorId],
  );

  useEffect(() => {
    lastId.current = '';
    setMessages([]);
    void load(true);
    let tick = 0;
    const timer = setInterval(() => {
      void load(false);
      tick += 1;
      if (tick % 2 === 0) void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load, refresh]);

  // Keep the newest message in view.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  const send = async (body: string) => {
    const value = body.trim();
    if (!value || sending || !seniorId) return;
    setSending(true);
    setProblem('');
    const result = await apiCall('POST', `/chat/${encodeURIComponent(seniorId)}/messages`, { text: value });
    setSending(false);
    if (result.error) return setProblem(result.error);
    setText('');
    await load(false);
  };

  const sharePin = async (requestId: string) => {
    const result = await apiCall('POST', `/chat/${encodeURIComponent(seniorId)}/share-pin`, { requestId });
    if (result.error) return setProblem(result.error);
    await load(false);
  };

  const shareHere = async () => {
    setProblem('');
    try {
      const point = await currentPosition();
      const result = await apiCall('POST', `/chat/${encodeURIComponent(seniorId)}/share-location`, point);
      if (result.error) return setProblem(result.error);
      await load(false);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not share your location');
    }
  };

  const atDoor = role === 'rider' ? [] : data.requests.filter((item) => item.seniorId === seniorId && item.status === 'RECEIPT_PENDING_VERIFY' && item.riderId);
  const riderName = (id?: string) => data.riders.find((item) => item.id === id)?.name ?? 'The rider';

  if (!seniorId) {
    return (
      <Screen title="Chat" subtitle="Talk with your care team">
        <p className="m-hint">{role === 'rider' ? 'Join a care team from Profile to chat with the family.' : 'Chat opens once a senior is linked to your account.'}</p>
      </Screen>
    );
  }

  return (
    <Screen title="Chat" subtitle={senior ? `Care team for ${senior.name}` : 'Care team'}>
      <div className="m-chat">
        {role === 'rider' && data.seniors.length > 1 ? (
          <div className="m-chips">
            {data.seniors.map((item) => (
              <button key={item.id} type="button" className={item.id === seniorId ? 'm-chip active' : 'm-chip'} onClick={() => setPicked(item.id)}>
                {item.name.split(' ')[0]}
              </button>
            ))}
          </div>
        ) : null}
        <div className="m-chat-people" aria-label="Who is in this chat">
          {[...people, { name: 'ElderCare Assistant', role: 'assistant' as const }].map((person) => (
            <span key={`${person.role}:${person.name}`} className="m-chat-person" style={{ background: ROLE_TINT[person.role].bg, color: ROLE_TINT[person.role].fg }}>
              {person.name.split(' ')[0]}
              <small> {ROLE_LABEL[person.role]}{person.name === user?.name ? ' (you)' : ''}</small>
            </span>
          ))}
        </div>

        {atDoor.map((request) => (
          <div key={request.id} className="m-chat-door">
            <span><KeyRound size={18} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} /><strong>{riderName(request.riderId)}</strong> is at the door for “{request.title}”.</span>
            <Button title="Share PIN" onPress={() => void sharePin(request.id)} />
          </div>
        ))}

        <div className="m-chat-log" ref={logRef}>
          {messages.length === 0 ? <p className="m-hint">No messages yet. Say hello, or ask the assistant where a rider is.</p> : null}
          {messages.map((message) => {
            const mine = message.senderId === user?.id;
            const assistant = message.senderRole === 'assistant';
            const pin = message.kind === 'pin';
            const cls = ['m-bubble', mine ? 'mine' : '', assistant ? 'assistant' : '', pin ? 'pin' : ''].filter(Boolean).join(' ');
            return (
              <div key={message.id} className={mine ? 'm-chat-row mine' : 'm-chat-row'}>
                <div className={cls} style={{ background: ROLE_TINT[message.senderRole].bg }}>
                  <span className="m-bubble-meta">
                    <strong>{mine ? 'You' : message.senderName}</strong> · {ROLE_LABEL[message.senderRole]} · {timeOf(message.at)}
                  </span>
                  {message.kind === 'location' && message.location ? (
                    <a className="m-bubble-place" href={mapsLink(message.location)} target="_blank" rel="noreferrer" aria-label="Open the shared location in Maps">
                      <MapPin size={20} color={mine ? '#fff' : '#1d5fa8'} />
                      <span>
                        <span className="m-bubble-text" style={{ fontWeight: 800, display: 'block' }}>Shared a location</span>
                        <span className="m-bubble-meta">{message.location.lat.toFixed(4)}, {message.location.lng.toFixed(4)} · Open in Maps</span>
                      </span>
                    </a>
                  ) : (
                    <span className="m-bubble-text">{message.text}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="m-chat-ask">
          {ASK.map((item) => (
            <button key={item.text} type="button" className="m-chip" onClick={() => void send(item.text)}>{item.label}</button>
          ))}
        </div>
        {problem ? <p className="m-error">{problem}</p> : null}
        <form className="m-chat-form" onSubmit={(event) => { event.preventDefault(); void send(text); }}>
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Write a message" maxLength={500} aria-label="Message" />
          <button type="button" className="m-round" onClick={() => void shareHere()} aria-label="Share my location"><MapPin size={22} /></button>
          <button type="submit" className="m-round fill" disabled={!text.trim() || sending} aria-label="Send"><Send size={22} /></button>
        </form>
      </div>
    </Screen>
  );
}

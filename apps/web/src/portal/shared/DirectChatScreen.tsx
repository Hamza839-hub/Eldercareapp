import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Send } from 'lucide-react';
import type { DirectMessage, DmRole } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/useMobile';
import { useDm, type DmEvent } from '../../state/dm';
import { Button } from '../../components/mui';

export const DM_ROLE_LABEL: Record<DmRole, string> = { senior: 'Senior', caregiver: 'Caregiver', rider: 'Rider' };
export const DM_ROLE_TINT: Record<DmRole, { bg: string; fg: string }> = {
  caregiver: { bg: '#e6f0fa', fg: '#174f8e' },
  senior: { bg: '#e3f4ec', fg: '#0f5039' },
  rider: { bg: '#f0eafb', fg: '#4b2a8a' },
};

interface Detail {
  messages: DirectMessage[];
  status: 'pending' | 'accepted' | 'declined' | 'blocked';
  direction: 'incoming' | 'outgoing';
  other: { id: string; name: string; role: DmRole; online: boolean };
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** One direct conversation: request handling, bubbles with Delivered/Seen, typing indicator and a composer. */
export function DirectChatScreen({ connectionId, onBack }: { connectionId: string; onBack?: () => void }) {
  const { user } = useMobile();
  const { refresh, subscribe } = useDm();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [typing, setTyping] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const typingOff = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const iAmTyping = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const load = useCallback(async () => {
    const result = await apiCall<Detail>('GET', `/dm/connections/${encodeURIComponent(connectionId)}/messages`);
    if (result.error) { setProblem(result.error); return; }
    if (!result.data) return;
    setDetail(result.data);
    const theirs = result.data.messages.some((item) => item.senderId !== user?.id && !item.readAt);
    if (theirs) {
      void apiCall('POST', `/dm/connections/${encodeURIComponent(connectionId)}/read`).then(() => refresh());
    }
  }, [connectionId, user?.id, refresh]);

  useEffect(() => {
    setDetail(null); setProblem(''); setText(''); setTyping(false);
    void load();
  }, [load]);

  useEffect(() => subscribe((event: DmEvent) => {
    if (event.type === 'dm:typing') {
      if (event.connectionId !== connectionId || event.userId === user?.id) return;
      setTyping(event.typing);
      clearTimeout(typingOff.current);
      if (event.typing) typingOff.current = setTimeout(() => setTyping(false), 3000);
    } else if (event.type === 'dm:message' || event.type === 'dm:read') {
      if (event.connectionId !== connectionId) return;
      if (event.type === 'dm:message') setTyping(false);
      void load();
    } else if (event.type === 'dm:accepted') {
      void load();
    } else if (event.type === 'dm:presence') {
      setDetail((current) => (current && current.other.id === event.userId ? { ...current, other: { ...current.other, online: event.online } } : current));
    }
  }), [subscribe, connectionId, user?.id, load]);

  useEffect(() => () => { clearTimeout(typingOff.current); clearTimeout(stopTimer.current); }, []);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [detail?.messages.length, typing]);

  const sendTyping = (value: boolean) => {
    if (iAmTyping.current === value) return;
    iAmTyping.current = value;
    void apiCall('POST', `/dm/connections/${encodeURIComponent(connectionId)}/typing`, { typing: value });
  };
  const onType = (value: string) => {
    setText(value);
    clearTimeout(stopTimer.current);
    if (!value.trim()) { sendTyping(false); return; }
    sendTyping(true);
    stopTimer.current = setTimeout(() => sendTyping(false), 3000);
  };

  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true); setProblem('');
    clearTimeout(stopTimer.current); sendTyping(false);
    const result = await apiCall('POST', `/dm/connections/${encodeURIComponent(connectionId)}/messages`, { text: value });
    setSending(false);
    if (result.error) { setProblem(result.error); return; }
    setText('');
    await load();
    void refresh();
  };

  const respond = async (action: 'accept' | 'decline' | 'block') => {
    setProblem('');
    const result = await apiCall('POST', `/dm/connections/${encodeURIComponent(connectionId)}/${action}`);
    if (result.error) { setProblem(result.error); return; }
    await refresh();
    if (action === 'accept') await load();
    else onBack?.();
  };

  if (!detail) {
    return (
      <div className="m-dm-pane">
        {onBack ? <button type="button" className="m-dm-back" onClick={onBack}><ArrowLeft size={18} /> Back</button> : null}
        <p className="m-hint">{problem || 'Loading…'}</p>
      </div>
    );
  }

  const { other, status, direction, messages } = detail;
  const tint = DM_ROLE_TINT[other.role];
  const lastMineId = [...messages].reverse().find((item) => item.senderId === user?.id)?.id;
  const locked = status !== 'accepted';

  return (
    <div className="m-dm-pane">
      <header className="m-dm-head">
        {onBack ? <button type="button" className="m-icon-btn" onClick={onBack} aria-label="Back"><ArrowLeft size={20} /></button> : null}
        <div className="m-grow">
          <strong>{other.name}</strong>
          <span className="m-dm-role" style={{ background: tint.bg, color: tint.fg }}>{DM_ROLE_LABEL[other.role]}</span>
          <small className={other.online ? 'm-dm-status on' : 'm-dm-status'}>{other.online ? 'Online' : 'Offline'}</small>
        </div>
      </header>

      <div className="m-dm-log" ref={logRef}>
        {status === 'pending' && direction === 'incoming' ? <p className="m-hint">{other.name} wants to message you. Accept to start chatting.</p> : null}
        {status === 'blocked' ? <p className="m-hint">This chat is blocked.</p> : null}
        {messages.map((message) => {
          const mine = message.senderId === user?.id;
          return (
            <div key={message.id} className={mine ? 'm-chat-row mine' : 'm-chat-row'}>
              <div className={mine ? 'm-bubble mine' : 'm-bubble'}>
                <span className="m-bubble-text">{message.text}</span>
                <span className="m-bubble-meta">
                  {timeOf(message.at)}
                  {mine && message.id === lastMineId ? ` · ${message.readAt ? 'Seen' : message.deliveredAt ? 'Delivered' : 'Sent'}` : ''}
                </span>
              </div>
            </div>
          );
        })}
        {typing ? <p className="m-dm-typing">{other.name.split(' ')[0]} is typing…</p> : null}
      </div>

      {problem ? <p className="m-error">{problem}</p> : null}

      {status === 'pending' && direction === 'incoming' ? (
        <div className="m-dm-actions">
          <Button title="Accept" variant="success" onPress={() => void respond('accept')} />
          <Button title="Decline" variant="secondary" onPress={() => void respond('decline')} />
          <Button title="Block" variant="danger" onPress={() => void respond('block')} />
        </div>
      ) : null}
      {status === 'pending' && direction === 'outgoing' ? <p className="m-dm-wait">Request Sent – Waiting for approval</p> : null}

      <form className="m-chat-form" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <input
          value={text}
          onChange={(event) => onType(event.target.value)}
          placeholder={locked ? 'Chat opens when the request is accepted' : 'Write a message'}
          maxLength={500}
          aria-label="Message"
          disabled={locked}
        />
        <button type="submit" className="m-round fill" disabled={locked || !text.trim() || sending} aria-label="Send"><Send size={22} /></button>
      </form>
    </div>
  );
}

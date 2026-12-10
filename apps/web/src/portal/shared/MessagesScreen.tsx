import { useEffect, useState } from 'react';
import { PenSquare, Users } from 'lucide-react';
import type { DmPerson, DmThread } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useDm } from '../../state/dm';
import { Button, Field, Screen, Sheet, Tabs } from '../../components/mui';
import { ChatScreen } from './ChatScreen';
import { DirectChatScreen, DM_ROLE_LABEL, DM_ROLE_TINT } from './DirectChatScreen';

const TABS = ['Chats', 'Requests'] as const;
type TabName = (typeof TABS)[number];
const TEAM = 'team';

function useWide() {
  const query = '(min-width: 900px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const on = () => setWide(media.matches);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, []);
  return wide;
}

function stamp(iso: string) {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function ThreadRow({ thread, active, onOpen, note }: { thread: DmThread; active: boolean; onOpen: () => void; note?: string }) {
  const tint = DM_ROLE_TINT[thread.other.role];
  return (
    <button type="button" className={active ? 'm-dm-row active' : 'm-dm-row'} onClick={onOpen}>
      <span className="m-dm-avatar">{thread.other.name.slice(0, 1).toUpperCase()}{thread.other.online ? <i className="m-dm-dot" aria-label="Online" /> : null}</span>
      <span className="m-grow m-dm-main">
        <span className="m-dm-line">
          <strong>{thread.other.name}</strong>
          <span className="m-dm-role" style={{ background: tint.bg, color: tint.fg }}>{DM_ROLE_LABEL[thread.other.role]}</span>
        </span>
        <span className="m-dm-last">{note ?? (thread.lastMessage ? `${thread.lastMessage.fromMe ? 'You: ' : ''}${thread.lastMessage.text}` : 'No messages yet')}</span>
      </span>
      <span className="m-dm-side">
        {thread.lastMessage ? <small>{stamp(thread.lastMessage.at)}</small> : null}
        {thread.unread > 0 ? <span className="m-count" aria-label={`${thread.unread} unread`}>{thread.unread}</span> : null}
      </span>
    </button>
  );
}

/** The Chat tab: the care-team group chat, direct chats, and the request inbox. */
export function MessagesScreen() {
  const { chats, requests, sent, openId, openNonce, closeChat, refresh } = useDm();
  const wide = useWide();
  const [tab, setTab] = useState<TabName>('Chats');
  const [selected, setSelected] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);

  useEffect(() => {
    if (!openId) return;
    setSelected(openId);
    setTab(requests.some((item) => item.connectionId === openId) ? 'Requests' : 'Chats');
    closeChat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNonce]);

  useEffect(() => { void refresh(); }, [refresh]);

  const effective = selected ?? (wide ? TEAM : null);
  const back = () => setSelected(null);

  const list = (
    <div className="m-dm-list">
      <div className="m-dm-top">
        <div className="m-dm-tabs">
          <Tabs items={TABS} value={tab} onChange={setTab} />
          {requests.length > 0 ? <span className="m-dm-alert">{requests.length} new</span> : null}
        </div>
        <Button title={<><PenSquare size={16} aria-hidden="true" /> New message</>} variant="secondary" onPress={() => setPicker(true)} />
      </div>
      {tab === 'Chats' ? (
        <>
          <button type="button" className={effective === TEAM ? 'm-dm-row active pinned' : 'm-dm-row pinned'} onClick={() => setSelected(TEAM)}>
            <span className="m-dm-avatar team"><Users size={20} aria-hidden="true" /></span>
            <span className="m-grow m-dm-main">
              <span className="m-dm-line"><strong>Care team</strong></span>
              <span className="m-dm-last">Group chat with everyone caring for the senior</span>
            </span>
          </button>
          {chats.map((thread) => <ThreadRow key={thread.connectionId} thread={thread} active={effective === thread.connectionId} onOpen={() => setSelected(thread.connectionId)} />)}
          {chats.length === 0 ? <p className="m-hint">No direct chats yet. Use New message to start one.</p> : null}
        </>
      ) : (
        <>
          {requests.length === 0 && sent.length === 0 ? <p className="m-hint">No requests right now.</p> : null}
          {requests.length > 0 ? <h3 className="m-dm-h">Wants to message you</h3> : null}
          {requests.map((thread) => <ThreadRow key={thread.connectionId} thread={thread} active={effective === thread.connectionId} onOpen={() => setSelected(thread.connectionId)} />)}
          {sent.length > 0 ? <h3 className="m-dm-h">Sent</h3> : null}
          {sent.map((thread) => <ThreadRow key={thread.connectionId} thread={thread} active={effective === thread.connectionId} onOpen={() => setSelected(thread.connectionId)} note="Request Sent – Waiting for approval" />)}
        </>
      )}
    </div>
  );

  const conversation = effective === TEAM
    ? <div className="m-dm-team">{!wide ? <button type="button" className="m-dm-back" onClick={back}>Back to messages</button> : null}<ChatScreen /></div>
    : effective ? <DirectChatScreen key={effective} connectionId={effective} onBack={wide ? undefined : back} /> : null;

  return (
    <Screen title="Messages" subtitle="Your care team and direct chats">
      {wide ? (
        <div className="m-dm-wrap">{list}<div className="m-dm-conv">{conversation}</div></div>
      ) : (
        <div className="m-dm-wrap single">{effective ? conversation : list}</div>
      )}
      {picker ? <PeoplePicker onClose={() => setPicker(false)} onOpen={(id) => { setPicker(false); setSelected(id); setTab('Chats'); }} /> : null}
    </Screen>
  );
}

function PeoplePicker({ onClose, onOpen }: { onClose: () => void; onOpen: (connectionId: string) => void }) {
  const { refresh } = useDm();
  const [people, setPeople] = useState<DmPerson[] | null>(null);
  const [chosen, setChosen] = useState<DmPerson | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    void apiCall<{ people: DmPerson[] }>('GET', '/dm/people').then((result) => {
      if (result.error) setProblem(result.error);
      setPeople(result.data?.people ?? []);
    });
  }, []);

  const pick = (person: DmPerson) => {
    if (person.connectionId && (person.status === 'accepted' || person.status === 'pending')) { onOpen(person.connectionId); return; }
    setChosen(person);
  };

  const send = async () => {
    if (!chosen || !text.trim()) return;
    setBusy(true); setProblem('');
    const result = await apiCall<{ connectionId: string }>('POST', '/dm/requests', { receiverId: chosen.id, text: text.trim() });
    setBusy(false);
    if (result.error || !result.data) { setProblem(result.error ?? 'Could not send'); return; }
    await refresh();
    onOpen(result.data.connectionId);
  };

  return (
    <Sheet title={chosen ? `Message ${chosen.name}` : 'New message'} onClose={onClose}>
      {chosen ? (
        <>
          <p className="m-hint">Your first message is sent as a request. {chosen.name} can accept it to start chatting.</p>
          <Field label="First message" value={text} onChange={setText} multiline placeholder="Write a message" />
          {problem ? <p className="m-error">{problem}</p> : null}
          <Button title={busy ? 'Sending…' : 'Send request'} disabled={busy || !text.trim()} onPress={() => void send()} />
          <Button title="Back" variant="ghost" onPress={() => setChosen(null)} />
        </>
      ) : (
        <>
          {people === null ? <p className="m-hint">Loading…</p> : null}
          {problem ? <p className="m-error">{problem}</p> : null}
          {people?.length === 0 ? <p className="m-hint">No one on your care team to message yet.</p> : null}
          {people?.map((person) => (
            <button key={person.id} type="button" className="m-dm-row" onClick={() => pick(person)}>
              <span className="m-dm-avatar">{person.name.slice(0, 1).toUpperCase()}{person.online ? <i className="m-dm-dot" /> : null}</span>
              <span className="m-grow m-dm-main">
                <span className="m-dm-line">
                  <strong>{person.name}</strong>
                  <span className="m-dm-role" style={{ background: DM_ROLE_TINT[person.role].bg, color: DM_ROLE_TINT[person.role].fg }}>{DM_ROLE_LABEL[person.role]}</span>
                </span>
                <span className="m-dm-last">{person.status === 'pending' ? 'Request pending' : person.context ?? ''}</span>
              </span>
            </button>
          ))}
        </>
      )}
    </Sheet>
  );
}

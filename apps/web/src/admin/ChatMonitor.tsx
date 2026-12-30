import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Search } from 'lucide-react';
import type { ChatMessage } from '@eldercare/shared';
import { apiRequest } from '../api/client';
import { Badge, Card, Empty, Notice, Tabs } from '../components/ui';

type Person = { id: string; name: string; role: string };
type Direct = {
  id: string; from: Person; to: Person; status: string; auto: boolean; messageCount: number; lastText: string; lastAt: string; createdAt: string;
};
type Team = { seniorId: string; seniorName: string; messageCount: number; lastText: string; lastAt: string };
type Overview = { direct: Direct[]; team: Team[] };
type DirectView = { status: string; people: Record<string, Person>; messages: Array<{ id: string; senderId: string; senderName: string; text: string; at: string; readAt?: string }> };

const TABS = ['Direct chats', 'Team chats'] as const;
type TabKey = (typeof TABS)[number];
const ROLE_WORD: Record<string, string> = { caregiver: 'Caregiver', senior: 'Senior', rider: 'Rider' };
const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'neutral'> = { accepted: 'green', pending: 'amber', declined: 'neutral', blocked: 'red' };
const when = (iso: string) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** Administrators can read every direct chat and every senior's team chat. It is read-only, and each opening is logged. */
export function ChatMonitor() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tab, setTab] = useState<TabKey>('Direct chats');
  const [query, setQuery] = useState('');
  const [openDirect, setOpenDirect] = useState<string | null>(null);
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [direct, setDirect] = useState<DirectView | null>(null);
  const [team, setTeam] = useState<ChatMessage[] | null>(null);

  const load = useCallback(async () => setOverview(await apiRequest<Overview>('GET', '/dm/admin/overview')), []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    setDirect(null);
    if (openDirect) void apiRequest<DirectView>('GET', `/dm/admin/connections/${openDirect}/messages`).then(setDirect);
  }, [openDirect]);
  useEffect(() => {
    setTeam(null);
    if (openTeam) void apiRequest<{ messages: ChatMessage[] }>('GET', `/chat/${openTeam}/messages`).then((result) => setTeam(result?.messages ?? []));
  }, [openTeam]);

  // Stacked layout: the conversation sits under the list, so bring it into view when one is opened.
  const viewer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if ((openDirect || openTeam) && window.matchMedia('(max-width: 1100px)').matches) viewer.current?.scrollIntoView({ block: 'start' });
  }, [openDirect, openTeam]);

  const needle = query.trim().toLowerCase();
  const directRows = useMemo(
    () => (overview?.direct ?? []).filter((item) => !needle || `${item.from.name} ${item.to.name} ${item.lastText}`.toLowerCase().includes(needle)),
    [overview, needle],
  );
  const teamRows = useMemo(
    () => (overview?.team ?? []).filter((item) => !needle || `${item.seniorName} ${item.lastText}`.toLowerCase().includes(needle)),
    [overview, needle],
  );

  return (
    <div className="stack">
      <Notice>
        <Eye size={14} aria-hidden="true" /> Read-only oversight. Opening a conversation is recorded in the audit log with your name.
      </Notice>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Tabs value={tab} onChange={setTab} items={TABS} />
        <label className="chat-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Search names or messages" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>

      <div className="chat-grid">
        <Card title={tab === 'Direct chats' ? 'Every direct conversation' : 'Every senior\'s team chat'}>
          <div className="card-body stack">
            {tab === 'Direct chats' && directRows.length === 0 && <Empty title="No direct chats yet" hint="Chat requests between caregivers, seniors and riders appear here." />}
            {tab === 'Direct chats' && directRows.map((item) => (
              <button key={item.id} type="button" className={`btn btn-secondary ${openDirect === item.id ? 'active' : ''}`} style={{ textAlign: 'left', display: 'block', height: 'auto', padding: 10 }} onClick={() => { setOpenTeam(null); setOpenDirect(item.id); }}>
                <strong>{item.from.name}</strong> ({ROLE_WORD[item.from.role] ?? item.from.role}) → <strong>{item.to.name}</strong> ({ROLE_WORD[item.to.role] ?? item.to.role})
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  <Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>{item.status}</Badge>
                  {item.auto && <Badge tone="blue">auto-accepted</Badge>}
                  <small>{item.messageCount} messages · {when(item.lastAt)}</small>
                </div>
                {item.lastText && <small className="muted">{item.lastText.slice(0, 80)}</small>}
              </button>
            ))}
            {tab === 'Team chats' && teamRows.map((item) => (
              <button key={item.seniorId} type="button" className={`btn btn-secondary ${openTeam === item.seniorId ? 'active' : ''}`} style={{ textAlign: 'left', display: 'block', height: 'auto', padding: 10 }} onClick={() => { setOpenDirect(null); setOpenTeam(item.seniorId); }}>
                <strong>{item.seniorName}</strong> care team
                <div><small>{item.messageCount} messages{item.lastAt ? ` · ${when(item.lastAt)}` : ''}</small></div>
                {item.lastText && <small className="muted">{item.lastText.slice(0, 80)}</small>}
              </button>
            ))}
          </div>
        </Card>

        <div ref={viewer} style={{ scrollMarginTop: 120, minWidth: 0 }}>
        <Card title={openDirect ? 'Conversation' : openTeam ? 'Team chat' : 'Select a conversation'}>
          <div className="card-body stack" style={{ maxHeight: 520, overflowY: 'auto' }}>
            {!openDirect && !openTeam && <Empty title="Nothing open" hint="Choose a conversation on the left to read it." />}
            {openDirect && !direct && <p className="muted">Loading…</p>}
            {openDirect && direct && (
              <>
                <p className="muted">Status: <Badge tone={STATUS_TONE[direct.status] ?? 'neutral'}>{direct.status}</Badge></p>
                {direct.messages.map((message) => (
                  <div key={message.id}>
                    <strong>{message.senderName}</strong> <small className="muted">{ROLE_WORD[direct.people[message.senderId]?.role] ?? ''} · {when(message.at)}{message.readAt ? ' · seen' : ''}</small>
                    <p style={{ margin: '2px 0 8px' }}>{message.text}</p>
                  </div>
                ))}
                {direct.messages.length === 0 && <Empty title="No messages" />}
              </>
            )}
            {openTeam && !team && <p className="muted">Loading…</p>}
            {openTeam && team && (
              <>
                {team.map((message) => (
                  <div key={message.id}>
                    <strong>{message.senderName}</strong> <small className="muted">{message.senderRole} · {when(message.at)}</small>
                    <p style={{ margin: '2px 0 8px' }}>{message.kind === 'location' ? 'Shared a location' : message.text}</p>
                  </div>
                ))}
                {team.length === 0 && <Empty title="No messages" />}
              </>
            )}
          </div>
        </Card>
        </div>
      </div>
    </div>
  );
}

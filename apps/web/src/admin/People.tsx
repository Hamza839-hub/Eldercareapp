import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, Pencil, Plus, Search, ShieldOff, ShieldCheck, Trash2 } from 'lucide-react';
import { apiCall } from '../api/client';
import { Avatar, Badge, Button, Card, Empty, Field, Modal, Notice, Tabs } from '../components/ui';
import { useApp } from '../state/AppProvider';

type Link = { seniorId: string; name: string; circleRole: string };
type Caregiver = { id: string; name: string; photo?: string; email: string; disabled: boolean; createdAt: string; sharing: boolean; seniors: Link[] };
type SeniorRow = {
  id: string; name: string; photo?: string; location: string; battery: number | null; live: boolean; lastSeen: string; openRequests: number; riderIds: string[];
  login: { id: string; email: string; disabled: boolean } | null;
  caregivers: Array<{ id: string; name: string; circleRole: string }>;
};
type RiderRow = {
  id: string; name: string; photo?: string; phone: string; status: string; clearanceStatus: string; clearanceLimit: number; rating: number; jobsCompleted: number; live: boolean; openJobs: number;
  login: { id: string; email: string; disabled: boolean } | null;
  seniors: Array<{ id: string; name: string }>;
};
type People = { caregivers: Caregiver[]; seniors: SeniorRow[]; riders: RiderRow[] };

const TABS = ['caregivers', 'seniors', 'riders'] as const;
type Tab = (typeof TABS)[number];
const ROLE_WORD: Record<string, string> = { primary: 'Primary', approver: 'Approver', active_caregiver: 'Caregiver' };
const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase();

/** Caregivers, seniors and riders in one place: add, edit, suspend, reset a password, link and remove. */
export function People() {
  const { data, refresh } = useApp();
  const [people, setPeople] = useState<People | null>(null);
  const [tab, setTab] = useState<Tab>('caregivers');
  const [query, setQuery] = useState('');
  const [note, setNote] = useState<{ tone: 'info' | 'ok'; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; email: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    const result = await apiCall<People>('GET', '/admin/people');
    if (result.error) return setNote({ tone: 'info', text: result.error });
    setPeople(result.data ?? null);
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const act = async (method: string, path: string, body: unknown, done: (data: never) => string) => {
    const result = await apiCall<never>(method, path, body);
    if (result.error) return setNote({ tone: 'info', text: result.error });
    setNote({ tone: 'ok', text: done(result.data as never) });
    await load();
    await refresh();
  };

  const matches = (...parts: Array<string | undefined>) => !query.trim() || parts.some((part) => part?.toLowerCase().includes(query.trim().toLowerCase()));
  const caregivers = useMemo(() => (people?.caregivers ?? []).filter((item) => matches(item.name, item.email)), [people, query]);
  const seniors = useMemo(() => (people?.seniors ?? []).filter((item) => matches(item.name, item.login?.email)), [people, query]);
  const riders = useMemo(() => (people?.riders ?? []).filter((item) => matches(item.name, item.login?.email, item.phone)), [people, query]);

  const accountActions = (id: string, name: string, email: string, disabled: boolean) => (
    <div className="row people-actions">
      <Button size="sm" variant="secondary" onClick={() => setEditing({ id, name, email })}><Pencil size={15} aria-hidden="true" /> Edit</Button>
      <Button size="sm" variant="secondary" onClick={() => void act('POST', `/admin/people/${id}/reset-password`, {}, (d: { temporaryPassword: string }) => `New password for ${name}: ${d.temporaryPassword}. Share it with them now. It is not shown again.`)}>
        <KeyRound size={15} aria-hidden="true" /> Reset password
      </Button>
      <Button size="sm" variant="secondary" onClick={() => void act('POST', `/admin/people/${id}/suspend`, { suspended: !disabled }, () => `${name} ${disabled ? 'can sign in again' : 'is suspended and signed out'}.`)}>
        {disabled ? <ShieldCheck size={15} aria-hidden="true" /> : <ShieldOff size={15} aria-hidden="true" />} {disabled ? 'Restore' : 'Suspend'}
      </Button>
      <Button size="sm" variant="danger" onClick={() => setRemoving({ id, name })}><Trash2 size={15} aria-hidden="true" /> Remove</Button>
    </div>
  );

  return (
    <div className="stack">
      {note && <Notice tone={note.tone} onClose={() => setNote(null)}>{note.text}</Notice>}
      <div className="row people-bar">
        <Tabs items={TABS} value={tab} onChange={setTab} />
        <label className="people-search">
          <Search size={16} aria-hidden="true" />
          <input aria-label="Search people" placeholder="Search by name or email" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <Button onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Add person</Button>
      </div>

      {tab === 'caregivers' && (
        <Card title={`Caregivers (${people?.caregivers.length ?? 0})`} subtitle="The people who pay for and arrange care. Each can look after one or more seniors.">
          <div className="list">
            {caregivers.length === 0 && <Empty title="No caregivers found" hint="Add one, or they sign up themselves." />}
            {caregivers.map((person) => (
              <div className="list-item people-item" key={person.id}>
                <Avatar initials={initialsOf(person.name)} photo={person.photo} color="#1d5fa8" size={40} />
                <div className="item-main">
                  <strong>{person.name}</strong>
                  <small>{person.email}</small>
                  <div className="row people-tags">
                    {person.disabled && <Badge tone="red">Suspended</Badge>}
                    {person.sharing && <Badge tone="green">Sharing location</Badge>}
                    {person.seniors.length === 0 && <Badge tone="neutral">No senior yet</Badge>}
                    {person.seniors.map((link) => (
                      <span key={link.seniorId} className="people-chip">
                        {link.name}<small>{ROLE_WORD[link.circleRole] ?? link.circleRole}</small>
                        <button type="button" aria-label={`Remove ${person.name} from ${link.name}`} onClick={() => void act('DELETE', `/admin/people/${person.id}/seniors/${link.seniorId}`, undefined, () => `${person.name} was removed from ${link.name}'s team.`)}>×</button>
                      </span>
                    ))}
                    <select aria-label={`Add ${person.name} to a senior`} value="" onChange={(event) => { if (event.target.value) void act('POST', `/admin/people/${person.id}/seniors`, { seniorId: event.target.value, circleRole: 'active_caregiver' }, () => `${person.name} was added to the team.`); }}>
                      <option value="">Add to a senior…</option>
                      {data.seniors.filter((senior) => !person.seniors.some((link) => link.seniorId === senior.id)).map((senior) => <option key={senior.id} value={senior.id}>{senior.name}</option>)}
                    </select>
                  </div>
                </div>
                {accountActions(person.id, person.name, person.email, person.disabled)}
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'seniors' && (
        <Card title={`Seniors (${people?.seniors.length ?? 0})`} subtitle="Who is looked after, who looks after them, and whether their phone is sharing.">
          <div className="list">
            {seniors.length === 0 && <Empty title="No seniors found" />}
            {seniors.map((senior) => (
              <div className="list-item people-item" key={senior.id}>
                <Avatar initials={initialsOf(senior.name)} photo={senior.photo} color="#0f6b4a" size={40} />
                <div className="item-main">
                  <strong>{senior.name}</strong>
                  <small>{senior.location || 'No address yet'}{senior.battery !== null ? ` · battery ${senior.battery}%` : ''}</small>
                  <div className="row people-tags">
                    <Badge tone={senior.live ? 'green' : 'neutral'}>{senior.live ? 'Phone sharing' : 'Phone not sharing'}</Badge>
                    {senior.openRequests > 0 && <Badge tone="blue">{senior.openRequests} open errand{senior.openRequests === 1 ? '' : 's'}</Badge>}
                    {senior.login?.disabled && <Badge tone="red">Suspended</Badge>}
                    {!senior.login && <Badge tone="amber">No login</Badge>}
                  </div>
                  <small>Caregivers: {senior.caregivers.length ? senior.caregivers.map((item) => `${item.name} (${ROLE_WORD[item.circleRole] ?? item.circleRole})`).join(', ') : 'none'}</small>
                  <small>Riders: {senior.riderIds.length ? senior.riderIds.map((id) => people?.riders.find((rider) => rider.id === id)?.name ?? id).join(', ') : 'none'}</small>
                </div>
                {senior.login ? accountActions(senior.login.id, senior.name, senior.login.email, senior.login.disabled) : <Button size="sm" variant="secondary" onClick={() => setAdding(true)}><Plus size={15} aria-hidden="true" /> Add login</Button>}
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'riders' && (
        <Card title={`Riders (${people?.riders.length ?? 0})`} subtitle="Delivery riders. Cleared riders can be put on a senior's team, and shown on the live map while on a job.">
          <div className="list">
            {riders.length === 0 && <Empty title="No riders found" />}
            {riders.map((rider) => (
              <div className="list-item people-item" key={rider.id}>
                <Avatar initials={initialsOf(rider.name)} photo={rider.photo} color="#5a35a5" size={40} />
                <div className="item-main">
                  <strong>{rider.name}</strong>
                  <small>{rider.login?.email ?? 'No login'}{rider.phone ? ` · ${rider.phone}` : ''}</small>
                  <div className="row people-tags">
                    {rider.login?.disabled && <Badge tone="red">Suspended</Badge>}
                    <Badge tone={rider.status === 'online' ? 'green' : 'neutral'}>{rider.status}</Badge>
                    <Badge tone={rider.clearanceStatus === 'cleared' ? 'green' : rider.clearanceStatus === 'pending' ? 'amber' : 'red'}>{rider.clearanceStatus}</Badge>
                    <Badge tone={rider.live ? 'green' : 'neutral'}>{rider.live ? 'Sharing location' : 'No location'}</Badge>
                    {rider.openJobs > 0 && <Badge tone="blue">{rider.openJobs} job{rider.openJobs === 1 ? '' : 's'} now</Badge>}
                  </div>
                  <small>{rider.jobsCompleted} done · rated {rider.rating ? rider.rating.toFixed(1) : 'not yet'} · cash float ${rider.clearanceLimit} · team of: {rider.seniors.length ? rider.seniors.map((item) => item.name).join(', ') : 'no senior yet'}</small>
                </div>
                <div className="row people-actions">
                  {rider.clearanceStatus !== 'cleared' && <Button size="sm" onClick={() => void act('POST', `/admin/riders/${rider.id}/clearance`, { status: 'cleared', limit: rider.clearanceLimit || 100 }, () => `${rider.name} is cleared with a $${rider.clearanceLimit || 100} float.`)}>Clear rider</Button>}
                  {rider.clearanceStatus === 'cleared' && <Button size="sm" variant="secondary" onClick={() => void act('POST', `/admin/riders/${rider.id}/clearance`, { status: 'revoked' }, () => `${rider.name}'s clearance was revoked.`)}>Revoke clearance</Button>}
                  {rider.login ? accountActions(rider.login.id, rider.name, rider.login.email, rider.login.disabled) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {adding && <AddPerson seniors={data.seniors.map((item) => ({ id: item.id, name: item.name }))} initialKind={tab === 'seniors' ? 'senior' : tab === 'riders' ? 'rider' : 'caregiver'} onClose={() => setAdding(false)}
        onDone={(text) => { setAdding(false); setNote({ tone: 'ok', text }); void load(); void refresh(); }} />}

      {editing && (
        <Modal title="Edit person" onClose={() => setEditing(null)}>
          <form className="stack" onSubmit={(event: FormEvent) => { event.preventDefault(); void act('PATCH', `/admin/people/${editing.id}`, { name: editing.name, email: editing.email }, () => 'Saved.').then(() => setEditing(null)); }}>
            <Field label="Name"><input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} required /></Field>
            <Field label="Email"><input type="email" value={editing.email} onChange={(event) => setEditing({ ...editing, email: event.target.value })} required /></Field>
            <Button type="submit">Save</Button>
          </form>
        </Modal>
      )}

      {removing && (
        <Modal title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}>
          <div className="stack">
            <p>Their login is deleted and they are taken off every care team. This cannot be undone. Errands and messages they already created stay.</p>
            <div className="row">
              <Button variant="danger" onClick={() => void act('DELETE', `/admin/people/${removing.id}`, undefined, () => `${removing.name} was removed.`).then(() => setRemoving(null))}>Remove {removing.name}</Button>
              <Button variant="secondary" onClick={() => setRemoving(null)}>Keep</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AddPerson({ seniors, initialKind, onClose, onDone }: { seniors: Array<{ id: string; name: string }>; initialKind: 'caregiver' | 'senior' | 'rider'; onClose: () => void; onDone: (text: string) => void }) {
  const [kind, setKind] = useState(initialKind);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [seniorId, setSeniorId] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    const result = await apiCall<{ email: string; temporaryPassword: string }>('POST', '/admin/people', { kind, name, email, phone, seniorId: seniorId || undefined });
    setBusy(false);
    if (result.error || !result.data) return setProblem(result.error ?? 'Could not add this person');
    onDone(`${name} was added. Sign-in: ${result.data.email} with the temporary password ${result.data.temporaryPassword}. Share it with them now. It is not shown again.`);
  };

  return (
    <Modal title="Add a person" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Field label="They are a">
          <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
            <option value="caregiver">Caregiver</option>
            <option value="senior">Senior</option>
            <option value="rider">Rider</option>
          </select>
        </Field>
        <Field label="Full name"><input value={name} onChange={(event) => setName(event.target.value)} required /></Field>
        <Field label="Email"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></Field>
        {kind === 'rider' && <Field label="Phone (optional)"><input value={phone} onChange={(event) => setPhone(event.target.value)} /></Field>}
        {kind !== 'rider' && (
          <Field label={kind === 'senior' ? 'Which senior profile is this login for?' : 'Add to a senior’s team (optional)'}>
            <select value={seniorId} onChange={(event) => setSeniorId(event.target.value)}>
              <option value="">{kind === 'senior' ? 'Create a new senior profile' : 'Not yet'}</option>
              {seniors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Field>
        )}
        {problem && <p className="notice error-banner" role="alert">{problem}</p>}
        <Button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add person'}</Button>
      </form>
    </Modal>
  );
}

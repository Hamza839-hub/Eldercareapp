import { useState, type ReactNode } from 'react';
import { ProfileButton } from '../components/ProfilePhoto';
import { NavLink, useNavigate } from 'react-router-dom';
import { LogOut, PhoneCall, ShieldCheck } from 'lucide-react';
import type { SosIncident } from '@eldercare/shared';
import type { CircleSummary } from '../api/client';
import { useApp } from '../state/AppProvider';
import { Avatar, Button } from '../components/ui';
import { incidentStatus, initialsOf } from './labels';
import { RiderPicker } from './RiderPicker';
import { SosRiderLine } from './RiderUpdate';

export interface RailItem {
  to: string;
  label: string;
  icon: ReactNode;
  count?: number;
}

/** Left rail for the caregiver portal: who is being cared for, where to go, who is signed in. */
export function Rail({
  items,
  circles,
  activeId,
  onPick,
}: {
  items: RailItem[];
  circles: CircleSummary[];
  activeId: string;
  onPick: (id: string) => void;
}) {
  const { session, data, logout, online } = useApp();
  const navigate = useNavigate();
  const senior = data.seniors.find((item) => item.id === activeId);
  const active = circles.find((item) => item.seniorId === activeId);

  return (
    <aside className="rail">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">EC</span>
        <div><strong>ElderCare</strong><small>Caregiver</small></div>
      </div>

      {active && (
        <div className="person-switch">
          <Avatar initials={senior?.initials ?? initialsOf(active.seniorName)} photo={senior?.photo} color={senior?.avatarColor} size={44} />
          <div className="grow">
            {circles.length > 1 ? (
              <select aria-label="Choose who you are caring for" value={activeId} onChange={(event) => onPick(event.target.value)}>
                {circles.map((item) => <option key={item.seniorId} value={item.seniorId}>{item.seniorName}</option>)}
              </select>
            ) : (
              <strong>{active.seniorName}</strong>
            )}
            <small>{senior?.location || 'Location not shared'}</small>
          </div>
        </div>
      )}

      <nav className="nav" aria-label="Pages">
        {items.map((item) => (
          <NavLink key={item.to} to={`/circle/${item.to}`} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
            {item.icon}
            <span>{item.label}</span>
            {item.count ? <span className="count" aria-label={`${item.count} waiting`}>{item.count}</span> : null}
          </NavLink>
        ))}
      </nav>

      <div className="rail-foot">
        <div className="me">
          <ProfileButton size={34} />
          <div><strong>{session?.name}</strong><small>{online ? 'Connected' : 'Offline'}</small></div>
        </div>
        <button className="nav-link" type="button" onClick={() => { logout(); navigate('/login'); }}>
          <LogOut size={18} aria-hidden="true" /> <span>Sign out</span>
        </button>
      </div>
    </aside>
  );
}

/** Shown on every page while the person being cared for has an emergency open. */
export function AlertStrip({ incidents, nameOf }: { incidents: SosIncident[]; nameOf: (seniorId: string) => string }) {
  const { call } = useApp();
  const [busy, setBusy] = useState('');
  const [sending, setSending] = useState<SosIncident | null>(null);
  if (incidents.length === 0) return null;

  const act = async (id: string, path: 'acknowledge' | 'resolve') => {
    setBusy(`${id}:${path}`);
    await call('POST', `/sos/${id}/${path}`, {});
    setBusy('');
  };

  return (
    <section className="alert-strip" role="alert" aria-label="Emergency">
      {incidents.map((item) => {
        const state = incidentStatus(item.status);
        const last = item.timeline[item.timeline.length - 1];
        return (
          <div className="alert-item" key={item.id}>
            <div>
              <h2><span className="pulse" aria-hidden="true" /> {nameOf(item.seniorId)}: {state.label}</h2>
              <p>
                {item.reason ? `“${item.reason}”. ` : ''}{item.location ? `${item.location}. ` : ''}{item.triggeredAt}
                {last?.note ? ` · ${last.note}` : ''}
              </p>
              <SosRiderLine incident={item} />
            </div>
            <div className="acts">
              <a className="btn btn-secondary" href="tel:911"><PhoneCall size={18} aria-hidden="true" /> Call 911</a>
              {!state.responding && (
                <Button variant="danger" disabled={busy === `${item.id}:acknowledge`} onClick={() => void act(item.id, 'acknowledge')}>
                  I am responding
                </Button>
              )}
              {!item.riderId && (
                <Button variant="secondary" onClick={() => setSending(item)}>Send a rider</Button>
              )}
              <Button variant="success" disabled={busy === `${item.id}:resolve`} onClick={() => void act(item.id, 'resolve')}>
                <ShieldCheck size={18} aria-hidden="true" /> They are safe
              </Button>
            </div>
          </div>
        );
      })}
      {sending && (
        <RiderPicker
          seniorId={sending.seniorId}
          title={`Send a rider to ${nameOf(sending.seniorId)}`}
          onPick={async (riderId) => { await call('POST', `/sos/${sending.id}/send-rider`, { riderId }); }}
          onClose={() => setSending(null)}
        />
      )}
    </section>
  );
}

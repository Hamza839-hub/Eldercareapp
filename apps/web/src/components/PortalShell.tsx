import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useApp } from '../state/AppProvider';
import { useMobile } from '../state/useMobile';
import { Avatar } from './mui';
import { Logo } from './Logo';

export interface Tab {
  key: string;
  label: string;
  icon: ReactNode;
  /** Small number shown on the tab, for example things waiting. */
  count?: number;
  /** Highlights the tab with a small pill, for example when chat requests are waiting. */
  alert?: boolean;
}

/**
 * Shell shared by the three portals, mirroring the phone app's PortalShell: the same screens, with the tab
 * menu along the top so every screen is one click away (including the ones the phone keeps under More).
 */
export function PortalShell({ roleLabel, tabs, activeKey, onSelect, banner, children }: {
  roleLabel: string;
  tabs: Tab[];
  activeKey: string;
  onSelect: (key: string) => void;
  banner?: ReactNode;
  children: ReactNode;
}) {
  const { session, online, problem, clearProblem, logout } = useApp();
  const { data, activeSeniorId, setActiveSeniorId } = useMobile();
  const navigate = useNavigate();
  const circles = session?.circles ?? [];
  const senior = data.seniors.find((item) => item.id === activeSeniorId);

  return (
    <div className="m-app">
      <header className="m-top">
        <div className="m-top-inner">
          <div className="m-brand">
            <Logo size={38} />
            <div><strong>ElderCare</strong><small>{roleLabel}</small></div>
          </div>
          <div className="m-top-right">
            {roleLabel === 'Caregiver' && circles.length > 1 && (
              <select aria-label="Choose who you are caring for" value={activeSeniorId} onChange={(event) => setActiveSeniorId(event.target.value)}>
                {circles.map((item) => <option key={item.seniorId} value={item.seniorId}>{item.seniorName}</option>)}
              </select>
            )}
            {roleLabel === 'Caregiver' && circles.length === 1 && senior && <span className="m-top-senior">Caring for <strong>{senior.name}</strong></span>}
            <span className={online ? 'm-dot on' : 'm-dot'} title={online ? 'Connected' : 'Offline'} />
            <Avatar initials={(session?.name ?? 'EC').split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()} size={32} />
            <span className="m-me">{session?.name}</span>
            <button type="button" className="m-signout" onClick={() => { logout(); navigate('/login'); }}>
              <LogOut size={16} aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
        <nav className="m-tabs" aria-label="Pages">
          <div className="m-tabs-inner">
            {tabs.map((tab) => (
              <button key={tab.key} type="button" className={tab.key === activeKey ? 'm-tab active' : 'm-tab'} aria-current={tab.key === activeKey ? 'page' : undefined} onClick={() => onSelect(tab.key)}>
                {tab.icon}
                <span>{tab.label}</span>
                {tab.count ? <span className="m-count" aria-label={`${tab.count} waiting`}>{tab.count}</span> : null}
                {tab.alert ? <span className="m-tab-alert">Request</span> : null}
              </button>
            ))}
          </div>
        </nav>
      </header>
      <main className="m-main">
        {problem && (
          <p className="m-problem" role="alert">
            <span className="m-grow">{problem}</span>
            <button type="button" onClick={clearProblem}>Dismiss</button>
          </p>
        )}
        {banner}
        {children}
      </main>
    </div>
  );
}

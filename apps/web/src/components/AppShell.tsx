import { Logo } from './Logo';
import { ProfileButton } from './ProfilePhoto';
import { ThemeToggle } from './ThemeToggle';
import { DesignButton, DesignPickerHost } from './DesignPicker';
import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Bell, LogOut, Radio, ShieldAlert } from 'lucide-react';
import { useApp } from '../state/AppProvider';


export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
}

export function AppShell({
  title,
  subtitle,
  brand,
  nav,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  brand: string;
  nav: NavItem[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { session, logout, online, problem, clearProblem } = useApp();
  const navigate = useNavigate();


  const handleLogout = () => {
    logout();
    // A full reload drops the console's styles, so they cannot leak into the other portals.
    window.location.assign('/login');
  };

  return (
    <div className="shell">
      <DesignPickerHost autoOpen />
      <aside className="sidebar">
        <div className="brand">
          <Logo size={34} tone="light" />
          <div>
            <strong>ElderCare</strong>
            <small>{brand}</small>
          </div>
        </div>
        <nav>
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="connection">
            <span className={online ? 'status-dot online' : 'status-dot'} />
            {online ? 'API connected' : 'API offline'}
          </div>
          <DesignButton />
          <ThemeToggle />
          <button className="nav-link muted" onClick={handleLogout} type="button">
            <LogOut size={18} /> <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="topbar-actions">
            {actions}
            <button className="icon-btn" title="Notifications" type="button">
              <Bell size={19} />
            </button>
            <button className="icon-btn alert" title="Emergency SOS" type="button" onClick={() => navigate('/admin/sos')}>
              <ShieldAlert size={19} />
            </button>
            <div className="profile">
              <ProfileButton size={34} />
              <div>
                <strong>{session?.name ?? 'No one signed in'}</strong>
                <small>{session?.role ?? 'Not signed in'}</small>
              </div>
            </div>
          </div>
        </header>
        <main className="content">
          {problem && (
            <p className="notice error-banner" role="alert">
              {problem}{' '}
              <button type="button" className="link-btn" onClick={clearProblem}>Dismiss</button>
            </p>
          )}
          {children}
        </main>
        <footer className="footnote">
          <span><Radio size={13} /> Live care coordination</span>
        </footer>
      </div>
    </div>
  );
}

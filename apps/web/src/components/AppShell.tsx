import { Logo } from './Logo';
import { ProfileButton } from './ProfilePhoto';
import { ThemeToggle } from './ThemeToggle';
import { DesignButton, DesignPickerHost } from './DesignPicker';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Bell, LogOut, Menu, Radio, ShieldAlert, X } from 'lucide-react';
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
  const { pathname } = useLocation();

  // On narrow screens the sidebar is a drawer. It closes on navigation, Escape, or when the screen widens.
  const [drawer, setDrawer] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const opener = menuButton.current;
    const wide = window.matchMedia('(min-width: 861px)');
    const close = () => setDrawer(false);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    wide.addEventListener('change', close);
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', close);
      document.body.style.overflow = '';
      // Wait for the page behind to stop being inert before handing focus back.
      requestAnimationFrame(() => opener?.focus());
    };
  }, [drawer]);

  const handleLogout = () => {
    logout();
    // A full reload drops the console's styles, so they cannot leak into the other portals.
    window.location.assign('/login');
  };

  return (
    <div className={drawer ? 'shell drawer-open' : 'shell'}>
      <DesignPickerHost autoOpen />
      <button type="button" className="drawer-scrim" aria-label="Close menu" tabIndex={-1} onClick={() => setDrawer(false)} />
      <aside className="sidebar" id="console-menu">
        <div className="brand">
          <Logo size={34} tone="light" />
          <div>
            <strong>ElderCare</strong>
            <small>{brand}</small>
          </div>
          <button ref={closeButton} type="button" className="drawer-close" aria-label="Close menu" onClick={() => setDrawer(false)}>
            <X size={20} />
          </button>
        </div>
        <nav>
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end onClick={() => setDrawer(false)} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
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
          <div onClick={() => setDrawer(false)}><DesignButton /></div>
          <ThemeToggle />
          <button className="nav-link muted" onClick={handleLogout} type="button">
            <LogOut size={18} /> <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="main" inert={drawer}>
        <header className="topbar">
          <button ref={menuButton} type="button" className="icon-btn menu-btn" aria-label="Open menu" aria-expanded={drawer} aria-controls="console-menu" onClick={() => setDrawer(true)}>
            <Menu size={20} />
          </button>
          <div className="topbar-title">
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

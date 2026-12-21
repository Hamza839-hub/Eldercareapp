import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Info, X } from 'lucide-react';
import type { TimelineEntry } from '@eldercare/shared';

export function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
  padded = true,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={padded ? 'card-body' : ''}>{children}</div>
    </section>
  );
}

type Tone = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Tone; size?: 'sm' | 'md' }) {
  return (
    <button className={`btn btn-${variant} ${size === 'sm' ? 'btn-sm' : ''} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'purple';
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Avatar({
  initials,
  color = '#3778c2',
  size = 40,
  photo,
}: {
  initials: string;
  color?: string;
  size?: number;
  photo?: string;
}) {
  if (photo) return <img className="avatar avatar-photo" src={photo} alt="" style={{ width: size, height: size }} />;
  return (
    <span className="avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.36 }}>
      {initials}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = 'blue',
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'blue' | 'green' | 'amber' | 'red' | 'purple';
  icon?: ReactNode;
}) {
  return (
    <div className={`stat stat-${tone}`}>
      <div className="stat-icon">{icon}</div>
      <div>
        <span className="stat-label">{label}</span>
        <strong>{value}</strong>
        {hint && <small>{hint}</small>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map((item) => (
        <button
          key={item}
          role="tab"
          aria-selected={item === value}
          className={item === value ? 'tab active' : 'tab'}
          onClick={() => onChange(item)}
        >
          {item.replaceAll('_', ' ')}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Progress({ value, tone = 'blue' }: { value: number; tone?: 'blue' | 'green' | 'red' | 'amber' }) {
  return (
    <div className="progress">
      <span className={`progress-fill progress-${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <ol className="timeline">
      {entries.map((entry, index) => (
        <li key={`${entry.state}-${index}`}>
          <span className={index === entries.length - 1 ? 'dot dot-active' : 'dot'} />
          <div>
            <strong>{entry.state.replaceAll('_', ' ')}</strong>
            <span>{entry.note}</span>
            <small>{entry.at}</small>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>
        <div className="card-body">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ title, hint, icon }: { title: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="section-title">
      <h3>{title}</h3>
      {hint && <span>{hint}</span>}
    </div>
  );
}

export function Notice({ children, tone = 'info', onClose }: { children: ReactNode; tone?: 'info' | 'ok'; onClose?: () => void }) {
  return (
    <p className={tone === 'ok' ? 'notice ok' : 'notice'} role="status">
      <Info size={18} aria-hidden="true" />
      <span className="grow">{children}</span>
      {onClose && <button type="button" className="link-btn" onClick={onClose}>Dismiss</button>}
    </p>
  );
}

export function PageHeader({ title, text, actions }: { title: string; text?: string; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {actions}
    </div>
  );
}

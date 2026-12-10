import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * Web versions of the phone app's building blocks (apps/mobile/src/components/ui.tsx).
 * Same names and props, so a screen ported from the phone app reads the same.
 * Styles live in styles.mobile.css under the m- prefix.
 */

export const colors = {
  navy: '#102a43',
  blue: '#1d5fa8',
  blueSoft: '#e8f2fc',
  teal: '#2c7a7b',
  purple: '#7a5af8',
  red: '#b0222f',
  amber: '#7c5200',
  green: '#17704f',
  bg: '#f3f6fa',
  card: '#ffffff',
  text: '#17293b',
  muted: '#56677a',
  border: '#e2e9f1',
} as const;

export function Screen({ title, subtitle, children, headerRight }: { title: string; subtitle?: string; children: ReactNode; headerRight?: ReactNode }) {
  return (
    <section className="m-screen">
      <header className="m-screen-head">
        <div className="m-grow">
          <h1>{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {headerRight}
      </header>
      {children}
    </section>
  );
}

export function Card({ children, style, className = '' }: { children: ReactNode; style?: CSSProperties; className?: string }) {
  return <div className={`m-card ${className}`} style={style}>{children}</div>;
}

export function Button({ title, onPress, variant = 'primary', disabled, style }: {
  title: ReactNode;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  disabled?: boolean;
  style?: CSSProperties;
}) {
  return (
    <button type="button" className={`m-btn m-btn-${variant}`} onClick={onPress} disabled={disabled} style={style}>
      {title}
    </button>
  );
}

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'neutral' | 'purple';
export function Badge({ label, tone = 'blue' }: { label: string; tone?: Tone }) {
  return <span className={`m-badge m-badge-${tone}`}>{label.replaceAll('_', ' ')}</span>;
}

export function Avatar({ initials, color = colors.blue, size = 38, photo }: { initials: string; color?: string; size?: number; photo?: string }) {
  if (photo) return <img className="m-avatar avatar-photo" src={photo} alt="" style={{ width: size, height: size }} />;
  return (
    <span className="m-avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.36 }}>
      {initials}
    </span>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="m-section">
      <h2>{title}</h2>
      {hint ? <p className="m-hint">{hint}</p> : null}
    </div>
  );
}

export function StatRow({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="m-stat">
      <span className="m-stat-label">{label}</span>
      <strong className="m-stat-value">{value}</strong>
      {hint ? <span className="m-hint">{hint}</span> : null}
    </div>
  );
}

/** Pill tabs inside a screen (the phone's horizontally scrolling chips). */
export function Tabs<T extends string>({ items, value, onChange }: { items: readonly T[]; value: T; onChange: (next: T) => void }) {
  return (
    <div className="m-pills" role="tablist">
      {items.map((item) => (
        <button key={item} type="button" role="tab" aria-selected={value === item} className={value === item ? 'm-pill active' : 'm-pill'} onClick={() => onChange(item)}>
          {item}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, value, onChange, placeholder, numeric, multiline, secure }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  numeric?: boolean;
  multiline?: boolean;
  secure?: boolean;
}) {
  return (
    <label className="m-field">
      <span>{label}</span>
      {multiline ? (
        <textarea value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} rows={3} />
      ) : (
        <input value={value} placeholder={placeholder} inputMode={numeric ? 'decimal' : undefined} type={secure ? 'password' : 'text'} onChange={(event) => onChange(event.target.value)} />
      )}
    </label>
  );
}

/** Stands in for the phone's Modal. Closes on Escape or a click outside. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="m-backdrop" role="presentation" onClick={onClose}>
      <div className="m-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>
        <div className="m-sheet-body">{children}</div>
      </div>
    </div>
  );
}

/** A row that lays children out in a line (the phone's flexDirection: 'row'). */
export function Row({ children, gap = 10, wrap, style }: { children: ReactNode; gap?: number; wrap?: boolean; style?: CSSProperties }) {
  return <div style={{ display: 'flex', alignItems: 'center', gap, flexWrap: wrap ? 'wrap' : 'nowrap', ...style }}>{children}</div>;
}

export function Switch({ value, onChange, label }: { value: boolean; onChange: (next: boolean) => void; label?: string }) {
  return (
    <label className="m-switch">
      <input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} />
      {label ? <span>{label}</span> : null}
    </label>
  );
}

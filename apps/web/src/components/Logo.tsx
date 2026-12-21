/**
 * The ElderCare mark: a caregiver beside a senior who uses a walker, in thick rounded outlines.
 * Drawn for this app, so it carries no licence.
 */
/** `light` draws the figures in white, for dark backgrounds such as the admin sidebar. */
export function Logo({ size = 38, title = 'ElderCare', tone = 'default' }: { size?: number; title?: string; tone?: 'default' | 'light' }) {
  return (
    <svg width={size} height={(size * 64) / 74} viewBox="0 0 74 64" role="img" aria-label={title} className={tone === 'light' ? 'logo-light' : undefined} style={{ flex: 'none' }}>
      <g fill="none" stroke={tone === 'light' ? '#ffffff' : '#0a5fa0'} strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="17" cy="10" r="5.5" />
        <path d="M8 58V33c0-5.5 4-9 9-9s9 3.5 9 9v25" />
        <path d="M17 47v11" />
        <path d="M26 32l12 2.5" />
        <circle cx="45" cy="23" r="4.5" />
        <path d="M37 58V43c0-4.5 3.5-7.5 8-7.5s8 3 8 7.5v15" />
        <path d="M45 49v9" />
        <path d="M51 44l8-2" />
      </g>
      <g fill="none" stroke="#f5a45a" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M57 42h12" />
        <path d="M59 42v16" />
        <path d="M68 42v16" />
      </g>
    </svg>
  );
}

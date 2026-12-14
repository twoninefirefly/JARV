import { createPortal } from 'react-dom';
import { useEffect, type ReactNode } from 'react';
import { plainUrl, useUrl } from '../media';

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const svg = (children: ReactNode, size = 24) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
    {children}
  </svg>
);

export const Icon = {
  back: () => svg(<path d="M15 5l-7 7 7 7" />, 26),
  compose: () => svg(<><path d="M12 5H7a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-5" /><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z" /></>),
  plus: () => svg(<path d="M12 5v14M5 12h14" />),
  send: () => svg(<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" />),
  mic: () => svg(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>),
  smile: () => svg(<><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14a4.2 4.2 0 0 0 7 0M9 10h.01M15 10h.01" /></>),
  close: () => svg(<path d="M6 6l12 12M18 6L6 18" />, 20),
  search: () => svg(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>, 18),
  chats: () => svg(<path d="M12 4c-4.7 0-8.5 3.1-8.5 7 0 2.1 1.1 4 2.9 5.300L5.500 20l4-1.500c.8.2 1.600.300 2.500.300 4.700 0 8.500-3.100 8.500-7S16.700 4 12 4z" />),
  settings: () => svg(<><circle cx="12" cy="12" r="3.200" /><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100" /></>),
  shield: () => svg(<><path d="M12 3l7 2.800v5.400c0 4.400-2.900 7.900-7 9.300-4.100-1.400-7-4.900-7-9.300V5.800z" /><path d="M9 12l2.200 2.200L15.200 10" /></>, 14),
  group: () => svg(<><circle cx="9" cy="9" r="3.200" /><path d="M3 19c.6-3.200 3-5 6-5s5.400 1.800 6 5" /><circle cx="17" cy="8" r="2.400" /><path d="M16.500 13.200c2.500.2 4.100 1.800 4.500 4.300" /></>),
  lock: () => svg(<><rect x="5" y="11" width="14" height="9" rx="2.500" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>, 14),
  play: () => <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.500v13a1 1 0 0 0 1.500.900l10.500-6.500a1 1 0 0 0 0-1.700L9.500 4.600A1 1 0 0 0 8 5.500z" /></svg>,
  pause: () => <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" /></svg>,
  file: () => svg(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>),
  reply: () => svg(<path d="M10 7L5 12l5 5M5 12h9a5 5 0 0 1 5 5v1" />, 18),
  info: () => svg(<><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.2" /></>, 18),
  chevron: () => svg(<path d="M9 6l6 6-6 6" />, 16),
  trash: () => svg(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />, 20),
  check: () => svg(<path d="M5 12.500l4.500 4.500L19 7.500" />, 20),
  phone: () => svg(<path d="M6.6 3.5h2.3a1 1 0 0 1 1 .8l.7 3.3a1 1 0 0 1-.5 1.1L8.5 9.6a11 11 0 0 0 5.9 5.9l.9-1.6a1 1 0 0 1 1.1-.5l3.3.7a1 1 0 0 1 .8 1v2.3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z" />, 22),
  video: () => svg(<><rect x="3" y="6.5" width="12.5" height="11" rx="3" /><path d="M15.5 10.5l4.3-2.5a.8.8 0 0 1 1.2.7v6.600a.8.8 0 0 1-1.2.7l-4.300-2.500" /></>, 24),
  hangup: () => svg(<path d="M3.5 14.2c0-1 .3-1.800 1-2.300 2-1.600 4.600-2.400 7.500-2.400s5.500.8 7.500 2.400c.7.5 1 1.300 1 2.300v.9a1 1 0 0 1-1.200 1l-3-.6a1 1 0 0 1-.8-1v-1.600a12 12 0 0 0-7 0v1.600a1 1 0 0 1-.8 1l-3 .6a1 1 0 0 1-1.200-1z" />, 28),
  timer: () => svg(<><circle cx="12" cy="13" r="7.5" /><path d="M12 9.5V13l2.5 1.5M9.5 2.5h5" /></>, 12),
  forward: () => svg(<path d="M13 5l7 7-7 7M20 12H4" />, 20),
  qr: () => svg(<><rect x="4" y="4" width="6" height="6" rx="1.2" /><rect x="14" y="4" width="6" height="6" rx="1.2" /><rect x="4" y="14" width="6" height="6" rx="1.2" /><path d="M14 14h2.5v2.5H14zM19.5 14H20v2.5M14 19.5h2.5M19.5 19.5H20" /></>),
  pin: () => svg(<path d="M9 4h6l-1 5.5 3 3.500H7l3-3.500zM12 13v7" />, 16),
  archive: () => svg(<><rect x="3.500" y="4.500" width="17" height="4.500" rx="1.200" /><path d="M5 9v8.500a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" /></>, 22),
  star: () => svg(<path d="M12 3.800l2.500 5.200 5.700.800-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.800z" />, 14),
  poll: () => svg(<path d="M6 20V11M12 20V4M18 20v-6" />, 22),
  place: () => svg(<><path d="M12 21s-6.500-5.700-6.500-11a6.500 6.500 0 0 1 13 0c0 5.300-6.500 11-6.500 11z" /><circle cx="12" cy="10" r="2.400" /></>, 22),
  once: () => svg(<><circle cx="12" cy="12" r="8.500" strokeDasharray="3.200 2.400" /><path d="M10.500 9.500l1.800-1.200v7.400" /></>, 20),
  mute: () => svg(<><path d="M6.500 16.500h9.500M8 16.500V11a4 4 0 0 1 6.300-3.300M16 11.500v5M10.500 19.500h3M4.500 4.500l15 15" /></>, 15),
  rotate: () => svg(<><path d="M19 12a7 7 0 1 1-2.300-5.200" /><path d="M19 4.500V8h-3.500" /></>, 18),
  speaker: () => svg(<><path d="M4 9.5v5h3.5l4.500 4v-13l-4.500 4z" /><path d="M15.5 9a4.200 4.200 0 0 1 0 6M18 6.5a7.800 7.800 0 0 1 0 11" /></>),
};

/** One tick: sent. Two ticks: read. */
export function Ticks({ state }: { state: 'sending' | 'sent' | 'read' | 'failed' | 'waiting' }) {
  if (state === 'sending' || state === 'waiting') {
    return (
      <svg
        className={`ticks ${state}`}
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.600"
        strokeLinecap="round"
        aria-label={state === 'waiting' ? 'wartet auf Verbindung' : 'wird gesendet'}
      >
        <circle cx="8" cy="8" r="6" />
        <path d="M8 4.500V8l2.200 1.500" />
      </svg>
    );
  }
  if (state === 'failed') return <span className="ticks failed" aria-label="nicht gesendet">!</span>;
  return (
    <svg className={`ticks ${state}`} width="18" height="12" viewBox="0 0 20 12" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" aria-label={state === 'read' ? 'gelesen' : 'gesendet'}>
      <path d="M1.500 6.500l3.500 3.500 7-8.500" />
      {state === 'read' && <path d="M8.500 9l1 1 7-8.500" />}
    </svg>
  );
}

const PALETTE = ['#ff9f0a', '#ff375f', '#bf5af2', '#5e5ce6', '#0a84ff', '#64d2ff', '#30d158', '#ac8e68'];
export function colorFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function Avatar({ id, name, mxc, size = 48, online }: { id: string; name: string; mxc?: string | null; size?: number; online?: boolean }) {
  const url = useUrl(mxc ? () => plainUrl(mxc, size > 96 ? 320 : 192) : null, mxc ?? undefined);
  const initials = name.replace(/^[@#]/, '').trim().split(/[\s.]+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('');
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, backgroundColor: url ? undefined : colorFor(id) }}>
      {url ? <img src={url} alt="" /> : initials || '?'}
      {online && <i className="online-dot" />}
    </span>
  );
}

export function Sheet({ title, onClose, children, action }: { title: string; onClose: () => void; children: ReactNode; action?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Drawn at the top of the page: a sheet opened from inside a scrolling or
  // frosted area would otherwise be cut off by it.
  return createPortal(
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label={title}>
        <header className="sheet-head">
          <button className="round-btn" onClick={onClose} aria-label="Schließen"><Icon.close /></button>
          <h2>{title}</h2>
          <span className="sheet-action">{action}</span>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.getElementById('root') ?? document.body,
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    // A real switch lies invisibly on top: an iPhone answers its flip with a tick of its own.
    <label className={`toggle ${on ? 'on' : ''}`} onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" role="switch" aria-checked={on} aria-label={label} checked={on} onChange={() => onChange(!on)} {...{ switch: '' }} />
      <i />
    </label>
  );
}

export function Row({ title, detail, right, onClick, danger }: { title: ReactNode; detail?: ReactNode; right?: ReactNode; onClick?: () => void; danger?: boolean }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`row ${danger ? 'danger' : ''}`} onClick={onClick}>
      <span className="row-text">
        <span className="row-title">{title}</span>
        {detail && <span className="row-detail">{detail}</span>}
      </span>
      {right ?? (onClick && !danger ? <span className="row-chevron"><Icon.chevron /></span> : null)}
    </Tag>
  );
}

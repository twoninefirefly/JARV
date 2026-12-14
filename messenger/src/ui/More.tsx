// Later additions around a chat: text styles, messages sent later, shared
// contacts, drawing on a photo, tabs above the list, jumping to a day, saving a
// chat to a file.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MatrixEvent, Room } from 'matrix-js-sdk';
import { EXPIRE_FIELD, bump, chatRooms, dmPartner, eventAtDate, expireMs, isArchived, isMarkedUnread, isVisibleEvent, me, mx, offline, openDirectChat, useApp } from '../mx';
import { updateVault, vault, type Folder, type Later } from '../vault';
import { Avatar, Icon, Row, Sheet } from './bits';
import { senderName, usePeople, type Person } from './ChatList';
import { openChat } from './App';
import { jumpTo } from './Extras';
import { decryptedUrl, type EncryptedFile } from '../media';

// ---- *bold*, _italic_, ~struck~ and `code` ----------------------------------

const STYLE = /(?<![\p{L}\p{N}])(\*[^\s*](?:[^*\n]*[^\s*])?\*|_[^\s_](?:[^_\n]*[^\s_])?_|~[^\s~](?:[^~\n]*[^\s~])?~)(?![\p{L}\p{N}])|(`[^`\n]+`)/gu;

/** Turns the few marks people know from other messengers into styled text. Everything else stays plain. */
export function styled(text: string, keyBase = 's'): ReactNode[] {
  // Very long texts stay plain: nobody styles a wall of text, and it keeps drawing quick.
  if (text.length > 6000 || !/[*_~`]/.test(text)) return [text];
  const out: ReactNode[] = [];
  let at = 0;
  let n = 0;
  for (const m of text.matchAll(STYLE)) {
    const hit = m[0];
    const i = m.index ?? 0;
    if (i > at) out.push(text.slice(at, i));
    const inner = hit.slice(1, -1);
    const key = `${keyBase}${n++}`;
    if (hit[0] === '*') out.push(<b key={key}>{styled(inner, key)}</b>);
    else if (hit[0] === '_') out.push(<i key={key}>{styled(inner, key)}</i>);
    else if (hit[0] === '~') out.push(<s key={key}>{styled(inner, key)}</s>);
    else out.push(<code key={key}>{inner}</code>);
    at = i + hit.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

// ---- messages that go out later ---------------------------------------------

export const laterFor = (roomId: string): Later[] => (vault().later ?? []).filter((l) => l.roomId === roomId).sort((a, b) => a.at - b.at);

export async function scheduleLater(roomId: string, body: string, at: number): Promise<void> {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await updateVault({ later: [...(vault().later ?? []), { id, roomId, body, at }] });
  bump();
}

export async function cancelLater(id: string): Promise<void> {
  await updateVault({ later: (vault().later ?? []).filter((l) => l.id !== id) });
  bump();
}

let running = false;
/** Sends what has come due. Called every few seconds while the app is open. */
export async function runLater(): Promise<void> {
  if (running || offline()) return;
  const all = vault().later ?? [];
  const due = all.filter((l) => l.at <= Date.now());
  if (due.length === 0) return;
  running = true;
  try {
    await updateVault({ later: all.filter((l) => l.at > Date.now()) });
    for (const l of due.sort((a, b) => a.at - b.at)) {
      const room = mx().getRoom(l.roomId);
      if (!room) continue;
      const content: Record<string, unknown> = { msgtype: 'm.text', body: l.body };
      const ttl = expireMs(room);
      if (ttl > 0) content[EXPIRE_FIELD] = ttl;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await mx().sendMessage(l.roomId, content as any).catch(() => {});
    }
  } finally {
    running = false;
    bump();
  }
}

const when = (ts: number): string => {
  const d = new Date(ts);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return today ? `heute ${time}` : `${d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })} ${time}`;
};

const localInput = (ts: number): string => {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

export function LaterSheet({ room, text, onClose, onDone }: { room: Room; text: string; onClose: () => void; onDone: () => void }) {
  const body = text.trim();
  const now = Date.now();
  const at = (h: number, addDays: number): number => {
    const d = new Date();
    d.setDate(d.getDate() + addDays);
    d.setHours(h, 0, 0, 0);
    return d.getTime();
  };
  const choices = [
    { label: 'In einer Stunde', ts: now + 3_600_000 },
    ...(at(20, 0) > now + 600_000 ? [{ label: 'Heute um 20:00', ts: at(20, 0) }] : []),
    { label: 'Morgen um 8:00', ts: at(8, 1) },
    { label: 'Morgen um 18:00', ts: at(18, 1) },
  ];
  const [own, setOwn] = useState(localInput(now + 2 * 3_600_000));
  const ownTs = new Date(own).getTime();
  const go = (ts: number) => void scheduleLater(room.roomId, body, ts).then(onDone);
  return (
    <Sheet title="Später senden" onClose={onClose}>
      {body ? (
        <>
          <p className="lead later-text">„{body.length > 140 ? `${body.slice(0, 140)}…` : body}“</p>
          <div className="group">
            {choices.map((c) => <Row key={c.label} title={c.label} detail={when(c.ts)} onClick={() => go(c.ts)} />)}
          </div>
          <h4 className="group-title">Eigener Zeitpunkt</h4>
          <div className="field-group"><input type="datetime-local" value={own} min={localInput(now)} onChange={(e) => setOwn(e.target.value)} aria-label="Zeitpunkt" /></div>
          <button className="primary" disabled={!(ownTs > now)} onClick={() => go(ownTs)}>Dann senden</button>
          <p className="hint">Die Nachricht wartet verschlüsselt auf diesem Gerät. Sie geht raus, wenn die App zu dem Zeitpunkt offen ist, sonst beim nächsten Öffnen.</p>
        </>
      ) : (
        <p className="lead">Schreib zuerst deine Nachricht ins Textfeld und wähle dann „Später senden“.</p>
      )}
    </Sheet>
  );
}

/** A line above the text field while something is waiting for its time. */
export function LaterNote({ roomId }: { roomId: string }) {
  useApp();
  const [open, setOpen] = useState(false);
  const list = laterFor(roomId);
  if (list.length === 0) return null;
  return (
    <>
      <button className="composer-note later-note" onClick={() => setOpen(true)}>
        <Icon.timer /> {list.length === 1 ? '1 Nachricht geplant' : `${list.length} Nachrichten geplant`} · nächste {when(list[0].at)}
      </button>
      {open && (
        <Sheet title="Geplante Nachrichten" onClose={() => setOpen(false)}>
          <div className="group">
            {list.map((l) => (
              <div className="row" key={l.id}>
                <span className="row-text">
                  <span className="row-title">{l.body.length > 80 ? `${l.body.slice(0, 80)}…` : l.body}</span>
                  <span className="row-detail">{when(l.at)}</span>
                </span>
                <button className="link danger" onClick={() => void cancelLater(l.id)}>Abbrechen</button>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

// ---- passing a contact on ----------------------------------------------------

export const CONTACT_FIELD = 'de.kimbo.contact';

export function ContactSheet({ onClose, onPick }: { onClose: () => void; onPick: (p: Person) => void }) {
  const [query, setQuery] = useState('');
  const people = usePeople(query);
  return (
    <Sheet title="Kontakt teilen" onClose={onClose}>
      <div className="field-group"><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name oder Benutzername" aria-label="Kontakt suchen" autoCapitalize="none" /></div>
      <div className="group">
        {people.map((p) => (
          <button className="person-row" key={p.userId} onClick={() => onPick(p)}>
            <Avatar id={p.userId} name={p.name} mxc={p.mxc} size={40} />
            <span className="row-text"><span className="row-title">{p.name}</span><span className="row-detail">{p.userId.slice(1).split(':')[0]}</span></span>
          </button>
        ))}
        {people.length === 0 && <p className="hint">Niemand gefunden.</p>}
      </div>
    </Sheet>
  );
}

export function ContactBody({ value }: { value: unknown }) {
  const v = (value ?? {}) as { user_id?: unknown; name?: unknown };
  const userId = typeof v.user_id === 'string' && /^@[^:\s]+:\S+$/.test(v.user_id) ? v.user_id : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!userId) return <span className="muted-text">Kontakt</span>;
  const name = typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 80) : userId.slice(1).split(':')[0];
  return (
    <span className="contact-card">
      <Avatar id={userId} name={name} size={40} />
      <span className="contact-text"><b>{name}</b><span>{userId.slice(1).split(':')[0]}</span></span>
      {userId !== me() && (
        <button
          className="secondary small"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(false);
            openDirectChat(userId).then(openChat, () => setError(true)).finally(() => setBusy(false));
          }}
        >
          {error ? 'Nicht gefunden' : 'Schreiben'}
        </button>
      )}
    </span>
  );
}

// ---- drawing on a photo ------------------------------------------------------

type Stroke = { tool: 'stift' | 'balken'; color: string; points: [number, number][] } | { tool: 'text'; color: string; at: [number, number]; text: string };
const INKS = ['#ffffff', '#111111', '#ff3b30', '#ffd60a', '#0a84ff'];

export function PaintSheet({ file, onClose, onDone }: { file: File; onClose: () => void; onDone: (f: File) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = useRef<ImageBitmap | null>(null);
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState<'stift' | 'balken' | 'text'>('stift');
  const [color, setColor] = useState(INKS[2]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [words, setWords] = useState('');
  const live = useRef<Stroke | null>(null);

  useEffect(() => {
    let alive = true;
    void createImageBitmap(file, { imageOrientation: 'from-image' }).then((bmp) => {
      if (!alive) return bmp.close();
      picture.current = bmp;
      const c = canvas.current!;
      const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      setReady(true);
    }, onClose);
    return () => {
      alive = false;
      picture.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const draw = (list: Stroke[]) => {
    const c = canvas.current;
    const bmp = picture.current;
    if (!c || !bmp) return;
    const ctx = c.getContext('2d')!;
    const unit = Math.max(c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    for (const s of list) {
      ctx.strokeStyle = ctx.fillStyle = s.tool === 'balken' ? '#000' : s.color;
      if (s.tool === 'text') {
        ctx.font = `600 ${Math.round(unit / 18)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = unit / 160;
        ctx.strokeStyle = s.color === '#111111' ? '#fff' : 'rgba(0,0,0,.65)';
        ctx.strokeText(s.text, s.at[0], s.at[1]);
        ctx.fillText(s.text, s.at[0], s.at[1]);
        continue;
      }
      ctx.lineWidth = s.tool === 'balken' ? unit / 22 : unit / 170;
      ctx.lineCap = s.tool === 'balken' ? 'butt' : 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.1, s.points[0][1] + 0.1);
      ctx.stroke();
    }
  };
  useEffect(() => draw(strokes), [strokes, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const spot = (e: React.PointerEvent): [number, number] => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height];
  };

  const done = () => {
    const c = canvas.current!;
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    c.toBlob((blob) => (blob ? onDone(new File([blob], file.name, { type })) : onClose()), type, 0.92);
  };

  return (
    <div className="paint" role="dialog" aria-label="Foto bemalen">
      <header className="paint-bar">
        <button className="round-btn glass" aria-label="Abbrechen" onClick={onClose}><Icon.close /></button>
        <button className="round-btn glass" aria-label="Rückgängig" disabled={strokes.length === 0} onClick={() => setStrokes(strokes.slice(0, -1))}><Icon.back /></button>
        <span className="paint-space" />
        <button className="primary small" disabled={!ready} onClick={done}>Fertig</button>
      </header>
      <div className="paint-stage">
        <canvas
          ref={canvas}
          onPointerDown={(e) => {
            if (!ready) return;
            if (tool === 'text') {
              if (words.trim()) setStrokes([...strokes, { tool: 'text', color, at: spot(e), text: words.trim() }]);
              return;
            }
                live.current = { tool, color, points: [spot(e)] };
            draw([...strokes, live.current]);
          }}
          onPointerMove={(e) => {
            const s = live.current;
            if (!s || s.tool === 'text') return;
            s.points.push(spot(e));
            draw([...strokes, s]);
          }}
          onPointerUp={() => {
            if (live.current) setStrokes([...strokes, live.current]);
            live.current = null;
          }}
          onPointerCancel={() => {
            live.current = null;
            draw(strokes);
          }}
        />
      </div>
      <footer className="paint-tools">
        {tool === 'text' && (
          <div className="field-group"><input value={words} onChange={(e) => setWords(e.target.value)} placeholder="Text eingeben, dann aufs Foto tippen" aria-label="Text fürs Foto" maxLength={60} /></div>
        )}
        <div className="paint-row">
          {(['stift', 'balken', 'text'] as const).map((t) => (
            <button key={t} className={`chip ${tool === t ? 'on' : ''}`} aria-pressed={tool === t} onClick={() => setTool(t)}>{t === 'stift' ? 'Stift' : t === 'balken' ? 'Schwärzen' : 'Text'}</button>
          ))}
          <span className="paint-space" />
          {tool !== 'balken' && INKS.map((c) => (
            <button key={c} className={`ink ${color === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Farbe ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
        </div>
      </footer>
    </div>
  );
}

// ---- tabs above the chat list -------------------------------------------------

export const FIXED_TABS = [
  { id: 'alle', name: 'Alle' },
  { id: 'ungelesen', name: 'Ungelesen' },
  { id: 'gruppen', name: 'Gruppen' },
] as const;

export function inTab(room: Room, tab: string): boolean {
  if (tab === 'alle') return true;
  if (tab === 'ungelesen') return (room.getUnreadNotificationCount() || 0) > 0 || isMarkedUnread(room);
  if (tab === 'gruppen') return dmPartner(room) === null;
  return Boolean((vault().folders ?? []).find((f) => f.id === tab)?.rooms.includes(room.roomId));
}

export function FolderTabs({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  useApp();
  const [edit, setEdit] = useState<Folder | 'new' | null>(null);
  const own = vault().folders ?? [];
  const press = useRef(0);
  return (
    <>
      <div className="folder-tabs" role="tablist" aria-label="Ordner">
        {FIXED_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={value === t.id} className={`chip ${value === t.id ? 'on' : ''}`} onClick={() => onChange(t.id)}>{t.name}</button>
        ))}
        {own.map((f) => (
          <button
            key={f.id}
            role="tab"
            aria-selected={value === f.id}
            className={`chip ${value === f.id ? 'on' : ''}`}
            onClick={() => (value === f.id ? setEdit(f) : onChange(f.id))}
            onContextMenu={(e) => { e.preventDefault(); setEdit(f); }}
            onTouchStart={() => (press.current = window.setTimeout(() => setEdit(f), 450))}
            onTouchEnd={() => clearTimeout(press.current)}
            onTouchMove={() => clearTimeout(press.current)}
          >
            {f.name}
          </button>
        ))}
        <button className="chip add" aria-label="Neuer Ordner" onClick={() => setEdit('new')}><Icon.plus /></button>
      </div>
      {edit && (
        <FolderSheet
          folder={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={(id) => { setEdit(null); onChange(id ?? 'alle'); }}
        />
      )}
    </>
  );
}

function FolderSheet({ folder, onClose, onSaved }: { folder: Folder | null; onClose: () => void; onSaved: (id: string | null) => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const [rooms, setRooms] = useState<string[]>(folder?.rooms ?? []);
  const all = vault().folders ?? [];
  const save = async () => {
    const id = folder?.id ?? `f${Date.now().toString(36)}`;
    const next = { id, name: name.trim().slice(0, 24), rooms };
    await updateVault({ folders: folder ? all.map((f) => (f.id === id ? next : f)) : [...all, next] });
    bump();
    onSaved(id);
  };
  const remove = async () => {
    await updateVault({ folders: all.filter((f) => f.id !== folder!.id) });
    bump();
    onSaved(null);
  };
  return (
    <Sheet title={folder ? 'Ordner bearbeiten' : 'Neuer Ordner'} onClose={onClose} action={<button className="link strong" disabled={!name.trim()} onClick={() => void save()}>Sichern</button>}>
      <div className="field-group"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, z. B. Familie" aria-label="Ordnername" maxLength={24} autoFocus={!folder} /></div>
      <h4 className="group-title">Chats in diesem Ordner</h4>
      <div className="group">
        {chatRooms().filter((r) => !isArchived(r)).map((r) => {
          const on = rooms.includes(r.roomId);
          return (
            <button className="person-row" key={r.roomId} aria-pressed={on} onClick={() => setRooms(on ? rooms.filter((x) => x !== r.roomId) : [...rooms, r.roomId])}>
              <span className={`pick ${on ? 'on' : ''}`}><Icon.check /></span>
              <span className="row-text"><span className="row-title">{r.name}</span></span>
            </button>
          );
        })}
      </div>
      <p className="hint">Ordner gibt es nur auf diesem Gerät. Der Server erfährt nichts davon.</p>
      {folder && <div className="group"><Row title={<span className="danger-text">Ordner löschen</span>} detail="Die Chats selbst bleiben." onClick={() => void remove()} /></div>}
    </Sheet>
  );
}

// ---- jumping to a day ---------------------------------------------------------

export function DaySheet({ room, onClose, onJump }: { room: Room; onClose: () => void; onJump: () => void }) {
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [none, setNone] = useState(false);
  const go = async () => {
    setBusy(true);
    setNone(false);
    const start = new Date(`${day}T00:00:00`).getTime();
    const id = await eventAtDate(room, start);
    setBusy(false);
    if (!id) return setNone(true);
    jumpTo(room.roomId, id);
    onJump();
  };
  return (
    <Sheet title="Zu einem Tag springen" onClose={onClose}>
      <p className="lead">Wähle einen Tag. Der Chat springt zur ersten Nachricht von diesem Tag an.</p>
      <div className="field-group"><input type="date" value={day} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDay(e.target.value)} aria-label="Tag" /></div>
      {none && <p className="form-error" role="alert">Ab diesem Tag gibt es hier keine Nachrichten.</p>}
      <button className="primary" disabled={busy || !day} onClick={() => void go()}>{busy ? 'Suche …' : 'Dorthin springen'}</button>
    </Sheet>
  );
}

// ---- saving a chat to a locked file --------------------------------------------

const ITER = 310_000;
const b64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function fileKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function lineOf(room: Room, ev: MatrixEvent): string | null {
  if (ev.isRedacted() || ev.getType() !== 'm.room.message') return null;
  const c = ev.getContent();
  const d = new Date(ev.getTs());
  const stamp = `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
  const who = ev.getSender() === me() ? 'Ich' : senderName(room, ev.getSender()!);
  const what =
    c.msgtype === 'm.image' ? `[Foto]${c['de.kimbo.caption'] ? ` ${c['de.kimbo.caption']}` : ''}`
    : c.msgtype === 'm.video' ? '[Video]'
    : c.msgtype === 'm.audio' ? '[Sprachnachricht]'
    : c.msgtype === 'm.file' ? `[Datei: ${String(c.body ?? '')}]`
    : c.msgtype === 'm.location' ? `[Standort ${String(c.geo_uri ?? '')}]`
    : String(c.body ?? '');
  return `[${stamp}] ${who}: ${what}`;
}

export function ExportSheet({ room, onClose }: { room: Room; onClose: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [count, setCount] = useState(0);
  const go = async () => {
    setState('busy');
    try {
      // Fetch the whole history first; only what this device can read ends up in the file.
      const client = mx() as unknown as { scrollback?: (r: Room, n: number) => Promise<unknown> };
      for (let i = 0; i < 200 && client.scrollback && room.getLiveTimeline().getPaginationToken?.('b' as never); i++) await client.scrollback(room, 100).catch(() => {});
      const direct = dmPartner(room) !== null;
      const lines = room.getLiveTimeline().getEvents().filter((ev) => isVisibleEvent(ev, direct)).map((ev) => lineOf(room, ev)).filter((l): l is string => l !== null);
      const text = `${room.name}\nGesichert am ${new Date().toLocaleString('de-DE')}\n\n${lines.join('\n')}\n`;
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await fileKey(a, salt, ITER), new TextEncoder().encode(text));
      const blob = new Blob([JSON.stringify({ kimbo: 'chat', v: 1, iterations: ITER, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) })], { type: 'application/octet-stream' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `chat-${new Date().toISOString().slice(0, 10)}.kimbo`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
      setCount(lines.length);
      setState('done');
    } catch {
      setState('error');
    }
  };
  const ok = a.length >= 8 && a === b;
  return (
    <Sheet title="Chat sichern" onClose={onClose}>
      {state === 'done' ? (
        <>
          <p className="lead">{count} Nachrichten sind in der Datei. Sie lässt sich nur mit deinem Passwort öffnen: Einstellungen → „Gesicherten Chat öffnen“.</p>
          <button className="primary" onClick={onClose}>Fertig</button>
        </>
      ) : (
        <>
          <p className="lead">Die Texte dieses Chats kommen in eine Datei, die mit einem Passwort verschlossen ist. Fotos und Sprachnachrichten werden nur als Hinweis vermerkt.</p>
          <div className="field-group">
            <input type="password" value={a} onChange={(e) => setA(e.target.value)} placeholder="Passwort für die Datei (mind. 8 Zeichen)" aria-label="Passwort für die Datei" autoComplete="new-password" />
            <input type="password" value={b} onChange={(e) => setB(e.target.value)} placeholder="Passwort wiederholen" aria-label="Passwort wiederholen" autoComplete="new-password" />
          </div>
          {state === 'error' && <p className="form-error" role="alert">Das hat nicht geklappt. Versuch es nochmal.</p>}
          <button className="primary" disabled={!ok || state === 'busy'} onClick={() => void go()}>{state === 'busy' ? 'Wird gesichert …' : 'Datei erstellen'}</button>
          <p className="hint">Ohne das Passwort kann niemand die Datei lesen, auch du nicht. Wer Datei und Passwort hat, liest alles. Heb beides getrennt auf.</p>
        </>
      )}
    </Sheet>
  );
}

export function OpenExportSheet({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const open = async () => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const raw = JSON.parse(await file.text());
      if (raw?.kimbo !== 'chat' || raw.v !== 1) throw new Error('kind');
      const key = await fileKey(password, unb64(raw.salt), Math.min(Number(raw.iterations) || ITER, 2_000_000));
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(raw.iv) }, key, unb64(raw.ct));
      setText(new TextDecoder().decode(plain));
    } catch (e) {
      setError(e instanceof Error && e.message === 'kind' ? 'Das ist keine gesicherte Chat-Datei.' : 'Falsches Passwort oder beschädigte Datei.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="Gesicherten Chat öffnen" onClose={onClose}>
      {text !== null ? (
        <pre className="export-text">{text}</pre>
      ) : (
        <>
          <p className="lead">Wähle eine Datei, die du mit „Chat sichern“ erstellt hast. Sie wird nur hier auf dem Gerät geöffnet.</p>
          <div className="field-group">
            <input type="file" accept=".kimbo,application/octet-stream" aria-label="Datei" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Passwort der Datei" aria-label="Passwort der Datei" autoComplete="off" />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary" disabled={!file || !password || busy} onClick={() => void open()}>{busy ? 'Einen Moment …' : 'Öffnen'}</button>
        </>
      )}
    </Sheet>
  );
}

// ---- how much room the app takes ----------------------------------------------

const mbText = (bytes: number): string => (bytes < 100_000 ? '<0,1 MB' : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

export function StorageSheet({ onClose }: { onClose: () => void }) {
  const [used, setUsed] = useState<number | null>(null);
  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setUsed(e.usage ?? null), () => {});
  }, []);
  const perChat = chatRooms()
    .map((room) => {
      let bytes = 0;
      let n = 0;
      for (const ev of room.getLiveTimeline().getEvents()) {
        const c = ev.getContent();
        if (ev.isRedacted() || !c.file) continue;
        bytes += Number(c.info?.size) || 0;
        n++;
      }
      return { room, bytes, n };
    })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.bytes - a.bytes);
  return (
    <Sheet title="Speicher" onClose={onClose}>
      <div className="group">
        <Row title="Auf diesem Gerät belegt" detail="Schlüssel, Chatverlauf und Suchliste zusammen." right={<b>{used === null ? '–' : mbText(used)}</b>} />
      </div>
      <h4 className="group-title">Fotos und Dateien pro Chat</h4>
      <div className="group">
        {perChat.map(({ room, bytes, n }) => (
          <Row key={room.roomId} title={room.name} detail={`${n} ${n === 1 ? 'Anhang' : 'Anhänge'} im geladenen Verlauf`} right={<b>{mbText(bytes)}</b>} onClick={() => { onClose(); openChat(room.roomId); }} />
        ))}
        {perChat.length === 0 && <p className="hint">Noch keine Fotos oder Dateien.</p>}
      </div>
      <p className="hint">Anhänge liegen verschlüsselt auf dem Server und werden nur zum Ansehen geladen. Platz schaffst du, indem du im Chat unter „Medien, Dateien, Links“ einzelne Nachrichten löschst oder selbstlöschende Nachrichten einschaltest.</p>
    </Sheet>
  );
}

// ---- one page that says what is still open -------------------------------------

export type Check = { title: string; ok: boolean; must: boolean; hint: string };

export function SecurityCheck({ checks, onClose }: { checks: Check[]; onClose: () => void }) {
  const must = checks.filter((c) => c.must);
  const done = must.filter((c) => c.ok).length;
  return (
    <Sheet title="Sicherheits-Check" onClose={onClose}>
      <div className={`check-score ${done === must.length ? 'full' : ''}`}>
        <b>{done} von {must.length}</b>
        <span>{done === must.length ? 'Das Wichtige ist erledigt.' : 'wichtigen Punkten erledigt'}</span>
      </div>
      <div className="group">
        {checks.map((c) => (
          <div className="row check-row" key={c.title}>
            <span className={`check-mark ${c.ok ? 'ok' : c.must ? 'open' : 'maybe'}`}>{c.ok ? <Icon.check /> : '!'}</span>
            <span className="row-text"><span className="row-title">{c.title}</span><span className="row-detail">{c.hint}</span></span>
          </div>
        ))}
      </div>
      <p className="hint">Grün ist erledigt, Rot solltest du nachholen, Grau ist freiwillig.</p>
    </Sheet>
  );
}

// ---- looking at a photo: zoom, move on to the next, keep a copy ------------------

export type Shown = { url: string; id?: string; once?: boolean };

export function Viewer({ room, shown, onClose }: { room: Room; shown: Shown; onClose: () => void }) {
  const [cur, setCur] = useState(shown);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef({ x: 0, y: 0, s: 1, vx: 0, vy: 0, gap: 0, moved: false, t: 0 });
  const lastTap = useRef(0);

  // Photos of this chat, oldest first. A photo meant to be seen once is never part of the row.
  const direct = dmPartner(room) !== null;
  const photos = cur.once || !cur.id
    ? []
    : room.getLiveTimeline().getEvents().filter((ev) => {
        const c = ev.getContent();
        return !ev.isRedacted() && c.msgtype === 'm.image' && c.file && !c['de.kimbo.once'] && isVisibleEvent(ev, direct);
      });
  const at = photos.findIndex((ev) => ev.getId() === cur.id);

  const go = (step: number) => {
    const next = photos[at + step];
    if (!next || busy || at < 0) return;
    setBusy(true);
    const c = next.getContent();
    decryptedUrl(c.file as EncryptedFile, String(c.info?.mimetype ?? ''))
      .then((url) => {
        setCur({ url, id: next.getId() });
        setView({ s: 1, x: 0, y: 0 });
      }, () => {})
      .finally(() => setBusy(false));
  };

  // The photos next to this one are fetched ahead, so a swipe shows them at once.
  useEffect(() => {
    for (const near of [photos[at - 1], photos[at + 1]]) {
      const c = near?.getContent();
      if (at >= 0 && c?.file) void decryptedUrl(c.file as EncryptedFile, String(c.info?.mimetype ?? '')).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const zoomTo = (s: number) => setView(s <= 1 ? { s: 1, x: 0, y: 0 } : { s, x: 0, y: 0 });

  const save = async () => {
    try {
      const blob = await (await fetch(cur.url)).blob();
      const name = `Foto.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
      const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
      const a = document.createElement('a');
      a.href = cur.url;
      a.download = name;
      a.click();
      setNote('Gesichert');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('Das hat nicht geklappt');
    }
    setTimeout(() => setNote(''), 1800);
  };

  return (
    <div
      className="viewer"
      role="dialog"
      aria-label="Foto"
      onClick={(e) => e.target === e.currentTarget && !start.current.moved && onClose()}
      onWheel={(e) => zoomTo(Math.max(1, Math.min(5, view.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2))))}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...touches.current.values()];
        start.current = { x: e.clientX, y: e.clientY, s: view.s, vx: view.x, vy: view.y, gap: pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0, moved: false, t: Date.now() };
      }}
      onPointerMove={(e) => {
        if (!touches.current.has(e.pointerId)) return;
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...touches.current.values()];
        const st = start.current;
        if (pts.length === 2 && st.gap > 0) {
          st.moved = true;
          return setView((v) => ({ ...v, s: Math.max(1, Math.min(5, (st.s * Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)) / st.gap)) }));
        }
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        if (Math.abs(dx) + Math.abs(dy) > 8) st.moved = true;
        // Zoomed in, a finger moves the photo. Otherwise it follows a little, as a hint that a swipe does something.
        setView(st.s > 1 ? { s: st.s, x: st.vx + dx, y: st.vy + dy } : { s: 1, x: dx * 0.5, y: Math.max(0, dy) * 0.5 });
      }}
      onPointerUp={(e) => {
        if (!touches.current.delete(e.pointerId)) return;
        const st = start.current;
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        if (touches.current.size > 0) return;
        if (view.s <= 1.02) {
          setView({ s: 1, x: 0, y: 0 });
          if (st.moved && st.gap === 0) {
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) return go(dx < 0 ? 1 : -1);
            if (dy > 90 && dy > Math.abs(dx) * 1.4) return onClose();
          }
        }
        if (!st.moved && (e.target as HTMLElement).tagName === 'IMG') {
          const now = Date.now();
          if (now - lastTap.current < 320) zoomTo(view.s > 1 ? 1 : 2.5);
          lastTap.current = now;
        }
      }}
      onPointerCancel={(e) => void touches.current.delete(e.pointerId)}
    >
      <button className="round-btn glass" aria-label="Schließen" onClick={onClose}><Icon.close /></button>
      <img src={cur.url} alt="" draggable={false} style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.s})`, transition: touches.current.size ? 'none' : 'transform .2s ease-out' }} />
      {at >= 0 && photos.length > 1 && (
        <>
          <span className="viewer-count">{at + 1} / {photos.length}</span>
          {at > 0 && <button className="round-btn glass viewer-prev" aria-label="Vorheriges Foto" onClick={() => go(-1)}><Icon.back /></button>}
          {at < photos.length - 1 && <button className="round-btn glass viewer-next" aria-label="Nächstes Foto" onClick={() => go(1)}><Icon.back /></button>}
        </>
      )}
      {!cur.once && <button className="viewer-save glass" onClick={() => void save()}>{note || 'Sichern oder teilen'}</button>}
      {busy && <span className="spinner viewer-busy" />}
    </div>
  );
}

// ---- searching inside one chat ----------------------------------------------------

const KINDS = [
  { id: 'all', label: 'Alles' },
  { id: 'photos', label: 'Fotos & Videos' },
  { id: 'links', label: 'Links' },
  { id: 'files', label: 'Dateien' },
  { id: 'voice', label: 'Sprache' },
] as const;

export function ChatSearch({ room, onClose }: { room: Room; onClose: () => void }) {
  useApp();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('all');
  const [busy, setBusy] = useState(false);
  const direct = dmPartner(room) !== null;
  const q = query.trim().toLowerCase();
  const more = Boolean(room.getLiveTimeline().getPaginationToken('b' as never));

  const hits = room.getLiveTimeline().getEvents().filter((ev) => {
    if (ev.isRedacted() || !isVisibleEvent(ev, direct)) return false;
    const c = ev.getContent();
    if (c['de.kimbo.once']) return false;
    const type = String(c.msgtype ?? '');
    const text = `${String(c.body ?? '')} ${String(c['de.kimbo.caption'] ?? '')}`;
    if (kind === 'photos' && type !== 'm.image' && type !== 'm.video') return false;
    if (kind === 'links' && !/https?:\/\/\S+/i.test(text)) return false;
    if (kind === 'files' && type !== 'm.file') return false;
    if (kind === 'voice' && type !== 'm.audio') return false;
    if (kind === 'all' && !q) return false;
    return !q || text.toLowerCase().includes(q);
  }).reverse().slice(0, 200);

  const older = async () => {
    setBusy(true);
    await mx().scrollback(room, 200).catch(() => {});
    setBusy(false);
    bump();
  };

  const line = (ev: MatrixEvent): string => {
    const c = ev.getContent();
    const caption = String(c['de.kimbo.caption'] ?? '');
    if (c.msgtype === 'm.image') return caption || 'Foto';
    if (c.msgtype === 'm.video') return 'Video';
    if (c.msgtype === 'm.audio') return 'Sprachnachricht';
    return String(c.body ?? '');
  };

  return (
    <Sheet title="In diesem Chat suchen" onClose={onClose}>
      <div className="field-group"><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Wort oder Satz" aria-label="Suchwort" /></div>
      <div className="row chips-row" role="group" aria-label="Eingrenzen">
        {KINDS.map((k) => <button key={k.id} className={`chip ${kind === k.id ? 'on' : ''}`} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>)}
      </div>
      <div className="group search-hits">
        {hits.map((ev) => (
          <button
            key={ev.getId() ?? ev.getTxnId()}
            className="row"
            onClick={() => {
              const id = ev.getId();
              if (!id) return;
              onClose();
              jumpTo(room.roomId, id);
            }}
          >
            <span className="row-text">
              <span className="row-title">{ev.getSender() === me() ? 'Du' : senderName(room, ev.getSender()!)} · {new Date(ev.getTs()).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              <span className="row-detail hit-line">{line(ev)}</span>
            </span>
          </button>
        ))}
        {hits.length === 0 && <p className="hint">{kind === 'all' && !q ? 'Tipp ein Wort ein oder wähl oben, was du suchst.' : 'Nichts gefunden in dem, was bisher geladen ist.'}</p>}
      </div>
      {more && <button className="secondary" disabled={busy} onClick={() => void older()}>{busy ? 'Lädt …' : 'Auch in älteren Nachrichten suchen'}</button>}
      <p className="hint">Gesucht wird nur auf deinem Gerät. Der Server kann deine Nachrichten nicht lesen und deshalb auch nicht durchsuchen.</p>
    </Sheet>
  );
}

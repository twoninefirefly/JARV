// The smaller helpers around a chat: jumping to a message, polls, a shared
// place, who has read a message, messages marked to find again, and the one
// message a chat keeps at its top.
import { useState } from 'react';
import type { MatrixEvent, Room } from 'matrix-js-sdk';
import { EXPIRE_FIELD, app, bump, dayLabel, expireMs, expiresAt, mayPin, me, mx, pinMessage, pinnedMessage, useApp } from '../mx';
import { POLL_FIELD, VOTE_FIELD, type Poll } from '../shared';
import { updateVault, vault, type Star } from '../vault';
import { Avatar, Icon, Sheet } from './bits';
import { roomAvatar, senderName, summarize } from './ChatList';
import { openChat } from './App';

/** Open the chat and have it scroll to one message. */
export function jumpTo(roomId: string, eventId: string): void {
  app.jump = { roomId, eventId };
  if (app.openRoomId === roomId) bump();
  else openChat(roomId);
}

// ---- polls -----------------------------------------------------------------

/** Poll id → who chose what. A later vote of the same person replaces the earlier one. */
export type Votes = Map<string, Map<string, string[]>>;

export function collectVotes(events: MatrixEvent[]): Votes {
  const out: Votes = new Map();
  for (const ev of events) {
    const c = ev.getContent();
    const vote = c[VOTE_FIELD];
    const poll = c['m.relates_to']?.event_id;
    if (!Array.isArray(vote) || !poll || !ev.getSender()) continue;
    if (!out.has(poll)) out.set(poll, new Map());
    out.get(poll)!.set(ev.getSender()!, vote.map(String));
  }
  return out;
}

export function pollOf(ev: MatrixEvent): Poll | null {
  const p = ev.getContent()[POLL_FIELD];
  if (!p || typeof p.question !== 'string' || !Array.isArray(p.options)) return null;
  return { question: p.question, options: p.options.filter((o: any) => o && typeof o.id === 'string').map((o: any) => ({ id: o.id, text: String(o.text ?? '') })) };
}

export function PollBody({ room, ev, poll, votes }: { room: Room; ev: MatrixEvent; poll: Poll; votes: Votes }) {
  const id = ev.getId();
  const cast = (id && votes.get(id)) || new Map<string, string[]>();
  const live = Boolean(id?.startsWith('$')) && !ev.status;
  const mine = cast.get(me()) ?? [];
  // Only people who are still in the chat count.
  const counted = [...cast.entries()].filter(([who, picks]) => picks.length > 0 && room.getMember(who)?.membership === 'join');
  const total = counted.length;
  const choose = (option: string) => {
    if (!live) return;
    const content: Record<string, unknown> = {
      msgtype: VOTE_FIELD,
      body: '',
      [VOTE_FIELD]: mine.includes(option) ? [] : [option],
      'm.relates_to': { rel_type: 'm.reference', event_id: id },
    };
    const ttl = expireMs(room);
    if (ttl > 0) content[EXPIRE_FIELD] = ttl;
    void mx().sendMessage(room.roomId, content as any).then(bump, () => {});
  };
  return (
    <span className="poll">
      <b className="poll-q">{poll.question}</b>
      {poll.options.map((o) => {
        const voters = counted.filter(([, picks]) => picks.includes(o.id)).map(([who]) => who);
        const share = total ? Math.round((voters.length / total) * 100) : 0;
        const on = mine.includes(o.id);
        return (
          <button key={o.id} className={`poll-opt ${on ? 'on' : ''}`} disabled={!live} aria-pressed={on} title={voters.map((v) => (v === me() ? 'Du' : senderName(room, v))).join(', ')} onClick={() => choose(o.id)}>
            <i style={{ width: `${share}%` }} />
            <span className="poll-mark">{on && <Icon.check />}</span>
            <span className="poll-text">{o.text}</span>
            <span className="poll-n">{voters.length}</span>
          </button>
        );
      })}
      <span className="poll-foot">{total === 0 ? 'Noch keine Stimme' : total === 1 ? '1 Stimme' : `${total} Stimmen`} · antippen zum Abstimmen</span>
    </span>
  );
}

export function PollSheet({ onClose, onSend }: { onClose: () => void; onSend: (poll: Poll) => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ready = question.trim() !== '' && filled.length >= 2;
  const set = (i: number, value: string) => {
    const next = options.map((o, j) => (j === i ? value : o));
    // A new empty line appears as soon as the last one is used, up to eight.
    if (i === next.length - 1 && value.trim() && next.length < 8) next.push('');
    setOptions(next);
  };
  return (
    <Sheet
      title="Umfrage"
      onClose={onClose}
      action={<button className="link strong" disabled={!ready} onClick={() => onSend({ question: question.trim(), options: filled.map((text, i) => ({ id: `o${i + 1}`, text })) })}>Senden</button>}
    >
      <div className="field-group">
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Deine Frage" aria-label="Frage" maxLength={200} autoFocus />
      </div>
      <div className="field-group">
        {options.map((o, i) => (
          <input key={i} value={o} onChange={(e) => set(i, e.target.value)} placeholder={`Antwort ${i + 1}`} aria-label={`Antwort ${i + 1}`} maxLength={100} />
        ))}
      </div>
      <p className="hint">Jede Person hat eine Stimme und kann sie ändern. Alle im Chat sehen, wer wofür gestimmt hat.</p>
    </Sheet>
  );
}

// ---- a place ---------------------------------------------------------------

export function parseGeo(uri: unknown): { lat: number; lon: number } | null {
  const m = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(String(uri ?? ''));
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function LocationBody({ at }: { at: { lat: number; lon: number } }) {
  const lat = at.lat.toFixed(5);
  const lon = at.lon.toFixed(5);
  const label = `${Math.abs(at.lat).toFixed(4)}° ${at.lat >= 0 ? 'N' : 'S'}, ${Math.abs(at.lon).toFixed(4)}° ${at.lon >= 0 ? 'O' : 'W'}`;
  return (
    <span className="place">
      <span className="place-pin"><Icon.place /></span>
      <span className="place-text">
        <b>Standort</b>
        <span>{label}</span>
        <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`} target="_blank" rel="noopener noreferrer nofollow">In Karten öffnen</a>
      </span>
    </span>
  );
}

// ---- who has read it -------------------------------------------------------

export function ReadBySheet({ room, ev, onClose }: { room: Room; ev: MatrixEvent; onClose: () => void }) {
  const id = ev.getId()!;
  const others = room.getJoinedMembers().filter((m) => m.userId !== me());
  const read = others.filter((m) => room.hasUserReadEvent(m.userId, id));
  const open = others.filter((m) => !read.includes(m));
  const list = (title: string, members: typeof others) =>
    members.length > 0 && (
      <>
        <h3 className="group-title">{title}</h3>
        <div className="group">
          {members.map((m) => (
            <div className="person-row" key={m.userId}>
              <Avatar id={m.userId} name={m.name} mxc={m.getMxcAvatarUrl()} size={40} />
              <span className="row-text"><span className="row-title">{m.name}</span></span>
            </div>
          ))}
        </div>
      </>
    );
  return (
    <Sheet title="Gelesen von" onClose={onClose}>
      {list(`Gelesen (${read.length})`, read)}
      {list(`Noch nicht gelesen (${open.length})`, open)}
      <p className="hint">Wer seine Lesebestätigungen ausgeschaltet hat, steht hier unter „Noch nicht gelesen“, auch wenn die Nachricht schon gelesen wurde.</p>
    </Sheet>
  );
}

// ---- messages marked to find again -----------------------------------------

export function stars(): Star[] {
  const now = Date.now();
  return (vault().stars ?? []).filter((s) => {
    if (s.until && s.until <= now) return false;
    const room = mx().getRoom(s.roomId);
    if (!room) return false;
    return !room.findEventById(s.id)?.isRedacted();
  });
}

export const isStarred = (id: string | undefined): boolean => Boolean(id) && (vault().stars ?? []).some((s) => s.id === id);

export async function toggleStar(room: Room, ev: MatrixEvent): Promise<void> {
  const id = ev.getId();
  if (!id) return;
  const kept = stars().filter((s) => s.id !== id);
  const next = isStarred(id)
    ? kept
    : [{ id, roomId: room.roomId, ts: ev.getTs(), sender: ev.getSender() ?? '', text: summarize(room, ev).slice(0, 300), until: expiresAt(ev) || undefined }, ...kept].slice(0, 500);
  await updateVault({ stars: next });
  bump();
}

export function StarredSheet({ onClose }: { onClose: () => void }) {
  useApp();
  const list = stars();
  return (
    <Sheet title="Gemerkte Nachrichten" onClose={onClose}>
      {list.length === 0 && (
        <p className="lead">Noch nichts gemerkt. Halte eine Nachricht gedrückt und wähle „Merken“. Die Liste bleibt auf diesem Gerät, niemand sonst sieht sie.</p>
      )}
      {list.map((s) => {
        const room = mx().getRoom(s.roomId)!;
        const av = roomAvatar(room);
        return (
          <button key={s.id} className="chat-row hit" onClick={() => (onClose(), jumpTo(s.roomId, s.id))}>
            <Avatar id={av.id} name={room.name} mxc={av.mxc} size={44} />
            <span className="chat-row-main">
              <span className="chat-row-top">
                <span className="chat-row-name">{room.name}</span>
                <span className="chat-row-time">{dayLabel(s.ts)}</span>
              </span>
              <span className="chat-row-preview">{s.sender === me() ? 'Du' : senderName(room, s.sender)}: {s.text}</span>
            </span>
          </button>
        );
      })}
    </Sheet>
  );
}

// ---- the message a chat keeps on top ---------------------------------------

export function PinnedBanner({ room }: { room: Room }) {
  const id = pinnedMessage(room);
  if (!id) return null;
  const ev = room.findEventById(id);
  if (ev?.isRedacted()) return null;
  return (
    <div className="pinned">
      <button className="pinned-main" onClick={() => jumpTo(room.roomId, id)}>
        <Icon.pin />
        <span><b>Angepinnt</b><span>{ev ? summarize(room, ev) : 'Zur Nachricht springen'}</span></span>
      </button>
      {mayPin(room) && <button className="round-btn small" aria-label="Nicht mehr anpinnen" onClick={() => void pinMessage(room, null).catch(() => {})}><Icon.close /></button>}
    </div>
  );
}

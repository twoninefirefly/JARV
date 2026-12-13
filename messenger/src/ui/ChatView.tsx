import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Direction, EventStatus, EventType, RelationType, type MatrixEvent, type Room } from 'matrix-js-sdk';
import { EXPIRE_FIELD, acceptIdentity, activityOf, app, bump, loadUntil, mayPin, pinMessage, pinnedMessage, whereAmI, changedIdentities, clock, dayLabel, dmPartner, expireMs, expiresAt, isVisibleEvent, markRead, me, mx, indexLoaded, offline, presenceLine, startCall, useApp, waitingCount } from '../mx';
import { decryptedUrl, uploadEncrypted, useUrl, type EncryptedFile } from '../media';
import { Avatar, Icon, Ticks, colorFor } from './bits';
import { roomAvatar, senderName, summarize, systemLine, tickState } from './ChatList';
import { closeChat, openChat } from './App';
import { ChatInfo } from './Info';
import { ActivityLine } from './Activity';
import { EmojiPicker } from './Emoji';
import { Sheet } from './bits';
import { POLL_FIELD, type Poll } from '../shared';
import { LocationBody, PinnedBanner, PollBody, PollSheet, ReadBySheet, collectVotes, isStarred, parseGeo, pollOf, toggleStar, type Votes } from './Extras';

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const drafts = new Map<string, string>();

type Menu = { ev: MatrixEvent; x: number; y: number };

/**
 * How many messages are drawn at once. A chat with thousands of messages would
 * otherwise build thousands of bubbles on every update and crawl. Scrolling up
 * hands out the next batch before the server is asked for older ones.
 */
const PAGE = 120;

export function ChatView({ room }: { room: Room }) {
  useApp();
  const partner = dmPartner(room);
  const all = room.getLiveTimeline().getEvents().filter((ev) => isVisibleEvent(ev, partner !== null));
  const [shown, setShown] = useState(PAGE);
  const events = all.length > shown ? all.slice(all.length - shown) : all;
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const fromBottom = useRef(0);
  const prepending = useRef(false);
  const [info, setInfo] = useState(false);
  const [reply, setReply] = useState<MatrixEvent | null>(null);
  const [editing, setEditing] = useState<MatrixEvent | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const votes = collectVotes(room.getLiveTimeline().getEvents());

  // Where the unread messages began when this chat was opened. Fixed from then
  // on, so the line does not wander while reading.
  const [newFrom] = useState<string | null>(() => {
    let n = room.getUnreadNotificationCount() || 0;
    let id: string | null = null;
    for (let i = all.length - 1; i >= 0 && n > 0; i--) {
      const ev = all[i];
      if (!isMessage(ev)) continue;
      if (ev.getSender() === me()) break;
      id = ev.getId() ?? null;
      n--;
    }
    return id;
  });

  // Asked to show one particular message: load it if needed, scroll to it, light it up.
  const jump = app.jump?.roomId === room.roomId ? app.jump.eventId : null;
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  useEffect(() => {
    if (!jump) return;
    app.jump = null;
    void (async () => {
      const found = await loadUntil(room, jump);
      if (!alive.current) return;
      const list = room.getLiveTimeline().getEvents().filter((ev) => isVisibleEvent(ev, partner !== null));
      const at = list.findIndex((ev) => ev.getId() === jump);
      if (!found || at < 0) {
        setToast('Diese Nachricht gibt es nicht mehr.');
        setTimeout(() => alive.current && setToast(''), 2600);
        return;
      }
      stick.current = false;
      setShown((n) => Math.max(n, list.length - at + 20));
      bump();
      setTimeout(() => {
        const el = content.current?.querySelector(`[data-id="${CSS.escape(jump)}"]`);
        if (!el) return;
        el.scrollIntoView({ block: 'center' });
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 1900);
      }, 140);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump]);

  const version = useApp();
  const [changed, setChanged] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void changedIdentities(room.getJoinedMembers().map((m) => m.userId)).then((ids) => alive && setChanged((cur) => (cur.join() === ids.join() ? cur : ids)));
    return () => {
      alive = false;
    };
    // Re-checked on every update the client reports; the check itself is local and cheap.
  }, [room, version]);

  const last = events[events.length - 1];
  const lastKey = last ? last.getId() ?? last.getTxnId() : '';

  // A new chat starts at the newest message again.
  useEffect(() => setShown(PAGE), [room.roomId]);

  const loadOlder = async () => {
    if (prepending.current) return;
    // Everything above is already loaded, it is just not drawn yet.
    if (all.length > shown) {
      prepending.current = true;
      setShown((n) => n + PAGE);
      setTimeout(() => (prepending.current = false), 400);
      return;
    }
    if (!room.getLiveTimeline().getPaginationToken(Direction.Backward)) return;
    prepending.current = true;
    await mx().scrollback(room, 40).catch(() => {});
    // What was just fetched belongs in the search list as well.
    indexLoaded();
    bump();
    setTimeout(() => (prepending.current = false), 400);
  };

  // Keep the view pinned to the newest message, and keep the reading position
  // when older messages are added above or pictures finish loading.
  useLayoutEffect(() => {
    const el = scroller.current!;
    const pin = () => {
      if (stick.current) el.scrollTop = el.scrollHeight;
      else if (prepending.current) el.scrollTop = el.scrollHeight - fromBottom.current;
    };
    pin();
    const ro = new ResizeObserver(pin);
    ro.observe(content.current!);
    ro.observe(el);
    if (el.scrollHeight <= el.clientHeight + 40) void loadOlder();
    // With more unread messages than fit on the screen, reading starts at the first of them.
    const line = content.current!.querySelector<HTMLElement>('.new-line');
    if (line && !app.jump && line.offsetTop < el.scrollHeight - el.clientHeight) {
      stick.current = false;
      el.scrollTop = Math.max(0, line.offsetTop - 70);
    }
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const read = () => !document.hidden && markRead(room);
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [room, lastKey]);

  const onScroll = () => {
    const el = scroller.current!;
    fromBottom.current = el.scrollHeight - el.scrollTop;
    stick.current = fromBottom.current - el.clientHeight < 80;
    if (el.scrollTop < 160) void loadOlder();
  };

  const typing = room.currentState.getMembers().filter((m) => m.typing && m.userId !== me());
  const subtitle = typing.length
    ? partner
      ? 'schreibt …'
      : `${typing.map((m) => m.name).join(', ')} schreibt …`
    : partner
      ? presenceLine(partner)
      : `${room.getJoinedMemberCount()} Mitglieder`;
  const av = roomAvatar(room);

  const rows: ReactNode[] = [];
  events.forEach((ev, i) => {
    const prev = events[i - 1];
    const next = events[i + 1];
    const newDay = !prev || dayLabel(prev.getTs()) !== dayLabel(ev.getTs());
    if (newDay) rows.push(<div className="day" key={`d${ev.getTs()}`}><span>{dayLabel(ev.getTs())}</span></div>);
    const key = ev.getTxnId() ?? ev.getId()!;
    if (!isMessage(ev)) {
      const line = systemLine(room, ev);
      if (line) rows.push(<div className="sys" key={key}><span>{line}</span></div>);
      return;
    }
    if (newFrom && ev.getId() === newFrom) rows.push(<div className="new-line" key="new"><span>Neue Nachrichten</span></div>);
    const mine = ev.getSender() === me();
    const first = newDay || !prev || !isMessage(prev) || prev.getSender() !== ev.getSender();
    const lastOfRun = !next || !isMessage(next) || next.getSender() !== ev.getSender() || dayLabel(next.getTs()) !== dayLabel(ev.getTs());
    rows.push(
      <Message
        key={key}
        room={room}
        ev={ev}
        mine={mine}
        first={first}
        last={lastOfRun}
        group={!partner}
        votes={votes}
        onMenu={(x, y) => setMenu({ ev, x, y })}
        onView={setViewer}
        onReply={() => {
          setEditing(null);
          setReply(ev);
        }}
      />,
    );
  });

  return (
    <div className="chat">
      <header className="chat-head glass">
        <button className="round-btn back" onClick={closeChat} aria-label="Zurück"><Icon.back /></button>
        <button className="chat-head-main" onClick={() => setInfo(true)}>
          <Avatar id={av.id} name={room.name} mxc={av.mxc} size={38} />
          <span className="chat-head-text">
            <span className="chat-head-name">{room.name}</span>
            {(subtitle || (partner && activityOf(partner))) && (
              <span className={`chat-head-sub ${typing.length ? 'typing' : ''}`}>
                {subtitle}
                {partner && !typing.length && activityOf(partner) && <>{subtitle && ' · '}<ActivityLine userId={partner} /></>}
              </span>
            )}
          </span>
        </button>
        {partner && <button className="round-btn" onClick={() => void startCall(room.roomId, true)} aria-label="Videoanruf"><Icon.video /></button>}
        {partner && <button className="round-btn" onClick={() => void startCall(room.roomId, false)} aria-label="Anrufen"><Icon.phone /></button>}
      </header>

      {changed.length > 0 && (
        <div className="identity-alert" role="alert">
          <p>
            <b>Die Sicherheitsnummer von {changed.map((id) => senderName(room, id)).join(', ')} hat sich geändert.</b> Das passiert, wenn jemand
            die Verschlüsselung zurücksetzt. Frag im Zweifel über einen anderen Weg nach, bevor du Vertrauliches schreibst.
          </p>
          <button className="secondary" onClick={() => void Promise.all(changed.map(acceptIdentity)).then(() => setChanged([]))}>Verstanden</button>
        </div>
      )}
      <PinnedBanner room={room} />
      {toast && <div className="chat-toast" role="status">{toast}</div>}
      <div className="messages" ref={scroller} onScroll={onScroll}>
        <div className="messages-inner" ref={content}>
          <div className="e2e-note"><Icon.lock /> Nachrichten sind Ende-zu-Ende-verschlüsselt. Nur die Teilnehmenden können sie lesen.</div>
          {rows}
        </div>
      </div>

      <OutboxNote />
      <Composer
        room={room}
        reply={reply}
        editing={editing}
        onDone={() => {
          setReply(null);
          setEditing(null);
          stick.current = true;
        }}
      />

      {menu && (
        <MessageMenu
          room={room}
          menu={menu}
          onClose={() => setMenu(null)}
          onReply={() => {
            setEditing(null);
            setReply(menu.ev);
          }}
          onEdit={() => {
            setReply(null);
            setEditing(menu.ev);
          }}
        />
      )}
      {viewer && (
        <div className="viewer" onClick={() => setViewer(null)}>
          <img src={viewer} alt="" />
          <button className="round-btn glass" aria-label="Schließen"><Icon.close /></button>
        </div>
      )}
      {info && <ChatInfo room={room} onClose={() => setInfo(false)} />}
    </div>
  );
}

function isMessage(ev: MatrixEvent): boolean {
  const t = ev.getType();
  return t === EventType.RoomMessage || t === EventType.RoomMessageEncrypted;
}

// ---- one message -----------------------------------------------------------

function Message({ room, ev, mine, first, last, group, votes, onMenu, onView, onReply }: {
  room: Room; ev: MatrixEvent; mine: boolean; first: boolean; last: boolean; group: boolean; votes: Votes;
  onMenu: (x: number, y: number) => void; onView: (url: string) => void; onReply: () => void;
}) {
  const press = useRef<number>(0);
  // A drag to the right answers the message, the way thumbs expect it.
  const drag = useRef({ x: 0, y: 0, dx: 0, on: false });
  const canReply = Boolean(ev.getId()?.startsWith('$')) && !ev.status && !ev.isRedacted();
  const c = ev.getContent();
  const deleted = ev.isRedacted();
  const media = !deleted && (c.msgtype === 'm.image' || c.msgtype === 'm.video');
  const sender = ev.getSender()!;
  const replyTo = !deleted && ev.replyEventId ? room.findEventById(ev.replyEventId) : undefined;
  const reactions = deleted || !ev.getId()
    ? []
    : room.relations.getChildEventsForEvent(ev.getId()!, RelationType.Annotation, EventType.Reaction)?.getSortedAnnotationsByKey() ?? [];

  return (
    <div className={`msg ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''} ${last ? 'last' : ''}`} data-id={ev.getId()}>
      {group && !mine && <span className="msg-avatar">{last && <Avatar id={sender} name={senderName(room, sender)} mxc={room.getMember(sender)?.getMxcAvatarUrl()} size={28} />}</span>}
      <div className="msg-col">
        <div
          className={`bubble ${media ? 'media' : ''} ${deleted ? 'is-deleted' : ''}`}
          onContextMenu={(e) => {
            e.preventDefault();
            onMenu(e.clientX, e.clientY);
          }}
          onTouchStart={(e) => {
            const t = e.touches[0];
            const { clientX, clientY } = t;
            drag.current = { x: clientX, y: clientY, dx: 0, on: false };
            press.current = window.setTimeout(() => onMenu(clientX, clientY), 420);
          }}
          onTouchMove={(e) => {
            clearTimeout(press.current);
            if (!canReply) return;
            const d = drag.current;
            const dx = e.touches[0].clientX - d.x;
            const dy = e.touches[0].clientY - d.y;
            if (!d.on && dx > 14 && dx > Math.abs(dy) * 1.6) d.on = true;
            if (!d.on) return;
            d.dx = dx;
            e.currentTarget.style.transition = 'none';
            e.currentTarget.style.transform = `translateX(${Math.max(0, Math.min(dx, 84)) * 0.8}px)`;
          }}
          onTouchEnd={(e) => {
            clearTimeout(press.current);
            const d = drag.current;
            if (!d.on) return;
            e.currentTarget.style.transition = 'transform .18s ease-out';
            e.currentTarget.style.transform = '';
            if (d.dx > 58) onReply();
            d.on = false;
          }}
        >
          {group && !mine && first && <span className="msg-sender" style={{ color: colorFor(sender) }}>{senderName(room, sender)}</span>}
          {replyTo && (
            <span className="quote">
              <b>{replyTo.getSender() === me() ? 'Du' : senderName(room, replyTo.getSender()!)}</b>
              <span>{summarize(room, replyTo)}</span>
            </span>
          )}
          <Body room={room} ev={ev} votes={votes} onView={onView} />
          <span className="meta">
            {!deleted && isStarred(ev.getId()) && <span className="starred" title="Gemerkt"><Icon.star /></span>}
            {!deleted && ev.replacingEventId() && <span>bearbeitet</span>}
            {!deleted && expiresAt(ev) > 0 && <span className="burns" title="Diese Nachricht löscht sich selbst"><Icon.timer />{leftOver(expiresAt(ev))}</span>}
            <span>{clock(ev.getTs())}</span>
            {mine && !deleted && <Ticks state={tickState(room, ev)} />}
          </span>
        </div>
        {reactions.length > 0 && (
          <div className="reactions">
            {reactions.map(([key, set]) => {
              const own = [...set].some((r) => r.getSender() === me());
              return (
                <button key={key} className={`reaction ${own ? 'own' : ''}`} onClick={() => void toggleReaction(room, ev, key)}>
                  <span>{key}</span>
                  {set.size > 1 && <b>{set.size}</b>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** How long a self-deleting message still has, in short form. */
function leftOver(at: number): string {
  const left = at - Date.now();
  if (left <= 0) return '0m';
  const min = Math.ceil(left / 60_000);
  if (min < 60) return `${min}m`;
  const h = Math.ceil(min / 60);
  return h < 48 ? `${h}h` : `${Math.ceil(h / 24)}d`;
}

async function toggleReaction(room: Room, ev: MatrixEvent, key: string): Promise<void> {
  const id = ev.getId();
  if (!id) return;
  const rel = room.relations.getChildEventsForEvent(id, RelationType.Annotation, EventType.Reaction);
  const existing = [...(rel?.getRelations() ?? [])].find((r) => r.getSender() === me() && r.getRelation()?.key === key && !r.isRedacted());
  if (existing?.getId()) await mx().redactEvent(room.roomId, existing.getId()!);
  else await mx().sendEvent(room.roomId, EventType.Reaction, { 'm.relates_to': { rel_type: RelationType.Annotation, event_id: id, key } });
  bump();
}

function Body({ room, ev, votes, onView }: { room: Room; ev: MatrixEvent; votes: Votes; onView: (url: string) => void }) {
  if (ev.isRedacted()) return <span className="muted-text">Diese Nachricht wurde gelöscht</span>;
  if (ev.getType() === EventType.RoomMessageEncrypted) {
    return <span className="muted-text">{ev.isDecryptionFailure() ? 'Diese Nachricht kann auf diesem Gerät nicht entschlüsselt werden' : 'Wird entschlüsselt …'}</span>;
  }
  const c = ev.getContent();
  const file = c.file as EncryptedFile | undefined;
  const mimetype = String(c.info?.mimetype ?? '');
  if (file && c.msgtype === 'm.image') return <ImageBody file={file} mimetype={mimetype} w={c.info?.w} h={c.info?.h} onView={onView} />;
  if (file && c.msgtype === 'm.video') return <VideoBody file={file} mimetype={mimetype} />;
  if (file && c.msgtype === 'm.audio') return <AudioBody file={file} mimetype={mimetype} duration={Number(c.info?.duration) || 0} />;
  if (file) return <FileBody file={file} name={String(c.body ?? 'Datei')} size={Number(c.info?.size) || 0} />;
  const poll = pollOf(ev);
  if (poll) return <PollBody room={room} ev={ev} poll={poll} votes={votes} />;
  const place = c.msgtype === 'm.location' ? parseGeo(c.geo_uri) : null;
  if (place) return <LocationBody at={place} />;
  const text = String(c.body ?? '');
  const big = /^(\p{Extended_Pictographic}️?‍?){1,3}$/u.test(text.trim());
  return <span className={`text ${big ? 'big' : ''}`}>{withMentions(room, c['m.mentions']?.user_ids, text)}</span>;
}

/** Names called out with an @ stand out; the one meant for me most of all. */
function withMentions(room: Room, ids: unknown, text: string): ReactNode[] {
  if (!Array.isArray(ids) || ids.length === 0) return linkify(text);
  const names = new Map<string, string>();
  for (const id of ids.slice(0, 50)) names.set(`@${senderName(room, String(id))}`, String(id));
  const escaped = [...names.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return text.split(new RegExp(`(${escaped.join('|')})`, 'g')).flatMap((part, i) =>
    i % 2 ? [<b key={`m${i}`} className={`mention ${names.get(part) === me() ? 'me' : ''}`}>{part}</b>] : linkify(part).map((n, j) => (typeof n === 'string' ? n : <span key={`l${i}-${j}`}>{n}</span>)),
  );
}

/** Plain text only. Links are the one thing that becomes clickable. */
function linkify(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"']+)/g).map((part, i) =>
    i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a> : part,
  );
}

function ImageBody({ file, mimetype, w, h, onView }: { file: EncryptedFile; mimetype: string; w?: number; h?: number; onView: (url: string) => void }) {
  const url = useUrl(() => decryptedUrl(file, mimetype), file.url);
  const ratio = w && h ? `${w} / ${h}` : '4 / 3';
  return (
    <span className="media-box" style={{ aspectRatio: ratio, width: w && h ? Math.min(280, Math.max(140, (260 * w) / h)) : 240 }}>
      {url ? <img src={url} alt="Foto" onClick={() => onView(url)} /> : <span className="spinner" />}
    </span>
  );
}

function VideoBody({ file, mimetype }: { file: EncryptedFile; mimetype: string }) {
  const [want, setWant] = useState(false);
  const url = useUrl(want ? () => decryptedUrl(file, mimetype) : null, want ? file.url : undefined);
  return (
    <span className="media-box" style={{ aspectRatio: '16 / 10', width: 260 }}>
      {url ? <video src={url} controls autoPlay playsInline /> : (
        <button className="video-play" onClick={() => setWant(true)} aria-label="Video laden">{want ? <span className="spinner" /> : <Icon.play />}</button>
      )}
    </span>
  );
}

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function AudioBody({ file, mimetype, duration }: { file: EncryptedFile; mimetype: string; duration: number }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const open = async (): Promise<HTMLAudioElement> => {
    if (audio.current) return audio.current;
    const url = await decryptedUrl(file, mimetype);
    const a = new Audio(url);
    a.ontimeupdate = () => setPos(a.currentTime * 1000);
    a.onended = () => {
      setPlaying(false);
      setPos(0);
    };
    audio.current = a;
    // The bars are the real loudness of this recording, read once from the
    // decrypted copy that is already in memory for playback.
    void readPeaks(url).then(setPeaks, () => setPeaks(null));
    return a;
  };

  const toggle = async () => {
    const a = await open();
    if (a.paused) {
      await a.play().catch(() => {});
      setPlaying(!a.paused);
    } else {
      a.pause();
      setPlaying(false);
    }
  };

  const total = duration || (audio.current && isFinite(audio.current.duration) ? audio.current.duration * 1000 : 0);
  const done = total ? Math.min(1, pos / total) : 0;
  const bars = peaks ?? FLAT;

  const seek = async (e: React.MouseEvent<HTMLSpanElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const a = await open();
    if (isFinite(a.duration)) {
      a.currentTime = a.duration * at;
      setPos(a.currentTime * 1000);
    }
  };

  return (
    <span className="audio">
      <button className="audio-btn" onClick={() => void toggle()} aria-label={playing ? 'Pause' : 'Abspielen'}>{playing ? <Icon.pause /> : <Icon.play />}</button>
      <span className={`wave ${peaks ? '' : 'flat'}`} onClick={(e) => void seek(e)} role="presentation">
        {bars.map((h, i) => (
          <i key={i} className={i / bars.length < done ? 'on' : ''} style={{ height: `${Math.round(14 + h * 86)}%` }} />
        ))}
      </span>
      <span className="audio-time">{mmss(playing || pos ? pos : total)}</span>
    </span>
  );
}

/** Equal bars until the real shape of the recording is known. */
const FLAT = Array.from({ length: 34 }, () => 0.28);

/** The loudness of a recording, boiled down to one value per bar. */
async function readPeaks(url: string, count = 34): Promise<number[]> {
  const Ctx: typeof AudioContext = (window as any).AudioContext ?? (window as any).webkitAudioContext;
  if (!Ctx) throw new Error('no audio support');
  const bytes = await (await fetch(url)).arrayBuffer();
  const ctx = new Ctx();
  try {
    const buffer = await ctx.decodeAudioData(bytes);
    const data = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / count));
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      let sum = 0;
      const from = i * step;
      const to = Math.min(data.length, from + step);
      for (let j = from; j < to; j++) sum += data[j] * data[j];
      out.push(Math.sqrt(sum / Math.max(1, to - from)));
    }
    const top = Math.max(...out, 0.0001);
    return out.map((v) => Math.min(1, v / top));
  } finally {
    void ctx.close().catch(() => {});
  }
}

function FileBody({ file, name, size }: { file: EncryptedFile; name: string; size: number }) {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const url = await decryptedUrl(file, 'application/octet-stream');
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
    } finally {
      setBusy(false);
    }
  };
  const kb = size / 1024;
  return (
    <button className="file" onClick={() => void save()}>
      <span className="file-icon">{busy ? <span className="spinner" /> : <Icon.file />}</span>
      <span className="row-text">
        <span className="row-title">{name}</span>
        <span className="row-detail">{kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`}</span>
      </span>
    </button>
  );
}

// ---- long-press menu -------------------------------------------------------

function MessageMenu({ room, menu, onClose, onReply, onEdit }: { room: Room; menu: Menu; onClose: () => void; onReply: () => void; onEdit: () => void }) {
  const { ev } = menu;
  const [more, setMore] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [readBy, setReadBy] = useState(false);
  const mine = ev.getSender() === me();
  const c = ev.getContent();
  const sent = Boolean(ev.getId()?.startsWith('$')) && !ev.status;
  const failed = ev.status === EventStatus.NOT_SENT;
  const isPoll = Boolean(c[POLL_FIELD]);
  const isText = ev.getType() === EventType.RoomMessage && (c.msgtype === 'm.text' || !c.msgtype) && !ev.isRedacted() && !isPoll;
  const live = sent && !ev.isRedacted();
  const pinnedHere = pinnedMessage(room) === ev.getId();
  // In a group, admins may remove anyone's message; in a one-to-one chat only your own.
  const canDelete = sent && !ev.isRedacted() && (mine || (!dmPartner(room) && room.currentState.maySendRedactionForEvent(ev, me())));
  const run = (f: () => unknown) => () => {
    onClose();
    void Promise.resolve(f()).catch((e) => console.warn(e));
  };
  if (more) {
    return (
      <Sheet title="Reaktion" onClose={onClose}>
        <EmojiPicker onPick={(k) => run(() => toggleReaction(room, ev, k))()} />
      </Sheet>
    );
  }
  if (forwarding) return <ForwardSheet from={room} ev={ev} onClose={onClose} />;
  if (readBy) return <ReadBySheet room={room} ev={ev} onClose={onClose} />;
  const left = Math.min(Math.max(12, menu.x - 130), window.innerWidth - 302);
  const top = Math.max(12, Math.min(menu.y - 60, window.innerHeight - 480));
  return (
    <div className="menu-backdrop" onClick={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <div className="menu-wrap" style={{ left, top }} onClick={(e) => e.stopPropagation()}>
        {sent && !ev.isRedacted() && (
          <div className="menu-reactions glass">
            {QUICK.map((k) => <button key={k} onClick={run(() => toggleReaction(room, ev, k))}>{k}</button>)}
            <button className="more" aria-label="Weitere Reaktionen" onClick={() => setMore(true)}><Icon.plus /></button>
          </div>
        )}
        <div className="menu glass" role="menu">
          {sent && !ev.isRedacted() && <button role="menuitem" onClick={run(onReply)}>Antworten</button>}
          {live && !isPoll && <button role="menuitem" onClick={() => setForwarding(true)}>Weiterleiten</button>}
          {live && <button role="menuitem" onClick={run(() => toggleStar(room, ev))}>{isStarred(ev.getId()) ? 'Nicht mehr merken' : 'Merken'}</button>}
          {live && mayPin(room) && <button role="menuitem" onClick={run(() => pinMessage(room, pinnedHere ? null : ev.getId()!))}>{pinnedHere ? 'Nicht mehr anpinnen' : 'Im Chat anpinnen'}</button>}
          {live && mine && !dmPartner(room) && <button role="menuitem" onClick={() => setReadBy(true)}>Gelesen von …</button>}
          {isText && <button role="menuitem" onClick={run(() => navigator.clipboard?.writeText(String(c.body ?? '')))}>Kopieren</button>}
          {isText && mine && sent && <button role="menuitem" onClick={run(onEdit)}>Bearbeiten</button>}
          {failed && <button role="menuitem" onClick={run(() => mx().resendEvent(ev, room))}>Erneut senden</button>}
          {failed && <button role="menuitem" className="danger" onClick={run(() => (mx().cancelPendingEvent(ev), bump()))}>Verwerfen</button>}
          {canDelete && <button role="menuitem" className="danger" onClick={run(() => mx().redactEvent(room.roomId, ev.getId()!))}>Für alle löschen</button>}
        </div>
      </div>
    </div>
  );
}

/** Send a copy of one message to another chat. Nothing of the original travels with it. */
function ForwardSheet({ from, ev, onClose }: { from: Room; ev: MatrixEvent; onClose: () => void }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const rooms = mx().getRooms()
    .filter((r) => r.getMyMembership() === 'join' && r.roomId !== from.roomId)
    .sort((a, b) => (b.getLastActiveTimestamp() ?? 0) - (a.getLastActiveTimestamp() ?? 0));

  const forward = async (to: Room) => {
    setBusy(to.roomId);
    setError('');
    const c = { ...ev.getContent() } as Record<string, unknown>;
    delete c['m.relates_to'];
    delete c['m.new_content'];
    delete c[EXPIRE_FIELD];
    const ttl = expireMs(to);
    if (ttl > 0) c[EXPIRE_FIELD] = ttl;
    try {
      await mx().sendMessage(to.roomId, c as any);
      onClose();
      openChat(to.roomId);
    } catch {
      setError('Das hat nicht geklappt.');
      setBusy('');
    }
  };

  return (
    <Sheet title="Weiterleiten" onClose={onClose}>
      <p className="lead">Eine Kopie geht in den gewählten Chat. Dort steht nicht, woher sie kommt.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="group">
        {rooms.length === 0 && <p className="hint">Du hast noch keinen anderen Chat.</p>}
        {rooms.map((r) => {
          const a = roomAvatar(r);
          return (
            <button key={r.roomId} className="row" disabled={Boolean(busy)} onClick={() => void forward(r)}>
              <Avatar id={a.id} name={r.name} mxc={a.mxc} size={38} />
              <span className="row-text"><span className="row-title">{r.name}</span></span>
              {busy === r.roomId && <span className="spinner" />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

// ---- files picked without a connection --------------------------------------
// A file has to be uploaded before it can be sent. Picked without a line, it is
// kept here and goes out by itself once the connection is back. It lives in
// this open page only: closing the app before then loses it.

type Parked = { roomId: string; blob: Blob; name: string; extra?: Record<string, unknown>; patchInfo?: Record<string, unknown> };
const parked: Parked[] = [];
let flushing = false;

async function deliverFile(room: Room, p: Omit<Parked, 'roomId'>): Promise<void> {
  const content = await uploadEncrypted(p.blob, p.name, p.extra);
  if (p.patchInfo) Object.assign(content.info as object, p.patchInfo);
  const ttl = expireMs(room);
  if (ttl > 0) (content as Record<string, unknown>)[EXPIRE_FIELD] = ttl;
  await mx().sendMessage(room.roomId, content as any);
}

async function flushParked(): Promise<void> {
  if (flushing || parked.length === 0 || offline()) return;
  flushing = true;
  try {
    while (parked.length > 0) {
      const next = parked[0];
      const room = app.client ? mx().getRoom(next.roomId) : null;
      if (room) await deliverFile(room, next);
      parked.shift();
      bump();
    }
  } catch {
    // Still no luck: it stays first in line for the next attempt.
  } finally {
    flushing = false;
  }
}

window.addEventListener('online', () => void flushParked());
window.setInterval(() => void flushParked(), 8000);

// ---- composer --------------------------------------------------------------

function Composer({ room, reply, editing, onDone }: { room: Room; reply: MatrixEvent | null; editing: MatrixEvent | null; onDone: () => void }) {
  const [text, setText] = useState(() => drafts.get(room.roomId) ?? '');
  const [uploads, setUploads] = useState(0);
  const [pending, setPending] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState<{ since: number } | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attach, setAttach] = useState<false | 'menu' | 'poll' | 'place'>(false);
  const [locating, setLocating] = useState(false);
  const [caret, setCaret] = useState(0);
  // People called by name in the text being written: "@Name" → who is meant.
  const called = useRef(new Map<string, string>());
  const wantCaret = useRef<number | null>(null);
  const [, tick] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  const rec = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[] } | null>(null);

  useEffect(() => {
    if (editing) setText(String(editing.getContent().body ?? ''));
    if (editing || reply) area.current?.focus();
  }, [editing, reply]);

  useEffect(() => {
    drafts.set(room.roomId, editing ? '' : text);
    const el = area.current;
    if (el && wantCaret.current !== null) {
      el.focus();
      el.setSelectionRange(wantCaret.current, wantCaret.current);
      wantCaret.current = null;
    }
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    }
  }, [text, editing, room.roomId]);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [recording]);

  useEffect(() => () => {
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    void mx().sendTyping(room.roomId, false, 0).catch(() => {});
  }, [room.roomId]);

  const typingNow = (value: string) => {
    const now = Date.now();
    if (value && now - lastTyping.current > 4000) {
      lastTyping.current = now;
      void mx().sendTyping(room.roomId, true, 6000).catch(() => {});
    }
  };

  const send = () => {
    const body = text.trim();
    if (!body) return;
    let content: Record<string, unknown> = { msgtype: 'm.text', body };
    if (editing) {
      if (body === editing.getContent().body) {
        setText('');
        onDone();
        return;
      }
      content = {
        msgtype: 'm.text',
        body: `* ${body}`,
        'm.new_content': { msgtype: 'm.text', body },
        'm.relates_to': { rel_type: RelationType.Replace, event_id: editing.getId() },
      };
    } else if (reply) {
      content['m.relates_to'] = { 'm.in_reply_to': { event_id: reply.getId() } };
    }
    const meant = [...called.current].filter(([name]) => body.includes(name)).map(([, id]) => id);
    if (meant.length > 0 && !editing) content['m.mentions'] = { user_ids: [...new Set(meant)] };
    called.current.clear();
    const ttl = expireMs(room);
    if (ttl > 0 && !editing) content[EXPIRE_FIELD] = ttl;
    setText('');
    onDone();
    lastTyping.current = 0;
    void mx().sendTyping(room.roomId, false, 0).catch(() => {});
    void mx().sendMessage(room.roomId, content as any).catch(() => bump());
  };

  const sendFile = async (blob: Blob, name: string, extra?: Record<string, unknown>, patchInfo?: Record<string, unknown>) => {
    // Without a line the file is kept and goes out by itself later.
    if (offline()) {
      parked.push({ roomId: room.roomId, blob, name, extra, patchInfo });
      setError('');
      onDone();
      bump();
      return;
    }
    setUploads((n) => n + 1);
    setError('');
    try {
      onDone();
      await deliverFile(room, { blob, name, extra, patchInfo });
    } catch (e) {
      setError(e instanceof Error && /50 MB|Foto/.test(e.message) ? e.message : 'Senden fehlgeschlagen. Versuch es nochmal.');
    } finally {
      setUploads((n) => n - 1);
    }
  };

  const startRecording = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start();
      rec.current = { recorder, stream, chunks };
      setRecording({ since: Date.now() });
    } catch {
      setError('Kein Zugriff auf das Mikrofon.');
    }
  };

  const stopRecording = (keep: boolean) => {
    const cur = rec.current;
    const since = recording?.since ?? Date.now();
    rec.current = null;
    setRecording(null);
    if (!cur) return;
    cur.recorder.onstop = () => {
      cur.stream.getTracks().forEach((t) => t.stop());
      const duration = Date.now() - since;
      if (!keep || duration < 600) return;
      const type = (cur.recorder.mimeType || 'audio/webm').split(';')[0];
      void sendFile(new Blob(cur.chunks, { type }), 'Sprachnachricht', { 'org.matrix.msc3245.voice': {} }, { duration });
    };
    cur.recorder.stop();
  };

  const insertEmoji = (emoji: string) => {
    const el = area.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    setText(text.slice(0, at[0]) + emoji + text.slice(at[1]));
    requestAnimationFrame(() => el?.setSelectionRange(at[0] + emoji.length, at[0] + emoji.length));
  };

  const sendExtra = (content: Record<string, unknown>) => {
    const ttl = expireMs(room);
    if (ttl > 0) content[EXPIRE_FIELD] = ttl;
    setAttach(false);
    onDone();
    void mx().sendMessage(room.roomId, content as any).catch(() => bump());
  };

  const sendPoll = (poll: Poll) =>
    sendExtra({ msgtype: 'm.text', body: `Umfrage: ${poll.question}\n${poll.options.map((o) => `• ${o.text}`).join('\n')}`, [POLL_FIELD]: poll });

  const sendPlace = async () => {
    setLocating(true);
    setError('');
    try {
      const at = await whereAmI();
      sendExtra({ msgtype: 'm.location', body: 'Standort', geo_uri: `geo:${at.lat.toFixed(6)},${at.lon.toFixed(6)}` });
    } catch {
      setAttach(false);
      setError('Der Standort ist nicht verfügbar. Erlaube ihn für diese App in den Einstellungen deines Geräts.');
    } finally {
      setLocating(false);
    }
  };

  // In a group, typing "@" offers the members by name.
  const group = dmPartner(room) === null;
  const asking = group && !editing ? /(^|\s)@([^\s@]{0,30})$/.exec(text.slice(0, caret)) : null;
  const offers = asking
    ? room.getJoinedMembers().filter((m) => m.userId !== me() && m.name.toLowerCase().includes(asking[2].toLowerCase())).slice(0, 6)
    : [];
  const call = (userId: string, name: string) => {
    const from = caret - asking![2].length - 1;
    const tag = `@${name}`;
    called.current.set(tag, userId);
    const next = `${text.slice(0, from)}${tag} ${text.slice(caret)}`;
    setText(next);
    const at = from + tag.length + 1;
    setCaret(at);
    wantCaret.current = at;
  };

  const waitingFiles = parked.filter((f) => f.roomId === room.roomId).length;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const context = editing ?? reply;

  return (
    <>
    {pending.length > 0 && (
      <AttachSheet
        files={pending}
        onClose={() => setPending([])}
        onSend={(list) => {
          setPending([]);
          for (const f of list) void sendFile(f, f.name);
        }}
      />
    )}
    {attach === 'poll' && <PollSheet onClose={() => setAttach(false)} onSend={sendPoll} />}
    {attach === 'place' && (
      <Sheet title="Standort senden" onClose={() => setAttach(false)}>
        <p className="lead">
          Es geht genau ein Punkt in diesen Chat: wo du jetzt gerade bist. Danach wird nichts weiter verfolgt, es gibt keinen Live-Standort.
          Der Punkt ist verschlüsselt wie jede Nachricht.
        </p>
        <button className="primary" disabled={locating} onClick={() => void sendPlace()}>{locating ? 'Standort wird bestimmt …' : 'Jetzt senden'}</button>
        <p className="hint">Wer später auf „In Karten öffnen“ tippt, ruft eine Karte im Internet auf. Der Kartenanbieter erfährt dann die Stelle, aber nicht, von wem sie kommt.</p>
      </Sheet>
    )}
    <footer className="composer glass">
      {offers.length > 0 && (
        <div className="mention-list" role="listbox" aria-label="Person erwähnen">
          {offers.map((m) => (
            <button key={m.userId} role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => call(m.userId, m.name)}>
              <Avatar id={m.userId} name={m.name} mxc={m.getMxcAvatarUrl()} size={28} />
              <span>{m.name}</span>
            </button>
          ))}
        </div>
      )}
      {attach === 'menu' && (
        <div className="attach-menu" role="menu">
          <button role="menuitem" onClick={() => { setAttach(false); picker.current?.click(); }}><Icon.file /><span>Foto oder Datei</span></button>
          <button role="menuitem" onClick={() => setAttach('poll')}><Icon.poll /><span>Umfrage</span></button>
          <button role="menuitem" onClick={() => setAttach('place')}><Icon.place /><span>Standort</span></button>
        </div>
      )}
      {waitingFiles > 0 && (
        <div className="composer-note">
          {waitingFiles === 1 ? '1 Datei wartet' : `${waitingFiles} Dateien warten`} auf die Verbindung und {waitingFiles === 1 ? 'geht' : 'gehen'} dann von selbst raus. Lass die App so lange offen.
        </div>
      )}
      {context && (
        <div className="composer-context">
          <span className="quote">
            <b>{editing ? 'Nachricht bearbeiten' : context.getSender() === me() ? 'Du' : senderName(room, context.getSender()!)}</b>
            <span>{summarize(room, context)}</span>
          </span>
          <button className="round-btn small" aria-label="Abbrechen" onClick={() => { if (editing) setText(''); onDone(); }}><Icon.close /></button>
        </div>
      )}
      {(uploads > 0 || error) && <div className={`composer-note ${error ? 'error' : ''}`}>{error || 'Wird verschlüsselt und gesendet …'}</div>}
      {recording ? (
        <div className="composer-row">
          <button className="round-btn danger" aria-label="Aufnahme verwerfen" onClick={() => stopRecording(false)}><Icon.trash /></button>
          <div className="recording"><i /> Aufnahme {mmss(Date.now() - recording.since)}</div>
          <button className="round-btn send" aria-label="Sprachnachricht senden" onClick={() => stopRecording(true)}><Icon.send /></button>
        </div>
      ) : (
        <div className="composer-row">
          <button className={`round-btn ${attach === 'menu' ? 'tinted' : ''}`} aria-label="Anhängen" aria-expanded={attach === 'menu'} onClick={() => setAttach(attach === 'menu' ? false : 'menu')}><Icon.plus /></button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              if (picked.length) setPending((cur) => [...cur, ...picked]);
              e.target.value = '';
            }}
          />
          <textarea
            ref={area}
            rows={1}
            value={text}
            placeholder="Nachricht"
            aria-label="Nachricht"
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart ?? e.target.value.length);
              typingNow(e.target.value);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className={`round-btn ${emojiOpen ? 'tinted' : ''}`} aria-label="Emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(!emojiOpen)}><Icon.smile /></button>
          {text.trim() ? (
            <button className="round-btn send" aria-label="Senden" onMouseDown={(e) => e.preventDefault()} onClick={() => { send(); setEmojiOpen(false); }}><Icon.send /></button>
          ) : (
            <button className="round-btn" aria-label="Sprachnachricht aufnehmen" onClick={() => void startRecording()}><Icon.mic /></button>
          )}
        </div>
      )}
      {emojiOpen && !recording && <div className="composer-emoji"><EmojiPicker onPick={insertEmoji} /></div>}
    </footer>
    </>
  );
}

/** What you picked, before it goes out. Nothing is uploaded until you send. */
function AttachSheet({ files, onClose, onSend }: { files: File[]; onClose: () => void; onSend: (files: File[]) => void }) {
  const [list, setList] = useState(files);
  useEffect(() => setList(files), [files]);
  const urls = useRef(new Map<File, string>());
  useEffect(() => {
    const map = urls.current;
    return () => {
      for (const u of map.values()) URL.revokeObjectURL(u);
      map.clear();
    };
  }, []);
  const preview = (f: File): string | null => {
    if (!f.type.startsWith('image/')) return null;
    let u = urls.current.get(f);
    if (!u) {
      u = URL.createObjectURL(f);
      urls.current.set(f, u);
    }
    return u;
  };
  const mb = list.reduce((n, f) => n + f.size, 0) / 1024 / 1024;

  return (
    <Sheet title={list.length === 1 ? 'Senden?' : `${list.length} Dateien senden?`} onClose={onClose}>
      <p className="lead">Erst beim Senden wird verschlüsselt und hochgeladen. Vorher sieht das niemand außer dir.</p>
      <div className="attach-grid">
        {list.map((f, i) => {
          const url = preview(f);
          return (
            <figure key={i} className="attach">
              {url ? <img src={url} alt="" /> : <span className="attach-file"><Icon.file /></span>}
              <figcaption>{f.name}</figcaption>
              <button className="attach-x" aria-label={`${f.name} entfernen`} onClick={() => setList(list.filter((_, j) => j !== i))}><Icon.close /></button>
            </figure>
          );
        })}
      </div>
      <p className="hint">Zusammen {mb < 0.1 ? '<0,1' : mb.toFixed(1)} MB.</p>
      <button className="primary" disabled={list.length === 0} onClick={() => onSend(list)}>Senden</button>
    </Sheet>
  );
}

/**
 * Written without a connection, a message stays in the chat and goes out by
 * itself later. This line says so, so nobody retypes it.
 */
function OutboxNote() {
  useApp();
  const n = waitingCount();
  if (n === 0) return null;
  return (
    <div className="outbox" role="status">
      <Icon.timer />
      {offline() ? 'Keine Verbindung. ' : 'Server nicht erreichbar. '}
      {n === 1 ? 'Deine Nachricht geht raus, sobald es wieder klappt.' : `${n} Nachrichten gehen raus, sobald es wieder klappt.`}
    </div>
  );
}

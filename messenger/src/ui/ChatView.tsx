import { tick } from '../haptic';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Direction, EventStatus, EventType, RelationType, type MatrixEvent, type Room } from 'matrix-js-sdk';
import { EXPIRE_FIELD, acceptIdentity, activityOf, app, bump, loadUntil, mayPin, pinMessage, pinnedMessage, whereAmI, changedIdentities, clock, dayLabel, dmPartner, expireMs, expiresAt, isVisibleEvent, markRead, me, mx, indexLoaded, offline, presenceLine, startCall, useApp, waitingCount, isNotes } from '../mx';
import { decryptedUrl, thumbOf, uploadEncrypted, useUrl, type EncryptedFile } from '../media';
import { Avatar, Icon, Row, Ticks, Toggle, colorFor } from './bits';
import { roomAvatar, senderName, summarize, systemLine, tickState } from './ChatList';
import { closeChat, openChat } from './App';
import { ChatInfo } from './Info';
import { ActivityLine } from './Activity';
import { EmojiPicker } from './Emoji';
import { Sheet } from './bits';
import { ONCE_FIELD, POLL_FIELD, type Poll } from '../shared';
import { hasPin, updateVault, vault } from '../vault';
import { backdropVars, chatBackdrop } from '../backdrop';
import { CONTACT_FIELD, ContactBody, ContactSheet, LaterNote, LaterSheet, PaintSheet, Viewer, styled, type Shown } from './More';
import { ChatGate, LocationBody, OnceBody, onceUsed, PinnedBanner, PollBody, PollSheet, ReadBySheet, chatNeedsCode, collectVotes, isStarred, parseGeo, pollOf, toggleStar, type Votes } from './Extras';

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const drafts = new Map<string, string>();
let draftsLoaded = false;
/** Half-written messages survive closing the app; they are kept with everything else that is locked on the device. */
function loadDrafts(): void {
  if (draftsLoaded) return;
  draftsLoaded = true;
  for (const [roomId, text] of Object.entries(vault().drafts ?? {})) if (!drafts.has(roomId)) drafts.set(roomId, text);
}
function keepDrafts(): void {
  const now: Record<string, string> = {};
  // Only with an app code is this storage locked. Without one, nothing written by hand is left lying on the device.
  if (hasPin()) for (const [roomId, text] of drafts) if (text.trim()) now[roomId] = text.slice(0, 4000);
  if (JSON.stringify(now) !== JSON.stringify(vault().drafts ?? {})) void updateVault({ drafts: now }).catch(() => {});
}

/** What was typed into a chat and not sent yet. Lives in this open page only. */
export const draftOf = (roomId: string): string => (loadDrafts(), (drafts.get(roomId) ?? '').trim());

const CAPTION = 'de.kimbo.caption';

type Menu = { ev: MatrixEvent; x: number; y: number; info?: boolean };

/**
 * How many messages are drawn at once. A chat with thousands of messages would
 * otherwise build thousands of bubbles on every update and crawl. Scrolling up
 * hands out the next batch before the server is asked for older ones.
 */
const PAGE = 120;

export function ChatView({ room }: { room: Room }) {
  useApp();
  // A chat with its own lock shows nothing until the code is entered again.
  if (chatNeedsCode(room.roomId)) return <ChatGate room={room} />;
  return <OpenChat room={room} />;
}

function OpenChat({ room }: { room: Room }) {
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
  const [viewer, setViewer] = useState<Shown | null>(null);
  // Scrolled up: a button leads back down and counts what arrived meanwhile.
  const [away, setAway] = useState(false);
  const leftAt = useRef('');
  const [toast, setToast] = useState('');
  // Several messages ticked at once, to forward, keep or delete them together.
  const [picked, setPicked] = useState<string[] | null>(null);
  const [forwardMany, setForwardMany] = useState(false);
  const [sure, setSure] = useState(false);
  const own = chatBackdrop(room.roomId);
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
    const far = fromBottom.current - el.clientHeight > 320;
    if (far !== away) {
      if (far) leftAt.current = lastKey ?? '';
      setAway(far);
    }
    if (el.scrollTop < 160) void loadOlder();
  };

  const typing = room.currentState.getMembers().filter((m) => m.typing && m.userId !== me());
  const subtitle = typing.length
    ? partner
      ? 'schreibt …'
      : `${typing.map((m) => m.name).join(', ')} schreibt …`
    : partner
      ? presenceLine(partner)
      : isNotes(room)
        ? 'Nur für dich'
        : `${room.getJoinedMemberCount()} Mitglieder`;
  const av = roomAvatar(room);

  const rows: ReactNode[] = [];
  // Photos sent together are drawn as one block of tiles.
  let album: { id: string; mine: boolean; key: string; nodes: ReactNode[]; caption: string } | null = null;
  const flush = () => {
    if (!album) return;
    const a = album;
    album = null;
    if (a.nodes.length < 2) return void rows.push(...a.nodes);
    rows.push(
      <div className={`album ${a.mine ? 'mine' : 'theirs'} ${!partner && !a.mine ? 'in-group' : ''} n${Math.min(a.nodes.length, 5)}`} key={`al${a.key}`}>
        <div className="album-grid">{a.nodes}</div>
        {a.caption && <div className="album-caption">{a.caption}</div>}
      </div>,
    );
  };
  events.forEach((ev, i) => {
    const prev = events[i - 1];
    const next = events[i + 1];
    const newDay = !prev || dayLabel(prev.getTs()) !== dayLabel(ev.getTs());
    if (newDay) flush();
    if (newDay) rows.push(<div className="day" key={`d${ev.getTs()}`}><span>{dayLabel(ev.getTs())}</span></div>);
    const key = ev.getTxnId() ?? ev.getId()!;
    if (!isMessage(ev)) {
      flush();
      const line = systemLine(room, ev);
      if (line) rows.push(<div className="sys" key={key}><span>{line}</span></div>);
      return;
    }
    if (newFrom && ev.getId() === newFrom) flush();
    if (newFrom && ev.getId() === newFrom) rows.push(<div className="new-line" key="new"><span>Neue Nachrichten</span></div>);
    const mine = ev.getSender() === me();
    const first = newDay || !prev || !isMessage(prev) || prev.getSender() !== ev.getSender();
    const lastOfRun = !next || !isMessage(next) || next.getSender() !== ev.getSender() || dayLabel(next.getTs()) !== dayLabel(ev.getTs());
    const albumId = !ev.isRedacted() && ev.getContent().msgtype === 'm.image' && typeof ev.getContent()[ALBUM] === 'string' ? `${ev.getSender()}/${ev.getContent()[ALBUM]}` : '';
    if (!albumId || album?.id !== albumId) flush();
    if (albumId && !album) album = { id: albumId, mine, key, nodes: [], caption: '' };
    if (album && ev.getContent()[CAPTION]) album.caption = String(ev.getContent()[CAPTION]);
    (album ? album.nodes : rows).push(
      <Message
        key={key}
        room={room}
        ev={ev}
        mine={mine}
        first={first}
        last={lastOfRun}
        group={!partner}
        votes={votes}
        picking={picked !== null}
        selected={Boolean(picked?.includes(ev.getId() ?? ''))}
        onPick={() => {
          const id = ev.getId();
          if (!id?.startsWith('$') || ev.isRedacted()) return;
          setSure(false);
          setPicked((cur) => (cur?.includes(id) ? cur.filter((x) => x !== id) : [...(cur ?? []), id]));
        }}
        onMenu={(x, y, info) => setMenu({ ev, x, y, info })}
        onView={(url) => setViewer({ url, id: ev.getId() ?? undefined, once: Boolean(ev.getContent()[ONCE_FIELD]) || onceUsed(ev.getId()) })}
        onReply={() => {
          setEditing(null);
          setReply(ev);
        }}
      />,
    );
  });

  flush();

  // What came in from others since the view left the bottom.
  const leftIndex = away ? events.findIndex((ev) => (ev.getId() ?? ev.getTxnId()) === leftAt.current) : -1;
  const fresh = leftIndex < 0 ? 0 : events.slice(leftIndex + 1).filter((ev) => isMessage(ev) && ev.getSender() !== me()).length;

  const chosen = (picked ?? []).map((id) => room.findEventById(id)).filter((ev): ev is MatrixEvent => Boolean(ev) && !ev!.isRedacted());
  const mayDeleteAll = chosen.length > 0 && chosen.every((ev) => ev.getSender() === me() || (!partner && room.currentState.maySendRedactionForEvent(ev, me())));
  const endPicking = () => {
    setPicked(null);
    setSure(false);
  };

  return (
    <div className="chat" style={own ? (backdropVars(own) as React.CSSProperties) : undefined}>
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

      {away && picked === null && (
        <button
          className="to-bottom glass"
          aria-label={fresh > 0 ? `${fresh} neue Nachrichten, nach unten` : 'Nach unten'}
          onClick={() => {
            stick.current = true;
            scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
          }}
        >
          <Icon.chevron />
          {fresh > 0 && <b className="badge">{fresh > 99 ? '99+' : fresh}</b>}
        </button>
      )}
      <OutboxNote />
      {picked !== null ? (
        <footer className="select-bar glass">
          <button className="round-btn" aria-label="Auswahl beenden" onClick={endPicking}><Icon.close /></button>
          <b>{chosen.length} gewählt</b>
          <button className="link" disabled={chosen.length === 0} onClick={() => void (async () => { for (const ev of chosen) if (!isStarred(ev.getId())) await toggleStar(room, ev); endPicking(); })()}>Merken</button>
          <button className="link" disabled={chosen.length === 0} onClick={() => setForwardMany(true)}>Weiterleiten</button>
          <button
            className="link danger"
            disabled={!mayDeleteAll}
            onClick={() => {
              if (!sure) return setSure(true);
              for (const ev of chosen) void mx().redactEvent(room.roomId, ev.getId()!).catch(() => {});
              endPicking();
            }}
          >
            {sure ? 'Wirklich?' : 'Löschen'}
          </button>
        </footer>
      ) : (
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
      )}
      {forwardMany && <ForwardSheet from={room} evs={chosen.filter((ev) => !ev.getContent()[POLL_FIELD] && !ev.getContent()[ONCE_FIELD])} onClose={() => (setForwardMany(false), endPicking())} />}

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
          onSelect={() => setPicked([menu.ev.getId()!])}
        />
      )}
      {viewer && <Viewer room={room} shown={viewer} onClose={() => setViewer(null)} />}
      {info && <ChatInfo room={room} onClose={() => setInfo(false)} />}
    </div>
  );
}

function isMessage(ev: MatrixEvent): boolean {
  const t = ev.getType();
  return t === EventType.RoomMessage || t === EventType.RoomMessageEncrypted;
}

// ---- one message -----------------------------------------------------------

function Message({ room, ev, mine, first, last, group, votes, picking, selected, onPick, onMenu, onView, onReply }: {
  room: Room; ev: MatrixEvent; mine: boolean; first: boolean; last: boolean; group: boolean; votes: Votes;
  picking: boolean; selected: boolean; onPick: () => void;
  onMenu: (x: number, y: number, info?: boolean) => void; onView: (url: string) => void; onReply: () => void;
}) {
  const press = useRef<number>(0);
  // A drag to the right answers the message, the way thumbs expect it.
  const drag = useRef({ x: 0, y: 0, dx: 0, on: false, armed: false });
  const canReply = Boolean(ev.getId()?.startsWith('$')) && !ev.status && !ev.isRedacted();
  // Two quick taps leave a heart.
  const tapped = useRef(0);
  const hearted = useRef(0);
  const [burst, setBurst] = useState(false);
  const heart = () => {
    if (!canReply || picking || Date.now() - hearted.current < 600) return;
    hearted.current = Date.now();
    const mineAlready = reactionsOf(room, ev).some(([key, set]) => key === '❤️' && [...set].some((r) => r.getSender() === me()));
    if (!mineAlready) void toggleReaction(room, ev, '❤️');
    setBurst(true);
    setTimeout(() => setBurst(false), 700);
  };
  const c = ev.getContent();
  const deleted = ev.isRedacted();
  const media = !deleted && (c.msgtype === 'm.image' || c.msgtype === 'm.video') && !c[ONCE_FIELD] && !c[CAPTION];
  const isSticker = media && c.msgtype === 'm.image' && Boolean(c[STICKER]);
  const sender = ev.getSender()!;
  const replyTo = !deleted && ev.replyEventId ? room.findEventById(ev.replyEventId) : undefined;
  const reactions = deleted ? [] : reactionsOf(room, ev);

  return (
    <div
      className={`msg ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''} ${last ? 'last' : ''} ${picking ? 'picking' : ''} ${selected ? 'selected' : ''}`}
      data-id={ev.getId()}
      onClickCapture={picking ? (e) => { e.stopPropagation(); e.preventDefault(); onPick(); } : undefined}
    >
      {picking && <span className={`pick ${selected ? 'on' : ''}`}><Icon.check /></span>}
      {group && !mine && <span className="msg-avatar">{last && <Avatar id={sender} name={senderName(room, sender)} mxc={room.getMember(sender)?.getMxcAvatarUrl()} size={28} />}</span>}
      <div className="msg-col">
        <span className="pull-hint reply" aria-hidden="true"><Icon.reply /></span>
        <span className="pull-hint info" aria-hidden="true"><Icon.info /></span>
        <div
          className={`bubble ${media ? 'media' : ''} ${isSticker ? 'sticker' : ''} ${deleted ? 'is-deleted' : ''}`}
          onContextMenu={(e) => {
            e.preventDefault();
            if (!picking) onMenu(e.clientX, e.clientY);
          }}
          onDoubleClick={heart}
          onTouchStart={(e) => {
            if (picking) return;
            const t = e.touches[0];
            const { clientX, clientY } = t;
            drag.current = { x: clientX, y: clientY, dx: 0, on: false, armed: false };
            press.current = window.setTimeout(() => (tick(), onMenu(clientX, clientY)), 420);
          }}
          onTouchMove={(e) => {
            const d = drag.current;
            const dx = e.touches[0].clientX - d.x;
            const dy = e.touches[0].clientY - d.y;
            // A resting finger always trembles a little. Only a real move ends the long press.
            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(press.current);
            if (!canReply || picking) return;
            if (!d.on && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) d.on = true;
            if (!d.on) return;
            d.dx = dx;
            const el = e.currentTarget;
            // The bubble follows the finger and gets heavier the further it goes, like a rubber band.
            // Past the mark it catches and holds there; it lets go again only a good bit further back.
            const armed = Math.abs(dx) > (d.armed ? 40 : 58);
            const move = armed ? Math.sign(dx) * 64 : Math.sign(dx) * 92 * (1 - Math.exp(-Math.abs(dx) / 82));
            // To the right: answer. To the left: when it was sent and read.
            el.style.transition = armed !== d.armed ? 'transform .16s cubic-bezier(.3, 1.5, .5, 1)' : armed ? el.style.transition : 'none';
            el.style.willChange = 'transform';
            el.style.transform = `translate3d(${move}px, 0, 0)`;
            const col = el.parentElement!;
            col.style.setProperty('--pull', String(Math.min(1, Math.abs(dx) / 58)));
            col.dataset.pull = dx > 0 ? (armed ? 'reply armed' : 'reply') : armed ? 'info armed' : 'info';
            if (armed !== d.armed) {
              d.armed = armed;
              if (armed) tick();
            }
          }}
          onTouchEnd={(e) => {
            clearTimeout(press.current);
            const d = drag.current;
            if (!d.on) {
              const now = Date.now();
              if (now - tapped.current < 320) heart();
              tapped.current = now;
              return;
            }
            e.currentTarget.style.transition = 'transform .32s cubic-bezier(.2, .9, .25, 1.15)';
            e.currentTarget.style.transform = '';
            e.currentTarget.style.willChange = '';
            delete e.currentTarget.parentElement!.dataset.pull;
            const go = d.armed;
            d.armed = false;
            if (go) tick();
            if (go && d.dx > 0) onReply();
            else if (go) onMenu(0, 0, true);
            d.dx = 0;
            d.on = false;
          }}
        >
          {group && !mine && first && <span className="msg-sender" style={{ color: colorFor(sender) }}>{senderName(room, sender)}</span>}
          {replyTo && (
            <span
              className="quote tappable"
              role="button"
              onClick={(e) => {
                if (picking || !replyTo.getId()) return;
                e.stopPropagation();
                app.jump = { roomId: room.roomId, eventId: replyTo.getId()! };
                bump();
              }}
            >
              <b>{replyTo.getSender() === me() ? 'Du' : senderName(room, replyTo.getSender()!)}</b>
              <span>{summarize(room, replyTo)}</span>
            </span>
          )}
          {!picking && !deleted && (
            <button
              className="bubble-more"
              aria-label="Mehr zu dieser Nachricht"
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                onMenu(r.left + r.width / 2, r.bottom + 60);
              }}
            >
              <Icon.chevron />
            </button>
          )}
          {burst && <span className="heart-burst" aria-hidden="true">❤️</span>}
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

function reactionsOf(room: Room, ev: MatrixEvent) {
  const id = ev.getId();
  return id ? room.relations.getChildEventsForEvent(id, RelationType.Annotation, EventType.Reaction)?.getSortedAnnotationsByKey() ?? [] : [];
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
  // One reaction per person: choosing another one takes the earlier one back.
  const others = [...(rel?.getRelations() ?? [])].filter((r) => r.getSender() === me() && r.getRelation()?.key !== key && !r.isRedacted() && r.getId());
  for (const old of others) await mx().redactEvent(room.roomId, old.getId()!).catch(() => {});
  if (existing?.getId()) await mx().redactEvent(room.roomId, existing.getId()!);
  else await mx().sendEvent(room.roomId, EventType.Reaction, { 'm.relates_to': { rel_type: RelationType.Annotation, event_id: id, key } });
  bump();
}

function Body({ room, ev, votes, onView }: { room: Room; ev: MatrixEvent; votes: Votes; onView: (url: string) => void }) {
  if (onceUsed(ev.getId())) return <OnceBody room={room} ev={ev} onView={onView} />;
  if (ev.isRedacted()) return <span className="muted-text">Diese Nachricht wurde gelöscht</span>;
  if (ev.getType() === EventType.RoomMessageEncrypted) {
    return <span className="muted-text">{ev.isDecryptionFailure() ? 'Diese Nachricht kann auf diesem Gerät nicht entschlüsselt werden' : 'Wird entschlüsselt …'}</span>;
  }
  const c = ev.getContent();
  const file = c.file as EncryptedFile | undefined;
  const mimetype = String(c.info?.mimetype ?? '');
  if (file && c[ONCE_FIELD]) return <OnceBody room={room} ev={ev} onView={onView} />;
  if (file && c.msgtype === 'm.image' && c[CAPTION]) {
    return <><ImageBody file={file} small={thumbOf(c.info)} mimetype={mimetype} w={c.info?.w} h={c.info?.h} onView={onView} /><span className="text caption">{linkify(String(c[CAPTION]))}</span></>;
  }
  if (file && c.msgtype === 'm.image') return <ImageBody file={file} small={thumbOf(c.info)} mimetype={mimetype} w={c.info?.w} h={c.info?.h} onView={onView} />;
  if (file && c.msgtype === 'm.video') return <VideoBody file={file} mimetype={mimetype} />;
  if (file && c.msgtype === 'm.audio') return <AudioBody file={file} mimetype={mimetype} duration={Number(c.info?.duration) || 0} />;
  if (file) return <FileBody file={file} name={String(c.body ?? 'Datei')} size={Number(c.info?.size) || 0} />;
  const poll = pollOf(ev);
  if (poll) return <PollBody room={room} ev={ev} poll={poll} votes={votes} />;
  const place = c.msgtype === 'm.location' ? parseGeo(c.geo_uri) : null;
  if (place) return <LocationBody at={place} />;
  if (c[CONTACT_FIELD]) return <ContactBody value={c[CONTACT_FIELD]} />;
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
  return text.split(/(https?:\/\/[^\s<>"']+)/g).map((part, i): ReactNode[] =>
    i % 2 ? [<a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a>] : styled(part, `f${i}-`),
  ).flat();
}

function ImageBody({ file, small, mimetype, w, h, onView }: { file: EncryptedFile; small?: EncryptedFile; mimetype: string; w?: number; h?: number; onView: (url: string) => void }) {
  // In the chat a small copy is enough; the full photo is fetched when it is opened.
  const url = useUrl(() => (small ? decryptedUrl(small, 'image/jpeg').catch(() => decryptedUrl(file, mimetype)) : decryptedUrl(file, mimetype)), small?.url ?? file.url);
  const [opening, setOpening] = useState(false);
  const open = () => {
    if (!small || !url) return url && onView(url);
    if (opening) return;
    setOpening(true);
    decryptedUrl(file, mimetype).then(onView, () => onView(url)).finally(() => setOpening(false));
  };
  const ratio = w && h ? `${w} / ${h}` : '4 / 3';
  return (
    <span className="media-box" style={{ aspectRatio: ratio, width: w && h ? Math.min(280, Math.max(140, (260 * w) / h)) : 240 }}>
      {url ? <img src={url} alt="Foto" decoding="async" onClick={open} /> : <span className="spinner" />}
      {opening && <span className="spinner media-opening" />}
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

/** How fast voice messages play. One choice for all of them, until the page closes. */
let playRate = 1;
const RATES = [1, 1.5, 2];

function AudioBody({ file, mimetype, duration }: { file: EncryptedFile; mimetype: string; duration: number }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [rate, setRate] = useState(playRate);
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
      a.playbackRate = playRate;
      setRate(playRate);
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
      <button
        className="audio-rate"
        aria-label={`Tempo ${String(rate).replace('.', ',')}-fach, antippen zum Ändern`}
        onClick={() => {
          playRate = RATES[(RATES.indexOf(playRate) + 1) % RATES.length];
          setRate(playRate);
          if (audio.current) audio.current.playbackRate = playRate;
        }}
      >
        {String(rate).replace('.', ',')}×
      </button>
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

function MessageMenu({ room, menu, onClose, onReply, onEdit, onSelect }: { room: Room; menu: Menu; onClose: () => void; onReply: () => void; onEdit: () => void; onSelect: () => void }) {
  const { ev } = menu;
  const [more, setMore] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [readBy, setReadBy] = useState(false);
  const [info, setInfo] = useState(Boolean(menu.info));
  const mine = ev.getSender() === me();
  const c = ev.getContent();
  const caption = typeof c['de.kimbo.caption'] === 'string' ? (c['de.kimbo.caption'] as string) : '';
  // A photo, film, voice message or file that may be kept. Never one that was meant to be seen once.
  const keepable = Boolean(c.file) && !c[ONCE_FIELD] && !ev.isRedacted() && ['m.image', 'm.video', 'm.audio', 'm.file'].includes(String(c.msgtype));
  const keepFile = async () => {
    const type = String(c.info?.mimetype ?? '');
    const url = await decryptedUrl(c.file as EncryptedFile, type);
    const fallback = c.msgtype === 'm.audio' ? 'Sprachnachricht.m4a' : c.msgtype === 'm.video' ? 'Video.mp4' : c.msgtype === 'm.image' ? 'Foto.jpg' : 'Datei';
    const name = String(c.body || fallback).replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], name, { type: type || blob.type });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  };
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
  if (forwarding) return <ForwardSheet from={room} evs={[ev]} onClose={onClose} />;
  if (readBy) return <ReadBySheet room={room} ev={ev} onClose={onClose} />;
  if (info) {
    const when = (ts: number) => new Date(ts).toLocaleString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    // The preview's stand-in messages know less than real ones.
    const edited = ev.replacingEventDate?.();
    const size = Number(c.info?.size) || 0;
    const tick = mine ? tickState(room, ev) : null;
    return (
      <Sheet title="Über diese Nachricht" onClose={onClose}>
        <div className="group">
          <Row title="Von" detail={mine ? 'Dir' : senderName(room, ev.getSender()!)} />
          <Row title="Gesendet" detail={when(ev.getTs())} />
          {edited && <Row title="Bearbeitet" detail={when(edited.getTime())} />}
          {tick && <Row title="Stand" detail={tick === 'read' ? 'Gelesen' : tick === 'sent' ? 'Zugestellt' : tick === 'failed' ? 'Nicht gesendet' : tick === 'waiting' ? 'Wartet auf Netz' : 'Wird gesendet'} />}
          {size > 0 && <Row title="Größe" detail={size > 1048576 ? `${(size / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(size / 1024))} KB`} />}
          {expiresAt(ev) > 0 && <Row title="Löscht sich selbst" detail={when(expiresAt(ev))} />}
          <Row title="Verschlüsselt" detail={(ev.isEncrypted?.() ?? true) ? 'Ja, von Gerät zu Gerät' : 'Nein'} />
        </div>
      </Sheet>
    );
  }
  const left = Math.min(Math.max(12, menu.x - 130), window.innerWidth - 302);
  const top = Math.max(12, Math.min(menu.y - 60, window.innerHeight - 640));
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
          {live && !isPoll && !c[ONCE_FIELD] && <button role="menuitem" onClick={() => setForwarding(true)}>Weiterleiten</button>}
          {live && <button role="menuitem" onClick={run(onSelect)}>Auswählen</button>}
          {live && <button role="menuitem" onClick={run(() => toggleStar(room, ev))}>{isStarred(ev.getId()) ? 'Nicht mehr merken' : 'Merken'}</button>}
          {live && mayPin(room) && <button role="menuitem" onClick={run(() => pinMessage(room, pinnedHere ? null : ev.getId()!))}>{pinnedHere ? 'Nicht mehr anpinnen' : 'Im Chat anpinnen'}</button>}
          {live && mine && !dmPartner(room) && <button role="menuitem" onClick={() => setReadBy(true)}>Gelesen von …</button>}
          {isText && <button role="menuitem" onClick={run(() => navigator.clipboard?.writeText(String(c.body ?? '')))}>Kopieren</button>}
          {!isText && caption && live && <button role="menuitem" onClick={run(() => navigator.clipboard?.writeText(caption))}>Text kopieren</button>}
          {isText && live && typeof navigator.share === 'function' && <button role="menuitem" onClick={run(() => navigator.share({ text: String(c.body ?? '') }))}>Teilen …</button>}
          {keepable && live && <button role="menuitem" onClick={run(keepFile)}>{c.msgtype === 'm.audio' ? 'Sprachnachricht sichern' : 'Sichern'}</button>}
          {live && <button role="menuitem" onClick={() => setInfo(true)}>Info</button>}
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
function ForwardSheet({ from, evs, onClose }: { from: Room; evs: MatrixEvent[]; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const rooms = mx().getRooms()
    .filter((r) => r.getMyMembership() === 'join' && r.roomId !== from.roomId)
    .sort((a, b) => (b.getLastActiveTimestamp() ?? 0) - (a.getLastActiveTimestamp() ?? 0));

  const forward = async () => {
    setBusy(true);
    setError('');
    try {
      for (const to of rooms.filter((r) => chosen.includes(r.roomId))) {
        for (const ev of evs) {
          const c = { ...ev.getContent() } as Record<string, unknown>;
          delete c['m.relates_to'];
          delete c['m.new_content'];
          delete c['m.mentions'];
          delete c[EXPIRE_FIELD];
          const ttl = expireMs(to);
          if (ttl > 0) c[EXPIRE_FIELD] = ttl;
          await mx().sendMessage(to.roomId, c as any);
        }
      }
      onClose();
    } catch {
      setError('Das hat nicht überall geklappt.');
      setBusy(false);
    }
  };

  const copies = evs.length > 1 ? `${evs.length} Kopien gehen` : 'Eine Kopie geht';
  return (
    <Sheet title="Weiterleiten" onClose={onClose}>
      <p className="lead">{copies} in jeden gewählten Chat. Dort steht nicht, woher {evs.length > 1 ? 'sie kommen' : 'sie kommt'}.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="group">
        {rooms.length === 0 && <p className="hint">Du hast noch keinen anderen Chat.</p>}
        {rooms.map((r) => {
          const a = roomAvatar(r);
          const on = chosen.includes(r.roomId);
          return (
            <button key={r.roomId} className="row" role="checkbox" aria-checked={on} disabled={busy} onClick={() => setChosen(on ? chosen.filter((id) => id !== r.roomId) : [...chosen, r.roomId])}>
              <Avatar id={a.id} name={r.name} mxc={a.mxc} size={38} />
              <span className="row-text"><span className="row-title">{r.name}</span></span>
              <span className={`pick ${on ? 'on' : ''}`}><Icon.check /></span>
            </button>
          );
        })}
      </div>
      <button className="primary" disabled={busy || chosen.length === 0} onClick={() => void forward()}>
        {busy ? 'Wird gesendet …' : chosen.length > 1 ? `An ${chosen.length} Chats senden` : 'Senden'}
      </button>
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
  const [text, setText] = useState(() => (loadDrafts(), drafts.get(room.roomId) ?? ''));
  useEffect(() => {
    const onHide = () => document.hidden && keepDrafts();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      // Leaving the chat is the moment to put the draft away.
      setTimeout(keepDrafts, 0);
    };
  }, [room.roomId]);
  const [uploads, setUploads] = useState(0);
  const [pending, setPending] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState<{ since: number; banked: number; paused: boolean } | null>(null);
  // A finished recording, held back to be heard before it goes out.
  const [voice, setVoice] = useState<{ blob: Blob; duration: number; url: string } | null>(null);
  const [voicePlaying, setVoicePlaying] = useState(false);
  const voiceAudio = useRef<HTMLAudioElement | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attach, setAttach] = useState<false | 'menu' | 'poll' | 'place' | 'later' | 'contact'>(false);
  const [locating, setLocating] = useState(false);
  const [caret, setCaret] = useState(0);
  // Words are marked: offer to make them bold, slanted, struck through or typewriter.
  const [marked, setMarked] = useState(false);
  useEffect(() => {
    // Dragging the selection handles on a phone reports itself only this way.
    const onSel = () => {
      const el = area.current;
      if (el && document.activeElement === el) setMarked(el.selectionEnd > el.selectionStart);
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, []);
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
      el.style.height = `${Math.min(el.scrollHeight, 124)}px`;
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
      setRecording({ since: Date.now(), banked: 0, paused: false });
    } catch {
      setError('Kein Zugriff auf das Mikrofon.');
    }
  };

  const recorded = (): number => (recording ? recording.banked + (recording.paused ? 0 : Date.now() - recording.since) : 0);
  const pauseRecording = () => {
    const cur = rec.current;
    if (!cur || !recording) return;
    try {
      if (recording.paused) {
        cur.recorder.resume();
        setRecording({ since: Date.now(), banked: recording.banked, paused: false });
      } else {
        cur.recorder.pause();
        setRecording({ since: 0, banked: recorded(), paused: true });
      }
    } catch {
      // a recorder that cannot pause simply keeps running
    }
  };
  const dropVoice = () => {
    voiceAudio.current?.pause();
    voiceAudio.current = null;
    setVoicePlaying(false);
    if (voice) URL.revokeObjectURL(voice.url);
    setVoice(null);
  };
  const playVoice = () => {
    if (!voice) return;
    if (voicePlaying) {
      voiceAudio.current?.pause();
      return setVoicePlaying(false);
    }
    const a = (voiceAudio.current ??= new Audio(voice.url));
    a.onended = () => setVoicePlaying(false);
    void a.play().then(() => setVoicePlaying(true), () => {});
  };

  const stopRecording = (keep: boolean | 'listen') => {
    const cur = rec.current;
    const length = recorded();
    rec.current = null;
    setRecording(null);
    if (!cur) return;
    cur.recorder.onstop = () => {
      cur.stream.getTracks().forEach((t) => t.stop());
      const duration = length;
      if (!keep || duration < 600) return;
      const type = (cur.recorder.mimeType || 'audio/webm').split(';')[0];
      const blob = new Blob(cur.chunks, { type });
      if (keep === 'listen') return setVoice({ blob, duration, url: URL.createObjectURL(blob) });
      void sendFile(blob, 'Sprachnachricht', { 'org.matrix.msc3245.voice': {} }, { duration });
    };
    cur.recorder.stop();
  };

  const insertEmoji = (emoji: string) => {
    const el = area.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    setText(text.slice(0, at[0]) + emoji + text.slice(at[1]));
    requestAnimationFrame(() => el?.setSelectionRange(at[0] + emoji.length, at[0] + emoji.length));
  };

  /** Put marks around the selected words; the same marks again take them away. */
  const wrap = (mark: string) => {
    const el = area.current;
    if (!el) return;
    const [from, to] = [el.selectionStart, el.selectionEnd];
    if (from === to) return;
    const inner = text.slice(from, to);
    const has = inner.length >= 2 * mark.length && inner.startsWith(mark) && inner.endsWith(mark);
    const next = has ? inner.slice(mark.length, -mark.length) : mark + inner + mark;
    setText(text.slice(0, from) + next + text.slice(to));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(from, from + next.length);
    });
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
        direct={dmPartner(room) !== null && !isNotes(room)}
        onSend={(list) => {
          setPending([]);
          for (const f of list) void sendFile(f.blob, f.name, f.extra);
        }}
      />
    )}
    {attach === 'poll' && <PollSheet onClose={() => setAttach(false)} onSend={sendPoll} />}
    {attach === 'later' && <LaterSheet room={room} text={text} onClose={() => setAttach(false)} onDone={() => { setAttach(false); setText(''); onDone(); }} />}
    {attach === 'contact' && (
      <ContactSheet
        onClose={() => setAttach(false)}
        onPick={(p) => sendExtra({ msgtype: 'm.text', body: `Kontakt: ${p.name}`, [CONTACT_FIELD]: { user_id: p.userId, name: p.name } })}
      />
    )}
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
      {marked && !recording && !voice && (
        <div className="format-bar" role="toolbar" aria-label="Text hervorheben">
          {([['*', 'Fett', 'b'], ['_', 'Kursiv', 'i'], ['~', 'Durchgestrichen', 's'], ['`', 'Schreibmaschine', 'code']] as const).map(([mark, label, tag]) => (
            <button key={mark} className={`fmt fmt-${tag}`} aria-label={label} onMouseDown={(e) => e.preventDefault()} onTouchStart={(e) => e.preventDefault()} onTouchEnd={(e) => (e.preventDefault(), wrap(mark))} onClick={() => wrap(mark)}>{label}</button>
          ))}
        </div>
      )}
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
          <button role="menuitem" onClick={() => setAttach('contact')}><Icon.group /><span>Kontakt</span></button>
          {!editing && <button role="menuitem" onClick={() => setAttach('later')}><Icon.timer /><span>Später senden</span></button>}
        </div>
      )}
      <LaterNote roomId={room.roomId} />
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
      {voice ? (
        <div className="composer-row">
          <button className="round-btn danger" aria-label="Aufnahme verwerfen" onClick={dropVoice}><Icon.trash /></button>
          <button className="round-btn" aria-label={voicePlaying ? 'Pause' : 'Aufnahme anhören'} onClick={playVoice}>{voicePlaying ? <Icon.pause /> : <Icon.play />}</button>
          <div className="recording done">Aufnahme {mmss(voice.duration)}</div>
          <button
            className="round-btn send"
            aria-label="Sprachnachricht senden"
            onClick={() => {
              const v = voice;
              voiceAudio.current?.pause();
              voiceAudio.current = null;
              setVoicePlaying(false);
              setVoice(null);
              void sendFile(v.blob, 'Sprachnachricht', { 'org.matrix.msc3245.voice': {} }, { duration: v.duration }).finally(() => URL.revokeObjectURL(v.url));
            }}
          >
            <Icon.send />
          </button>
        </div>
      ) : recording ? (
        <div className="composer-row">
          <button className="round-btn danger" aria-label="Aufnahme verwerfen" onClick={() => stopRecording(false)}><Icon.trash /></button>
          <div className={`recording ${recording.paused ? 'paused' : ''}`}><i /> {recording.paused ? 'Pause' : 'Aufnahme'} {mmss(recorded())}</div>
          <button className="round-btn" aria-label={recording.paused ? 'Aufnahme fortsetzen' : 'Aufnahme anhalten'} onClick={pauseRecording}>{recording.paused ? <Icon.mic /> : <Icon.pause />}</button>
          <button className="round-btn" aria-label="Erst anhören" onClick={() => stopRecording('listen')}><Icon.speaker /></button>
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
            onSelect={(e) => {
              setCaret(e.currentTarget.selectionStart ?? 0);
              setMarked(e.currentTarget.selectionEnd > e.currentTarget.selectionStart);
            }}
            onBlur={() => setTimeout(() => setMarked(false), 150)}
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
      {emojiOpen && !recording && !voice && <div className="composer-emoji"><EmojiPicker onPick={insertEmoji} /></div>}
    </footer>
    </>
  );
}

/** What you picked, before it goes out. Nothing is uploaded until you send. */
type Outgoing = { blob: Blob; name: string; extra?: Record<string, unknown> };
const CROPS = [
  { id: 'orig', label: 'Original', ratio: 0 },
  { id: 'quadrat', label: 'Quadrat', ratio: 1 },
  { id: 'hoch', label: 'Hoch 4:5', ratio: 4 / 5 },
  { id: 'quer', label: 'Quer 16:9', ratio: 16 / 9 },
] as const;

/** Turn a photo in quarter steps and cut it to a shape, taken from its middle. */
async function editPhoto(file: Blob, turns: number, ratio: number): Promise<Blob> {
  if (turns % 4 === 0 && !ratio) return file;
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const odd = turns % 2 !== 0;
  const fullW = odd ? bmp.height : bmp.width;
  const fullH = odd ? bmp.width : bmp.height;
  let w = fullW;
  let h = fullH;
  if (ratio) {
    if (fullW / fullH > ratio) w = Math.round(fullH * ratio);
    else h = Math.round(fullW / ratio);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(w / 2, h / 2);
  ctx.rotate((turns % 4) * (Math.PI / 2));
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  bmp.close();
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  return (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92))) ?? file;
}

const ALBUM = 'de.kimbo.album';
const STICKER = 'de.kimbo.sticker';
/** A small square with round corners, cut from the middle of a photo. */
async function stickerOf(photo: Blob): Promise<Blob> {
  const img = await createImageBitmap(photo);
  const side = Math.min(img.width, img.height);
  const size = Math.min(384, side);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.beginPath();
  g.roundRect(0, 0, size, size, size * 0.22);
  g.clip();
  g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  img.close();
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(new File([b], 'Sticker.png', { type: 'image/png' })) : fail(new Error('no picture'))), 'image/png'));
}

const editable = (f: Blob): boolean => /^image\/(jpeg|png|webp)$/.test(f.type);

function AttachSheet({ files, direct, onClose, onSend }: { files: File[]; direct: boolean; onClose: () => void; onSend: (files: Outgoing[]) => void }) {
  const [list, setList] = useState(() => files.map((file) => ({ file, turns: 0 })));
  useEffect(() => setList(files.map((file) => ({ file, turns: 0 }))), [files]);
  const [crop, setCrop] = useState<(typeof CROPS)[number]>(CROPS[0]);
  const [caption, setCaption] = useState('');
  const [once, setOnce] = useState(false);
  const [sticker, setSticker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [painting, setPainting] = useState<number | null>(null);
  // The pictures as they will go out, redrawn whenever a turn or the cut changes.
  const [shown, setShown] = useState<(string | null)[]>([]);
  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    void Promise.all(
      list.map(async ({ file, turns }) => {
        if (!file.type.startsWith('image/')) return null;
        const blob = editable(file) ? await editPhoto(file, turns, crop.ratio).catch(() => file) : file;
        const url = URL.createObjectURL(blob);
        made.push(url);
        return url;
      }),
    ).then((urls) => alive && setShown(urls));
    return () => {
      alive = false;
      for (const u of made) URL.revokeObjectURL(u);
    };
  }, [list, crop]);

  const photos = list.filter(({ file }) => editable(file)).length;
  const single = list.length === 1 && photos === 1;
  const mb = list.reduce((n, { file }) => n + file.size, 0) / 1024 / 1024;

  const send = async () => {
    setBusy(true);
    const out: Outgoing[] = [];
    const albumId = list.filter(({ file }) => file.type.startsWith('image/')).length > 1 ? Math.random().toString(36).slice(2, 10) : '';
    for (const [i, { file, turns }] of list.entries()) {
      const asSticker = sticker && single && !once;
      let blob = editable(file) ? await editPhoto(file, turns, asSticker ? 1 : crop.ratio).catch(() => file) : file;
      const extra: Record<string, unknown> = {};
      if (asSticker) {
        blob = await stickerOf(blob).catch(() => blob);
        extra[STICKER] = true;
      }
      // The words go under the last picture, so they read as one message with it.
      if (caption.trim() && !asSticker && i === list.length - 1 && file.type.startsWith('image/')) extra[CAPTION] = caption.trim();
      if (once && single && direct) extra[ONCE_FIELD] = true;
      if (albumId && file.type.startsWith('image/')) extra[ALBUM] = albumId;
      out.push({ blob, name: file.name, extra });
    }
    onSend(out);
  };

  return (
    <Sheet title={list.length === 1 ? 'Senden?' : `${list.length} Dateien senden?`} onClose={onClose}>
      <p className="lead">Erst beim Senden wird verschlüsselt und hochgeladen. Vorher sieht das niemand außer dir.</p>
      <div className={`attach-grid ${single ? 'single' : ''}`}>
        {list.map(({ file }, i) => {
          const url = shown[i];
          return (
            <figure key={i} className="attach">
              {url ? <img src={url} alt="" /> : <span className="attach-file">{file.type.startsWith('image/') ? <span className="spinner" /> : <Icon.file />}</span>}
              <figcaption>{file.name}</figcaption>
              {editable(file) && (
                <button className="attach-turn" aria-label={`${file.name} drehen`} onClick={() => setList(list.map((x, j) => (j === i ? { ...x, turns: x.turns + 1 } : x)))}><Icon.rotate /></button>
              )}
              {editable(file) && <button className="attach-paint" aria-label={`${file.name} bemalen`} onClick={() => setPainting(i)}>Malen</button>}
              <button className="attach-x" aria-label={`${file.name} entfernen`} onClick={() => setList(list.filter((_, j) => j !== i))}><Icon.close /></button>
            </figure>
          );
        })}
      </div>
      {photos > 0 && (
        <>
          <div className="row chips-row crop-chips" role="group" aria-label="Zuschnitt">
            {CROPS.map((c) => <button key={c.id} className={`chip ${crop.id === c.id ? 'on' : ''}`} aria-pressed={crop.id === c.id} onClick={() => setCrop(c)}>{c.label}</button>)}
          </div>
          {!once && <div className="field-group"><input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Bildunterschrift (wenn du magst)" aria-label="Bildunterschrift" maxLength={500} /></div>}
        </>
      )}
      {single && direct && (
        <div className="group">
          <Row title="Einmal ansehen" detail="Das Foto lässt sich nur ein Mal öffnen und wird danach bei euch beiden gelöscht. Ein Bildschirmfoto kann die App nicht verhindern." right={<Toggle label="Einmal ansehen" on={once} onChange={setOnce} />} />
        </div>
      )}
      {single && !once && (
        <div className="group">
          <Row title="Als Sticker senden" detail="Klein, quadratisch mit runden Ecken und ohne Sprechblase." right={<Toggle label="Als Sticker senden" on={sticker} onChange={setSticker} />} />
        </div>
      )}
      <p className="hint">Zusammen {mb < 0.1 ? '<0,1' : mb.toFixed(1)} MB.</p>
      {painting !== null && list[painting] && (
        <PaintSheet
          file={list[painting].file}
          onClose={() => setPainting(null)}
          onDone={(f) => {
            setList(list.map((x, j) => (j === painting ? { ...x, file: f } : x)));
            setPainting(null);
          }}
        />
      )}
      <button className="primary" disabled={list.length === 0 || busy} onClick={() => void send()}>Senden</button>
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

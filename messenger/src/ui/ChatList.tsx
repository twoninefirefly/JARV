import { tick } from '../haptic';
import { useEffect, useRef, useState } from 'react';
import { EventStatus, EventType, type MatrixEvent, type Room } from 'matrix-js-sdk';
import { app, bump, ackDevices, movePinned, chatRooms, clock, createGroup, dayLabel, dmPartner, findMessages, isArchived, isMarkedUnread, isOnline, isPinned, markRead, setArchived, setMarkedUnread, setPinned, lastVisibleEvent, me, mx, openDirectChat, searchEnabled, toUserId, useApp, waitingToSend, type Hit } from '../mx';
import { Avatar, Icon, Row, Sheet, Ticks } from './bits';
import { POLL_FIELD } from '../shared';
import { chatMuted, isLockedChat, jumpTo, muteChat } from './Extras';
import { draftOf } from './ChatView';
import { FolderTabs, inTab } from './More';
import { ONCE_FIELD } from '../shared';
import { currentTheme, nextTheme } from '../theme';
import { openChat } from './App';
import { Lobby } from './Activity';

export function roomAvatar(room: Room): { id: string; mxc: string | null | undefined } {
  const partner = dmPartner(room);
  if (partner) return { id: partner, mxc: room.getMember(partner)?.getMxcAvatarUrl() ?? mx().getUser(partner)?.avatarUrl };
  return { id: room.roomId, mxc: room.getMxcAvatarUrl() };
}

export function senderName(room: Room, userId: string): string {
  return room.getMember(userId)?.name ?? userId.slice(1).split(':')[0];
}

export function tickState(room: Room, ev: MatrixEvent): 'sending' | 'sent' | 'read' | 'failed' | 'waiting' {
  if (ev.status === EventStatus.NOT_SENT && waitingToSend(ev)) return 'waiting';
  if (ev.status === EventStatus.NOT_SENT || ev.status === EventStatus.CANCELLED) return 'failed';
  if (ev.status) return 'sending';
  const id = ev.getId();
  const others = room.getJoinedMembers().filter((m) => m.userId !== me());
  if (id && others.length > 0 && others.every((m) => room.hasUserReadEvent(m.userId, id))) return 'read';
  return 'sent';
}

/** One line describing an event, for the chat list and reply previews. */
export function summarize(room: Room, ev: MatrixEvent): string {
  if (ev.isRedacted()) return 'Nachricht gelöscht';
  const type = ev.getType();
  const c = ev.getContent();
  if (type === EventType.RoomMessageEncrypted) return ev.isDecryptionFailure() ? 'Nachricht nicht entschlüsselbar' : 'Wird entschlüsselt …';
  if (type === EventType.RoomMessage) {
    switch (c.msgtype) {
      case 'm.image': return c[ONCE_FIELD] ? 'Einmal-Foto' : c['de.kimbo.caption'] ? `Foto: ${c['de.kimbo.caption']}` : 'Foto';
      case 'm.video': return 'Video';
      case 'm.audio': return c['org.matrix.msc3245.voice'] ? 'Sprachnachricht' : 'Audio';
      case 'm.file': return `Datei: ${c.body ?? ''}`;
      case 'm.location': return 'Standort';
      default: return c[POLL_FIELD]?.question ? `Umfrage: ${c[POLL_FIELD].question}` : String(c.body ?? '');
    }
  }
  return systemLine(room, ev);
}

export function systemLine(room: Room, ev: MatrixEvent): string {
  const who = ev.getSender() === me() ? 'Du' : senderName(room, ev.getSender()!);
  const du = ev.getSender() === me();
  switch (ev.getType()) {
    case EventType.RoomCreate:
      return dmPartner(room) ? 'Chat begonnen' : `${who} ${du ? 'hast' : 'hat'} die Gruppe erstellt`;
    case EventType.RoomName:
      return `${who} ${du ? 'hast' : 'hat'} die Gruppe „${ev.getContent().name ?? ''}“ genannt`;
    case EventType.RoomMember: {
      const target = ev.getStateKey()!;
      const t = target === me() ? 'dich' : ev.getContent().displayname ?? senderName(room, target);
      const self = target === ev.getSender();
      switch (ev.getContent().membership) {
        case 'invite': return `${who} ${du ? 'hast' : 'hat'} ${t} hinzugefügt`;
        case 'join': return target === me() ? 'Du bist beigetreten' : `${t} ist beigetreten`;
        case 'leave': return self ? (du ? 'Du hast den Chat verlassen' : `${who} hat den Chat verlassen`) : `${who} ${du ? 'hast' : 'hat'} ${t} entfernt`;
        case 'ban': return `${who} ${du ? 'hast' : 'hat'} ${t} gesperrt`;
      }
    }
  }
  return '';
}

function listTime(ts: number): string {
  const label = dayLabel(ts);
  return label === 'Heute' ? clock(ts) : label;
}

/** True when one of the unread messages calls me by name. */
function calledMe(room: Room, unread: number): boolean {
  const events = room.getLiveTimeline().getEvents();
  for (let i = events.length - 1, left = unread; i >= 0 && left > 0; i--) {
    const ev = events[i];
    if (ev.getType() !== EventType.RoomMessage || ev.getSender() === me()) continue;
    left--;
    const ids = ev.getContent()['m.mentions']?.user_ids;
    if (Array.isArray(ids) && ids.includes(me())) return true;
  }
  return false;
}

function ChatRow({ room, onMenu }: { room: Room; onMenu: () => void }) {
  const press = useRef(0);
  const held = useRef(false);
  const swipe = useRef({ x: 0, y: 0, dx: 0, on: false, armed: false });
  const partner = dmPartner(room);
  const last = lastVisibleEvent(room);
  const unread = room.getUnreadNotificationCount();
  const typing = room.currentState.getMembers().filter((m) => m.typing && m.userId !== me());
  const av = roomAvatar(room);
  const mine = last?.getSender() === me() && last.getType() !== EventType.RoomMember && last.getType() !== EventType.RoomName;
  const locked = isLockedChat(room.roomId);
  const draft = app.openRoomId === room.roomId || locked ? '' : draftOf(room.roomId);
  const marked = isMarkedUnread(room);
  let preview = last ? summarize(room, last) : '';
  if (last && !partner && !mine && (last.getType() === EventType.RoomMessage) && !last.isRedacted()) {
    preview = `${senderName(room, last.getSender()!)}: ${preview}`;
  }
  return (
    <button
      className={`chat-row ${app.openRoomId === room.roomId ? 'active' : ''}`}
      data-left={isArchived(room) ? 'Zurückholen' : 'Archivieren'}
      data-right={isMarkedUnread(room) || room.getUnreadNotificationCount() > 0 ? 'Gelesen' : 'Ungelesen'}
      onClick={() => {
        // Holding the row opened its menu; the finger lifting must not open the chat as well.
        if (held.current) held.current = false;
        else openChat(room.roomId);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu();
      }}
      onTouchStart={(e) => {
        held.current = false;
        const t = e.touches[0];
        swipe.current = { x: t.clientX, y: t.clientY, dx: 0, on: false, armed: false };
        press.current = window.setTimeout(() => {
          held.current = true;
          tick();
          onMenu();
        }, 480);
      }}
      onTouchMove={(e) => {
        const sw = swipe.current;
        const dx = e.touches[0].clientX - sw.x;
        const dy = e.touches[0].clientY - sw.y;
        // A finger never rests perfectly still; only a real move ends the long press.
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(press.current);
        if (!sw.on && Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.8) sw.on = true;
        if (!sw.on) return;
        sw.dx = dx;
        const el = e.currentTarget;
        // Past the mark the row catches and holds; it lets go again only a good bit further back.
        const armed = Math.abs(dx) > (sw.armed ? 46 : 64);
        el.style.transition = armed !== sw.armed ? 'transform .16s cubic-bezier(.3, 1.5, .5, 1)' : armed ? el.style.transition : 'none';
        el.style.willChange = 'transform';
        el.style.transform = `translate3d(${armed ? Math.sign(dx) * 112 : Math.sign(dx) * 118 * (1 - Math.exp(-Math.abs(dx) / 96))}px, 0, 0)`;
        el.dataset.swipe = (dx < 0 ? 'left' : 'right') + (armed ? ' armed' : '');
        if (armed !== sw.armed) {
          sw.armed = armed;
          if (armed) tick();
        }
      }}
      onTouchEnd={(e) => {
        clearTimeout(press.current);
        const sw = swipe.current;
        if (!sw.on) return;
        sw.on = false;
        // The lift after a swipe must not open the chat.
        held.current = true;
        setTimeout(() => (held.current = false), 350);
        const el = e.currentTarget;
        el.style.transition = 'transform .34s cubic-bezier(.2, .9, .25, 1.12)';
        el.style.transform = '';
        el.style.willChange = '';
        setTimeout(() => (el.dataset.swipe = ''), 340);
        const go = sw.armed;
        sw.armed = false;
        if (go) tick();
        if (go && sw.dx < 0) void setArchived(room, !isArchived(room)).catch(() => {});
        else if (go) {
          if (isMarkedUnread(room) || room.getUnreadNotificationCount() > 0) markRead(room);
          else void setMarkedUnread(room, true).catch(() => {});
          bump();
        }
      }}
    >
      <Avatar id={av.id} name={room.name} mxc={av.mxc} size={52} online={partner ? isOnline(partner) : false} />
      <span className="chat-row-main">
        <span className="chat-row-top">
          <span className="chat-row-name">{room.name}</span>
          {last && <span className={`chat-row-time ${unread ? 'unread' : ''}`}>{listTime(last.getTs())}</span>}
        </span>
        <span className="chat-row-bottom">
          {typing.length > 0 ? (
            <span className="chat-row-preview typing">{partner ? 'schreibt …' : `${typing[0].name} schreibt …`}</span>
          ) : locked ? (
            <span className="chat-row-preview"><Icon.lock /> Gesperrt</span>
          ) : draft ? (
            <span className="chat-row-preview"><b className="draft">Entwurf:</b> {draft}</span>
          ) : (
            <span className="chat-row-preview">
              {mine && last && !last.isRedacted() && <Ticks state={tickState(room, last)} />}
              {preview}
            </span>
          )}
          {chatMuted(room.roomId) && <span className="row-pin" title="Stumm"><Icon.mute /></span>}
          {isPinned(room) && unread === 0 && <span className="row-pin" title="Angeheftet"><Icon.pin /></span>}
          {unread > 0 && calledMe(room, unread) && <span className="badge at" title="Du wurdest erwähnt">@</span>}
          {unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
          {unread === 0 && marked && <span className="badge dot" title="Als ungelesen markiert" />}
        </span>
      </span>
    </button>
  );
}

export function ChatList() {
  useApp();
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState<false | 'chat' | 'group'>(false);
  const [shield, setShield] = useState(false);
  const [theme, setTheme] = useState(currentTheme());
  const [archive, setArchive] = useState(false);
  const [tab, setTab] = useState('alle');
  const [rowMenu, setRowMenu] = useState<Room | null>(null);
  const everything = chatRooms();
  const stored = everything.filter(isArchived);
  // Searching looks everywhere; otherwise archived chats stay out of the way.
  const rooms = query.trim()
    ? everything.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()))
    : everything.filter((r) => isArchived(r) === (archive && stored.length > 0)).filter((r) => archive || inTab(r, tab));
  const inArchive = archive && stored.length > 0 && !query.trim();
  const syncState = mx().getSyncState();
  const offline = syncState === 'ERROR' || syncState === 'RECONNECTING';

  return (
    <div className="list-view">
      <header className="list-head glass">
        <div className="shield-pill">
          <button onClick={() => setShield(true)} aria-label="Sicherheit: Ende-zu-Ende verschlüsselt, Details anzeigen">
            <span className="shield-dot" />
            <Icon.shield />
            <b>Ende-zu-Ende</b><i>AES-256</i>
          </button>
          <button className="theme-btn" onClick={() => setTheme(nextTheme())} aria-label={`Farbe wechseln, jetzt ${theme.label}`}>
            <span className="theme-swatch" />{theme.label}
          </button>
        </div>
        <div className="list-head-row">
          <h1>Chats</h1>
          <span className="head-actions">
            <button className="round-btn tinted" onClick={() => setComposing('group')} aria-label="Neue Gruppe"><Icon.group /></button>
            <button className="round-btn tinted" onClick={() => setComposing('chat')} aria-label="Neuer Chat"><Icon.compose /></button>
          </span>
        </div>
        <label className="search">
          <Icon.search />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Suchen" aria-label="Chats und Nachrichten durchsuchen" />
        </label>
        {app.newDevices.length > 0 && (
          <div className="device-alert" role="alert">
            <b>Neues Gerät in deinem Konto:</b> {app.newDevices.map((d) => d.name).join(', ')}. Warst du das nicht, melde es unter Einstellungen → Geräte ab und ändere dein Passwort.
            <button onClick={() => void ackDevices().catch(() => {})}>Das war ich</button>
          </div>
        )}
        {offline && <p className="offline-note">Keine Verbindung – es wird erneut versucht …</p>}
      </header>
      <div className="list-scroll">
        {!query && !inArchive && <Lobby />}
        {!query && !inArchive && <FolderTabs value={tab} onChange={setTab} />}
        {inArchive && (
          <button className="archive-row back" onClick={() => setArchive(false)}><Icon.back /><span>Archiv</span><i>{stored.length}</i></button>
        )}
        {!query && !inArchive && stored.length > 0 && (
          <button className="archive-row" onClick={() => setArchive(true)}>
            <Icon.archive /><span>Archiv</span>
            <i>{stored.length}</i>
          </button>
        )}
        {rooms.length === 0 && !query && !inArchive && stored.length === 0 && (
          <div className="list-empty">
            <p>Noch keine Chats.</p>
            <button className="secondary" onClick={() => setComposing('chat')}>Ersten Chat beginnen</button>
          </div>
        )}
        {rooms.length > 0 && (
          <>
            {query && <div className="find-head">Chats</div>}
            {rooms.map((r) => <ChatRow key={r.roomId} room={r} onMenu={() => setRowMenu(r)} />)}
          </>
        )}
        {query && <MessageHits query={query} noChats={rooms.length === 0} />}
      </div>
      {rowMenu && (() => { const pinnedRooms = chatRooms().filter(isPinned); return (
        <Sheet title={rowMenu.name} onClose={() => setRowMenu(null)}>
          <div className="group">
            {!isArchived(rowMenu) && (
              <Row title={isPinned(rowMenu) ? 'Nicht mehr anheften' : 'Oben anheften'} detail="Angeheftete Chats bleiben ganz oben in der Liste." onClick={() => (void setPinned(rowMenu, !isPinned(rowMenu)).catch(() => {}), setRowMenu(null))} />
            )}
            {isPinned(rowMenu) && pinnedRooms.length > 1 && pinnedRooms[0] !== rowMenu && (
              <Row title="Weiter nach oben" detail="Eine Stelle höher unter den angehefteten Chats." onClick={() => void movePinned(rowMenu, -1).catch(() => {})} />
            )}
            {isPinned(rowMenu) && pinnedRooms.length > 1 && pinnedRooms[pinnedRooms.length - 1] !== rowMenu && (
              <Row title="Weiter nach unten" detail="Eine Stelle tiefer unter den angehefteten Chats." onClick={() => void movePinned(rowMenu, 1).catch(() => {})} />
            )}
            <Row
              title={isArchived(rowMenu) ? 'Aus dem Archiv holen' : 'Archivieren'}
              detail={isArchived(rowMenu) ? 'Der Chat steht dann wieder in der Liste.' : 'Der Chat verschwindet aus der Liste und bleibt im Archiv erhalten.'}
              onClick={() => (void setArchived(rowMenu, !isArchived(rowMenu)).catch(() => {}), setRowMenu(null))}
            />
            {rowMenu.getUnreadNotificationCount() > 0 || isMarkedUnread(rowMenu)
              ? <Row title="Als gelesen markieren" onClick={() => (markRead(rowMenu), setRowMenu(null))} />
              : <Row title="Als ungelesen markieren" detail="Ein Punkt erinnert dich daran, hier noch zu antworten." onClick={() => (void setMarkedUnread(rowMenu, true).catch(() => {}), setRowMenu(null))} />}
          </div>
          <h4 className="group-title">Mitteilungen</h4>
          <div className="group">
            {chatMuted(rowMenu.roomId) ? (
              <Row title="Ton wieder an" onClick={() => (void muteChat(rowMenu.roomId, null), setRowMenu(null))} />
            ) : (
              <>
                <Row title="Stumm für 8 Stunden" onClick={() => (void muteChat(rowMenu.roomId, Date.now() + 8 * 3_600_000), setRowMenu(null))} />
                <Row title="Stumm für 1 Woche" onClick={() => (void muteChat(rowMenu.roomId, Date.now() + 7 * 86_400_000), setRowMenu(null))} />
                <Row title="Stumm, bis ich es ändere" onClick={() => (void muteChat(rowMenu.roomId, 'always'), setRowMenu(null))} />
              </>
            )}
          </div>
          <p className="hint">Anheften und Archiv gelten nur für dich. Die anderen im Chat merken davon nichts.</p>
        </Sheet>
      ); })()}
      {composing && <NewChat startGroup={composing === 'group'} onClose={() => setComposing(false)} />}
      {shield && (
        <Sheet title="Dein Schutz" onClose={() => setShield(false)}>
          <div className="shield-hero"><span><Icon.shield /></span><h3>Abgeriegelt.</h3><p>Alles, was du hier schreibst, sagst oder zeigst, verlässt dein Gerät nur verschlüsselt.</p></div>
          <div className="group shield-list">
            {[
              ['Ende-zu-Ende verschlüsselt', 'Nachrichten, Fotos, Sprachnachrichten und Anrufe. Nur du und dein Gegenüber haben die Schlüssel.'],
              ['AES-256', 'Jede Nachricht wird mit einem 256-Bit-Schlüssel verschlossen. Derselbe Standard wie bei Banken und Behörden.'],
              ['Kein Mitlesen', 'Auch der eigene Server sieht nur Zahlensalat. Keine Werbung, keine Auswertung.'],
              ['Nur auf Einladung', 'Kein öffentliches Verzeichnis, keine Fremden, keine Verbindung zu anderen Servern.'],
              ['Code-Sperre mit Selbstschutz', 'Nach 10 falschen Codes meldet sich dieses Gerät ab und löscht seine Daten.'],
              ['Getarnt', 'Name, Symbol und Mitteilungen verraten nicht, dass hier ein Messenger läuft.'],
            ].map(([t, d]) => <div className="row" key={t}><span className="shield-check"><Icon.check /></span><span className="row-text"><span className="row-title">{t}</span><span className="row-detail">{d}</span></span></div>)}
          </div>
          <p className="hint">Sichtbar für den Server bleibt, wer wann mit wem schreibt – nicht, was.</p>
        </Sheet>
      )}
    </div>
  );
}

export type Person = { userId: string; name: string; mxc?: string };

/** Everyone I already share a chat with, then whatever the directory finds. */
export function usePeople(query: string): Person[] {
  const [found, setFound] = useState<Person[]>([]);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setFound([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      mx()
        .searchUserDirectory({ term, limit: 20 })
        .then((r) => alive && setFound(r.results.map((u) => ({ userId: u.user_id, name: u.display_name ?? u.user_id, mxc: u.avatar_url }))))
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query]);

  const known = new Map<string, Person>();
  for (const room of chatRooms()) {
    for (const m of room.getJoinedMembers()) {
      if (m.userId !== me()) known.set(m.userId, { userId: m.userId, name: m.name, mxc: m.getMxcAvatarUrl() ?? undefined });
    }
  }
  const q = query.trim().toLowerCase();
  const merged = new Map<string, Person>();
  for (const p of known.values()) if (!q || p.name.toLowerCase().includes(q) || p.userId.includes(q)) merged.set(p.userId, p);
  for (const p of found) if (p.userId !== me()) merged.set(p.userId, p);
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function PersonRow({ p, onClick, right }: { p: Person; onClick?: () => void; right?: React.ReactNode }) {
  return (
    <button className="person-row" onClick={onClick}>
      <Avatar id={p.userId} name={p.name} mxc={p.mxc} size={40} />
      <span className="row-text">
        <span className="row-title">{p.name}</span>
        <span className="row-detail">{p.userId.slice(1).split(':')[0]}</span>
      </span>
      {right}
    </button>
  );
}

function NewChat({ onClose, startGroup = false }: { onClose: () => void; startGroup?: boolean }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(startGroup);
  const [groupName, setGroupName] = useState('');
  const [picked, setPicked] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const people = usePeople(query);

  const go = async (make: () => Promise<string>) => {
    setBusy(true);
    setError('');
    try {
      const roomId = await make();
      onClose();
      openChat(roomId);
    } catch (e: any) {
      setError(e?.errcode === 'M_NOT_FOUND' || e?.httpStatus === 404 ? 'Diese Person gibt es hier nicht.' : 'Der Chat konnte nicht erstellt werden.');
      setBusy(false);
    }
  };

  const typed = query.trim().replace(/^@/, '').toLowerCase();
  const exact = /^[a-z0-9._=\-/+]+$/.test(typed) && !people.some((p) => p.userId === toUserId(typed)) && toUserId(typed) !== me();
  const toggle = (p: Person) => setPicked((cur) => (cur.some((x) => x.userId === p.userId) ? cur.filter((x) => x.userId !== p.userId) : [...cur, p]));

  return (
    <Sheet
      title={group ? 'Neue Gruppe' : 'Neuer Chat'}
      onClose={onClose}
      action={group ? <button className="link strong" disabled={busy || !groupName.trim() || picked.length === 0} onClick={() => go(() => createGroup(groupName.trim(), picked.map((p) => p.userId)))}>Erstellen</button> : null}
    >
      {group && (
        <div className="field-group">
          <input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Gruppenname" autoFocus />
        </div>
      )}
      <label className="search">
        <Icon.search />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name oder Benutzername" autoCapitalize="none" autoCorrect="off" autoFocus={!group} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {group && picked.length > 0 && (
        <div className="chips">
          {picked.map((p) => <button key={p.userId} className="chip" onClick={() => toggle(p)}>{p.name} ×</button>)}
        </div>
      )}
      <div className="group">
        {!group && <button className="person-row accent" onClick={() => setGroup(true)}><span className="avatar icon"><Icon.plus /></span><span className="row-title">Neue Gruppe</span></button>}
        {people.map((p) =>
          group ? (
            <PersonRow key={p.userId} p={p} onClick={() => toggle(p)} right={<span className={`pick ${picked.some((x) => x.userId === p.userId) ? 'on' : ''}`}><Icon.check /></span>} />
          ) : (
            <PersonRow key={p.userId} p={p} onClick={() => !busy && go(() => openDirectChat(p.userId))} />
          ),
        )}
        {exact && (
          <PersonRow
            p={{ userId: toUserId(typed), name: typed }}
            onClick={() => (group ? (toggle({ userId: toUserId(typed), name: typed }), setQuery('')) : !busy && go(() => openDirectChat(toUserId(typed))))}
          />
        )}
        {people.length === 0 && !exact && <p className="hint">Gib den Benutzernamen einer Person ein, die schon Mitglied ist.</p>}
      </div>
    </Sheet>
  );
}


/**
 * What the search finds inside messages. The texts come from the list this
 * device keeps for itself; nothing is asked of the server, so nobody learns
 * what is being looked for.
 */
function MessageHits({ query, noChats }: { query: string; noChats: boolean }) {
  const [hits, setHits] = useState<Hit[] | null>(null);
  const term = query.trim();

  useEffect(() => {
    let alive = true;
    setHits(null);
    const t = setTimeout(() => void findMessages(term).then((found) => alive && setHits(found)), 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [term]);

  if (!searchEnabled()) {
    return noChats ? <div className="list-empty"><p>Kein Chat gefunden.</p><p className="hint">Die Suche in Nachrichten ist in den Einstellungen ausgeschaltet.</p></div> : null;
  }
  if (hits === null) return null;
  if (hits.length === 0) {
    return noChats ? <div className="list-empty"><p>Nichts gefunden.</p></div> : null;
  }
  return (
    <>
      <div className="find-head">Nachrichten</div>
      {hits.filter((hit) => !isLockedChat(hit.roomId)).map((hit) => <HitRow key={hit.id} hit={hit} term={term} />)}
    </>
  );
}

function HitRow({ hit, term }: { hit: Hit; term: string }) {
  const room = mx().getRoom(hit.roomId);
  if (!room) return null;
  const who = hit.sender === me() ? 'Du' : senderName(room, hit.sender);
  return (
    <button className="chat-row hit" onClick={() => jumpTo(hit.roomId, hit.id)}>
      <Avatar id={roomAvatar(room).id} name={room.name} mxc={roomAvatar(room).mxc} size={44} />
      <span className="chat-row-main">
        <span className="chat-row-top">
          <span className="chat-row-name">{room.name}</span>
          <span className="chat-row-time">{dayLabel(hit.ts)}</span>
        </span>
        <span className="chat-row-preview">{who}: {snippet(hit.text, term)}</span>
      </span>
    </button>
  );
}

/** The part of the message around the word that was looked for. */
function snippet(text: string, term: string): string {
  const first = term.split(/\s+/)[0]?.toLowerCase() ?? '';
  const at = text.toLowerCase().indexOf(first);
  if (at <= 36) return text.slice(0, 90);
  return '… ' + text.slice(at - 24, at + 66);
}

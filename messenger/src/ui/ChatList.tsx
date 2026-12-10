import { useEffect, useState } from 'react';
import { EventStatus, EventType, type MatrixEvent, type Room } from 'matrix-js-sdk';
import { app, chatRooms, clock, createGroup, dayLabel, dmPartner, findMessages, isOnline, lastVisibleEvent, me, mx, openDirectChat, searchEnabled, toUserId, useApp, waitingToSend, type Hit } from '../mx';
import { Avatar, Icon, Sheet, Ticks } from './bits';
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
      case 'm.image': return 'Foto';
      case 'm.video': return 'Video';
      case 'm.audio': return c['org.matrix.msc3245.voice'] ? 'Sprachnachricht' : 'Audio';
      case 'm.file': return `Datei: ${c.body ?? ''}`;
      default: return String(c.body ?? '');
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

function ChatRow({ room }: { room: Room }) {
  const partner = dmPartner(room);
  const last = lastVisibleEvent(room);
  const unread = room.getUnreadNotificationCount();
  const typing = room.currentState.getMembers().filter((m) => m.typing && m.userId !== me());
  const av = roomAvatar(room);
  const mine = last?.getSender() === me() && last.getType() !== EventType.RoomMember && last.getType() !== EventType.RoomName;
  let preview = last ? summarize(room, last) : '';
  if (last && !partner && !mine && (last.getType() === EventType.RoomMessage) && !last.isRedacted()) {
    preview = `${senderName(room, last.getSender()!)}: ${preview}`;
  }
  return (
    <button className={`chat-row ${app.openRoomId === room.roomId ? 'active' : ''}`} onClick={() => openChat(room.roomId)}>
      <Avatar id={av.id} name={room.name} mxc={av.mxc} size={52} online={partner ? isOnline(partner) : false} />
      <span className="chat-row-main">
        <span className="chat-row-top">
          <span className="chat-row-name">{room.name}</span>
          {last && <span className={`chat-row-time ${unread ? 'unread' : ''}`}>{listTime(last.getTs())}</span>}
        </span>
        <span className="chat-row-bottom">
          {typing.length > 0 ? (
            <span className="chat-row-preview typing">{partner ? 'schreibt …' : `${typing[0].name} schreibt …`}</span>
          ) : (
            <span className="chat-row-preview">
              {mine && last && !last.isRedacted() && <Ticks state={tickState(room, last)} />}
              {preview}
            </span>
          )}
          {unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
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
  const rooms = chatRooms().filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));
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
        {offline && <p className="offline-note">Keine Verbindung – es wird erneut versucht …</p>}
      </header>
      <div className="list-scroll">
        {!query && <Lobby />}
        {rooms.length === 0 && !query && (
          <div className="list-empty">
            <p>Noch keine Chats.</p>
            <button className="secondary" onClick={() => setComposing('chat')}>Ersten Chat beginnen</button>
          </div>
        )}
        {rooms.length > 0 && (
          <>
            {query && <div className="find-head">Chats</div>}
            {rooms.map((r) => <ChatRow key={r.roomId} room={r} />)}
          </>
        )}
        {query && <MessageHits query={query} noChats={rooms.length === 0} />}
      </div>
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

type Person = { userId: string; name: string; mxc?: string };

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
      {hits.map((hit) => <HitRow key={hit.id} hit={hit} term={term} />)}
    </>
  );
}

function HitRow({ hit, term }: { hit: Hit; term: string }) {
  const room = mx().getRoom(hit.roomId);
  if (!room) return null;
  const who = hit.sender === me() ? 'Du' : senderName(room, hit.sender);
  return (
    <button className="chat-row hit" onClick={() => openChat(hit.roomId)}>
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

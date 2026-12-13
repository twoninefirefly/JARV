import { useEffect, useRef, useState } from 'react';
import type { Room } from 'matrix-js-sdk';
import { EXPIRE_CHOICES, activityOf, app, bump, isArchived, isPinned, setArchived, setPinned, dmPartner, expireLabel, expireMs, me, mx, presenceLine, safetyNumber, setExpireMs, toUserId, useApp } from '../mx';
import { Avatar, Icon, Row, Sheet, Toggle } from './bits';
import { MediaSheet, isLockedChat, setLockedChat } from './Extras';
import { BackdropPicker } from './Security';
import { ChatSearch, DaySheet, ExportSheet } from './More';
import { updateVault, vault } from '../vault';
import { chatBackdrop } from '../backdrop';
import { hasPin } from '../vault';
import { PersonRow, roomAvatar, usePeople } from './ChatList';
import { ActivityLine } from './Activity';
import { ChatNotify } from './Security';

export function blocked(): string[] {
  return mx().getIgnoredUsers();
}

export async function setBlocked(userId: string, on: boolean): Promise<void> {
  const list = new Set(blocked());
  if (on) list.add(userId);
  else list.delete(userId);
  await mx().setIgnoredUsers([...list]);
  bump();
}

async function leave(room: Room): Promise<void> {
  await mx().leave(room.roomId);
  await mx().forget(room.roomId).catch(() => {});
  app.openRoomId = null;
  if (history.state?.chat) history.back();
  bump();
}

export function ChatInfo({ room, onClose }: { room: Room; onClose: () => void }) {
  useApp();
  const partner = dmPartner(room);
  const av = roomAvatar(room);
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState(room.name);
  const [confirm, setConfirm] = useState(false);
  const [media, setMedia] = useState(false);
  const [searching, setSearching] = useState(false);
  const quiet = Boolean(vault().noReceipts?.includes(room.roomId));
  const setQuiet = (on: boolean) => void updateVault({ noReceipts: [...(vault().noReceipts ?? []).filter((id) => id !== room.roomId), ...(on ? [room.roomId] : [])] }).then(bump, () => {});
  const [backdrop, setBackdrop] = useState(false);
  const [day, setDay] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [safety, setSafety] = useState<string | null>(null);

  useEffect(() => {
    void room.loadMembersIfNeeded().then(bump);
    if (partner) void safetyNumber(partner).then(setSafety);
  }, [room, partner]);

  const state = room.currentState;
  const mayRename = !partner && state.maySendStateEvent('m.room.name', me());
  const mayAvatar = !partner && state.maySendStateEvent('m.room.avatar', me());
  const mayInvite = !partner && state.hasSufficientPowerLevelFor('invite', room.getMember(me())?.powerLevel ?? 0);
  const mayKick = !partner && state.hasSufficientPowerLevelFor('kick', room.getMember(me())?.powerLevel ?? 0);
  const members = room.getMembers().filter((m) => m.membership === 'join' || m.membership === 'invite').sort((a, b) => b.powerLevel - a.powerLevel || a.name.localeCompare(b.name));
  const myLevel = room.getMember(me())?.powerLevel ?? 0;
  const guard = (p: Promise<unknown>) => p.catch(() => setError('Das hat nicht geklappt.'));

  return (
    <Sheet title={partner ? 'Kontakt' : 'Gruppe'} onClose={onClose}>
      <div className="profile-head">
        <button className="avatar-edit" disabled={!mayAvatar} onClick={() => picker.current?.click()} aria-label="Gruppenbild ändern">
          <Avatar id={av.id} name={room.name} mxc={av.mxc} size={104} />
        </button>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const { content_uri } = await mx().uploadContent(f, { type: f.type });
            await guard(mx().sendStateEvent(room.roomId, 'm.room.avatar' as any, { url: content_uri } as any));
          }}
        />
        {mayRename ? (
          <input
            className="title-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== room.name && guard(mx().setRoomName(room.roomId, name.trim()))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label="Gruppenname"
          />
        ) : (
          <h3>{room.name}</h3>
        )}
        <p>{partner ? [partner.slice(1).split(':')[0], presenceLine(partner)].filter(Boolean).join(' · ') : `${room.getJoinedMemberCount()} Mitglieder`}</p>
      </div>
      {partner && <p className="profile-activity"><ActivityLine userId={partner} /></p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="group">
        <Row title={<><Icon.lock /> Ende-zu-Ende-verschlüsselt</>} detail="Nachrichten, Fotos, Dateien und Sprachnachrichten in diesem Chat kann nur lesen, wer am Chat teilnimmt." />
        {partner && safety && (
          <Row title="Sicherheitsnummer" detail={<><code className="safety">{safety}</code>Vergleicht die Nummer persönlich oder am Telefon. Ist sie bei euch beiden gleich, liest garantiert niemand mit.</>} />
        )}
      </div>

      <div className="group">
        <Row title="Medien, Dateien, Links" detail="Alles, was in diesem Chat geteilt wurde, auf einer Seite." onClick={() => setMedia(true)} />
        <Row title="In diesem Chat suchen" detail="Nach Wörtern, Fotos, Links, Dateien oder Sprachnachrichten." onClick={() => setSearching(true)} />
        <Row title="Lesebestätigung in diesem Chat" detail={app.settings.readReceipts ? 'Ausgeschaltet sieht hier niemand, wann du gelesen hast.' : 'In den Einstellungen für alle Chats ausgeschaltet.'} right={<Toggle label="Lesebestätigung in diesem Chat" on={app.settings.readReceipts && !quiet} onChange={(on) => app.settings.readReceipts && setQuiet(!on)} />} />
        <Row title="Zu einem Tag springen" detail="Direkt zu den Nachrichten eines bestimmten Datums." onClick={() => setDay(true)} />
        <Row title="Chat sichern" detail="Die Texte als Datei, verschlossen mit einem eigenen Passwort." onClick={() => setSaving(true)} />
        <Row title="Hintergrund für diesen Chat" detail={chatBackdrop(room.roomId)?.label ?? 'Wie überall'} onClick={() => setBackdrop(true)} />
        <Row
          title="Chat sperren"
          detail={hasPin() ? 'Vor dem Öffnen wird der Code deiner App noch einmal verlangt. In der Liste steht dann nur „Gesperrt“.' : 'Dafür brauchst du zuerst die Code-Sperre (Einstellungen → Schutz auf diesem Gerät).'}
          right={hasPin() ? <Toggle label="Chat sperren" on={isLockedChat(room.roomId)} onChange={(on) => void setLockedChat(room.roomId, on)} /> : <span />}
        />
      </div>

      <Disappearing room={room} />

      <ChatNotify roomId={room.roomId} />
      <div className="group">
        {!isArchived(room) && <Row title={isPinned(room) ? 'Nicht mehr anheften' : 'Oben anheften'} detail="Hält diesen Chat ganz oben in deiner Liste." onClick={() => guard(setPinned(room, !isPinned(room)))} />}
        <Row title={isArchived(room) ? 'Aus dem Archiv holen' : 'Archivieren'} detail="Nur für dich. Die anderen merken davon nichts." onClick={() => guard(setArchived(room, !isArchived(room)))} />
      </div>

      {!partner && (
        <>
          <h4 className="group-title">Mitglieder</h4>
          <div className="group">
            {mayInvite && <button className="person-row accent" onClick={() => setAdding(true)}><span className="avatar icon"><Icon.plus /></span><span className="row-title">Mitglied hinzufügen</span></button>}
            {members.map((m) => (
              <div className="person-row" key={m.userId}>
                <Avatar id={m.userId} name={m.name} mxc={m.getMxcAvatarUrl()} size={40} />
                <span className="row-text">
                  <span className="row-title">{m.userId === me() ? 'Du' : m.name}</span>
                  <span className="row-detail">{m.membership === 'invite' ? 'eingeladen' : <>{m.powerLevel >= 100 ? 'Admin' : m.powerLevel >= 50 ? 'Verwaltung' : m.userId.slice(1).split(':')[0]}{activityOf(m.userId) && <> · <ActivityLine userId={m.userId} /></>}</>}</span>
                </span>
                {myLevel >= 100 && m.userId !== me() && m.membership === 'join' && m.powerLevel < 100 && (
                  <button className="link" onClick={() => guard(mx().setPowerLevel(room.roomId, m.userId, m.powerLevel >= 50 ? 0 : 50))}>{m.powerLevel >= 50 ? 'Verwaltung entziehen' : 'Zur Verwaltung'}</button>
                )}
                {mayKick && m.userId !== me() && m.powerLevel < (room.getMember(me())?.powerLevel ?? 0) && (
                  <button className="link danger" onClick={() => guard(mx().kick(room.roomId, m.userId))}>Entfernen</button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <div className="group">
        {partner && (
          <Row danger title={blocked().includes(partner) ? 'Blockierung aufheben' : 'Blockieren'} onClick={() => guard(setBlocked(partner, !blocked().includes(partner)))} />
        )}
        {confirm ? (
          <Row danger title={partner ? 'Wirklich löschen? Der Verlauf verschwindet auf diesem Konto.' : 'Wirklich verlassen?'} onClick={() => guard(leave(room))} />
        ) : (
          <Row danger title={partner ? 'Chat löschen' : 'Gruppe verlassen'} onClick={() => setConfirm(true)} />
        )}
      </div>
      {adding && <AddMember room={room} onClose={() => setAdding(false)} />}
      {searching && <ChatSearch room={room} onClose={() => (setSearching(false), onClose())} />}
      {media && <MediaSheet room={room} onClose={() => setMedia(false)} onJump={() => (setMedia(false), onClose())} />}
      {day && <DaySheet room={room} onClose={() => setDay(false)} onJump={() => (setDay(false), onClose())} />}
      {saving && <ExportSheet room={room} onClose={() => setSaving(false)} />}
      {backdrop && <BackdropPicker roomId={room.roomId} onClose={() => setBackdrop(false)} />}
    </Sheet>
  );
}

function AddMember({ room, onClose }: { room: Room; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const inRoom = new Set(room.getMembers().filter((m) => m.membership === 'join' || m.membership === 'invite').map((m) => m.userId));
  const people = usePeople(query).filter((p) => !inRoom.has(p.userId));
  const typed = query.trim().replace(/^@/, '').toLowerCase();
  const exact = /^[a-z0-9._=\-/+]+$/.test(typed) && !inRoom.has(toUserId(typed)) && !people.some((p) => p.userId === toUserId(typed));
  const add = (userId: string) =>
    mx().invite(room.roomId, userId).then(onClose, () => setError('Diese Person konnte nicht hinzugefügt werden.'));
  return (
    <Sheet title="Mitglied hinzufügen" onClose={onClose}>
      <label className="search">
        <Icon.search />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name oder Benutzername" autoCapitalize="none" autoFocus />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="group">
        {people.map((p) => <PersonRow key={p.userId} p={p} onClick={() => void add(p.userId)} />)}
        {exact && <PersonRow p={{ userId: toUserId(typed), name: typed }} onClick={() => void add(toUserId(typed))} />}
        {people.length === 0 && !exact && <p className="hint">Niemand gefunden.</p>}
      </div>
    </Sheet>
  );
}

/**
 * Messages in this chat delete themselves after a while. The countdown rides
 * along inside each message, so both sides stop showing it at the same moment
 * and each side removes its own from the server.
 */
function Disappearing({ room }: { room: Room }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const ms = expireMs(room);
  const mayChange = room.currentState.maySendStateEvent('de.kimbo.expire', me());

  const choose = async (next: number) => {
    setError('');
    try {
      await setExpireMs(room, next);
      setOpen(false);
      bump();
    } catch {
      setError('Dafür fehlen dir in dieser Gruppe die Rechte.');
    }
  };

  return (
    <>
      <h4 className="group-title">Selbstlöschende Nachrichten</h4>
      <div className="group">
        <Row
          title="Nachrichten verschwinden lassen"
          detail={ms > 0 ? `${expireLabel(ms)} verschwindet jede neue Nachricht bei beiden.` : 'Aus. Nachrichten bleiben, bis jemand sie löscht.'}
          right={mayChange ? undefined : <span className="row-detail">gesperrt</span>}
          onClick={mayChange ? () => setOpen(true) : undefined}
        />
      </div>
      {open && (
        <Sheet title="Selbstlöschende Nachrichten" onClose={() => setOpen(false)}>
          <p className="lead">Gilt für alle neuen Nachrichten in diesem Chat, auch für die der anderen Seite. Schon gesendete bleiben, wie sie sind.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="group">
            {EXPIRE_CHOICES.map((c) => (
              <Row key={c.ms} title={c.label} right={c.ms === ms ? <Icon.check /> : undefined} onClick={() => void choose(c.ms)} />
            ))}
          </div>
          <p className="hint">Wer die Nachricht vorher abfotografiert, behält sie trotzdem. Das kann keine App verhindern.</p>
        </Sheet>
      )}
    </>
  );
}

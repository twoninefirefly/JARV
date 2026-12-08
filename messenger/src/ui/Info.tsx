import { useEffect, useRef, useState } from 'react';
import type { Room } from 'matrix-js-sdk';
import { activityOf, app, bump, dmPartner, me, mx, presenceLine, safetyNumber, toUserId, useApp } from '../mx';
import { Avatar, Icon, Row, Sheet } from './bits';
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

      <ChatNotify roomId={room.roomId} />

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
                  <span className="row-detail">{m.membership === 'invite' ? 'eingeladen' : <>{m.powerLevel >= 100 ? 'Admin' : m.userId.slice(1).split(':')[0]}{activityOf(m.userId) && <> · <ActivityLine userId={m.userId} /></>}</>}</span>
                </span>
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

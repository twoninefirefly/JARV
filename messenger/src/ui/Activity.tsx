// "What I'm doing right now": the editor, and the lobby strip that shows
// everyone's activity at the top of the chat list.
import { useState } from 'react';
import { ACTIVITY_MAX, clock, ACTIVITY_PRESETS, activityOf, chatRooms, isOnline, me, mx, openDirectChat, setActivity, useApp } from '../mx';
import { Avatar, Icon, Sheet } from './bits';
import { EmojiPicker } from './Emoji';
import { openChat } from './App';

/** How long an activity stays: label and the time it ends (0 = until changed). */
const DURATIONS: [string, () => number][] = [
  ['Bis ich es ändere', () => 0],
  ['30 Min', () => Date.now() + 30 * 60_000],
  ['1 Std', () => Date.now() + 60 * 60_000],
  ['4 Std', () => Date.now() + 4 * 60 * 60_000],
  ['Heute', () => new Date().setHours(24, 0, 0, 0)],
];

export function ActivityEditor({ onClose }: { onClose: () => void }) {
  const current = activityOf(me());
  const [emoji, setEmoji] = useState(current?.emoji || '💬');
  const [text, setText] = useState(current?.text ?? '');
  const [picking, setPicking] = useState(false);
  const [length, setLength] = useState(0);
  const save = (e: string, t: string) => {
    void setActivity(t.trim() ? e : '', t, DURATIONS[length][1]());
    onClose();
  };

  return (
    <Sheet title="Aktivität" onClose={onClose} action={<button className="link strong" disabled={!text.trim()} onClick={() => save(emoji, text)}>Fertig</button>}>
      <div className="activity-edit">
        <button className="activity-emoji" onClick={() => setPicking(!picking)} aria-label="Emoji wählen">{emoji}</button>
        <input
          value={text}
          maxLength={ACTIVITY_MAX - 8}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && text.trim() && save(emoji, text)}
          placeholder="Was machst du gerade?"
          aria-label="Aktivität"
          autoFocus
        />
      </div>
      {picking ? (
        <div className="activity-picker">
          <EmojiPicker onPick={(e) => { setEmoji(e); setPicking(false); }} />
        </div>
      ) : (
        <>
          <h4 className="group-title">Dauer</h4>
          <div className="chips" role="radiogroup" aria-label="Dauer">
            {DURATIONS.map(([label], i) => (
              <button key={label} role="radio" aria-checked={i === length} className={i === length ? 'chip on' : 'chip'} onClick={() => setLength(i)}>{label}</button>
            ))}
          </div>
          <h4 className="group-title">Vorschläge</h4>
          <div className="group">
            {ACTIVITY_PRESETS.map(([e, t]) => (
              <button key={t} className="person-row" onClick={() => save(e, t)}>
                <span className="preset-emoji">{e}</span>
                <span className="row-title">{t}</span>
              </button>
            ))}
          </div>
          {current && (
            <div className="group">
              <button className="row danger" onClick={() => save('', '')}><span className="row-title">Aktivität entfernen</span></button>
            </div>
          )}
          {current?.until ? <p className="hint">Deine Aktivität endet um {clock(current.until)} Uhr von selbst.</p> : null}
          <p className="hint">Alle Mitglieder, mit denen du einen Chat hast, sehen deine Aktivität.</p>
        </>
      )}
    </Sheet>
  );
}

/** Emoji badge + text, wherever a person's activity is shown inline. */
export function ActivityLine({ userId }: { userId: string }) {
  const a = activityOf(userId);
  if (!a) return null;
  return <span className="activity-line">{a.emoji} {a.text}</span>;
}

/** The lobby: me first, then everyone I chat with who is online or has set an activity. */
export function Lobby() {
  useApp();
  const [editing, setEditing] = useState(false);
  const mine = activityOf(me());
  const self = mx().getUser(me());

  const people = new Map<string, { name: string; mxc?: string | null }>();
  for (const room of chatRooms()) {
    for (const m of room.getJoinedMembers()) {
      if (m.userId !== me()) people.set(m.userId, { name: m.name, mxc: m.getMxcAvatarUrl() });
    }
  }
  const shown = [...people.entries()]
    .map(([userId, p]) => ({ userId, ...p, activity: activityOf(userId), online: isOnline(userId) }))
    .filter((p) => p.activity || p.online)
    .sort((a, b) => Number(Boolean(b.activity)) - Number(Boolean(a.activity)) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));

  return (
    <div className="lobby" aria-label="Lobby">
      <button className="lobby-card me" onClick={() => setEditing(true)}>
        <span className={`lobby-avatar ${mine ? 'ring' : ''}`}>
          <Avatar id={me()} name={self?.displayName ?? me()} mxc={self?.avatarUrl} size={56} />
          <i className="lobby-badge">{mine?.emoji || <Icon.plus />}</i>
        </span>
        <span className="lobby-name">Du</span>
        <span className="lobby-text">{mine?.text || 'Aktivität setzen'}</span>
      </button>
      {shown.map((p) => (
        <button key={p.userId} className="lobby-card" onClick={() => void openDirectChat(p.userId).then(openChat)}>
          <span className={`lobby-avatar ${p.activity ? 'ring' : ''}`}>
            <Avatar id={p.userId} name={p.name} mxc={p.mxc} size={56} online={p.online} />
            {p.activity?.emoji && <i className="lobby-badge">{p.activity.emoji}</i>}
          </span>
          <span className="lobby-name">{p.name.split(' ')[0]}</span>
          <span className="lobby-text">{p.activity?.text || 'online'}</span>
        </button>
      ))}
      {editing && <ActivityEditor onClose={() => setEditing(false)} />}
    </div>
  );
}

// Setting up the harmless space, from inside the real app.
import { useState, type FormEvent } from 'react';
import { PIN_MIN, isCurrentPin, matchesPanicCode } from '../vault';
import { hasDecoy, readDecoy, setDecoy, starterDecoy, updateDecoy, type Decoy, type DecoyChat } from '../decoy';
import { Icon, Row, Sheet } from './bits';

export function DecoyRow({ onOpen }: { onOpen: () => void }) {
  return (
    <Row
      title="Tarn-Bereich"
      detail={hasDecoy()
        ? 'Eingerichtet. Ein zweiter Code öffnet harmlose Chats statt deiner echten.'
        : 'Ein zweiter Code, der eine harmlose Version der App öffnet. Deine echten Chats bleiben unsichtbar.'}
      onClick={onOpen}
    />
  );
}

export function DecoySheet({ onClose }: { onClose: () => void }) {
  const exists = hasDecoy();
  const [code, setCode] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [content, setContent] = useState<Decoy | null>(null);

  if (content) return <DecoyEditor content={content} onChange={setContent} onClose={onClose} />;

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (code.length < PIN_MIN) return setError(`Der Code braucht mindestens ${PIN_MIN} Zeichen.`);
    if (code !== again) return setError('Die beiden Eingaben stimmen nicht überein.');
    setBusy(true);
    if (await isCurrentPin(code)) {
      setBusy(false);
      return setError('Das ist dein normaler Code. Der Tarn-Code muss ein anderer sein.');
    }
    if (await matchesPanicCode(code)) {
      setBusy(false);
      return setError('Das ist dein Notfall-Code. Der Tarn-Code muss ein anderer sein.');
    }
    await setDecoy(code, starterDecoy());
    setBusy(false);
    setContent(starterDecoy());
  };

  const unlockForEdit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const data = await readDecoy(code);
    setBusy(false);
    if (!data) return setError('Mit diesem Code geht der Tarn-Bereich nicht auf.');
    setContent(data);
  };

  return (
    <Sheet title="Tarn-Bereich" onClose={onClose}>
      <form onSubmit={exists ? unlockForEdit : create}>
        <p className="lead">
          {exists
            ? 'Gib den Tarn-Code ein, um die harmlosen Chats zu ändern.'
            : 'Wirst du gezwungen, die App zu öffnen, gibst du diesen Code ein. Dann erscheint Kimbo mit harmlosen Chats, die du vorher selbst schreibst. Von außen ist kein Unterschied zu sehen, und von dort kommt niemand an deine echten Chats.'}
        </p>
        <div className="field-group">
          <input type="password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Tarn-Code" autoComplete="off" autoFocus required />
          {!exists && <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Noch einmal" autoComplete="off" required />}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{exists ? 'Chats bearbeiten' : 'Tarn-Bereich einrichten'}</button>
        {exists && <button type="button" className="link danger" onClick={() => void setDecoy(null).then(onClose)}>Tarn-Bereich entfernen</button>}
        <p className="hint">
          Der Tarn-Bereich liegt getrennt verschlüsselt auf diesem Gerät. Der eine Code öffnet nie das, was dem anderen gehört.
        </p>
      </form>
    </Sheet>
  );
}

function DecoyEditor({ content, onChange, onClose }: { content: Decoy; onChange: (d: Decoy) => void; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const save = async (next: Decoy) => {
    onChange(next);
    await updateDecoy(next);
  };
  const chat = content.chats.find((c) => c.id === open);
  if (chat) {
    return (
      <ChatEditor
        chat={chat}
        onClose={() => setOpen(null)}
        onSave={(next) => void save({ ...content, chats: content.chats.map((c) => (c.id === next.id ? next : c)) })}
        onDelete={() => {
          void save({ ...content, chats: content.chats.filter((c) => c.id !== chat.id) });
          setOpen(null);
        }}
      />
    );
  }
  return (
    <Sheet title="Tarn-Chats" onClose={onClose}>
      <p className="lead">Das sieht jemand, der den Tarn-Code eingibt. Schreib hier ruhig Alltägliches hinein, das zu dir passt.</p>
      <div className="field-group">
        <input
          value={content.name}
          onChange={(e) => void save({ ...content, name: e.target.value })}
          placeholder="Dein Name im Tarn-Bereich"
          aria-label="Dein Name im Tarn-Bereich"
        />
      </div>
      <div className="group">
        {content.chats.map((c) => (
          <Row key={c.id} title={c.name} detail={`${c.messages.length} Nachrichten`} onClick={() => setOpen(c.id)} />
        ))}
        <Row
          title="Chat hinzufügen"
          onClick={() => {
            const id = `d${Date.now().toString(36)}`;
            void save({ ...content, chats: [...content.chats, { id, name: 'Neuer Kontakt', messages: [] }] });
            setOpen(id);
          }}
        />
      </div>
      <p className="hint">Alles hier bleibt auf diesem Gerät und wird nie gesendet.</p>
    </Sheet>
  );
}

function ChatEditor({ chat, onClose, onSave, onDelete }: { chat: DecoyChat; onClose: () => void; onSave: (c: DecoyChat) => void; onDelete: () => void }) {
  const [draft, setDraft] = useState(chat);
  const put = (next: DecoyChat) => {
    setDraft(next);
    onSave(next);
  };
  return (
    <Sheet title="Tarn-Chat" onClose={onClose}>
      <div className="field-group">
        <input value={draft.name} onChange={(e) => put({ ...draft, name: e.target.value })} placeholder="Name" aria-label="Name des Kontakts" />
      </div>
      <div className="decoy-msgs">
        {draft.messages.map((m, i) => (
          <div key={i} className={`decoy-msg ${m.mine ? 'mine' : ''}`}>
            <button
              className="decoy-who"
              onClick={() => put({ ...draft, messages: draft.messages.map((x, j) => (j === i ? { ...x, mine: !x.mine } : x)) })}
            >
              {m.mine ? 'Du' : draft.name || 'Andere'}
            </button>
            <input
              value={m.text}
              onChange={(e) => put({ ...draft, messages: draft.messages.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
              aria-label="Nachrichtentext"
            />
            <button className="decoy-x" aria-label="Nachricht entfernen" onClick={() => put({ ...draft, messages: draft.messages.filter((_, j) => j !== i) })}><Icon.close /></button>
          </div>
        ))}
      </div>
      <div className="group">
        <Row
          title="Nachricht hinzufügen"
          onClick={() => {
            const last = draft.messages[draft.messages.length - 1];
            put({ ...draft, messages: [...draft.messages, { mine: !last?.mine, text: '', at: Date.now() - draft.messages.length * 60_000 }] });
          }}
        />
      </div>
      <button className="link danger" onClick={onDelete}>Diesen Chat löschen</button>
      <p className="hint">Antippen von „Du“ schaltet um, wer die Nachricht geschrieben hat.</p>
    </Sheet>
  );
}

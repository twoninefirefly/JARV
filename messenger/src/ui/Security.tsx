// Screens and sheets for everything that keeps the app private on the device:
// the app lock, the neutral look, and notifications that give nothing away.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { bump, lockNow, logout, previewNotification, pushActive, pushSupported, refreshCovers, turnOffPush, turnOnPush, unlockApp } from '../mx';
import { SKINS, applySkin, currentSkin, skinIcon } from '../skin';
import { mutedNow } from '../shared';
import { BACKDROPS, BLUR_MAX, applyBackdrop, backdropBlur, backdropThumb, chatBackdrop, currentBackdrop, ownBackdrop, setBackdropBlur, setChatBackdrop, setOwnBackdrop, shrinkPhoto } from '../backdrop';
import { PIN_MIN, attemptsLeft, hasPanicCode, hasPin, isCurrentPin, setPanicCode, setPin, unlock, updateVault, vault, type Disguise } from '../vault';
import { Icon, Row, Sheet, Toggle } from './bits';
import { DecoyRow, DecoySheet } from './DecoySetup';
import { hasDecoy, readDecoy } from '../decoy';
import { bioAvailable, bioCode, bioEnable, bioOff, bioOn } from '../bio';
import { TONES, playTone } from '../tones';

export function Brand({ line }: { line?: string }) {
  const skin = currentSkin();
  return (
    <div className="brand">
      <img src={skinIcon(skin)} alt="" />
      <h1 className="wordmark">{skin.name}</h1>
      <p>{line ?? skin.tagline}</p>
    </div>
  );
}

/** Shown for a moment when the app opens: the symbol and the name, nothing else. */
export function Splash({ waiting }: { waiting: boolean }) {
  const skin = currentSkin();
  return (
    <div className="splash">
      <span className="mark"><img src={skinIcon(skin)} alt="" /></span>
      <span className="wordmark">{skin.name}</span>
      <span className={`spinner ${waiting ? '' : 'hidden'}`} />
    </div>
  );
}

/** The app lock. Shows nothing but a neutral name and a passcode field. */
export function Locked() {
  const [pin, setPinValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const result = await unlockApp(pin);
    if (result === 'wrong') {
      setPinValue('');
      setError(`Falscher Code. Noch ${attemptsLeft()} Versuche, danach wird dieses Gerät abgemeldet.`);
      setBusy(false);
    }
  };
  const withBody = async () => {
    setBusy(true);
    setError('');
    const code = await bioCode();
    if (code === null) return setBusy(false);
    const result = await unlockApp(code);
    if (result === 'wrong') {
      // The code was changed since; the fingerprint no longer fits it.
      bioOff();
      setError('Das hat nicht geklappt. Gib bitte deinen Code ein.');
      setBusy(false);
    }
  };
  return (
    <div className="auth locked">
      <form className="auth-card" onSubmit={submit}>
        <Brand line="Code eingeben" />
        <div className="field-group">
          <input type="password" value={pin} onChange={(e) => setPinValue(e.target.value)} placeholder="Code" aria-label="Code" autoComplete="off" autoFocus required />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || !pin}>{busy ? 'Einen Moment …' : 'Entsperren'}</button>
        {bioOn() && <button type="button" className="secondary bio-btn" disabled={busy} onClick={() => void withBody()}>Mit Fingerabdruck oder Gesicht</button>}
      </form>
    </div>
  );
}

export function Offline() {
  return (
    <div className="auth">
      <div className="auth-card">
        <Brand line="Keine Verbindung" />
        <p className="lead">Der Server ist gerade nicht erreichbar. Sobald die Verbindung steht, geht es von selbst weiter.</p>
        <button className="primary" onClick={() => location.reload()}>Erneut versuchen</button>
        <button className="link" onClick={() => void logout()}>Abmelden</button>
      </div>
    </div>
  );
}

// ---- app lock --------------------------------------------------------------

const LOCK_TIMES: [seconds: number, label: string][] = [
  [60, 'Nach 1 Minute'],
  [300, 'Nach 5 Minuten'],
  [900, 'Nach 15 Minuten'],
  [3600, 'Nach 1 Stunde'],
];

export function LockSettings() {
  const [sheet, setSheet] = useState<'set' | 'remove' | null>(null);
  const [panic, setPanic] = useState(false);
  const [tarn, setTarn] = useState(false);
  const [bio, setBio] = useState(false);
  const [canBio, setCanBio] = useState(false);
  useEffect(() => void bioAvailable().then(setCanBio), []);
  const [, force] = useState(0);
  const locked = hasPin();
  const v = vault();
  const change = (patch: Parameters<typeof updateVault>[0]) => void updateVault(patch).then(() => force((n) => n + 1));
  return (
    <>
      <div className="group">
        <Row
          title="App-Sperre"
          detail={locked ? 'Aktiv. Ohne Code ist auf diesem Gerät nichts lesbar.' : 'Code zum Öffnen der App. Verschlüsselt alles, was auf diesem Gerät gespeichert ist.'}
          right={<Toggle label="App-Sperre" on={locked} onChange={(on) => setSheet(on ? 'set' : 'remove')} />}
        />
        {locked && <Row title="Code ändern" onClick={() => setSheet('set')} />}
        {locked && (
          <label className="row">
            <span className="row-text"><span className="row-title">Automatisch sperren</span></span>
            <select value={v.lockAfter} onChange={(e) => change({ lockAfter: Number(e.target.value) })} aria-label="Automatisch sperren">
              {LOCK_TIMES.map(([s, label]) => <option key={s} value={s}>{label}</option>)}
            </select>
          </label>
        )}
        {locked && (canBio || bioOn()) && (
          <Row
            title="Mit Fingerabdruck oder Gesicht entsperren"
            detail={bioOn() ? 'Eingeschaltet. Der Code funktioniert weiterhin.' : 'Statt den Code zu tippen. Die Prüfung macht dein Gerät selbst; die App sieht deinen Fingerabdruck nie.'}
            right={<Toggle label="Mit Fingerabdruck oder Gesicht entsperren" on={bioOn()} onChange={(on) => { if (on) setBio(true); else { bioOff(); force((n) => n + 1); } }} />}
          />
        )}
        {locked && <Row title="Jetzt sperren" onClick={lockNow} />}
        {locked && <DecoyRow onOpen={() => setTarn(true)} />}
        {locked && (
          <Row
            title="Notfall-Code"
            detail={hasPanicCode() ? 'Eingerichtet. Dieser Code löscht beim Entsperren alles von diesem Gerät.' : 'Ein zweiter Code, der die App nicht öffnet, sondern dieses Gerät sofort leert.'}
            onClick={() => setPanic(true)}
          />
        )}
        <Row title="Inhalt beim App-Wechsel verbergen" detail="Im App-Umschalter erscheint nur eine leere Fläche." right={<Toggle label="Inhalt beim App-Wechsel verbergen" on={v.cover} onChange={(on) => change({ cover: on })} />} />
      </div>
      {sheet && <PinSheet mode={sheet} onClose={() => { setSheet(null); force((n) => n + 1); }} />}
      {bio && <BioSheet onClose={() => { setBio(false); force((n) => n + 1); }} />}
      {panic && <PanicSheet onClose={() => { setPanic(false); force((n) => n + 1); }} />}
      {tarn && <DecoySheet onClose={() => { setTarn(false); force((n) => n + 1); }} />}
    </>
  );
}

let bioFails = 0;

function BioSheet({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    if (!(await isCurrentPin(code))) {
      await new Promise((r) => setTimeout(r, 900));
      // Guessing the code here must not be easier than on the lock screen.
      if (++bioFails >= 5) {
        bioFails = 0;
        return lockNow();
      }
      setBusy(false);
      return setError('Der Code stimmt nicht.');
    }
    bioFails = 0;
    const result = await bioEnable(code, currentSkin().name);
    if (result === 'ok') return onClose();
    setBusy(false);
    setError(result === 'unsupported' ? 'Dieses Gerät oder dieser Browser kann das leider nicht.' : 'Abgebrochen. Versuch es nochmal.');
  };
  return (
    <Sheet title="Fingerabdruck oder Gesicht" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="lead">Gib einmal deinen Code ein. Danach fragt dein Gerät nach Fingerabdruck oder Gesicht und öffnet die App damit. Der Code bleibt gültig, und der Notfall-Code auch.</p>
        <div className="field-group"><input type="password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Dein Code" aria-label="Dein Code" autoComplete="off" autoFocus required /></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || !code}>{busy ? 'Einen Moment …' : 'Einschalten'}</button>
        <p className="hint">Wer dein Gerät mit deinem Finger oder Gesicht entsperren kann, kommt dann auch in die App. Wenn du das nicht willst, lass es aus.</p>
      </form>
    </Sheet>
  );
}

function PinSheet({ mode, onClose }: { mode: 'set' | 'remove'; onClose: () => void }) {
  const had = hasPin();
  const [current, setCurrent] = useState('');
  const [pin, setPinValue] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'set' && pin.length < PIN_MIN) return setError(`Der Code braucht mindestens ${PIN_MIN} Zeichen.`);
    if (mode === 'set' && pin !== again) return setError('Die beiden Eingaben stimmen nicht überein.');
    setBusy(true);
    if (had && (await unlock(current)) !== 'ok') {
      setBusy(false);
      return setError('Der aktuelle Code stimmt nicht.');
    }
    await setPin(mode === 'set' ? pin : null);
    // The fingerprint guarded the old code; it has to be switched on again for the new one.
    bioOff();
    onClose();
  };
  return (
    <Sheet title={mode === 'remove' ? 'App-Sperre ausschalten' : had ? 'Code ändern' : 'App-Sperre einrichten'} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="lead">
          {mode === 'remove'
            ? 'Danach liegt die Anmeldung wieder ungeschützt auf diesem Gerät.'
            : `Mindestens ${PIN_MIN} Zeichen, Ziffern oder Buchstaben. Je länger, desto sicherer. Nach 10 falschen Versuchen wird dieses Gerät abgemeldet. Es gibt keine Möglichkeit, den Code zurückzusetzen.`}
        </p>
        <div className="field-group">
          {had && <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Aktueller Code" autoComplete="off" autoFocus required />}
          {mode === 'set' && <input type="password" value={pin} onChange={(e) => setPinValue(e.target.value)} placeholder="Neuer Code" autoComplete="off" autoFocus={!had} required />}
          {mode === 'set' && <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Neuen Code wiederholen" autoComplete="off" required />}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className={`primary ${mode === 'remove' ? 'danger' : ''}`} disabled={busy}>{mode === 'remove' ? 'Ausschalten' : 'Speichern'}</button>
      </form>
    </Sheet>
  );
}

// ---- neutral look ----------------------------------------------------------

export function SkinPicker({ onClose }: { onClose: () => void }) {
  const [active, setActive] = useState(currentSkin().id);
  return (
    <Sheet title="Erscheinungsbild" onClose={onClose}>
      <p className="lead">Name und Symbol, mit denen die App auf dem Home-Bildschirm und im Browser erscheint. Wähle zuerst aus und installiere die App danach.</p>
      <div className="skins">
        {SKINS.map((s) => (
          <button
            key={s.id}
            className={`skin ${active === s.id ? 'on' : ''}`}
            aria-pressed={active === s.id}
            onClick={() => {
              applySkin(s.id);
              setActive(s.id);
              // A notification must carry the new disguise's icon, not the old one.
              void refreshCovers();
              bump();
            }}
          >
            <img src={skinIcon(s)} alt="" />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">Ist die App schon installiert, entferne sie vom Home-Bildschirm und füge sie neu hinzu. Auf dem iPhone kannst du den Namen beim Hinzufügen zusätzlich frei ändern.</p>
    </Sheet>
  );
}

/**
 * The picture behind the screens, for the whole app or, with a chat given, for
 * that one chat. Kept on this device only.
 */
export function BackdropPicker({ onClose, roomId }: { onClose: () => void; roomId?: string }) {
  const [, redraw] = useState(0);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const active = roomId ? chatBackdrop(roomId)?.id ?? '' : currentBackdrop().id;
  const choose = (id: string) => {
    if (roomId) setChatBackdrop(roomId, id || null);
    else applyBackdrop(id);
    redraw((n) => n + 1);
    bump();
  };
  return (
    <Sheet title={roomId ? 'Hintergrund für diesen Chat' : 'Chat-Hintergrund'} onClose={onClose}>
      <p className="lead">
        {roomId
          ? 'Dieser Chat bekommt ein eigenes Bild. Alle anderen behalten das aus den Einstellungen.'
          : 'Such dir eine Vorlage aus oder nimm ein eigenes Foto. Auf dem Sperrbildschirm ist es scharf zu sehen, hinter der Chatliste und den Nachrichten verschwommen, damit alles gut lesbar bleibt.'}
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="backdrops">
        {roomId && (
          <button className={`backdrop ${active === '' ? 'on' : ''}`} aria-pressed={active === ''} onClick={() => choose('')}>
            <span className="sheet-thumb thumb-same" style={{ backgroundImage: backdropThumb(currentBackdrop()) ? `url("${backdropThumb(currentBackdrop())}")` : undefined }} />
            <span>Wie überall</span>
          </button>
        )}
        {BACKDROPS.map((b) => (
          <button
            key={b.id}
            className={`backdrop ${active === b.id ? 'on' : ''}`}
            aria-pressed={active === b.id}
            onClick={() => (b.id === 'eigen' && !ownBackdrop() ? file.current?.click() : choose(b.id))}
          >
            <span className={`sheet-thumb thumb-${b.id}`} style={{ backgroundImage: backdropThumb(b) ? `url("${backdropThumb(b)}")` : undefined }}>
              {b.id === 'eigen' && !ownBackdrop() && <Icon.plus />}
            </span>
            <span>{b.label}</span>
          </button>
        ))}
      </div>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (!picked) return;
          setError('');
          try {
            setOwnBackdrop(await shrinkPhoto(picked));
            choose('eigen');
          } catch {
            setError('Dieses Bild konnte nicht gelesen werden.');
          }
        }}
      />
      {ownBackdrop() && (
        <div className="group">
          <Row title="Anderes Foto wählen" onClick={() => file.current?.click()} />
          <Row danger title="Eigenes Foto entfernen" onClick={() => { setOwnBackdrop(''); if (currentBackdrop().id === 'eigen') applyBackdrop('ringe'); redraw((n) => n + 1); bump(); }} />
        </div>
      )}
      {!roomId && (
        <>
          <h4 className="group-title">Wie stark es verschwimmt</h4>
          <div className="group">
            <label className="row slider-row">
              <span>scharf</span>
              <input type="range" min={0} max={BLUR_MAX} step={1} defaultValue={backdropBlur()} aria-label="Wie stark der Hintergrund verschwimmt" onChange={(e) => setBackdropBlur(Number(e.target.value))} />
              <span>weich</span>
            </label>
          </div>
        </>
      )}
      <p className="hint">Bleibt nur auf diesem Gerät. Ein eigenes Foto wird verkleinert hier gespeichert und nirgends hochgeladen. „Ohne“ lässt den Hintergrund leer.</p>
    </Sheet>
  );
}

// ---- notifications that give nothing away ----------------------------------

const COVERS: [title: string, body: string][] = [
  ['Erinnerung', 'Du hast eine neue Erinnerung.'],
  ['Kalender', 'Ein Termin wurde aktualisiert.'],
  ['Notizen', 'Eine Notiz wurde geändert.'],
  ['Wetter', 'Die Vorhersage wurde aktualisiert.'],
  ['Update', 'Neue Inhalte sind verfügbar.'],
  ['Fitness', 'Zeit, dich zu bewegen.'],
  ['Musik', 'Neue Titel für dich.'],
  ['Podcasts', 'Eine neue Folge ist da.'],
];

export function NotifySettings() {
  const [, force] = useState(0);
  const n = vault().notify;
  const supported = 'Notification' in window;
  const change = (patch: Partial<typeof n>) =>
    void updateVault({ notify: { ...vault().notify, ...patch } })
      .then(refreshCovers)
      .then(() => force((x) => x + 1));
  return (
    <div className="group">
      <Row
        title="Mitteilungen"
        detail={
          !supported
            ? 'Dieser Browser unterstützt keine Mitteilungen.'
            : vault().pushOn
              ? 'Angezeigt wird nie, wer schreibt oder was, sondern dein Tarntext.'
              : 'Nur solange die App geöffnet oder im Hintergrund ist. Angezeigt wird nie, wer schreibt oder was, sondern dein Tarntext.'
        }
        right={
          <Toggle
            label="Mitteilungen"
            on={n.enabled && supported && Notification.permission === 'granted'}
            onChange={async (on) => {
              if (on && (!supported || (await Notification.requestPermission()) !== 'granted')) return;
              change({ enabled: on });
            }}
          />
        }
      />
      <label className="row">
        <span className="row-text"><span className="row-title">Ton bei neuer Nachricht</span><span className="row-detail">Solange die App offen ist. Pro Chat änderbar.</span></span>
        <select value={n.tone ?? 'kein'} onChange={(e) => { playTone(e.target.value); change({ tone: e.target.value }); }} aria-label="Ton bei neuer Nachricht">
          {TONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      {'vibrate' in navigator && <Row title="Vibrieren" detail="Kurz vibrieren, wenn etwas ankommt. Geht nicht auf jedem Gerät." right={<Toggle label="Vibrieren" on={Boolean(n.vibrate)} onChange={(vibrate) => change({ vibrate })} />} />}
      {n.enabled && <PushRow />}
      {n.enabled && (
        <>
          <NotifyExample title={n.title || 'Erinnerung'} body={n.body} />
          <DisguiseFields value={n} onChange={(d) => change({ title: d.title ?? '', body: d.body ?? '' })} titlePlaceholder="Titel" bodyPlaceholder="Text" />
          <div className="row chips-row">
            {COVERS.map(([title, body]) => <button key={title} className="chip" onClick={() => change({ title, body })}>{title}</button>)}
          </div>
          <Row title="Vorschau anzeigen" onClick={() => previewNotification(n.title || 'Erinnerung', n.body)} />
        </>
      )}
    </div>
  );
}

/** A small lock screen showing what others would see when a message arrives. */
export function NotifyExample({ title, body }: { title: string; body: string }) {
  const skin = currentSkin();
  const now = new Date();
  return (
    <div className="row notify-example" aria-label="Beispiel: so sieht die Mitteilung auf dem Sperrbildschirm aus">
      <div className="lockscreen" aria-hidden="true">
        <span className="lock-date">{now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <span className="lock-time">{now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>
        <div className="lock-note">
          <img src={skinIcon(skin)} alt="" />
          <div>
            <p><b>{title}</b><i>jetzt</i></p>
            <span>{body || ' '}</span>
          </div>
        </div>
      </div>
      <p className="hint">So sieht es auf dem Sperrbildschirm aus: dein Tarntext und das Symbol aus „Erscheinungsbild“ ({skin.name}). Kein Name, kein Inhalt.</p>
    </div>
  );
}

export function DisguiseFields({ value, onChange, titlePlaceholder, bodyPlaceholder }: { value: Disguise; onChange: (d: Disguise) => void; titlePlaceholder: string; bodyPlaceholder: string }) {
  return (
    <div className="row fields-row">
      <input value={value.title ?? ''} maxLength={40} placeholder={titlePlaceholder} aria-label="Titel der Mitteilung" onChange={(e) => onChange({ ...value, title: e.target.value })} />
      <input value={value.body ?? ''} maxLength={120} placeholder={bodyPlaceholder} aria-label="Text der Mitteilung" onChange={(e) => onChange({ ...value, body: e.target.value })} />
    </div>
  );
}

/** Per chat: its own cover text, or silence. Kept on this device only. */
export function ChatNotify({ roomId }: { roomId: string }) {
  const [, force] = useState(0);
  const n = vault().notify;
  const own = n.perChat[roomId] ?? {};
  const change = (d: Disguise) => {
    const perChat = { ...vault().notify.perChat };
    if (!d.title && !d.body && !d.muted && !d.mutedUntil && !d.tone) delete perChat[roomId];
    else perChat[roomId] = d;
    void updateVault({ notify: { ...vault().notify, perChat } })
      .then(refreshCovers)
      .then(() => force((x) => x + 1));
  };
  return (
    <>
      <h4 className="group-title">Mitteilung für diesen Chat</h4>
      <div className="group">
        <Row title="Stumm" detail="Keine Mitteilung, wenn hier jemand schreibt." right={<Toggle label="Stumm" on={mutedNow(own)} onChange={(muted) => change({ ...own, muted, mutedUntil: undefined })} />} />
        {!mutedNow(own) && (
          <label className="row">
            <span className="row-text"><span className="row-title">Ton</span></span>
            <select value={own.tone ?? ''} onChange={(e) => { playTone(e.target.value || n.tone); change({ ...own, tone: e.target.value || undefined }); }} aria-label="Ton für diesen Chat">
              <option value="">Wie überall</option>
              {TONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
        )}
        {!mutedNow(own) && n.enabled && <NotifyExample title={own.title || n.title || 'Erinnerung'} body={own.body || n.body} />}
        {!mutedNow(own) && <DisguiseFields value={own} onChange={change} titlePlaceholder={`Titel (sonst „${n.title}“)`} bodyPlaceholder={`Text (sonst „${n.body}“)`} />}
      </div>
      <p className="hint">{n.enabled ? 'Was auf dem Bildschirm steht, wenn in diesem Chat geschrieben wird. Bleibt nur auf diesem Gerät.' : <>Mitteilungen sind ausgeschaltet. Einschalten unter Einstellungen. <Icon.lock /></>}</p>
    </>
  );
}

/**
 * A second code for the lock screen. It never opens the app: it wipes this
 * device and lands on the normal sign-in screen, so from the outside it looks
 * like an ordinary logout.
 */
function PanicSheet({ onClose }: { onClose: () => void }) {
  const exists = hasPanicCode();
  const [code, setCode] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (code.length < PIN_MIN) return setError(`Der Code braucht mindestens ${PIN_MIN} Zeichen.`);
    if (code !== again) return setError('Die beiden Eingaben stimmen nicht überein.');
    setBusy(true);
    if (await isCurrentPin(code)) {
      setBusy(false);
      return setError('Das ist dein normaler Code. Der Notfall-Code muss ein anderer sein.');
    }
    if (hasDecoy() && (await readDecoy(code))) {
      setBusy(false);
      return setError('Das ist dein Tarn-Code. Der Notfall-Code muss ein anderer sein.');
    }
    await setPanicCode(code);
    onClose();
  };

  return (
    <Sheet title="Notfall-Code" onClose={onClose}>
      <form onSubmit={save}>
        <p className="lead">
          Gibst du diesen Code auf dem Sperrbildschirm ein, wird dieses Gerät sofort geleert: Anmeldung, Nachrichten, Schlüssel. Es sieht danach aus,
          als wärst du nur abgemeldet. Dein Konto und die Nachrichten bei den anderen bleiben unberührt.
        </p>
        <div className="field-group">
          <input type="password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Notfall-Code" autoComplete="off" autoFocus required />
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Noch einmal" autoComplete="off" required />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{exists ? 'Notfall-Code ersetzen' : 'Notfall-Code einrichten'}</button>
        {exists && <button type="button" className="link danger" onClick={() => void setPanicCode(null).then(onClose)}>Notfall-Code entfernen</button>}
        <p className="hint">Merk ihn dir gut und verwechsle ihn nicht mit dem normalen Code. Einmal eingegeben, ist alles weg.</p>
      </form>
    </Sheet>
  );
}


/**
 * Notifications while the app is closed. Honest about the two things it costs:
 * the push service of the browser maker learns that this device was woken, and
 * the cover texts have to lie on the device unencrypted so the background
 * helper can read them without the passcode.
 */
function PushRow() {
  const [on, setOn] = useState(vault().pushOn);
  const [note, setNote] = useState('');
  useEffect(() => {
    let alive = true;
    void pushActive().then((live) => {
      if (alive && !live && vault().pushOn) setOn(false);
    });
    return () => {
      alive = false;
    };
  }, []);
  if (!pushSupported()) {
    return <Row title="Auch wenn die App zu ist" detail="Dieser Browser kann das nicht. Auf dem iPhone geht es nur, wenn die App auf dem Home-Bildschirm liegt." />;
  }
  return (
    <>
      <Row
        title="Auch wenn die App zu ist"
        detail="Sonst kommen Mitteilungen nur, solange die App offen ist. Dafür erfährt der Mitteilungsdienst deines Browser-Herstellers, dass dein Gerät geweckt wurde – nicht von wem und nicht worum es geht. Dein Tarntext liegt dafür unverschlüsselt auf dem Gerät."
        right={
          <Toggle
            label="Auch wenn die App zu ist"
            on={on}
            onChange={async (want) => {
              setNote('');
              if (!want) {
                setOn(false);
                await turnOffPush();
                return;
              }
              const result = await turnOnPush();
              setOn(result === 'ok');
              setNote(
                result === 'ok'
                  ? ''
                  : result === 'denied'
                    ? 'Der Browser erlaubt keine Mitteilungen. Das lässt sich in seinen Einstellungen für diese Seite ändern.'
                    : result === 'no-server'
                      ? 'Dieser Server ist dafür noch nicht eingerichtet.'
                      : result === 'unsupported'
                        ? 'Dieser Browser kann das nicht.'
                        : 'Hat nicht geklappt. Versuch es später nochmal.',
              );
            }}
          />
        }
      />
      {note && <p className="hint">{note}</p>}
    </>
  );
}

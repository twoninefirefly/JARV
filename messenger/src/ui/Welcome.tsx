// The first minutes with the app: what an invited person reads before signing up,
// the set-up right after it, the short tour, and the page for inviting others.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { bump, createInvite } from '../mx';
import { PIN_MIN, hasPin, setPin, updateVault } from '../vault';
import { bioAvailable, bioEnable, bioOn } from '../bio';
import { currentSkin, skinIcon } from '../skin';
import { QrCode } from '../qr';
import { Icon, Sheet } from './bits';

// ---- before signing up -------------------------------------------------------------

/** Opened from an invitation: says in three lines what this is, then leads to the sign-up. */
export function InviteIntro({ onStart, onLogin }: { onStart: () => void; onLogin: () => void }) {
  const skin = currentSkin();
  return (
    <div className="auth invite-intro">
      <div className="auth-card">
        <div className="brand">
          <img src={skinIcon(skin)} alt="" />
          <h1 className="wordmark">{skin.name}</h1>
          <p>Du wurdest eingeladen.</p>
        </div>
        <ul className="points">
          <li><span><Icon.lock /></span><div><b>Privat</b>Nachrichten, Fotos und Anrufe sind verschlüsselt. Nur du und dein Gegenüber könnt sie lesen, auch der Betreiber nicht.</div></li>
          <li><span><Icon.shield /></span><div><b>Nur auf Einladung</b>Hier ist niemand, den nicht jemand eingeladen hat. Keine Werbung, keine Fremden.</div></li>
          <li><span><Icon.check /></span><div><b>Ohne Telefonnummer</b>Du wählst einen Namen und ein Passwort. Mehr musst du nicht angeben.</div></li>
        </ul>
        <ol className="steps">
          <li>Namen und Passwort wählen</li>
          <li>Deinen Wiederherstellungsschlüssel sichern</li>
          <li>Code festlegen und, wenn du magst, Fingerabdruck oder Gesicht</li>
        </ol>
        <p className="fineprint">Das dauert etwa zwei Minuten und ist nur ein Mal nötig.</p>
        <button className="primary" onClick={onStart}>Jetzt einrichten</button>
        <button type="button" className="link" onClick={onLogin}>Ich habe schon ein Konto</button>
      </div>
    </div>
  );
}

// ---- the short tour ----------------------------------------------------------------

const CARDS: { icon: ReactNode; title: string; lines: string[] }[] = [
  { icon: <Icon.chats />, title: 'Schreiben', lines: ['Tipp unten auf „Nachricht“ und schreib los.', 'Das Plus hängt Fotos, Dateien, Standort, Umfragen und Kontakte an.', 'Das Mikrofon nimmt eine Sprachnachricht auf: einmal tippen, sprechen, senden.'] },
  { icon: <Icon.smile />, title: 'Halten und wischen', lines: ['Nachricht gedrückt halten: Emoji wählen, antworten, weiterleiten, kopieren.', 'Nachricht nach rechts wischen: antworten. Nach links: wann sie gelesen wurde.', 'Doppelt tippen setzt ein Herz.'] },
  { icon: <Icon.phone />, title: 'Anrufen', lines: ['Unten unter „Anrufe“ oder oben im Chat: Hörer für Sprache, Kamera für Video.', 'Anrufe laufen ganz über die App, verschlüsselt und ohne Telefonnummer.'] },
  { icon: <Icon.shield />, title: 'Schutz', lines: ['Dein Code sperrt die App. Fingerabdruck oder Gesicht öffnen sie schneller.', 'Einzelne Chats lassen sich zusätzlich sperren, Nachrichten löschen sich auf Wunsch selbst.', 'Der Notfall-Code leert dieses Gerät sofort.'] },
  { icon: <Icon.lock />, title: 'Dein Schlüssel', lines: ['Der Wiederherstellungsschlüssel ist dein Ersatzschlüssel für ein neues Handy.', 'Bewahr ihn auf Papier oder im Passwort-Manager auf. Niemand kann ihn dir neu schicken.'] },
];

export function Tutorial({ onClose, last = 'Fertig' }: { onClose: () => void; last?: string }) {
  const [at, setAt] = useState(0);
  const start = useRef(0);
  const card = CARDS[at];
  const go = (step: number) => setAt((n) => Math.max(0, Math.min(CARDS.length - 1, n + step)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div
      className="tour"
      role="dialog"
      aria-label="Kurze Einführung"
      onTouchStart={(e) => (start.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0].clientX - start.current;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
      }}
    >
      <button className="link tour-skip" onClick={onClose}>Überspringen</button>
      <div className="tour-card" key={at}>
        <span className="tour-icon">{card.icon}</span>
        <h2>{card.title}</h2>
        <ul>{card.lines.map((l) => <li key={l}>{l}</li>)}</ul>
      </div>
      <div className="tour-dots" aria-hidden="true">{CARDS.map((c, i) => <i key={c.title} className={i === at ? 'on' : ''} />)}</div>
      <div className="tour-nav">
        {at > 0 && <button className="secondary" onClick={() => go(-1)}>Zurück</button>}
        <button className="primary" onClick={() => (at === CARDS.length - 1 ? onClose() : go(1))}>{at === CARDS.length - 1 ? last : 'Weiter'}</button>
      </div>
    </div>
  );
}

// ---- right after signing up ----------------------------------------------------------

/** Code, then fingerprint or face, then the tour. Every step can be left for later. */
export function Welcome() {
  const [step, setStep] = useState<'code' | 'bio' | 'tour'>(hasPin() ? 'tour' : 'code');
  const [code, setCode] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [canBio, setCanBio] = useState(false);
  useEffect(() => void bioAvailable().then(setCanBio, () => {}), []);
  const done = () => void updateVault({ welcomed: true }).then(bump, bump);

  const saveCode = async () => {
    setError('');
    if (!/^\d+$/.test(code) || code.length < PIN_MIN) return setError(`Der Code braucht mindestens ${PIN_MIN} Ziffern.`);
    if (code !== again) return setError('Die beiden Eingaben stimmen nicht überein.');
    setBusy(true);
    try {
      await setPin(code);
      setStep(canBio ? 'bio' : 'tour');
    } catch {
      setError('Das hat nicht geklappt.');
    }
    setBusy(false);
  };

  const addBio = async () => {
    setBusy(true);
    const r = await bioEnable(code, currentSkin().name).catch(() => 'cancelled' as const);
    setBusy(false);
    if (r === 'ok' || bioOn()) return setStep('tour');
    setError(r === 'unsupported' ? 'Dieses Gerät kann das hier nicht. Dein Code funktioniert immer.' : 'Abgebrochen. Du kannst es später in den Einstellungen einschalten.');
  };

  if (step === 'tour') return <Tutorial onClose={done} last="Los geht’s" />;
  return (
    <div className="tour" role="dialog" aria-label="Einrichten">
      <button className="link tour-skip" onClick={() => setStep('tour')}>Später</button>
      {step === 'code' ? (
        <div className="tour-card">
          <span className="tour-icon"><Icon.lock /></span>
          <h2>Dein Code</h2>
          <ul><li>Mit diesem Code öffnest du die App auf diesem Gerät. Er schützt alles, was hier gespeichert ist.</li></ul>
          <div className="field-group">
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder={`Code, mindestens ${PIN_MIN} Ziffern`} aria-label="Neuer Code" inputMode="numeric" type="password" autoComplete="new-password" />
            <input value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} placeholder="Code wiederholen" aria-label="Code wiederholen" inputMode="numeric" type="password" autoComplete="new-password" />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <p className="fineprint">Vergisst du ihn, meldest du dich mit Passwort und Wiederherstellungsschlüssel neu an.</p>
        </div>
      ) : (
        <div className="tour-card">
          <span className="tour-icon"><Icon.shield /></span>
          <h2>Fingerabdruck oder Gesicht</h2>
          <ul><li>Damit öffnest du die App, ohne den Code zu tippen. Der Abdruck bleibt in deinem Handy; die App bekommt ihn nie zu sehen.</li></ul>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      )}
      <div className="tour-nav">
        {step === 'code'
          ? <button className="primary" disabled={busy} onClick={() => void saveCode()}>Code festlegen</button>
          : <button className="primary" disabled={busy} onClick={() => void addBio()}>Einschalten</button>}
      </div>
    </div>
  );
}

// ---- inviting others ---------------------------------------------------------------------

const SIZES = [
  { uses: 1, label: 'Eine Person' },
  { uses: 10, label: 'Bis zu 10' },
  { uses: 50, label: 'Bis zu 50' },
] as const;

/** A code that lets people sign up, as a link and as a QR code to scan or print. */
export function InviteSheet({ onClose }: { onClose: () => void }) {
  const [uses, setUses] = useState<number>(1);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [peek, setPeek] = useState(false);

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      const token = await createInvite(uses);
      setLink(`${location.origin}${location.pathname}?einladung=${encodeURIComponent(token)}`);
    } catch (e) {
      setError(e instanceof Error && e.message === 'forbidden' ? 'Einladungen vergibt nur, wer diesen Server betreibt. Frag die Person, die dich eingeladen hat.' : 'Das hat nicht geklappt. Besteht eine Verbindung?');
    }
    setBusy(false);
  };

  return (
    <Sheet title="Jemanden einladen" onClose={onClose}>
      {!link ? (
        <>
          <p className="lead">Wer den Code scannt, landet auf einer Seite, die alles erklärt, und legt sich dort sein eigenes Konto an.</p>
          <div className="row chips-row" role="group" aria-label="Für wie viele">
            {SIZES.map((s) => <button key={s.uses} className={`chip ${uses === s.uses ? 'on' : ''}`} aria-pressed={uses === s.uses} onClick={() => setUses(s.uses)}>{s.label}</button>)}
          </div>
          <p className="hint">Die Einladung gilt 7 Tage{uses > 1 ? ` und für höchstens ${uses} Anmeldungen. So eignet sie sich für einen Aushang oder eine Gruppe.` : ' und für genau eine Anmeldung.'}</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary" disabled={busy} onClick={() => void make()}>{busy ? 'Einen Moment …' : 'Einladung erstellen'}</button>
        </>
      ) : (
        <>
          <div className="invite-qr"><QrCode text={link} size={236} /></div>
          <p className="lead">Mit der Handy-Kamera scannen. Gilt 7 Tage{uses > 1 ? `, für höchstens ${uses} Anmeldungen` : ', für eine Anmeldung'}.</p>
          <code className="invite-link">{link}</code>
          <button
            className="primary"
            onClick={() => {
              if (typeof navigator.share === 'function') void navigator.share({ url: link }).catch(() => {});
              else void navigator.clipboard?.writeText(link).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1600)), () => {});
            }}
          >
            {copied ? 'Kopiert' : typeof navigator.share === 'function' ? 'Link teilen' : 'Link kopieren'}
          </button>
          <button className="secondary" onClick={() => window.print()}>Drucken</button>
          <button className="link" onClick={() => setPeek(true)}>Ansehen, was die Person sieht</button>
          {peek && <div className="peek"><InviteIntro onStart={() => setPeek(false)} onLogin={() => setPeek(false)} /></div>}
          <p className="hint">Gib die Einladung nur Menschen, denen du vertraust. Wer sie hat, kann sich anmelden.</p>
        </>
      )}
    </Sheet>
  );
}

import { useState, type FormEvent } from 'react';
import { app, confirmRecoveryKeySaved, enterRecoveryKey, login, logout, register, setupRecovery } from '../mx';
import { Icon } from './bits';
import { Brand, SkinPicker } from './Security';
import { InviteIntro } from './Welcome';

export function Auth() {
  const [mode, setMode] = useState<'login' | 'register'>(() => (new URLSearchParams(location.search).get('einladung') ? 'register' : 'login'));
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState(() => new URLSearchParams(location.search).get('einladung') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [skins, setSkins] = useState(false);
  // Coming from an invitation: first a page that says what this is.
  const [intro, setIntro] = useState(() => Boolean(new URLSearchParams(location.search).get('einladung')));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'register' && password.length < 10) {
      setError('Das Passwort braucht mindestens 10 Zeichen.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'register') await register(username.trim().toLowerCase(), password, token, name);
      else await login(username.trim().toLowerCase(), password);
      history.replaceState(null, '', location.pathname);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Das hat nicht geklappt.');
      setBusy(false);
    }
  };

  if (intro) return <InviteIntro onStart={() => setIntro(false)} onLogin={() => (setMode('login'), setIntro(false))} />;
  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <Brand />
        <div className="segmented" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Anmelden</button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>Einladung einlösen</button>
        </div>
        <div className="field-group">
          {mode === 'register' && <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Einladungscode" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />}
          {mode === 'register' && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dein Name" autoComplete="name" required />}
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Benutzername" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required />
          <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Passwort" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Einen Moment …' : mode === 'register' ? 'Konto erstellen' : 'Anmelden'}</button>
        <p className="fineprint"><Icon.lock /> Alles wird auf deinem Gerät verschlüsselt. Der Server kann es nicht lesen.</p>
        <button type="button" className="link" onClick={() => setSkins(true)}>Erscheinungsbild</button>
      </form>
      {skins && <SkinPicker onClose={() => setSkins(false)} />}
    </div>
  );
}

export function RecoveryShow() {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const key = app.newRecoveryKey;
  return (
    <div className="auth">
      <div className="auth-card">
        <Brand line="Dein Wiederherstellungsschlüssel" />
        <p className="lead">Mit diesem Schlüssel öffnest du deine Chats auf einem neuen Gerät. Er wird <b>nur jetzt</b> angezeigt und niemand kann ihn für dich zurücksetzen.</p>
        <code className="recovery-key" data-testid="recovery-key">{key}</code>
        <button
          className="secondary"
          onClick={async () => {
            await navigator.clipboard?.writeText(key).catch(() => {});
            setCopied(true);
          }}
        >
          {copied ? 'Kopiert' : 'Kopieren'}
        </button>
        <label className="check-line">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>Ich habe den Schlüssel sicher gespeichert, zum Beispiel im Passwortmanager.</span>
        </label>
        <button className="primary" disabled={!saved} onClick={confirmRecoveryKeySaved}>Weiter</button>
      </div>
    </div>
  );
}

export function RecoverySetup() {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="auth">
      <form
        className="auth-card"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await setupRecovery(password);
          } catch {
            setError('Das Passwort stimmt nicht oder die Sicherung konnte nicht angelegt werden.');
            setBusy(false);
          }
        }}
      >
        <Brand line="Verschlüsselung einrichten" />
        <p className="lead">Bestätige dein Passwort, damit deine Schlüssel gesichert werden können.</p>
        <div className="field-group">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Passwort" autoComplete="current-password" required />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Einen Moment …' : 'Einrichten'}</button>
        <button type="button" className="link" onClick={() => void logout()}>Abmelden</button>
      </form>
    </div>
  );
}

export function RecoveryEnter() {
  const [key, setKey] = useState('');
  const [password, setPassword] = useState('');
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (lost) await setupRecovery(password, true);
      else await enterRecoveryKey(key);
    } catch (err) {
      setError(lost ? 'Das Passwort stimmt nicht.' : err instanceof Error ? err.message : 'Das hat nicht geklappt.');
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <Brand line={lost ? 'Verschlüsselung zurücksetzen' : 'Neues Gerät bestätigen'} />
        {lost ? (
          <>
            <p className="lead">Du bekommst einen neuen Wiederherstellungsschlüssel. <b>Alle bisherigen Nachrichten bleiben auf diesem Gerät unlesbar.</b> Neue Nachrichten funktionieren wie gewohnt.</p>
            <div className="field-group">
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Passwort" autoComplete="current-password" required />
            </div>
          </>
        ) : (
          <>
            <p className="lead">Gib deinen Wiederherstellungsschlüssel ein. Erst danach kann dieses Gerät Nachrichten lesen und senden.</p>
            <div className="field-group">
              <textarea value={key} onChange={(e) => setKey(e.target.value)} placeholder="EsT… …" rows={3} autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
            </div>
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className={`primary ${lost ? 'danger' : ''}`} disabled={busy}>{busy ? 'Einen Moment …' : lost ? 'Zurücksetzen' : 'Entsperren'}</button>
        <button type="button" className="link" onClick={() => { setLost(!lost); setError(''); }}>{lost ? 'Ich habe den Schlüssel doch' : 'Schlüssel verloren?'}</button>
        <button type="button" className="link" onClick={() => void logout()}>Abmelden</button>
      </form>
    </div>
  );
}

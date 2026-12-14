import { useEffect, useRef, useState } from 'react';
import { InviteSheet, Tutorial } from './Welcome';
import { hapticsOn, hapticsPossible, setHaptics, tick } from '../haptic';
import type { IMyDevice } from 'matrix-js-sdk';
import { activityOf, app, bump, logout, me, mx, openNotes, refreshCallRelay, indexSize, saveSettings, searchEnabled, setSearch, useApp } from '../mx';
import { updateVault, vault } from '../vault';
import { Avatar, Icon, Row, Sheet, Toggle } from './bits';
import { blocked, setBlocked } from './Info';
import { ActivityEditor } from './Activity';
import { BUBBLES, EFFECTS, TEXT_SIZES, THEMES, applyBubble, applyEffects, currentEffects, applyTextSize, applyTheme, currentBubble, currentTextSize, currentTheme } from '../theme';
import { OpenExportSheet, SecurityCheck, StorageSheet, type Check } from './More';
import { bioOn } from '../bio';
import { EXPIRE_CHOICES } from '../mx';
import { hasPanicCode, hasPin } from '../vault';
import { openChat } from './App';
import { BackdropPicker, LockSettings, NotifySettings, SkinPicker } from './Security';
import { currentSkin } from '../skin';
import { StarredSheet, stars } from './Extras';
import { currentBackdrop } from '../backdrop';
import { QrCode } from '../qr';

let installPrompt: any = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
});

/**
 * Two screens share this: "Du" holds everything about the person (picture,
 * name, activity, devices, signing out), "Einstellungen" everything about how
 * the app behaves on this device.
 */
export function Settings({ part }: { part: 'du' | 'app' }) {
  useApp();
  const du = part === 'du';
  const client = mx();
  const user = client.getUser(me());
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(user?.displayName ?? '');
  const [devices, setDevices] = useState<IMyDevice[]>([]);
  const [removing, setRemoving] = useState<IMyDevice | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [skins, setSkins] = useState(false);
  const [invite, setInvite] = useState(false);
  const [felt, setFelt] = useState(hapticsOn);
  const [tour, setTour] = useState(false);
  const [backdrop, setBackdrop] = useState(false);
  const [qr, setQr] = useState(false);
  const [starred, setStarred] = useState(false);
  const [sheet, setSheet] = useState<'check' | 'storage' | 'export' | null>(null);
  const activity = activityOf(me());
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  const ios = /iPhone|iPad/.test(navigator.userAgent);

  const loadDevices = () => client.getDevices().then((r) => setDevices(r.devices), () => {});
  useEffect(() => {
    void loadDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => setName(user?.displayName ?? ''), [user?.displayName]);

  const s = app.settings;
  return (
    <div className="list-view">
      <header className="list-head glass">
        <div className="list-head-row"><h1>{du ? 'Du' : 'Einstellungen'}</h1></div>
      </header>
      <div className="list-scroll settings">
        {du && (
          <>
        <div className="profile-head">
          <button className="avatar-edit" onClick={() => picker.current?.click()} aria-label="Profilbild ändern">
            <Avatar id={me()} name={user?.displayName ?? me()} mxc={user?.avatarUrl} size={104} />
            <span>Bearbeiten</span>
          </button>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const { content_uri } = await client.uploadContent(f, { type: f.type });
              await client.setAvatarUrl(content_uri);
            }}
          />
          <input
            className="title-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== user?.displayName && void client.setDisplayName(name.trim())}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label="Dein Name"
          />
          <p>{me().slice(1).split(':')[0]}</p>
        </div>

        <div className="group">
          <Row title="Aktivität" detail={activity ? `${activity.emoji} ${activity.text}` : 'Zeig den anderen, was du gerade machst.'} onClick={() => setActivityOpen(true)} />
          <Row title="Notizen an mich" detail="Ein Chat nur für dich: Einkaufsliste, Links, Gedanken. Verschlüsselt wie jeder andere." onClick={() => void openNotes().then(openChat, () => {})} />
          <Row title={<><Icon.star /> Gemerkte Nachrichten</>} detail={stars().length ? `${stars().length} gemerkt. Nur auf diesem Gerät.` : 'Halte eine Nachricht gedrückt und wähle „Merken“.'} onClick={() => setStarred(true)} />
          <Row title={<><Icon.qr /> Mein QR-Code</>} detail="Zum Abfotografieren, damit dich jemand ohne Abtippen findet." onClick={() => setQr(true)} />
          <Row title="Jemanden einladen" detail="Einladung als QR-Code oder Link. Wer sie öffnet, bekommt alles erklärt und legt sein eigenes Konto an." onClick={() => setInvite(true)} />
          <Row title="Kurze Einführung" detail="Die wichtigsten Handgriffe in einer Minute." onClick={() => setTour(true)} />
        </div>
          </>
        )}

        {!du && (
          <>
        <h4 className="group-title">Privatsphäre</h4>
        <div className="group">
          <Row title="Online-Status zeigen" detail="Wenn aus, siehst du auch den Status anderer nicht." right={<Toggle label="Online-Status zeigen" on={s.showOnline} onChange={(v) => void saveSettings({ showOnline: v })} />} />
          <Row title="Lesebestätigungen" detail="Andere sehen, wann du ihre Nachrichten gelesen hast." right={<Toggle label="Lesebestätigungen" on={s.readReceipts} onChange={(v) => void saveSettings({ readReceipts: v })} />} />
        </div>

        <div className="group">
          <label className="row">
            <span className="row-text"><span className="row-title">Neue Chats löschen sich selbst</span><span className="row-detail">Gilt für Chats und Gruppen, die du ab jetzt beginnst. Bestehende bleiben, wie sie sind.</span></span>
            <select value={vault().defaultBurn ?? 0} onChange={(e) => void updateVault({ defaultBurn: Number(e.target.value) }).then(bump)} aria-label="Neue Chats löschen sich selbst">
              {EXPIRE_CHOICES.map((c) => <option key={c.ms} value={c.ms}>{c.label}</option>)}
            </select>
          </label>
        </div>

        <div className="group">
          <SearchRow />
          <Row title="Speicher" detail="Wie viel Platz die App auf diesem Gerät braucht." onClick={() => setSheet('storage')} />
          <Row title="Gesicherten Chat öffnen" detail="Eine Datei aus „Chat sichern“ mit ihrem Passwort lesen." onClick={() => setSheet('export')} />
        </div>

        <div className="group">
          <Row
            title="IP-Adresse bei Anrufen verbergen"
            detail="Anrufe laufen über den eigenen Server statt direkt von Gerät zu Gerät. Dein Gegenüber sieht deine IP-Adresse nicht."
            right={<Toggle label="IP-Adresse bei Anrufen verbergen" on={vault().hideCallIp !== false} onChange={(v) => void updateVault({ hideCallIp: v }).then(() => (refreshCallRelay(), bump()))} />}
          />
        </div>

        <h4 className="group-title">Mitteilungen</h4>
        <NotifySettings />

        <h4 className="group-title">Schutz auf diesem Gerät</h4>
        <LockSettings />
        <div className="group">
          <Row title="Erscheinungsbild" detail={`Die App heißt auf diesem Gerät „${currentSkin().name}“.`} onClick={() => setSkins(true)} />
          <Row title="Chat-Hintergrund" detail={`${currentBackdrop().label}. Vorlagen, eigenes Foto und wie stark es verschwimmt.`} onClick={() => setBackdrop(true)} />
        </div>

        <h4 className="group-title">Schriftgröße in Chats</h4>
        <div className="group">
          <div className="row chips-row size-chips">
            {TEXT_SIZES.map((t) => (
              <button key={t.id} className={`chip ${currentTextSize().id === t.id ? 'on' : ''}`} aria-pressed={currentTextSize().id === t.id} onClick={() => (applyTextSize(t.id), bump())}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <h4 className="group-title">Fühlen</h4>
        <div className="group">
          <Row title="Vibrieren beim Tippen und Wischen" detail={hapticsPossible() ? 'Ein kurzes Ticken beim Wischen, Halten, Senden und Umschalten.' : 'Dieses Gerät gibt Webseiten kein Vibrieren frei.'} right={<Toggle label="Vibrieren beim Tippen und Wischen" on={felt} onChange={(v) => (setHaptics(v), setFelt(v))} />} />
          <Row title="Ausprobieren" detail="Tippen. Spürst du nichts, ist am Handy die Vibration oder „Haptik“ ausgeschaltet oder das Gerät erlaubt es nicht." onClick={() => tick('strong')} />
        </div>

        <h4 className="group-title">Tempo</h4>
        <div className="group">
          <div className="row chips-row">
            {EFFECTS.map((e) => (
              <button key={e.id} className={`chip ${currentEffects() === e.id ? 'on' : ''}`} aria-pressed={currentEffects() === e.id} onClick={() => (applyEffects(e.id), bump())}>
                {e.name}
              </button>
            ))}
          </div>
        </div>
        <p className="hint">„Leicht und schnell“ lässt Milchglas und Unschärfe weg. Auf älteren Handys scrollt es damit deutlich flüssiger. „Automatisch“ entscheidet das je nach Gerät.</p>

        <h4 className="group-title">Farbe</h4>
        <div className="group">
          <div className="row chips-row theme-chips">
            {THEMES.map((t) => (
              <button key={t.id} className={`chip ${currentTheme().id === t.id ? 'on' : ''}`} aria-pressed={currentTheme().id === t.id} onClick={() => (applyTheme(t.id), bump())}>
                <i style={{ background: t.dot }} />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <h4 className="group-title">Farbe meiner Nachrichten</h4>
        <div className="group">
          <div className="row chips-row bubble-chips">
            {BUBBLES.map((b) => (
              <button key={b.id} className={`chip ${currentBubble().id === b.id ? 'on' : ''}`} aria-pressed={currentBubble().id === b.id} onClick={() => (applyBubble(b.id), bump())}>
                {b.fill && <i className="bubble-dot" style={{ background: b.fill }} />}{b.label}
              </button>
            ))}
          </div>
        </div>
          </>
        )}

        {du && (
          <>
        <h4 className="group-title">Sicherheit</h4>
        <div className="group">
          <Row title="Sicherheits-Check" detail="Eine Seite, die zeigt, was bei dir schon gut ist und was noch offen ist." onClick={() => setSheet('check')} />
          <Row title="Dieses Gerät ist bestätigt" detail="Nachrichten gehen nur an Geräte, die mit dem Wiederherstellungsschlüssel bestätigt wurden. Deine Schlüssel sind verschlüsselt gesichert." />
        </div>

        <h4 className="group-title">Angemeldete Geräte</h4>
        <div className="group">
          {devices.map((d) => (
            <Row
              key={d.device_id}
              title={d.display_name || d.device_id}
              detail={d.device_id === client.getDeviceId() ? 'Dieses Gerät' : d.last_seen_ts ? `Zuletzt aktiv ${new Date(d.last_seen_ts).toLocaleDateString('de-DE')}` : 'Anderes Gerät'}
              right={d.device_id === client.getDeviceId() ? <span /> : <button className="link danger" onClick={() => setRemoving(d)}>Abmelden</button>}
            />
          ))}
        </div>

        {blocked().length > 0 && (
          <>
            <h4 className="group-title">Blockiert</h4>
            <div className="group">
              {blocked().map((u) => <Row key={u} title={u.slice(1).split(':')[0]} right={<button className="link" onClick={() => void setBlocked(u, false)}>Aufheben</button>} />)}
            </div>
          </>
        )}

          </>
        )}

        {!du && !standalone && (
          <>
            <h4 className="group-title">App installieren</h4>
            <div className="group">
              {installPrompt ? (
                <Row title="Auf diesem Gerät installieren" onClick={() => installPrompt.prompt()} />
              ) : (
                <Row title="Zum Home-Bildschirm hinzufügen" detail={ios ? 'In Safari auf „Teilen“ tippen und „Zum Home-Bildschirm“ wählen.' : 'Im Browser-Menü „App installieren“ bzw. „Zum Startbildschirm hinzufügen“ wählen.'} />
              )}
            </div>
          </>
        )}

        {du && (
        <div className="group">
          {confirmOut ? (
            <Row danger title="Wirklich abmelden? Ohne Wiederherstellungsschlüssel sind alte Nachrichten danach nicht mehr lesbar." onClick={() => void logout()} />
          ) : (
            <Row danger title="Abmelden" onClick={() => setConfirmOut(true)} />
          )}
        </div>
        )}
        <p className="version">Version 0.2 · Prototyp</p>
      </div>
      {invite && <InviteSheet onClose={() => setInvite(false)} />}
      {tour && <Tutorial onClose={() => setTour(false)} />}
      {qr && <MyQrCode onClose={() => setQr(false)} />}
      {sheet === 'storage' && <StorageSheet onClose={() => setSheet(null)} />}
      {sheet === 'export' && <OpenExportSheet onClose={() => setSheet(null)} />}
      {sheet === 'check' && (
        <SecurityCheck
          onClose={() => setSheet(null)}
          checks={[
            { title: 'App-Sperre mit Code', ok: hasPin(), must: true, hint: hasPin() ? 'Ohne Code ist auf diesem Gerät nichts lesbar.' : 'Einstellungen → Schutz auf diesem Gerät → App-Sperre.' },
            { title: 'Inhalt beim App-Wechsel verbergen', ok: vault().cover, must: true, hint: vault().cover ? 'In der App-Übersicht ist nichts zu sehen.' : 'Einstellungen → Schutz auf diesem Gerät.' },
            { title: 'Wiederherstellungsschlüssel', ok: true, must: true, hint: 'Dieses Gerät ist bestätigt. Bewahre den Schlüssel außerhalb des Handys auf, zum Beispiel auf Papier.' },
            { title: 'Nur eigene Geräte angemeldet', ok: devices.length <= 3, must: true, hint: devices.length <= 1 ? 'Nur dieses Gerät ist angemeldet.' : `${devices.length} Geräte sind angemeldet. Prüfe die Liste unten und melde ab, was du nicht kennst.` },
            { title: 'IP-Adresse bei Anrufen verbergen', ok: vault().hideCallIp !== false, must: true, hint: vault().hideCallIp !== false ? 'Dein Gegenüber sieht deine IP-Adresse nicht.' : 'Einstellungen → Privatsphäre.' },
            { title: 'Notfall-Code', ok: hasPanicCode(), must: false, hint: hasPanicCode() ? 'Ein zweiter Code leert dieses Gerät.' : 'Freiwillig: ein Code, der das Gerät sofort leert.' },
            { title: 'Entsperren mit Fingerabdruck oder Gesicht', ok: bioOn(), must: false, hint: bioOn() ? 'Eingeschaltet.' : 'Freiwillig: bequemer, der Code bleibt als Rückweg.' },
            { title: 'Neue Chats löschen sich selbst', ok: (vault().defaultBurn ?? 0) > 0, must: false, hint: (vault().defaultBurn ?? 0) > 0 ? 'Eingeschaltet.' : 'Freiwillig: Einstellungen → Privatsphäre.' },
            { title: 'Mitteilungen bei geschlossener App', ok: !vault().pushOn, must: false, hint: vault().pushOn ? 'Eingeschaltet. Der Mitteilungs-Dienst deines Geräts erfährt, dass etwas ankam, aber nie was oder von wem.' : 'Aus. Kein fremder Dienst erfährt, wann du Nachrichten bekommst.' },
          ] satisfies Check[]}
        />
      )}
      {starred && <StarredSheet onClose={() => setStarred(false)} />}
      {skins && <SkinPicker onClose={() => setSkins(false)} />}
      {backdrop && <BackdropPicker onClose={() => setBackdrop(false)} />}
      {activityOpen && <ActivityEditor onClose={() => setActivityOpen(false)} />}
      {removing && <RemoveDevice device={removing} onClose={() => { setRemoving(null); void loadDevices(); }} />}
    </div>
  );
}

/** Your own contact link as a square to hold up. Opening it starts a chat with you. */
function MyQrCode({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const name = me().slice(1).split(':')[0];
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  const link = `${base}?kontakt=${encodeURIComponent(name)}`;
  return (
    <Sheet title="Mein QR-Code" onClose={onClose}>
      <p className="lead">Lass ihn abfotografieren. Wer ihn öffnet und Kimbo hat, landet direkt in einem Chat mit dir.</p>
      <div className="qr-wrap"><QrCode text={link} size={240} /></div>
      <p className="qr-name">{name}</p>
      <button className="primary" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})}>
        {copied ? 'Link kopiert' : 'Link kopieren'}
      </button>
      <p className="hint">Der Code verrät nur deinen Benutzernamen. Reinkommen kann trotzdem nur, wer schon eingeladen ist.</p>
    </Sheet>
  );
}

function RemoveDevice({ device, onClose }: { device: IMyDevice; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const client = mx();
    try {
      await client.deleteDevice(device.device_id);
      onClose();
    } catch (first: any) {
      const session = first?.data?.session;
      try {
        await client.deleteDevice(device.device_id, {
          type: 'm.login.password',
          identifier: { type: 'm.id.user', user: me() },
          password,
          session,
        } as any);
        onClose();
      } catch {
        setError('Das Passwort stimmt nicht.');
        setBusy(false);
      }
    }
  };
  return (
    <Sheet title="Gerät abmelden" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="lead">„{device.display_name || device.device_id}“ wird abgemeldet und kann danach keine neuen Nachrichten mehr lesen.</p>
        <div className="field-group">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Dein Passwort" autoComplete="current-password" autoFocus required />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary danger" disabled={busy}>Gerät abmelden</button>
      </form>
    </Sheet>
  );
}


/**
 * The search inside messages needs a list of the texts on this device. This
 * says so plainly and lets it be switched off.
 */
function SearchRow() {
  const [on, setOn] = useState(searchEnabled());
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void indexSize().then((n) => alive && setSize(n));
    return () => {
      alive = false;
    };
  }, [on]);
  return (
    <Row
      title="In Nachrichten suchen"
      detail={
        on
          ? `Dafür liegt eine Liste der Nachrichtentexte auf diesem Gerät${size ? ` (${size} Nachrichten)` : ''}. Sie geht nirgendwo hin und wird beim Löschen des Geräts mitgelöscht.`
          : 'Aus. Die Suche findet dann nur noch Chat-Namen, und auf dem Gerät liegt keine Liste der Texte.'
      }
      right={
        <Toggle
          label="In Nachrichten suchen"
          on={on}
          onChange={(v) => {
            setOn(v);
            void setSearch(v).then(() => void indexSize().then(setSize));
          }}
        />
      }
    />
  );
}

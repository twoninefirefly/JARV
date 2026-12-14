// Everything that talks to the Matrix server lives here: sign-up, sign-in,
// encryption setup, key recovery and the small helpers the screens use.
import { useSyncExternalStore } from 'react';
import {
  ClientEvent,
  Direction,
  EventType,
  MatrixEventEvent,
  Preset,
  ReceiptType,
  RoomEvent,
  RoomMemberEvent,
  RoomStateEvent,
  SetPresence,
  EventStatus,
  UserEvent,
  Method,
  createClient,
  type MatrixClient,
  type MatrixEvent,
  type Room,
} from 'matrix-js-sdk';
import { CrossSigningKey, CryptoEvent, OnlySignedDevicesIsolationMode } from 'matrix-js-sdk/lib/crypto-api';
import { decodeRecoveryKey } from 'matrix-js-sdk/lib/crypto-api/recovery-key';
import { dropCall, installCalls } from './calls';
export { callLog, clearCallLog, markCallsSeen, missedCalls, answerCall, callsSupported, endCall, refreshCallRelay, setCallCamera, setCallMuted, startCall } from './calls';
import type { CallInfo } from './shared';
import { ACTIVITY_MAX, EXPIRY_ROOM, ONCE_FIELD, OPENED_FIELD, VOTE_FIELD, clock, mutedNow, packActivity, parseActivity, relativeDay, splitExpiry, type Activity } from './shared';
export { ACTIVITY_MAX, ACTIVITY_PRESETS, clock, dayLabel } from './shared';
import { decodeKey, hasPin, openVault, randomKey, unlock, updateVault, vault, wipeDevice, type Session } from './vault';
import { tryDecoy } from './decoy';
import { forget, forgetRoom, remember, searchEnabled, setSearchEnabled } from './search';
import { disablePush, enablePush, tagFor as coverTag, pushActive, pushSupported, writeCovers, type CoverFile } from './push';
import { currentSkin } from './skin';
import { playTone } from './tones';
export { pushActive, pushSupported } from './push';
export { findMessages, indexSize, searchEnabled, type Hit } from './search';

/** Same origin in production; the dev server proxies /_matrix to the homeserver. */
export const BASE: string = import.meta.env.VITE_HOMESERVER || window.location.origin;

const SETTINGS_EVENT = 'app.kimbo.settings';

export type Phase =
  | 'loading'
  | 'locked' // app lock: passcode needed before anything is readable
  | 'offline' // signed in, but the server cannot be reached right now
  | 'auth'
  | 'recovery-show' // fresh account: show the recovery key once
  | 'recovery-setup' // signed in, but no key backup exists yet
  | 'recovery-enter' // new device: ask for the recovery key
  | 'decoy' // the harmless space opened by the decoy passcode
  | 'ready';

export type Settings = {
  /** Others may see when I am online / was last online. */
  showOnline: boolean;
  /** Others may see that I have read their messages. */
  readReceipts: boolean;
  /** What I am doing right now, e.g. "🍽️ Am Essen". Empty when unset. May end in an invisible expiry mark, see activityOf. */
  activity: string;
};


export const app = {
  phase: 'loading' as Phase,
  client: null as MatrixClient | null,
  /** Shown exactly once after sign-up, never stored. */
  newRecoveryKey: '' as string,
  settings: { showOnline: true, readReceipts: true, activity: '' } as Settings,
  /** Devices that signed in to this account and were not seen here before. */
  newDevices: [] as { id: string; name: string }[],
  openRoomId: null as string | null,
  /** A message the open chat should scroll to and light up, then forget. */
  jump: null as { roomId: string; eventId: string } | null,
  /** The call that is ringing or running, if any. */
  call: null as CallInfo | null,
};

// ---- tiny store ------------------------------------------------------------

let version = 0;
let scheduled = false;
const subs = new Set<() => void>();

/** Re-render everything that reads from the client. Coalesced to one pass. */
export function bump(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    version++;
    subs.forEach((f) => f());
  }, 30);
}

export function useApp(): number {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => version,
  );
}

export function mx(): MatrixClient {
  if (!app.client) throw new Error('not signed in');
  return app.client;
}

export function me(): string {
  return mx().getUserId()!;
}

// ---- sign-up / sign-in -----------------------------------------------------

export class AuthError extends Error {}

function describe(errcode: string | undefined, fallback: string): string {
  switch (errcode) {
    case 'M_USER_IN_USE':
      return 'Dieser Benutzername ist bereits vergeben.';
    case 'M_INVALID_USERNAME':
      return 'Der Benutzername darf nur Kleinbuchstaben, Ziffern und . _ - enthalten.';
    case 'M_FORBIDDEN':
      return 'Benutzername oder Passwort ist falsch.';
    case 'M_UNAUTHORIZED':
      return 'Der Einladungscode ist ungültig oder aufgebraucht.';
    case 'M_WEAK_PASSWORD':
      return 'Das Passwort ist zu schwach.';
    case 'M_LIMIT_EXCEEDED':
      return 'Zu viele Versuche. Bitte kurz warten.';
    default:
      return fallback;
  }
}

async function post(path: string, body: unknown): Promise<{ status: number; json: any }> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthError('Der Server ist nicht erreichbar.');
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const deviceName = (): string => {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Web';
  return `Kimbo (${os})`;
};

export async function register(username: string, password: string, token: string, displayName: string): Promise<void> {
  const base = { username, password, initial_device_display_name: deviceName() };
  // Open a sign-up session, then answer each stage the server asks for.
  let { status, json } = await post('/_matrix/client/v3/register', base);
  for (let i = 0; status === 401 && json.session && i < 4; i++) {
    const done: string[] = json.completed ?? [];
    const flow: string[] = (json.flows ?? []).find((f: any) => f.stages?.includes('m.login.registration_token'))?.stages ??
      json.flows?.[0]?.stages ?? [];
    const next = flow.find((s) => !done.includes(s));
    if (!next) break;
    const auth =
      next === 'm.login.registration_token'
        ? { type: next, token: token.trim(), session: json.session }
        : { type: next, session: json.session };
    if (next !== 'm.login.registration_token' && next !== 'm.login.dummy') {
      throw new AuthError('Der Server verlangt einen Anmeldeschritt, den diese App nicht kennt.');
    }
    ({ status, json } = await post('/_matrix/client/v3/register', { ...base, auth }));
    if (status === 401 && json.errcode) throw new AuthError(describe(json.errcode, json.error ?? 'Registrierung fehlgeschlagen.'));
  }
  if (status !== 200) {
    if (status === 403 && json.errcode === 'M_FORBIDDEN') throw new AuthError('Registrierung ist auf diesem Server nicht erlaubt.');
    throw new AuthError(describe(json.errcode, json.error ?? 'Registrierung fehlgeschlagen.'));
  }
  const session = await newSession(json);
  // A new account gets the short set-up and tour once it is in.
  await updateVault({ welcomed: false });
  await start(session, password);
  if (displayName.trim()) await mx().setDisplayName(displayName.trim()).catch(() => {});
}

/** A fresh login starts from a clean device and gets its own key for the local key database. */
async function newSession(json: { user_id: string; device_id: string; access_token: string }): Promise<Session> {
  await wipeDevice();
  const session: Session = { userId: json.user_id, deviceId: json.device_id, accessToken: json.access_token, storageKey: randomKey() };
  await updateVault({ session });
  return session;
}

export async function login(username: string, password: string): Promise<void> {
  const { status, json } = await post('/_matrix/client/v3/login', {
    type: 'm.login.password',
    identifier: { type: 'm.id.user', user: username },
    password,
    initial_device_display_name: deviceName(),
  });
  if (status !== 200) throw new AuthError(describe(json.errcode, json.error ?? 'Anmeldung fehlgeschlagen.'));
  const session = await newSession(json);
  await start(session, password);
}

/** Sign out and wipe every trace of this account from the device. */
export async function logout(): Promise<void> {
  const client = app.client;
  // Stop the server from sending notifications to a device that signed out.
  await disablePush(client).catch(() => {});
  app.client = null;
  app.phase = 'auth';
  app.openRoomId = null;
  secretStorageKey = null;
  bump();
  if (client) {
    await client.logout(true).catch(() => {});
    client.stopClient();
    await client.clearStores().catch(() => {});
  }
  await wipeDevice();
}

// ---- starting the client ---------------------------------------------------

/** Held in memory only while it is needed to unlock or create the key backup. */
let secretStorageKey: Uint8Array<ArrayBuffer> | null = null;
let passwordForSetup: string | null = null;

export async function boot(): Promise<void> {
  installGuards();
  if (openVault() === 'locked') {
    app.phase = 'locked';
    bump();
    return;
  }
  await resume();
}

/** Enter the app-lock passcode. On success the app continues where boot() stopped. */
export async function unlockApp(pin: string): Promise<'ok' | 'wrong' | 'wiped' | 'decoy'> {
  // The decoy passcode is tried first, so a wrong guess at the real one never
  // counts against the owner when they meant to open the harmless space.
  if (await tryDecoy(pin)) {
    app.phase = 'decoy';
    bump();
    return 'decoy';
  }
  const result = await unlock(pin);
  if (result === 'ok') {
    app.phase = 'loading';
    bump();
    void resume();
  } else if (result === 'wiped') {
    app.phase = 'auth';
    bump();
  }
  return result;
}

async function resume(): Promise<void> {
  const session = vault().session;
  if (!session) {
    app.phase = 'auth';
    bump();
    return;
  }
  try {
    await start(session);
  } catch (e: any) {
    app.client?.stopClient();
    app.client = null;
    if (e?.message === 'session expired' || e?.errcode === 'M_UNKNOWN_TOKEN') {
      // Signed out from another device, or the account is gone.
      await wipeDevice();
      app.phase = 'auth';
    } else {
      console.error('could not start', e);
      app.phase = 'offline';
    }
    bump();
  }
}

/** Lock right now. Reloading is the one way to be sure no key stays in memory. */
export function lockNow(): void {
  if (!hasPin()) return;
  dropCall();
  window.location.reload();
}

let guardsInstalled = false;

/** Auto-lock and the privacy cover that hides the app in the app switcher. */
function installGuards(): void {
  if (guardsInstalled) return;
  guardsInstalled = true;
  let hiddenAt = 0;
  let lastInput = Date.now();
  let timer = 0;
  // The decoy space locks itself just like the real one, or its passcode
  // would be a way around the app lock.
  const armed = (): boolean => (app.phase === 'ready' || app.phase === 'decoy') && hasPin();
  const limit = (): number => Math.max(vault().lockAfter, 30) * 1000;

  document.addEventListener('visibilitychange', () => {
    document.documentElement.classList.toggle('covered', document.hidden && vault().cover && app.phase !== 'auth');
    window.clearTimeout(timer);
    if (document.hidden) {
      hiddenAt = Date.now();
      if (armed()) timer = window.setTimeout(lockNow, limit());
    } else if (armed() && hiddenAt && Date.now() - hiddenAt >= limit()) {
      lockNow();
    }
  });
  for (const name of ['pointerdown', 'keydown', 'touchstart'] as const) {
    window.addEventListener(name, () => (lastInput = Date.now()), { passive: true });
  }
  // Left open and untouched: lock as well, but never sooner than five minutes.
  window.setInterval(() => {
    if (armed() && !document.hidden && Date.now() - lastInput >= Math.max(limit(), 300_000)) lockNow();
    expireActivities();
    sweepExpired();
    indexLoaded();
  }, 15_000);
  window.addEventListener('online', () => void sendWaiting(true));
  // A connection can come back without the browser noticing, so this keeps asking.
  window.setInterval(() => void sendWaiting(), 8000);
}

async function start(session: Session, password?: string): Promise<void> {
  passwordForSetup = password ?? null;
  const client = createClient({
    baseUrl: BASE,
    accessToken: session.accessToken,
    userId: session.userId,
    deviceId: session.deviceId,
    timelineSupport: true,
    cryptoCallbacks: {
      getSecretStorageKey: async ({ keys }) => {
        if (!secretStorageKey) return null;
        const id = Object.keys(keys)[0];
        return [id, secretStorageKey];
      },
    },
  });
  app.client = client;

  await client.initRustCrypto(session.storageKey ? { storageKey: decodeKey(session.storageKey) } : undefined);
  // Message keys go only to devices their owner has confirmed with the recovery
  // key. A device slipped into an account from the server side gets nothing.
  client.getCrypto()!.setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());

  installCalls(client);
  client.on(ClientEvent.Sync, (state, _prev, data) => {
    // The server no longer knows this login (signed out elsewhere, account removed).
    if (state === 'ERROR' && (data?.error as any)?.errcode === 'M_UNKNOWN_TOKEN') void logout();
    if (state === 'SYNCING') void sendWaiting(true);
    bump();
  });
  client.on(RoomEvent.Timeline, (ev, room, toStart) => {
    bump();
    if (room) indexEvent(room, ev);
    if (room) onOpened(room, ev);
    if (!toStart && room) notify(ev, room);
    if (!toStart && room) chime(ev, room);
  });
  // A message that arrives encrypted is only readable a moment later.
  client.on(MatrixEventEvent.Decrypted, (ev) => {
    const room = client.getRoom(ev.getRoomId() ?? '');
    if (room) indexEvent(room, ev);
    if (room) onOpened(room, ev);
  });
  client.on(MatrixEventEvent.Replaced, (ev) => {
    const room = client.getRoom(ev.getRoomId() ?? '');
    if (room) indexEvent(room, ev);
  });
  client.on(RoomEvent.Redaction, (ev) => {
    // Which message a deletion refers to sits at the top level in older chats
    // and inside the content in newer ones.
    const e = ev.event as { redacts?: string };
    const gone = e.redacts ?? (ev.getContent() as { redacts?: string }).redacts;
    if (gone) {
      indexed.delete(gone);
      void forget(gone);
    }
  });
  client.on(ClientEvent.DeleteRoom, (roomId) => void forgetRoom(roomId));
  for (const name of [
    RoomEvent.Receipt,
    RoomEvent.Redaction,
    RoomEvent.LocalEchoUpdated,
    RoomEvent.Name,
    RoomEvent.MyMembership,
    RoomEvent.UnreadNotifications,
    RoomEvent.Tags,
    RoomEvent.AccountData,
    ClientEvent.Room,
    ClientEvent.DeleteRoom,
    ClientEvent.AccountData,
    RoomMemberEvent.Typing,
    RoomMemberEvent.Name,
    RoomStateEvent.Events,
    RoomStateEvent.Members,
    MatrixEventEvent.Decrypted,
    MatrixEventEvent.Replaced,
    UserEvent.Presence,
    UserEvent.LastPresenceTs,
    UserEvent.DisplayName,
    UserEvent.AvatarUrl,
    CryptoEvent.UserTrustStatusChanged,
  ] as const) {
    client.on(name as any, bump);
  }
  client.on(RoomMemberEvent.Membership, (ev, member) => {
    if (member.userId === session.userId && member.membership === 'invite') void acceptInvite(member.roomId, ev);
  });
  client.on(ClientEvent.AccountData, (ev) => {
    if (ev.getType() === SETTINGS_EVENT) loadSettings();
  });
  // If the encryption identity was reset on another device, this one is no
  // longer confirmed and must be unlocked with the new recovery key.
  const recheck = async (): Promise<void> => {
    if (app.phase !== 'ready' || app.client !== client) return;
    const phase = await recoveryPhase(client);
    if (phase !== 'ready' && app.phase === 'ready') {
      app.phase = phase;
      bump();
    }
  };
  client.on(CryptoEvent.KeysChanged, () => void recheck());
  client.on(CryptoEvent.DevicesUpdated, (users) => {
    if (users.includes(session.userId)) {
      void recheck();
      void checkDevices();
    }
  });

  const firstSync = new Promise<void>((resolve, reject) => {
    const on = (state: string, _p: unknown, data?: { error?: any }): void => {
      if (state === 'PREPARED' || state === 'SYNCING') {
        client.off(ClientEvent.Sync, on as any);
        resolve();
      } else if (state === 'ERROR' && data?.error?.errcode === 'M_UNKNOWN_TOKEN') {
        client.off(ClientEvent.Sync, on as any);
        reject(new Error('session expired'));
      } else if (state === 'ERROR' && app.phase === 'loading') {
        // No connection yet. The client keeps trying; the screen says so.
        app.phase = 'offline';
        bump();
      }
    };
    client.on(ClientEvent.Sync, on as any);
  });

  const local = loadSettingsFromDisk();
  await client.startClient({ lazyLoadMembers: true, initialSyncLimit: 30 });
  // Applied before the first sync request leaves, so a hidden status never flickers to online.
  if (!local.showOnline) await client.setSyncPresence(SetPresence.Offline);
  await firstSync;
  void checkDevices();

  loadSettings(await fetchAccountData(client, SETTINGS_EVENT).catch(() => null));
  indexLoaded();
  // The cover texts can be evicted by the browser; write them again on every start.
  void refreshCovers();
  void applyPresence(app.settings, true);
  for (const room of client.getRooms()) {
    if (room.getMyMembership() === 'invite') void acceptInvite(room.roomId);
  }

  app.phase = await recoveryPhase(client);
  if (app.phase === 'recovery-setup' && passwordForSetup) {
    // Fresh account: create the backup right away and show the key once.
    await setupRecovery(passwordForSetup);
  }
  bump();
}

// ---- key backup and recovery ----------------------------------------------

/**
 * Account data straight from the server. The first sync after a reload can be a
 * copy the server kept from a minute earlier, so decisions that must be right
 * (is there a key backup? what are my settings?) never rely on it.
 */
async function fetchAccountData(client: MatrixClient, type: string): Promise<Record<string, any> | null> {
  const path = `/user/${encodeURIComponent(client.getUserId()!)}/account_data/${encodeURIComponent(type)}`;
  try {
    return await client.http.authedRequest<Record<string, any>>(Method.Get, path);
  } catch (e: any) {
    if (e?.httpStatus === 404) return null;
    throw e;
  }
}

async function recoveryPhase(client: MatrixClient): Promise<Phase> {
  const crypto = client.getCrypto()!;
  if (!(await fetchAccountData(client, 'm.secret_storage.default_key'))?.key) return 'recovery-setup';
  const status = await crypto.getDeviceVerificationStatus(client.getUserId()!, client.getDeviceId()!);
  return status?.crossSigningVerified ? 'ready' : 'recovery-enter';
}

/**
 * Create identity keys and an encrypted key backup; the new recovery key lands
 * in app.newRecoveryKey. With `reset`, a lost key is replaced by a fresh
 * identity: earlier messages stay unreadable, everything new works again.
 */
export async function setupRecovery(password: string, reset = false): Promise<void> {
  const client = mx();
  const crypto = client.getCrypto()!;
  const key = await crypto.createRecoveryKeyFromPassphrase();
  secretStorageKey = key.privateKey;
  await crypto.bootstrapCrossSigning({
    setupNewCrossSigning: reset,
    authUploadDeviceSigningKeys: async (makeRequest) => {
      await makeRequest({
        type: 'm.login.password',
        identifier: { type: 'm.id.user', user: client.getUserId()! },
        password,
      } as any);
    },
  });
  await crypto.bootstrapSecretStorage({
    createSecretStorageKey: async () => key,
    setupNewSecretStorage: true,
    setupNewKeyBackup: true,
  });
  passwordForSetup = null;
  secretStorageKey = null;
  app.newRecoveryKey = key.encodedPrivateKey ?? '';
  app.phase = 'recovery-show';
  bump();
}

export function confirmRecoveryKeySaved(): void {
  app.newRecoveryKey = '';
  app.phase = 'ready';
  bump();
}

/** Unlock this device with the recovery key and fetch the old message keys. */
export async function enterRecoveryKey(input: string): Promise<void> {
  const client = mx();
  const crypto = client.getCrypto()!;
  let key: Uint8Array<ArrayBuffer>;
  try {
    key = decodeRecoveryKey(input.trim());
  } catch {
    throw new Error('Das ist kein gültiger Wiederherstellungsschlüssel.');
  }
  const keyId = (await fetchAccountData(client, 'm.secret_storage.default_key'))?.key;
  const info = keyId ? await fetchAccountData(client, `m.secret_storage.key.${keyId}`) : null;
  if (!info || !(await client.secretStorage.checkKey(key, info as any))) {
    throw new Error('Der Wiederherstellungsschlüssel passt nicht zu diesem Konto.');
  }
  secretStorageKey = key;
  try {
    await crypto.bootstrapCrossSigning({});
    await crypto.loadSessionBackupPrivateKeyFromSecretStorage();
    await crypto.checkKeyBackupAndEnable();
    await crypto.restoreKeyBackup().catch((e) => console.warn('backup restore', e));
  } finally {
    secretStorageKey = null;
  }
  app.phase = 'ready';
  bump();
}

// ---- settings --------------------------------------------------------------

function loadSettingsFromDisk(): Settings {
  try {
    return { ...app.settings, ...JSON.parse(localStorage.getItem('kimbo.settings') ?? '{}') };
  } catch {
    return app.settings;
  }
}

/** Saves in flight. While one runs, what the server echoes back is older than what we hold. */
let saving = 0;

function loadSettings(fresh?: Record<string, any> | null): void {
  if (saving > 0) return;
  const remote = fresh ?? app.client?.getAccountData(SETTINGS_EVENT as any)?.getContent() ?? {};
  const local = loadSettingsFromDisk();
  app.settings = {
    showOnline: remote.showOnline ?? local.showOnline,
    readReceipts: remote.readReceipts ?? local.readReceipts,
    activity: String(remote.activity ?? local.activity ?? '').slice(0, ACTIVITY_MAX + EXPIRY_ROOM),
  };
  bump();
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const next = { ...app.settings, ...patch };
  app.settings = next;
  localStorage.setItem('kimbo.settings', JSON.stringify(next));
  bump();
  saving++;
  try {
    const { showOnline, readReceipts, activity } = next;
    await mx().setAccountData(SETTINGS_EVENT as any, { showOnline, readReceipts, activity } as any);
    if ('showOnline' in patch || 'activity' in patch) await applyPresence(next);
  } finally {
    saving--;
  }
}

/** Newest wanted presence. A slow or retried update never overwrites a later one. */
let presenceTicket = 0;

async function applyPresence(settings: Settings = app.settings, atStartup = false): Promise<void> {
  const client = mx();
  const ticket = ++presenceTicket;
  const hidden = !settings.showOnline;
  await client.setSyncPresence(hidden ? SetPresence.Offline : undefined).catch(() => {});
  // On start, syncing already marks me online; only speak up if the server holds something else.
  const known = statusText(client.getUserId()!);
  if (atStartup && !hidden && known === settings.activity) return;
  // The activity travels with the presence update, so it is sent every time:
  // leaving it out would erase it on the server.
  const body = { presence: hidden ? 'offline' : 'online', status_msg: settings.activity } as const;
  for (let attempt = 0; attempt < 4 && ticket === presenceTicket && app.client === client; attempt++) {
    try {
      await client.setPresence(body);
      return;
    } catch (e: any) {
      // The server allows only a few status changes in a row; wait as long as it asks.
      if (e?.errcode !== 'M_LIMIT_EXCEEDED') return console.warn('presence update failed', e);
      await new Promise((r) => setTimeout(r, Math.min(Number(e.data?.retry_after_ms) || 5000, 30000) + 250));
    }
  }
}

// ---- activity ("Am Essen", "Schlafe" …) ------------------------------------

/**
 * The status text exactly as the server last sent it. Read from the presence
 * message itself: the SDK's own field keeps the old text when a status is cleared.
 */
function statusText(userId: string): string {
  const text = mx().getUser(userId)?.events.presence?.getContent().status_msg;
  return typeof text === 'string' ? text : '';
}

/** A person's activity split into its leading emoji and the text. Unlike the online status, it is always shown. */
export function activityOf(userId: string): Activity | null {
  return parseActivity(userId === me() ? app.settings.activity : statusText(userId));
}

/** `until` is the time the activity ends by itself, 0 for "until I change it". */
export function setActivity(emoji: string, text: string, until = 0): Promise<void> {
  return saveSettings({ activity: packActivity(emoji, text, until) });
}

/** Runs every few seconds: removes my own activity once it has ended and redraws when someone else's has. */
let lastExpiryCheck = Date.now();
function expireActivities(): void {
  if (app.phase !== 'ready' || !app.client) return;
  const now = Date.now();
  const mine = splitExpiry(app.settings.activity).until;
  if (mine && mine <= now) void saveSettings({ activity: '' }).catch(() => {});
  const ended = app.client.getUsers().some((u) => {
    const until = splitExpiry(statusText(u.userId)).until;
    return until > lastExpiryCheck && until <= now;
  });
  lastExpiryCheck = now;
  if (ended) bump();
}

// ---- rooms -----------------------------------------------------------------

const ENCRYPTION = { type: EventType.RoomEncryption, state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } };

function directMap(): Record<string, string[]> {
  return { ...(mx().getAccountData(EventType.Direct)?.getContent() ?? {}) } as Record<string, string[]>;
}

async function markDirect(userId: string, roomId: string): Promise<void> {
  const map = directMap();
  const list = new Set(map[userId] ?? []);
  if (list.has(roomId)) return;
  list.add(roomId);
  map[userId] = [...list];
  await mx().setAccountData(EventType.Direct, map as any);
}

/** The other person in a one-to-one chat, or null for a group. */
export function dmPartner(room: Room): string | null {
  for (const [userId, rooms] of Object.entries(directMap())) {
    if (rooms.includes(room.roomId)) return userId;
  }
  return null;
}

/**
 * Everyone on this server was invited personally, so chats open without a
 * second "accept" step. Blocked people cannot invite at all.
 */
async function acceptInvite(roomId: string, inviteEvent?: MatrixEvent): Promise<void> {
  const client = mx();
  const invite = inviteEvent ?? client.getRoom(roomId)?.getMember(me())?.events.member;
  const inviter = invite?.getSender();
  const direct = Boolean(invite?.getContent().is_direct);
  try {
    await client.joinRoom(roomId);
    if (direct && inviter) await markDirect(inviter, roomId);
  } catch (e) {
    console.warn('could not join', roomId, e);
  }
}

/** New chats start self-deleting when that is the chosen default. */
const burnState = (): { type: string; state_key: string; content: { ms: number } }[] =>
  (vault().defaultBurn ?? 0) > 0 ? [{ type: 'de.kimbo.expire', state_key: '', content: { ms: vault().defaultBurn! } }] : [];

export async function openDirectChat(userId: string): Promise<string> {
  const client = mx();
  for (const roomId of directMap()[userId] ?? []) {
    const room = client.getRoom(roomId);
    if (room && room.getMyMembership() === 'join' && room.getMember(userId)?.membership !== 'leave') return roomId;
  }
  const { room_id } = await client.createRoom({
    is_direct: true,
    invite: [userId],
    preset: Preset.TrustedPrivateChat,
    initial_state: [ENCRYPTION, ...burnState()],
  });
  await markDirect(userId, room_id);
  return room_id;
}

export async function createGroup(name: string, members: string[]): Promise<string> {
  const { room_id } = await mx().createRoom({
    name,
    invite: members,
    preset: Preset.PrivateChat,
    initial_state: [ENCRYPTION, ...burnState()],
  });
  return room_id;
}

/** Normalise "anna" or "@anna:server" to a full user id on this server. */
export function toUserId(input: string): string {
  const s = input.trim().toLowerCase();
  if (s.startsWith('@') && s.includes(':')) return s;
  return `@${s.replace(/^@/, '')}:${mx().getDomain()}`;
}

export function chatRooms(): Room[] {
  return mx()
    .getRooms()
    .filter((r) => r.getMyMembership() === 'join')
    .sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || pinOrder(a) - pinOrder(b) || lastActivity(b) - lastActivity(a));
}

/** Where a pinned chat stands among the pinned ones. Chats nobody has moved share one place and fall back to the newest first. */
const pinOrder = (room: Room): number => {
  const order = room.tags?.[TAG_PIN]?.order;
  return typeof order === 'number' ? order : 0.5;
};

/** Move a pinned chat one place up or down. The order travels with the account, like the pin itself. */
export async function movePinned(room: Room, step: -1 | 1): Promise<void> {
  const pinned = chatRooms().filter(isPinned);
  const at = pinned.indexOf(room);
  const to = at + step;
  if (at < 0 || to < 0 || to >= pinned.length) return;
  [pinned[at], pinned[to]] = [pinned[to], pinned[at]];
  await Promise.all(pinned.map((r, i) => mx().setRoomTag(r.roomId, TAG_PIN, { order: (i + 1) / (pinned.length + 1) })));
  bump();
}

// ---- pinned and archived chats ---------------------------------------------
// Both are marks on my own account, so they follow me to every device and
// nobody else in the chat learns about them.

const TAG_PIN = 'm.favourite';
const TAG_ARCHIVE = 'm.lowpriority';

export const isPinned = (room: Room): boolean => Boolean(room.tags?.[TAG_PIN]);
export const isArchived = (room: Room): boolean => Boolean(room.tags?.[TAG_ARCHIVE]);

async function setTag(room: Room, tag: string, on: boolean): Promise<void> {
  if (Boolean(room.tags?.[tag]) === on) return;
  if (on) await mx().setRoomTag(room.roomId, tag, {});
  else await mx().deleteRoomTag(room.roomId, tag);
  bump();
}

export async function setPinned(room: Room, on: boolean): Promise<void> {
  if (on) await setTag(room, TAG_ARCHIVE, false);
  await setTag(room, TAG_PIN, on);
}

export async function setArchived(room: Room, on: boolean): Promise<void> {
  if (on) await setTag(room, TAG_PIN, false);
  await setTag(room, TAG_ARCHIVE, on);
}

// ---- one message pinned to the top of a chat -------------------------------

const PINNED = 'm.room.pinned_events';

export function pinnedMessage(room: Room): string | null {
  const list = room.currentState.getStateEvents(PINNED, '')?.getContent().pinned;
  return Array.isArray(list) && list.length > 0 ? String(list[list.length - 1]) : null;
}

export const mayPin = (room: Room): boolean => room.currentState.maySendStateEvent(PINNED, me());

export async function pinMessage(room: Room, eventId: string | null): Promise<void> {
  await mx().sendStateEvent(room.roomId, PINNED as any, { pinned: eventId ? [eventId] : [] } as any, '');
  bump();
}

/** Fetch older messages until the wanted one is there. False when it cannot be found. */
export async function loadUntil(room: Room, eventId: string): Promise<boolean> {
  for (let i = 0; i < 30 && !room.findEventById(eventId); i++) {
    if (!room.getLiveTimeline().getPaginationToken(Direction.Backward)) break;
    await mx().scrollback(room, 100).catch(() => {});
  }
  indexLoaded();
  return Boolean(room.findEventById(eventId));
}

/** The first message on or after a day, to jump there. Null when the chat has nothing that late. */
export async function eventAtDate(room: Room, ts: number): Promise<string | null> {
  try {
    const found = await mx().timestampToEvent(room.roomId, ts, Direction.Forward);
    if (!found?.event_id) return null;
    // The server may point at a join or a setting; what is wanted is the first message from then on.
    await loadUntil(room, found.event_id);
    const direct = dmPartner(room) !== null;
    const first = room.getLiveTimeline().getEvents().find((ev) => {
      const type = ev.getType();
      return ev.getTs() >= ts && (type === EventType.RoomMessage || type === EventType.RoomMessageEncrypted) && isVisibleEvent(ev, direct);
    });
    return first?.getId() ?? null;
  } catch {
    return null;
  }
}

/** Where this device is, asked once. Nothing is watched or sent by this alone. */
export function whereAmI(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

/** What appears in a chat. One-to-one chats show messages only, no membership noise. */

// ---- messages that delete themselves ---------------------------------------

/** Room state: how long new messages in this chat survive. */
export const EXPIRE_EVENT = 'de.kimbo.expire';
/** Written into each message so the countdown travels with it. */
export const EXPIRE_FIELD = 'de.kimbo.expire_after_ms';

export const EXPIRE_CHOICES: { ms: number; label: string }[] = [
  { ms: 0, label: 'Aus' },
  { ms: 60 * 60 * 1000, label: 'Nach 1 Stunde' },
  { ms: 24 * 60 * 60 * 1000, label: 'Nach 1 Tag' },
  { ms: 7 * 24 * 60 * 60 * 1000, label: 'Nach 1 Woche' },
];

export function expireLabel(ms: number): string {
  return EXPIRE_CHOICES.find((c) => c.ms === ms)?.label ?? `Nach ${Math.round(ms / 3_600_000)} Stunden`;
}

export function expireMs(room: Room): number {
  const ev = room.currentState.getStateEvents(EXPIRE_EVENT, '');
  return Math.max(0, Number(ev?.getContent()?.ms) || 0);
}

export async function setExpireMs(room: Room, ms: number): Promise<void> {
  await mx().sendStateEvent(room.roomId, EXPIRE_EVENT as any, { ms }, '');
}

/** When this message disappears, or 0 when it stays. */
export function expiresAt(ev: MatrixEvent): number {
  const ms = Number(ev.getContent()?.[EXPIRE_FIELD]) || 0;
  return ms > 0 ? ev.getTs() + ms : 0;
}

export function isExpired(ev: MatrixEvent): boolean {
  const at = expiresAt(ev);
  return at > 0 && at <= Date.now();
}

/**
 * Hiding an expired message is what every device does on its own; deleting it
 * on the server is something only its sender may do, so each side clears up
 * after itself.
 */
function sweepExpired(): void {
  const client = app.client;
  if (!client) return;
  let hidden = false;
  for (const room of client.getRooms()) {
    for (const ev of room.getLiveTimeline().getEvents()) {
      if (!isExpired(ev) || ev.isRedacted()) continue;
      hidden = true;
      const id = ev.getId();
      // A message that deletes itself must leave the search list too, or the
      // search would hand it back after it is gone from the chat.
      if (id) void forget(id);
      if (id?.startsWith('$') && ev.getSender() === client.getUserId() && !expiredRedacted.has(id)) {
        expiredRedacted.add(id);
        void client.redactEvent(room.roomId, id).catch(() => expiredRedacted.delete(id));
      }
    }
  }
  if (hidden) bump();
}

const expiredRedacted = new Set<string>();

export function isVisibleEvent(ev: MatrixEvent, direct: boolean): boolean {
  const type = ev.getType();
  if (isExpired(ev)) return false;
  if (ev.isRelation('m.replace')) return false;
  // A vote in a poll is counted inside the poll, not shown as a message.
  if (ev.getContent()[VOTE_FIELD] || ev.getContent()[OPENED_FIELD]) return false;
  if (type === EventType.RoomMessage || type === EventType.RoomMessageEncrypted) return true;
  if (direct) return false;
  if (type === EventType.RoomMember) {
    // Joining always follows an invitation here, and that is already shown as "added".
    const now = ev.getContent().membership;
    return now !== 'join' && now !== ev.getPrevContent()?.membership;
  }
  return type === EventType.RoomName || type === EventType.RoomCreate;
}

export function lastVisibleEvent(room: Room): MatrixEvent | undefined {
  const direct = dmPartner(room) !== null;
  const events = room.getLiveTimeline().getEvents();
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (isVisibleEvent(ev, direct) && ev.getType() !== EventType.RoomCreate) return ev;
  }
  return undefined;
}

function lastActivity(room: Room): number {
  return lastVisibleEvent(room)?.getTs() ?? room.getLastActiveTimestamp() ?? 0;
}

// ---- marked as unread, notes to myself, one-time photos --------------------

const MARKED = 'm.marked_unread';
const NOTES = 'de.kimbo.notes';

export const isMarkedUnread = (room: Room): boolean => Boolean(room.getAccountData(MARKED)?.getContent().unread);

export async function setMarkedUnread(room: Room, on: boolean): Promise<void> {
  if (isMarkedUnread(room) === on) return;
  await mx().setRoomAccountData(room.roomId, MARKED as any, { unread: on } as any);
  bump();
}

export function isNotes(room: Room): boolean {
  return app.client?.getAccountData(NOTES as any)?.getContent().room_id === room.roomId;
}

/** A chat with nobody else in it, encrypted like any other, for things to keep. */
export async function openNotes(): Promise<string> {
  const known = mx().getAccountData(NOTES as any)?.getContent().room_id as string | undefined;
  if (known && mx().getRoom(known)?.getMyMembership() === 'join') return known;
  const { room_id } = await mx().createRoom({ name: 'Meine Notizen', preset: Preset.PrivateChat, initial_state: [ENCRYPTION] });
  await mx().setAccountData(NOTES as any, { room_id } as any);
  return room_id;
}

/** Remember that a one-time photo is used up. Kept in the vault, so it holds after a restart. */
export async function rememberOnce(eventId: string): Promise<void> {
  const list = vault().once ?? [];
  if (list.includes(eventId)) return;
  await updateVault({ once: [eventId, ...list].slice(0, 500) });
  bump();
}

/** Tell the sender, quietly, that their one-time photo was opened. */
export async function reportOpened(room: Room, ev: MatrixEvent): Promise<void> {
  const id = ev.getId();
  if (!id) return;
  await rememberOnce(id);
  await mx().sendMessage(room.roomId, { msgtype: OPENED_FIELD, body: '', [OPENED_FIELD]: true, 'm.relates_to': { rel_type: 'm.reference', event_id: id } } as any).catch(() => {});
}

/** The other side opened my one-time photo: take it off the server for everyone. */
function onOpened(room: Room, ev: MatrixEvent): void {
  if (!ev.getContent()[OPENED_FIELD] || ev.getSender() === me()) return;
  const target = room.findEventById(ev.getContent()['m.relates_to']?.event_id ?? '');
  if (!target || target.getSender() !== me() || target.isRedacted() || !target.getContent()[ONCE_FIELD]) return;
  void rememberOnce(target.getId()!).then(() => mx().redactEvent(room.roomId, target.getId()!)).catch(() => {});
}

export function markRead(room: Room): void {
  if (isMarkedUnread(room)) void setMarkedUnread(room, false).catch(() => {});
  const events = room.getLiveTimeline().getEvents();
  const last = [...events].reverse().find((e) => e.getId()?.startsWith('$'));
  if (!last) return;
  if (room.hasUserReadEvent(me(), last.getId()!) && room.getUnreadNotificationCount() === 0) return;
  // Switched off for everyone, or just for this chat: the server still learns the position, the others do not.
  const type = app.settings.readReceipts && !vault().noReceipts?.includes(room.roomId) ? ReceiptType.Read : ReceiptType.ReadPrivate;
  void mx().sendReadReceipt(last, type).catch(() => {});
}

/**
 * A sign-in from a device this one has not seen is shown until the owner says
 * it was them. The list of seen devices is kept with the locked data here.
 */
async function checkDevices(): Promise<void> {
  try {
    const { devices } = await mx().getDevices();
    const known = vault().knownDevices;
    if (!known) return void (await updateVault({ knownDevices: devices.map((d) => d.device_id) }));
    const fresh = devices.filter((d) => !known.includes(d.device_id) && d.device_id !== mx().getDeviceId());
    if (fresh.length !== app.newDevices.length) {
      app.newDevices = fresh.map((d) => ({ id: d.device_id, name: d.display_name || d.device_id }));
      bump();
    }
  } catch {
    // no connection; the next change asks again
  }
}

export async function ackDevices(): Promise<void> {
  await updateVault({ knownDevices: [...new Set([...(vault().knownDevices ?? []), ...app.newDevices.map((d) => d.id)])] });
  app.newDevices = [];
  bump();
}

/**
 * A code that lets people sign up: for `uses` sign-ups, for seven days. Only the
 * account that runs the server may make one; everyone else gets 'forbidden'.
 */
export async function createInvite(uses: number): Promise<string> {
  const res = await fetch('/_synapse/admin/v1/registration_tokens/new', {
    method: 'POST',
    headers: { Authorization: `Bearer ${mx().getAccessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ uses_allowed: uses, expiry_time: Date.now() + 7 * 24 * 3600_000, length: 16 }),
  });
  if (res.status === 403 || res.status === 404) throw new Error('forbidden');
  if (!res.ok) throw new Error('failed');
  return String((await res.json()).token);
}

// ---- presence --------------------------------------------------------------

/** "online", "zuletzt online …" or '' when nothing may be shown. */
export function presenceLine(userId: string): string {
  // Reciprocal, like the big messengers: hide yours and you do not see theirs.
  if (!app.settings.showOnline) return '';
  const user = mx().getUser(userId);
  if (!user) return '';
  if (user.presence === 'online' || user.currentlyActive) return 'online';
  const ts = user.getLastActiveTs();
  if (!ts) return '';
  return `zuletzt online ${relativeDay(ts)}`;
}

export function isOnline(userId: string): boolean {
  if (!app.settings.showOnline) return false;
  const user = mx().getUser(userId);
  return Boolean(user && (user.presence === 'online' || user.currentlyActive));
}

// ---- notifications ---------------------------------------------------------

/**
 * A notification never says who wrote, what they wrote, or that this is a
 * messenger. It shows the cover text chosen in the settings, or the one
 * assigned to that particular chat.
 */
/** A short sound for a fresh message, unless its chat is open in front of you or muted. */
const started = Date.now();
function chime(ev: MatrixEvent, room: Room): void {
  const type = ev.getType();
  if (ev.getSender() === me() || (type !== EventType.RoomMessage && type !== EventType.RoomMessageEncrypted)) return;
  // Only what arrives now; nothing that is merely being caught up on.
  if (ev.getTs() < started || Date.now() - ev.getTs() > 60_000) return;
  if (app.openRoomId === room.roomId && !document.hidden) return;
  const prefs = vault().notify;
  const own = prefs.perChat[room.roomId] ?? {};
  if (mutedNow(own) || isArchived(room)) return;
  playTone(own.tone ?? prefs.tone, Boolean(prefs.vibrate));
}

function notify(ev: MatrixEvent, room: Room): void {
  const prefs = vault().notify;
  if (!prefs.enabled || !document.hidden) return;
  const type = ev.getType();
  if (ev.getSender() === me() || (type !== EventType.RoomMessage && type !== EventType.RoomMessageEncrypted)) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const own = prefs.perChat[room.roomId] ?? {};
  if (mutedNow(own)) return;
  const n = new Notification(own.title?.trim() || prefs.title, { body: own.body?.trim() || prefs.body, tag: `n${tagFor(room.roomId)}` });
  n.onclick = () => {
    window.focus();
    n.close();
    app.openRoomId = room.roomId;
    bump();
  };
}

/** Groups notifications per chat without putting the chat's address into the system. */
const tagFor = coverTag;

/** An incoming call shows the same cover text as a message would: nothing hints at a call. */
export function notifyCall(roomId: string): void {
  const prefs = vault().notify;
  const own = prefs.perChat[roomId] ?? {};
  if (!prefs.enabled || mutedNow(own) || !document.hidden) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const n = new Notification(own.title?.trim() || prefs.title, { body: own.body?.trim() || prefs.body, tag: `n${tagFor(roomId)}` });
  n.onclick = () => {
    window.focus();
    n.close();
  };
}

export function previewNotification(title: string, body: string): void {
  if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: 'preview' });
}

// ---- contact identities ----------------------------------------------------

/** Members of a chat whose encryption identity changed since we first saw it. */
export async function changedIdentities(userIds: string[]): Promise<string[]> {
  const crypto = mx().getCrypto()!;
  const out: string[] = [];
  for (const userId of userIds.slice(0, 60)) {
    if (userId === me()) continue;
    const status = await crypto.getUserVerificationStatus(userId).catch(() => null);
    if (status?.needsUserApproval) out.push(userId);
  }
  return out;
}

export async function acceptIdentity(userId: string): Promise<void> {
  await mx().getCrypto()!.pinCurrentUserIdentity(userId);
  bump();
}

/**
 * A number both people in a chat can compare, in person or on a call. It is
 * computed from both identity keys; if a server swapped a key, the two numbers differ.
 */
export async function safetyNumber(userId: string): Promise<string | null> {
  const crypto = mx().getCrypto()!;
  const master = async (id: string): Promise<string | null> => {
    const keys = await crypto.getUserCrossSigningKeys(id).catch(() => null);
    const info = keys?.[CrossSigningKey.Master];
    return (info && Object.values(info.keys)[0]) || null;
  };
  const [mine, theirs] = await Promise.all([master(me()), master(userId)]);
  if (!mine || !theirs) return null;
  const joined = [mine, theirs].sort().join('|');
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(joined)));
  const groups: string[] = [];
  for (let i = 0; i < 8; i++) {
    const n = ((hash[i * 3] << 16) | (hash[i * 3 + 1] << 8) | hash[i * 3 + 2]) % 100000;
    groups.push(String(n).padStart(5, '0'));
  }
  return groups.join(' ');
}

// ---- messages that wait for a connection -----------------------------------

/**
 * A message written without a connection is not lost. The client keeps it in
 * the chat, marked as waiting, and sends it again as soon as the device is back
 * online. Nothing of it goes anywhere else in the meantime: it stays in this
 * tab's memory, exactly like the key that would encrypt it.
 */
const SEND_TRIES = 8;
const tries = new Map<string, number>();
let retrying = false;

/** What the browser thinks about the connection. Unknown counts as online. */
export function offline(): boolean {
  return 'onLine' in navigator && !navigator.onLine;
}

function pendingKey(ev: MatrixEvent): string {
  return ev.getTxnId() ?? ev.getId() ?? '';
}

/** Every message of ours the server has not accepted yet. */
function unsent(client: MatrixClient): { room: Room; ev: MatrixEvent }[] {
  const out: { room: Room; ev: MatrixEvent }[] = [];
  for (const room of client.getRooms()) {
    for (const ev of room.getLiveTimeline().getEvents()) {
      if (ev.status === EventStatus.NOT_SENT && ev.getSender() === client.getUserId()) out.push({ room, ev });
    }
  }
  return out;
}

/** True while this message is still queued for another attempt. */
export function waitingToSend(ev: MatrixEvent): boolean {
  if (ev.status !== EventStatus.NOT_SENT) return false;
  return offline() || (tries.get(pendingKey(ev)) ?? 0) < SEND_TRIES;
}

/** How many of our messages are still waiting, for the note above the composer. */
export function waitingCount(): number {
  const client = app.client;
  if (!client) return 0;
  return unsent(client).filter(({ ev }) => waitingToSend(ev)).length;
}

/**
 * Try the waiting messages again. Called when the browser reports a connection,
 * when the sync recovers, and every few seconds while something is waiting.
 */
export async function sendWaiting(force = false): Promise<void> {
  const client = app.client;
  if (!client || retrying || offline()) return;
  const queue = unsent(client);
  if (queue.length === 0) return;
  retrying = true;
  try {
    for (const { room, ev } of queue) {
      const key = pendingKey(ev);
      const done = tries.get(key) ?? 0;
      if (!force && done >= SEND_TRIES) continue;
      tries.set(key, done + 1);
      await client.resendEvent(ev, room).catch(() => {});
    }
  } finally {
    retrying = false;
    bump();
  }
}

/** Drop a waiting message for good. */
export function dropWaiting(ev: MatrixEvent): void {
  tries.delete(pendingKey(ev));
  // Takes the message out of the chat as well; nothing of it is left behind.
  mx().cancelPendingEvent(ev);
  bump();
}


// ---- the local search list -------------------------------------------------

/** Message ids already written down, so a sweep does not rewrite them. */
const indexed = new Set<string>();

/** Put one message into the local search list, if it is one with words in it. */
function indexEvent(room: Room, ev: MatrixEvent): void {
  if (!searchEnabled()) return;
  const id = ev.getId();
  if (!id?.startsWith('$')) return;
  if (ev.isRedacted() || isExpired(ev)) {
    indexed.add(id);
    void forget(id);
    return;
  }
  if (ev.getType() !== EventType.RoomMessage) return;
  const c = ev.getContent();
  const kind = c.msgtype ?? 'm.text';
  // Pictures, voice notes and files carry only a file name as their text.
  if (c.file || (kind !== 'm.text' && kind !== 'm.notice' && kind !== 'm.emote')) return;
  const text = String(c.body ?? '');
  if (!text.trim()) return;
  indexed.add(id);
  void remember({ id, roomId: room.roomId, ts: ev.getTs(), sender: ev.getSender() ?? '', text });
}

/**
 * Write down everything the client has in memory and has not seen before.
 * Runs after the first sync and whenever older messages were fetched, so the
 * search covers what has been scrolled through, not only what has just arrived.
 */
export function indexLoaded(): void {
  const client = app.client;
  if (!client || !searchEnabled()) return;
  for (const room of client.getRooms()) {
    for (const ev of room.getLiveTimeline().getEvents()) {
      const id = ev.getId();
      if (!id) continue;
      // Deleted and expired ones are checked every time, so the search never
      // hands back a message that is no longer in the chat.
      if (!indexed.has(id) || ev.isRedacted() || isExpired(ev)) indexEvent(room, ev);
    }
  }
}

/** Turn the search list on or off, and build it up again when it is turned on. */
export async function setSearch(on: boolean): Promise<void> {
  await setSearchEnabled(on);
  indexed.clear();
  if (on) indexLoaded();
}

// ---- notifications while the app is closed ---------------------------------

/**
 * The cover texts the background helper shows, with chats named by a number
 * instead of their address.
 */
export function coverFile(): CoverFile {
  const n = vault().notify;
  const perChat: CoverFile['perChat'] = {};
  for (const [roomId, d] of Object.entries(n.perChat)) perChat[String(tagFor(roomId))] = d;
  return { title: n.title, body: n.body, icon: `/skins/${currentSkin().id}/icon-192.png`, perChat };
}

/** Keep what the helper shows in step with what the settings say. */
export async function refreshCovers(): Promise<void> {
  if (!vault().pushOn) return;
  await writeCovers(coverFile());
}

/** Turn notifications-while-closed on. Returns why not, if it could not be done. */
export async function turnOnPush(): Promise<'ok' | 'unsupported' | 'denied' | 'no-server' | 'failed'> {
  const client = app.client;
  if (!client) return 'failed';
  const result = await enablePush(client, coverFile());
  if (result === 'ok') await updateVault({ pushOn: true });
  bump();
  return result;
}

export async function turnOffPush(): Promise<void> {
  await disablePush(app.client);
  await updateVault({ pushOn: false });
  bump();
}

/** Open a chat from outside the app, e.g. after a notification was tapped. */
export function openRoom(roomId: string): void {
  app.openRoomId = roomId;
  bump();
}

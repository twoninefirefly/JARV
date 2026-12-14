// Everything this device remembers about the account lives in one record: the
// login, the key that encrypts the local message-key database, and the private
// notification texts. With an app lock set, that record is encrypted with a key
// derived from the passcode and nothing readable is left on the device.
import { clearIndex } from './search';

export type Session = {
  userId: string;
  deviceId: string;
  accessToken: string;
  /** Encrypts the local key database (base64). Absent on logins from before this existed. */
  storageKey?: string;
};

/** What a notification shows instead of the truth. */
export type Disguise = { title?: string; body?: string; muted?: boolean; mutedUntil?: number; tone?: string };

export type Vault = {
  session?: Session;
  notify: { enabled: boolean; title: string; body: string; perChat: Record<string, Disguise>; tone?: string; vibrate?: boolean };
  /** Notifications even while the app is closed. Off until it is turned on. */
  pushOn: boolean;
  /** Seconds in the background before the app locks itself. 0 = as soon as it is left. */
  lockAfter: number;
  /** Cover the screen while the app is in the background (app switcher, screenshots of it). */
  cover: boolean;
  /** Send calls through the server's relay so the other side never sees this device's IP address. */
  hideCallIp?: boolean;
  /** Messages marked to find again. Kept here only, so nobody else learns of them. */
  stars?: Star[];
  /** One-time photos that were opened, so they are never shown again. */
  once?: string[];
  /** Chats that ask for the passcode again before they open. */
  lockedChats?: string[];
  /** Messages written now that go out later, while the app is open. */
  later?: Later[];
  /** Own tabs above the chat list. */
  folders?: Folder[];
  /** New chats start with self-deleting messages of this lifetime (ms). */
  defaultBurn?: number;
  /** Chats in which the others do not see that you have read. */
  noReceipts?: string[];
  /** Devices of this account that were already seen here. */
  knownDevices?: string[];
  /** The calls made and received on this device, newest first. Only kept here. */
  calls?: CallEntry[];
  /** Up to when the list of calls was looked at. */
  callsSeen?: number;
  /** False from signing up until the first set-up and tour are through. */
  welcomed?: boolean;
  /** Half-written messages, per chat. */
  drafts?: Record<string, string>;
};

export type CallEntry = { roomId: string; video: boolean; out: boolean; at: number; secs: number; missed: boolean; id?: string };
export type Later = { id: string; roomId: string; body: string; at: number };
export type Folder = { id: string; name: string; rooms: string[] };
export type Star = { id: string; roomId: string; ts: number; sender: string; text: string; until?: number };

const KEY = 'kimbo.vault';
const FAILS = 'kimbo.vault.fails';
const PANIC = 'kimbo.vault.panic';
const LEGACY_SESSION = 'kimbo.session';
const ITERATIONS = 600_000;
export const MAX_ATTEMPTS = 10;
export const PIN_MIN = 6;

const fresh = (): Vault => ({
  notify: { enabled: false, title: 'Erinnerung', body: 'Du hast eine neue Erinnerung.', perChat: {} },
  pushOn: false,
  lockAfter: 60,
  cover: true,
});

type Sealed = { v: 1; salt: string; iv: string; ct: string; iterations: number };
type Stored = { v: 1; data: Vault } | Sealed;

let data: Vault = fresh();
let key: CryptoKey | null = null;
let salt: Uint8Array<ArrayBuffer> | null = null;

const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function randomKey(): string {
  return b64(crypto.getRandomValues(new Uint8Array(32)));
}

export function decodeKey(s: string): Uint8Array<ArrayBuffer> {
  return unb64(s);
}

function read(): Stored | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}

async function derive(pin: string, withSalt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: withSalt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function write(): Promise<void> {
  if (!key || !salt) {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, data } satisfies Stored));
    return;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  localStorage.setItem(KEY, JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)), iterations: ITERATIONS } satisfies Stored));
}

/** 'locked' means a passcode is needed before anything else can happen. */
export function openVault(): 'open' | 'locked' {
  const stored = read();
  if (stored && 'ct' in stored) return key ? 'open' : 'locked';
  data = { ...fresh(), ...(stored && 'data' in stored ? stored.data : {}) };
  // Logins from before the vault existed.
  const legacy = localStorage.getItem(LEGACY_SESSION);
  if (legacy && !data.session) {
    try {
      data.session = JSON.parse(legacy);
      void write();
    } catch {
      /* unreadable: treated as signed out */
    }
  }
  localStorage.removeItem(LEGACY_SESSION);
  return 'open';
}

export function hasPin(): boolean {
  const stored = read();
  return Boolean(stored && 'ct' in stored);
}

export function attemptsLeft(): number {
  return MAX_ATTEMPTS - Number(localStorage.getItem(FAILS) ?? 0);
}


/**
 * The emergency code. Typed at the lock screen it wipes this device instead of
 * opening it, so there is a way out that looks like an ordinary unlock. It has
 * to be checkable while the vault is still sealed, so only a slow hash of it is
 * kept, never the code itself.
 */
type Panic = { v: 1; salt: string; iterations: number; hash: string };

async function panicHash(code: string, withSalt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: withSalt, iterations }, material, 256);
  return b64(new Uint8Array(bits));
}

function readPanic(): Panic | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PANIC) ?? 'null');
    return raw && raw.v === 1 ? raw : null;
  } catch {
    return null;
  }
}

export function hasPanicCode(): boolean {
  return readPanic() !== null;
}

export async function setPanicCode(code: string | null): Promise<void> {
  if (code === null) {
    localStorage.removeItem(PANIC);
    return;
  }
  const s = crypto.getRandomValues(new Uint8Array(16));
  const hash = await panicHash(code, s, ITERATIONS);
  localStorage.setItem(PANIC, JSON.stringify({ v: 1, salt: b64(s), iterations: ITERATIONS, hash } satisfies Panic));
}

export async function matchesPanicCode(code: string): Promise<boolean> {
  const stored = readPanic();
  if (!stored) return false;
  return (await panicHash(code, unb64(stored.salt), stored.iterations)) === stored.hash;
}

/**
 * Try a passcode. The emergency code wipes at once; after MAX_ATTEMPTS wrong
 * tries in a row the device is wiped too:
 * the account itself is untouched and can be opened again with password and
 * recovery key.
 */
export async function unlock(pin: string): Promise<'ok' | 'wrong' | 'wiped'> {
  const stored = read();
  if (!stored || !('ct' in stored)) return 'ok';
  if (await matchesPanicCode(pin)) {
    await wipeDevice();
    return 'wiped';
  }
  const s = unb64(stored.salt);
  const k = await derive(pin, s, stored.iterations);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(stored.iv) }, k, unb64(stored.ct));
    data = { ...fresh(), ...JSON.parse(new TextDecoder().decode(plain)) };
  } catch {
    const fails = Number(localStorage.getItem(FAILS) ?? 0) + 1;
    localStorage.setItem(FAILS, String(fails));
    if (fails >= MAX_ATTEMPTS) {
      await wipeDevice();
      return 'wiped';
    }
    return 'wrong';
  }
  localStorage.removeItem(FAILS);
  key = k;
  salt = s;
  return 'ok';
}


/** Is this the passcode this device is locked with? Wrong guesses are not counted. */
export async function isCurrentPin(pin: string): Promise<boolean> {
  const stored = read();
  if (!stored || !('ct' in stored)) return false;
  try {
    const k = await derive(pin, unb64(stored.salt), stored.iterations);
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(stored.iv) }, k, unb64(stored.ct));
    return true;
  } catch {
    return false;
  }
}

export function vault(): Vault {
  return data;
}

export async function updateVault(patch: Partial<Vault>): Promise<void> {
  data = { ...data, ...patch };
  await write();
}

/** Set, change or (with null) remove the passcode. The vault must be open. */
export async function setPin(pin: string | null): Promise<void> {
  if (pin === null) {
    key = null;
    salt = null;
  } else {
    salt = crypto.getRandomValues(new Uint8Array(16));
    key = await derive(pin, salt, ITERATIONS);
  }
  localStorage.removeItem(FAILS);
  await write();
}

/** Remove every trace of the account from this device: login, keys, caches. */
export async function wipeDevice(): Promise<void> {
  // Closes the search list's connection first, so deleting it cannot block.
  await clearIndex();
  key = null;
  salt = null;
  data = fresh();
  const skin = localStorage.getItem('kimbo.skin');
  localStorage.clear();
  if (skin) localStorage.setItem('kimbo.skin', skin); // how the app looks is not account data
  sessionStorage.clear();
  try {
    const dbs = (await indexedDB.databases?.()) ?? [];
    await Promise.all(
      dbs.map(
        (db) =>
          new Promise<void>((resolve) => {
            if (!db.name) return resolve();
            const req = indexedDB.deleteDatabase(db.name);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          }),
      ),
    );
  } catch {
    /* best effort */
  }
  if ('caches' in window) {
    await caches.keys().then((names) => Promise.all(names.map((n) => caches.delete(n)))).catch(() => {});
  }
}

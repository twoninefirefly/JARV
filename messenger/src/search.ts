// A local list of the message texts on this device, so the search field can
// look inside messages and not only at chat names.
//
// Why a list of its own: every message is stored encrypted, and the app only
// ever sees the text for the moment it draws it. Searching would otherwise mean
// decrypting everything on every keystroke.
//
// Where it lives: in this browser, in a database called kimbo-search, and
// nowhere else. It is never sent anywhere. It is cleared when the app is wiped,
// when the passcode is entered wrongly too often, and whenever the switch in
// the settings is turned off. A message that deletes itself is dropped from it
// as well, so the search can never bring one back.

const DB = 'kimbo-search';
const STORE = 'messages';
const OFF = 'kimbo.search.off';

export type Hit = { id: string; roomId: string; ts: number; sender: string; text: string };

let open: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  if (open) return open;
  // Switched off means the list must not even be created again.
  if (!searchEnabled()) return Promise.resolve(null);
  open = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('roomId', 'roomId');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return open;
}

/** Whether the index is kept at all. Off means nothing is written down. */
export function searchEnabled(): boolean {
  try {
    return localStorage.getItem(OFF) !== '1';
  } catch {
    return true;
  }
}

export async function setSearchEnabled(on: boolean): Promise<void> {
  try {
    if (on) localStorage.removeItem(OFF);
    else localStorage.setItem(OFF, '1');
  } catch {
    /* a page without storage, e.g. the preview */
  }
  if (!on) await clearIndex();
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return db().then(
    (handle) =>
      new Promise<T | null>((resolve) => {
        if (!handle) return resolve(null);
        try {
          const tx = handle.transaction(STORE, mode);
          const req = work(tx.objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

/** Remember one message. Called as messages arrive and as old ones are decrypted. */
export async function remember(hit: Hit): Promise<void> {
  if (!searchEnabled() || !hit.text.trim() || !hit.id.startsWith('$')) return;
  await run('readwrite', (s) => s.put(hit));
}

/** Forget one message: deleted, expired, or in a chat that is gone. */
export async function forget(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}

/** Forget a whole chat at once. */
export async function forgetRoom(roomId: string): Promise<void> {
  const handle = await db();
  if (!handle) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = handle.transaction(STORE, 'readwrite');
      const cursor = tx.objectStore(STORE).index('roomId').openCursor(IDBKeyRange.only(roomId));
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return resolve();
        c.delete();
        c.continue();
      };
      cursor.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Throw the whole list away. */
export async function clearIndex(): Promise<void> {
  // An open connection blocks the delete, so it is closed first.
  const handle = await (open ?? Promise.resolve(null));
  open = null;
  try {
    handle?.close();
  } catch {
    /* already gone */
  }
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(DB);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Every message whose text contains all the words typed, newest first.
 * The match is on whole words-as-typed, not clever: it is meant to find
 * "Rechnung" in a chat, not to rank anything.
 */
export async function findMessages(query: string, limit = 60): Promise<Hit[]> {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0 || !searchEnabled()) return [];
  const all = (await run<Hit[]>('readonly', (s) => s.getAll() as IDBRequest<Hit[]>)) ?? [];
  const found = all.filter((hit) => {
    const text = hit.text.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  found.sort((a, b) => b.ts - a.ts);
  return found.slice(0, limit);
}

/** How many messages are written down, for the line in the settings. */
export async function indexSize(): Promise<number> {
  return (await run<number>('readonly', (s) => s.count())) ?? 0;
}

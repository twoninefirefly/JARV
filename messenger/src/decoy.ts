// A second, harmless space behind its own passcode.
//
// If someone is made to unlock the app, this is what they are shown: a chat
// list that looks exactly like the real one, with conversations the owner
// wrote beforehand. Nothing in here ever touches the server, and nothing in
// here can reach the real account: the two live in separate sealed records,
// and neither one's passcode opens the other.

export type DecoyMessage = { mine: boolean; text: string; at: number };
export type DecoyChat = { id: string; name: string; messages: DecoyMessage[] };
export type Decoy = { name: string; chats: DecoyChat[] };

const KEY = 'kimbo.decoy';
const ITERATIONS = 600_000;

type Sealed = { v: 1; salt: string; iv: string; ct: string; iterations: number };

let open: Decoy | null = null;
let key: CryptoKey | null = null;
let salt: Uint8Array<ArrayBuffer> | null = null;

const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(code: string, withSalt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: withSalt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function sealed(): Sealed | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return raw && raw.v === 1 ? raw : null;
  } catch {
    return null;
  }
}

/** Storage can be off limits (a sandboxed frame); then there is simply no decoy. */
function store(value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    /* nothing to keep it in */
  }
}

export function hasDecoy(): boolean {
  return sealed() !== null;
}

/** The example conversations a new decoy space starts with. */
export function starterDecoy(name = 'Ich'): Decoy {
  const now = Date.now();
  const min = 60_000;
  return {
    name,
    chats: [
      {
        id: 'd1',
        name: 'Mama',
        messages: [
          { mine: false, text: 'Kommst du Sonntag zum Essen?', at: now - 320 * min },
          { mine: true, text: 'Ja, bin da. Soll ich was mitbringen?', at: now - 300 * min },
          { mine: false, text: 'Nur dich 🙂', at: now - 298 * min },
        ],
      },
      {
        id: 'd2',
        name: 'Werkstatt Keller',
        messages: [
          { mine: false, text: 'Ihr Wagen ist fertig, Sie können ihn abholen.', at: now - 1400 * min },
          { mine: true, text: 'Super, danke. Morgen früh passt?', at: now - 1380 * min },
          { mine: false, text: 'Ab 8 Uhr sind wir da.', at: now - 1370 * min },
        ],
      },
      {
        id: 'd3',
        name: 'Tim',
        messages: [
          { mine: true, text: 'Hast du die Rechnung noch?', at: now - 50 * min },
          { mine: false, text: 'Schick ich dir nachher', at: now - 44 * min },
        ],
      },
    ],
  };
}

async function write(): Promise<void> {
  if (!key || !salt || !open) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(open)));
  store(JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)), iterations: ITERATIONS } satisfies Sealed));
}

/** Does this code open the decoy space? Opens it when it does. */
export async function tryDecoy(code: string): Promise<boolean> {
  const stored = sealed();
  if (!stored) return false;
  const s = unb64(stored.salt);
  try {
    const k = await derive(code, s, stored.iterations);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(stored.iv) }, k, unb64(stored.ct));
    open = JSON.parse(new TextDecoder().decode(plain));
    key = k;
    salt = s;
    return true;
  } catch {
    return false;
  }
}

/** Create or replace the decoy space. Needs the real app to be unlocked. */
export async function setDecoy(code: string | null, content?: Decoy): Promise<void> {
  if (code === null) {
    store(null);
    open = null;
    key = null;
    salt = null;
    return;
  }
  salt = crypto.getRandomValues(new Uint8Array(16));
  key = await derive(code, salt, ITERATIONS);
  open = content ?? open ?? starterDecoy();
  await write();
}

/** Read the decoy space with a code, without entering it. For editing. */
export async function readDecoy(code: string): Promise<Decoy | null> {
  return (await tryDecoy(code)) ? decoy() : null;
}

export function decoy(): Decoy {
  return open ?? starterDecoy();
}

export function isDecoyOpen(): boolean {
  return open !== null;
}

export function closeDecoy(): void {
  open = null;
  key = null;
  salt = null;
}

export async function updateDecoy(next: Decoy): Promise<void> {
  open = next;
  await write();
}

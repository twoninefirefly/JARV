// Preview stand-in for the device vault: same interface, kept in memory only.
export type Session = { userId: string };
export type Disguise = { title?: string; body?: string; muted?: boolean; mutedUntil?: number; tone?: string };
export type Vault = {
  session?: Session;
  notify: { enabled: boolean; title: string; body: string; perChat: Record<string, Disguise>; tone?: string; vibrate?: boolean };
  pushOn: boolean;
  lockAfter: number;
  cover: boolean;
  hideCallIp?: boolean;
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

export const MAX_ATTEMPTS = 10;
export const PIN_MIN = 6;

let data: Vault = { notify: { enabled: false, title: 'Erinnerung', body: 'Du hast eine neue Erinnerung.', perChat: {} }, pushOn: false, lockAfter: 60, cover: true };
// The preview opens behind a code, like the real app with its lock switched on.
let pin: string | null = '4444';
let fails = 0;
let panic: string | null = null;

export const hasPin = (): boolean => pin !== null;
export const attemptsLeft = (): number => MAX_ATTEMPTS - fails;
export const vault = (): Vault => data;

export async function unlock(code: string): Promise<'ok' | 'wrong' | 'wiped'> {
  await new Promise((r) => setTimeout(r, 350));
  if (panic !== null && code === panic) {
    pin = null;
    panic = null;
    fails = 0;
    return 'wiped';
  }
  if (code === pin) {
    fails = 0;
    return 'ok';
  }
  if (++fails >= MAX_ATTEMPTS) {
    pin = null;
    fails = 0;
    return 'wiped';
  }
  return 'wrong';
}

export async function updateVault(patch: Partial<Vault>): Promise<void> {
  data = { ...data, ...patch };
}

export async function setPin(code: string | null): Promise<void> {
  pin = code;
  fails = 0;
}

export const hasPanicCode = (): boolean => panic !== null;

export async function setPanicCode(code: string | null): Promise<void> {
  panic = code;
}

export const isCurrentPin = async (code: string): Promise<boolean> => code === pin;

export const matchesPanicCode = async (code: string): Promise<boolean> => panic !== null && code === panic;

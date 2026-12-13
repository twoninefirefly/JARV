// Pieces without any connection to the server: shared by the app and its click-through preview.

export const ACTIVITY_MAX = 80;

/** Ready-made activities offered in the editor. */
export const ACTIVITY_PRESETS: [emoji: string, text: string][] = [
  ['🍽️', 'Am Essen'],
  ['😴', 'Schlafe'],
  ['💼', 'Bei der Arbeit'],
  ['📚', 'Am Lernen'],
  ['🏋️', 'Beim Sport'],
  ['🚗', 'Unterwegs'],
  ['🎮', 'Am Zocken'],
  ['🎬', 'Schaue einen Film'],
  ['🎧', 'Höre Musik'],
  ['☕', 'Kaffeepause'],
  ['🏖️', 'Im Urlaub'],
  ['🤒', 'Krank'],
  ['🔕', 'Bitte nicht stören'],
  ['🎉', 'Am Feiern'],
];

/**
 * An activity can carry an end time: an invisible separator followed by the
 * time in base 36, at the end of the text. Every app hides the activity once
 * that time has passed, so it also disappears while its owner is away.
 */
const EXPIRY_MARK = '\u2063';
export const EXPIRY_ROOM = 12;

export function splitExpiry(raw: string): { text: string; until: number } {
  const at = raw.lastIndexOf(EXPIRY_MARK);
  if (at < 0) return { text: raw, until: 0 };
  return { text: raw.slice(0, at), until: parseInt(raw.slice(at + 1), 36) || 0 };
}

export type Activity = { emoji: string; text: string; until: number };

/** Splits a status text into its leading emoji and the rest; null when empty or expired. */
export function parseActivity(status: string): Activity | null {
  const { text, until } = splitExpiry(status);
  const raw = text.trim().slice(0, ACTIVITY_MAX);
  if (!raw || (until && until <= Date.now())) return null;
  const first = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(raw)][0]?.segment ?? '';
  const isEmoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(first);
  return isEmoji ? { emoji: first, text: raw.slice(first.length).trim(), until } : { emoji: '', text: raw, until };
}

export function packActivity(emoji: string, text: string, until = 0): string {
  const value = `${emoji} ${text.trim()}`.trim().slice(0, ACTIVITY_MAX);
  return value && until ? value + EXPIRY_MARK + Math.round(until).toString(36) : value;
}

// ---- times -----------------------------------------------------------------

export function clock(ts: number): string {
  return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

export function dayLabel(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  if (days === 0) return 'Heute';
  if (days === 1) return 'Gestern';
  if (days < 7) return d.toLocaleDateString('de-DE', { weekday: 'long' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function relativeDay(ts: number): string {
  const label = dayLabel(ts);
  if (label === 'Heute') return `heute um ${clock(ts)}`;
  if (label === 'Gestern') return `gestern um ${clock(ts)}`;
  return `am ${label}`;
}


// ---- calls -----------------------------------------------------------------

/** What the call screen shows. The same shape for real calls and the preview's played ones. */
export type CallInfo = {
  roomId: string;
  video: boolean;
  phase: 'outgoing' | 'incoming' | 'connecting' | 'connected' | 'ended';
  /** When the call was picked up, 0 before that. */
  since: number;
  muted: boolean;
  cameraOff: boolean;
  local?: MediaStream;
  remote?: MediaStream;
  /** Why it ended, in words for the screen. */
  note?: string;
};

/** A poll travels as an ordinary encrypted message with this extra part. */
export const POLL_FIELD = 'de.kimbo.poll';
/** A vote is a message of its own that points at the poll and is never shown as a bubble. */
export const VOTE_FIELD = 'de.kimbo.vote';
/** A photo meant to be seen once carries this mark. */
export const ONCE_FIELD = 'de.kimbo.once';
/** The receiver's quiet note that the one-time photo was opened; the sender's app then deletes it. */
export const OPENED_FIELD = 'de.kimbo.opened';

/** Is this chat silent right now, for good or until a set time? */
export function mutedNow(d: { muted?: boolean; mutedUntil?: number } | undefined): boolean {
  return Boolean(d?.muted) || (d?.mutedUntil ?? 0) > Date.now();
}

export type Poll = { question: string; options: { id: string; text: string }[] };

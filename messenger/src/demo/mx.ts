// Click-through preview: the real screens, fed with sample people and chats
// instead of a server. Nothing is sent anywhere and nothing is encrypted here;
// messages live in this page until it is closed.
import { useSyncExternalStore } from 'react';
import { EventStatus, EventType, RelationType } from './sdk';
import { hasPin, unlock, updateVault, vault, type CallEntry } from './vault';
import { tryDecoy } from './decoy';
import { playTone } from '../tones';
import { ONCE_FIELD, OPENED_FIELD, POLL_FIELD, VOTE_FIELD, mutedNow, packActivity, parseActivity, relativeDay, splitExpiry, type Activity, type CallInfo } from '../shared';
export { ACTIVITY_MAX, ACTIVITY_PRESETS, clock, dayLabel } from '../shared';

export const BASE = '';

export type Phase = 'loading' | 'locked' | 'offline' | 'auth' | 'recovery-show' | 'recovery-setup' | 'recovery-enter' | 'decoy' | 'ready';
export type Settings = { showOnline: boolean; readReceipts: boolean; activity: string };

export const app = {
  phase: 'loading' as Phase,
  client: null as any,
  newRecoveryKey: '',
  settings: { showOnline: true, readReceipts: true, activity: '' } as Settings,
  newDevices: [] as { id: string; name: string }[],
  openRoomId: null as string | null,
  jump: null as { roomId: string; eventId: string } | null,
  call: null as CallInfo | null,
};

let version = 0;
let scheduled = false;
const subs = new Set<() => void>();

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

export const mx = (): any => app.client;
export const me = (): string => ME;
export class AuthError extends Error {}

// ---- sample world ------------------------------------------------------------

const SERVER = 'kimbo';
const ME = `@alex:${SERVER}`;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.now();

type Person = { userId: string; displayName: string; avatarUrl?: string; presence: string; currentlyActive: boolean; lastActive: number; status: string; getLastActiveTs(): number };

const people = new Map<string, Person>();
function person(id: string, displayName: string, online: boolean, lastActive: number, status = ''): string {
  const userId = `@${id}:${SERVER}`;
  people.set(userId, { userId, displayName, presence: online ? 'online' : 'offline', currentlyActive: online, lastActive, status, getLastActiveTs: () => people.get(userId)!.lastActive });
  return userId;
}

person('alex', 'Alex', true, now);
const KS = person('ks', 'K.S', true, now, packActivity('🍽️', 'Am Essen', now + 40 * MIN));
const ES = person('es', 'E.S', false, now - 50 * MIN, packActivity('🏋️', 'Beim Sport'));
const LENA = person('lena', 'Lena Schmitt', true, now);
const TARIK = person('tarik', 'Tarik Demir', false, now - 9 * HOUR, packActivity('😴', 'Schlafe'));
const NOAH = person('noah', 'Noah Becker', false, now - 2 * DAY);
person('sara', 'Sara Köhler', false, now - 3 * HOUR);
person('paul', 'Paul Richter', true, now);

let seq = 0;
const newId = (): string => `$demo${++seq}`;

class Ev {
  id = newId();
  status: string | null = null;
  redacted = false;
  edited = false;
  prev: Record<string, any> | undefined;
  constructor(public type: string, public sender: string, public content: Record<string, any>, public ts: number, public stateKey?: string) {}
  getId = (): string => this.id;
  getTxnId = (): string | undefined => undefined;
  getType = (): string => this.type;
  getSender = (): string => this.sender;
  getContent = (): Record<string, any> => (this.redacted ? {} : this.content);
  getPrevContent = (): Record<string, any> | undefined => this.prev;
  getTs = (): number => this.ts;
  getStateKey = (): string | undefined => this.stateKey;
  isRedacted = (): boolean => this.redacted;
  isDecryptionFailure = (): boolean => false;
  isRelation = (): boolean => false;
  getRelation = (): Record<string, any> | undefined => this.content['m.relates_to'];
  replacingEventId = (): string | undefined => (this.edited ? 'edited' : undefined);
  get replyEventId(): string | undefined {
    return this.content['m.relates_to']?.['m.in_reply_to']?.event_id;
  }
}

class Member {
  typing = false;
  constructor(public userId: string, public powerLevel: number, public membership = 'join') {}
  get name(): string {
    return people.get(this.userId)?.displayName ?? this.userId.slice(1).split(':')[0];
  }
  getMxcAvatarUrl = (): string | undefined => people.get(this.userId)?.avatarUrl;
}

class DemoRoom {
  events: Ev[] = [];
  reactions: Ev[] = [];
  members: Member[];
  unread = 0;
  avatar: string | undefined;
  /** How far each other member has read, as a position in `events`. */
  readUpTo = new Map<string, number>();
  identityChanged = false;
  expire = 0;
  pinnedChat = false;
  pinOrder?: number;
  archived = false;
  pinnedEvent: string | null = null;
  markedUnread = false;
  notes = false;

  constructor(public roomId: string, public title: string, public partner: string | null, memberIds: string[], admin = ME) {
    this.members = [ME, ...memberIds].map((id) => new Member(id, partner || id === admin ? 100 : 0));
  }
  get name(): string {
    return this.partner ? people.get(this.partner)?.displayName ?? this.partner : this.title;
  }
  private joined = (): Member[] => this.members.filter((m) => m.membership === 'join');
  getLiveTimeline = () => ({ getEvents: () => this.events, getPaginationToken: () => null });
  currentState = {
    getMembers: () => this.members,
    maySendRedactionForEvent: () => this.myLevel() >= 50,
    maySendStateEvent: () => this.myLevel() >= 50,
    hasSufficientPowerLevelFor: (_action: string, level: number) => level >= 50,
  };
  myLevel = (): number => this.getMember(ME)?.powerLevel ?? 0;
  getMyMembership = (): string => 'join';
  getLastActiveTimestamp = (): number => this.events[this.events.length - 1]?.ts ?? 0;
  getJoinedMembers = (): Member[] => this.joined();
  getMembers = (): Member[] => this.members;
  getMember = (userId: string): Member | undefined => this.members.find((m) => m.userId === userId);
  getJoinedMemberCount = (): number => this.joined().length;
  getMxcAvatarUrl = (): string | undefined => this.avatar;
  getUnreadNotificationCount = (): number => this.unread;
  loadMembersIfNeeded = (): Promise<void> => Promise.resolve();
  findEventById = (id: string): Ev | undefined => this.events.find((e) => e.id === id);
  hasUserReadEvent = (userId: string, eventId: string): boolean => {
    const at = this.events.findIndex((e) => e.id === eventId);
    return userId === ME ? this.unread === 0 : at >= 0 && at <= (this.readUpTo.get(userId) ?? -1);
  };
  relations = {
    getChildEventsForEvent: (id: string) => {
      const list = this.reactions.filter((r) => r.content['m.relates_to']?.event_id === id && !r.redacted);
      if (list.length === 0) return undefined;
      return {
        getRelations: () => list,
        getSortedAnnotationsByKey: (): [string, Set<Ev>][] => {
          const byKey = new Map<string, Set<Ev>>();
          for (const r of list) {
            const key = String(r.content['m.relates_to'].key);
            byKey.set(key, (byKey.get(key) ?? new Set()).add(r));
          }
          return [...byKey.entries()].sort((a, b) => b[1].size - a[1].size);
        },
      };
    },
  };

  // -- building the sample history
  say(sender: string, body: string, ago: number, extra: Record<string, any> = {}): Ev {
    const ev = new Ev(EventType.RoomMessage, sender, { msgtype: 'm.text', body, ...extra }, now - ago);
    this.events.push(ev);
    return ev;
  }
  send(sender: string, content: Record<string, any>, ago: number): Ev {
    const ev = new Ev(EventType.RoomMessage, sender, content, now - ago);
    this.events.push(ev);
    return ev;
  }
  react(target: Ev, sender: string, key: string): void {
    this.reactions.push(new Ev(EventType.Reaction, sender, { 'm.relates_to': { rel_type: RelationType.Annotation, event_id: target.id, key } }, target.ts + 1000));
  }
  vote(poll: Ev, sender: string, option: string, ago: number): void {
    this.events.push(new Ev(EventType.RoomMessage, sender, { msgtype: VOTE_FIELD, body: '', [VOTE_FIELD]: [option], 'm.relates_to': { rel_type: 'm.reference', event_id: poll.id } }, now - ago));
  }
  allRead(): void {
    for (const m of this.members) if (m.userId !== ME) this.readUpTo.set(m.userId, this.events.length - 1);
  }
}

const reply = (to: Ev) => ({ 'm.relates_to': { 'm.in_reply_to': { event_id: to.id } } });

/** A small drawn picture, so the preview has photos without shipping any. */
function picture(sky: [string, string], ground: string, sun: string): Record<string, any> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="800" height="600" fill="url(#s)"/><circle cx="590" cy="210" r="70" fill="${sun}"/><path d="M0 430 L180 290 L330 400 L500 250 L690 410 L800 340 L800 600 L0 600Z" fill="${ground}" opacity=".85"/><path d="M0 500 Q200 430 400 500 T800 480 L800 600 L0 600Z" fill="${ground}"/></svg>`;
  return { msgtype: 'm.image', body: 'Foto.jpg', info: { mimetype: 'image/svg+xml', w: 800, h: 600 }, file: { url: `data:image/svg+xml,${encodeURIComponent(svg)}` } };
}

/** A short soft tone as a sound file, standing in for a voice message. */
function voice(seconds: number): Record<string, any> {
  const rate = 8000;
  const n = rate * seconds;
  const bytes = new Uint8Array(44 + n);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + n, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, n, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const wobble = Math.sin(2 * Math.PI * 3 * t) * 0.5 + 0.5;
    bytes[44 + i] = 128 + Math.round(38 * wobble * Math.sin(2 * Math.PI * (180 + 60 * Math.sin(t * 2)) * t));
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  return { msgtype: 'm.audio', body: 'Sprachnachricht', info: { mimetype: 'audio/wav', size: bytes.length, duration: seconds * 1000 }, file: { url }, 'org.matrix.msc3245.voice': {} };
}

const rooms: DemoRoom[] = [];

function seed(): void {
  const ks = new DemoRoom('!ks', '', KS, [KS]);
  ks.say(KS, 'Hast du Samstag schon was vor?', DAY + 3 * HOUR);
  ks.say(ME, 'Noch nichts geplant. Warum?', DAY + 3 * HOUR - 4 * MIN);
  const hike = ks.say(KS, 'Wir wollen zum See wandern, ungefähr 12 km. Kommst du mit?', DAY + 3 * HOUR - 6 * MIN);
  ks.react(hike, ME, '👍');
  ks.send(KS, picture(['#8ec5fc', '#e0c3fc'], '#3a7d5c', '#fff3b0'), DAY + 3 * HOUR - 7 * MIN);
  ks.say(ME, 'Sieht gut aus. Bin dabei!', DAY + 2 * HOUR, reply(hike));
  ks.say(KS, 'Super 🎉', DAY + 2 * HOUR - MIN);
  const time = ks.say(ME, 'Wann treffen wir uns? 9 Uhr am Bahnhof?', 95 * MIN);
  time.edited = true;
  ks.say(KS, 'Passt. Ich bringe Brötchen mit.', 90 * MIN);
  ks.send(ME, voice(4), 88 * MIN);
  ks.allRead();
  ks.say(KS, 'Bin gerade am Essen, melde mich gleich 🍝', 12 * MIN);
  ks.say(KS, 'Vergiss die Sonnencreme nicht!', 11 * MIN);
  ks.unread = 2;
  ks.pinnedChat = true;

  const trip = new DemoRoom('!trip', 'Wochenende 🏕️', null, [KS, ES, LENA, TARIK]);
  trip.events.push(new Ev(EventType.RoomCreate, ME, {}, now - 6 * DAY));
  trip.events.push(new Ev(EventType.RoomMember, ME, { membership: 'invite', displayname: 'K.S' }, now - 6 * DAY + MIN, KS));
  trip.events.push(new Ev(EventType.RoomMember, ME, { membership: 'invite', displayname: 'E.S' }, now - 6 * DAY + MIN, ES));
  trip.say(LENA, 'Wer fährt eigentlich?', 2 * DAY);
  trip.say(ES, 'Ich kann fahren, habe Platz für vier.', 2 * DAY - 5 * MIN);
  const car = trip.say(TARIK, 'Dann nehme ich den Zug und stoße später dazu.', 2 * DAY - 9 * MIN);
  trip.react(car, LENA, '👍');
  trip.react(car, ME, '👍');
  trip.react(car, KS, '🚆');
  trip.send(LENA, { msgtype: 'm.file', body: 'Packliste.pdf', info: { mimetype: 'application/pdf', size: 184_320 }, file: { url: 'data:application/pdf;base64,' } }, 5 * HOUR);
  trip.say(ME, 'Danke! Ich kümmere mich ums Zelt.', 5 * HOUR - 10 * MIN);
  const gone = trip.say(ES, '', 4 * HOUR);
  gone.redacted = true;
  const leave = trip.say(ES, 'Abfahrt Samstag 8:30 bei mir, okay?', 4 * HOUR - MIN);
  trip.pinnedEvent = leave.id;
  trip.say(KS, 'Okay 👌', 3 * HOUR);
  const poll = trip.say(LENA, 'Umfrage: Was grillen wir?', 2 * HOUR, {
    [POLL_FIELD]: { question: 'Was grillen wir?', options: [{ id: 'a', text: 'Würstchen' }, { id: 'b', text: 'Gemüsespieße' }, { id: 'c', text: 'Beides' }] },
  });
  trip.vote(poll, LENA, 'c', 2 * HOUR - MIN);
  trip.vote(poll, KS, 'a', 2 * HOUR - 3 * MIN);
  trip.vote(poll, TARIK, 'c', 2 * HOUR - 9 * MIN);
  trip.send(ES, { msgtype: 'm.location', body: 'Standort', geo_uri: 'geo:47.5596,10.7498' }, 70 * MIN);
  trip.say(ES, 'Da ist der Parkplatz am See.', 69 * MIN);
  trip.allRead();
  trip.say(LENA, '@Alex bringst du die Kühlbox mit? Ich bringe Kaffee ☕', 26 * MIN, { 'm.mentions': { user_ids: [ME] } });
  trip.unread = 1;

  const es = new DemoRoom('!es', '', ES, [ES]);
  es.say(ES, 'Kannst du mir das Rezept von gestern schicken?', 6 * HOUR);
  es.say(ME, 'Klar: 500 g Nudeln, Tomaten, Knoblauch, Basilikum. Mehr nicht.', 6 * HOUR - 3 * MIN);
  es.say(ES, 'Perfekt, danke dir!', 6 * HOUR - 5 * MIN);
  es.say(ME, 'Viel Spaß beim Training 💪', 55 * MIN);
  es.readUpTo.set(ES, 2);

  const lena = new DemoRoom('!lena', '', LENA, [LENA]);
  lena.say(ME, 'Hast du die Fotos vom Wochenende?', DAY + 7 * HOUR);
  lena.send(LENA, picture(['#f6d365', '#fda085'], '#5b4a6b', '#fff'), DAY + 6 * HOUR);
  const nice = lena.say(LENA, 'Das hier ist mein Lieblingsbild.', DAY + 6 * HOUR - MIN);
  lena.react(nice, ME, '❤️');
  lena.say(ME, '😍', DAY + 6 * HOUR - 3 * MIN);
  lena.send(LENA, { ...picture(['#1d2b53', '#7e2553'], '#111a33', '#ffec99'), [ONCE_FIELD]: true }, DAY + 5 * HOUR);
  lena.allRead();
  lena.getMember(LENA)!.typing = true;

  const tarik = new DemoRoom('!tarik', '', TARIK, [TARIK]);
  tarik.say(TARIK, 'Neues Handy, neue Nummer – bin wieder da.', 3 * DAY);
  tarik.say(ME, 'Alles klar, gespeichert.', 3 * DAY - 20 * MIN);
  tarik.say(TARIK, 'Gute Nacht 🌙', 9 * HOUR);
  tarik.allRead();
  tarik.identityChanged = true;

  const noah = new DemoRoom('!noah', '', NOAH, [NOAH]);
  noah.say(NOAH, 'Das Paket ist angekommen, danke!', 8 * DAY);
  noah.say(ME, 'Gern geschehen.', 8 * DAY - HOUR);
  noah.allRead();
  noah.archived = true;

  rooms.push(ks, trip, es, lena, tarik, noah);
}

const roomOf = (roomId: string): DemoRoom => rooms.find((r) => r.roomId === roomId)!;

// ---- the stand-in for the server connection ----------------------------------

let ignored: string[] = [];
let devices = [
  { device_id: 'HIER', display_name: 'Kimbo (iPhone)', last_seen_ts: now },
  { device_id: 'MACBOOK', display_name: 'Kimbo (Mac)', last_seen_ts: now - 2 * DAY },
];

const ANSWERS = ['Alles klar 👍', 'Klingt gut!', 'Haha, stimmt 😄', 'Okay, machen wir so.', 'Ich melde mich später dazu.', 'Gute Idee!', 'Bin dabei.', 'Danke dir!'];
let answer = 0;

/** After I write, someone "types" and answers, so the chat feels alive. */
function simulateAnswer(room: DemoRoom): void {
  const others = room.getJoinedMembers().filter((m) => m.userId !== ME);
  if (others.length === 0) return;
  const who = room.partner ? others[0] : others[seq % others.length];
  const mine = room.events.length - 1;
  setTimeout(() => {
    for (const m of others) room.readUpTo.set(m.userId, Math.max(room.readUpTo.get(m.userId) ?? -1, mine));
    who.typing = true;
    bump();
  }, 1100);
  setTimeout(() => {
    who.typing = false;
    incoming(room, who.userId, ANSWERS[answer++ % ANSWERS.length]);
  }, 3600);
}

function incoming(room: DemoRoom, sender: string, body: string): void {
  if (!rooms.includes(room)) return;
  room.events.push(new Ev(EventType.RoomMessage, sender, { msgtype: 'm.text', body }, Date.now()));
  if (app.openRoomId !== room.roomId || app.phase !== 'ready') {
    room.unread++;
    const n = vault().notify;
    const own = n.perChat[room.roomId] ?? {};
    if (n.enabled && !mutedNow(own)) banner(own.title || n.title || 'Erinnerung', own.body || n.body);
    if (!mutedNow(own)) playTone(own.tone ?? n.tone, Boolean(n.vibrate));
  }
  bump();
}

const client = {
  getUserId: () => ME,
  getDeviceId: () => 'HIER',
  getAccessToken: () => '',
  getSyncState: () => 'SYNCING',
  getRoom: (roomId: string) => rooms.find((r) => r.roomId === roomId) ?? null,
  getRooms: () => rooms,
  getUser: (userId: string) => people.get(userId) ?? null,
  getIgnoredUsers: () => ignored,
  setIgnoredUsers: async (list: string[]) => void (ignored = list),

  async sendMessage(roomId: string, content: Record<string, any>) {
    const room = roomOf(roomId);
    const rel = content['m.relates_to'];
    if (rel?.rel_type === RelationType.Replace) {
      const target = room.findEventById(rel.event_id);
      if (target) {
        target.content = { ...target.content, ...content['m.new_content'] };
        target.edited = true;
      }
      bump();
      return;
    }
    const ev = new Ev(EventType.RoomMessage, ME, content, Date.now());
    if (content[VOTE_FIELD]) {
      room.events.push(ev);
      bump();
      return;
    }
    ev.status = EventStatus.SENDING;
    room.events.push(ev);
    bump();
    setTimeout(() => {
      ev.status = null;
      bump();
    }, 350);
    if (content[ONCE_FIELD]) {
      // The other side opens the one-time photo; after that it is gone for both.
      setTimeout(() => {
        void rememberOnce(ev.id).then(() => {
          ev.redacted = true;
          bump();
        });
      }, 4500);
      return;
    }
    if (content[POLL_FIELD]) {
      // The others answer a poll by voting, one after the other.
      const options = content[POLL_FIELD].options as { id: string }[];
      room.getJoinedMembers().filter((m) => m.userId !== ME).forEach((m, i) => {
        setTimeout(() => {
          room.readUpTo.set(m.userId, room.events.length - 1);
          room.events.push(new Ev(EventType.RoomMessage, m.userId, { msgtype: VOTE_FIELD, body: '', [VOTE_FIELD]: [options[(i * 2 + 1) % options.length].id], 'm.relates_to': { rel_type: 'm.reference', event_id: ev.id } }, Date.now()));
          bump();
        }, 1400 + i * 1100);
      });
      return;
    }
    simulateAnswer(room);
  },
  async sendEvent(roomId: string, type: string, content: Record<string, any>) {
    if (type === EventType.Reaction) roomOf(roomId).reactions.push(new Ev(type, ME, content, Date.now()));
    bump();
  },
  async redactEvent(roomId: string, eventId: string) {
    const room = roomOf(roomId);
    const ev = room.findEventById(eventId) ?? room.reactions.find((r) => r.id === eventId);
    if (ev) ev.redacted = true;
    bump();
  },
  resendEvent: async () => {},
  cancelPendingEvent: () => {},
  scrollback: async () => {},
  sendTyping: async () => {},
  uploadContent: async (file: Blob) => ({ content_uri: URL.createObjectURL(file) }),
  async sendStateEvent(roomId: string, type: string, content: Record<string, any>) {
    if (type === 'm.room.avatar') roomOf(roomId).avatar = content.url;
    if (type === EXPIRE_EVENT) roomOf(roomId).expire = Number(content.ms) || 0;
    bump();
  },
  async setRoomName(roomId: string, name: string) {
    const room = roomOf(roomId);
    room.title = name;
    room.events.push(new Ev(EventType.RoomName, ME, { name }, Date.now()));
    bump();
  },
  async setPowerLevel(roomId: string, userId: string, level: number) {
    const m = roomOf(roomId).getMember(userId);
    if (m) m.powerLevel = level;
    bump();
  },
  async invite(roomId: string, userId: string) {
    const room = roomOf(roomId);
    if (!people.has(userId)) throw Object.assign(new Error('unknown'), { errcode: 'M_NOT_FOUND' });
    room.members.push(new Member(userId, 0));
    room.events.push(new Ev(EventType.RoomMember, ME, { membership: 'invite', displayname: people.get(userId)!.displayName }, Date.now(), userId));
    bump();
  },
  async kick(roomId: string, userId: string) {
    const room = roomOf(roomId);
    const name = people.get(userId)?.displayName;
    room.members = room.members.filter((m) => m.userId !== userId);
    const ev = new Ev(EventType.RoomMember, ME, { membership: 'leave', displayname: name }, Date.now(), userId);
    ev.prev = { membership: 'join' };
    room.events.push(ev);
    bump();
  },
  async leave(roomId: string) {
    rooms.splice(rooms.indexOf(roomOf(roomId)), 1);
    bump();
  },
  forget: async () => {},
  async searchUserDirectory({ term }: { term: string }) {
    const q = term.toLowerCase();
    const results = [...people.values()]
      .filter((p) => p.userId !== ME && (p.displayName.toLowerCase().includes(q) || p.userId.includes(q)))
      .map((p) => ({ user_id: p.userId, display_name: p.displayName, avatar_url: p.avatarUrl }));
    return { results };
  },
  getDevices: async () => ({ devices }),
  async deleteDevice(deviceId: string) {
    devices = devices.filter((d) => d.device_id !== deviceId);
  },
  async setAvatarUrl(url: string) {
    people.get(ME)!.avatarUrl = url;
    bump();
  },
  async setDisplayName(name: string) {
    people.get(ME)!.displayName = name;
    bump();
  },
};

// ---- sign-in screens: every door opens ----------------------------------------

let welcomed = false;
const enter = (): void => {
  app.phase = 'ready';
  bump();
  if (welcomed) return;
  welcomed = true;
};

export async function register(): Promise<void> {
  app.newRecoveryKey = 'EsTc 9Kx2 Lw4p QmZ7 hN3v Yb8d Rf5s Ua6j Gt1o Xe0i Cp2k Vn9m';
  app.phase = 'recovery-show';
  bump();
}
export const login = async (): Promise<void> => enter();
export async function logout(): Promise<void> {
  app.openRoomId = null;
  app.phase = 'auth';
  bump();
}
export const setupRecovery = async (): Promise<void> => enter();
export const enterRecoveryKey = async (): Promise<void> => enter();
export function confirmRecoveryKeySaved(): void {
  app.newRecoveryKey = '';
  enter();
}

export async function unlockApp(pin: string): Promise<'ok' | 'wrong' | 'wiped' | 'decoy'> {
  if (await tryDecoy(pin)) {
    app.phase = 'decoy';
    bump();
    return 'decoy';
  }
  const result = await unlock(pin);
  if (result === 'ok') enter();
  if (result === 'wiped') await logout();
  return result;
}

export function lockNow(): void {
  if (!hasPin()) return;
  app.openRoomId = null;
  app.phase = 'locked';
  bump();
}

export async function boot(): Promise<void> {
  seed();
  app.client = client;
  installPreviewExtras();
  // The real app shows its symbol for a moment while it unlocks the keys.
  setTimeout(() => {
    app.phase = hasPin() ? 'locked' : 'ready';
    bump();
  }, 300);
  setTimeout(() => {
    const lena = rooms.find((r) => r.roomId === '!lena');
    if (!lena) return;
    lena.getMember(LENA)!.typing = false;
    incoming(lena, LENA, 'Soll ich dir die anderen Bilder auch schicken?');
  }, 9000);
  setInterval(() => {
    const mine = splitExpiry(app.settings.activity).until;
    if (mine && mine <= Date.now()) app.settings = { ...app.settings, activity: '' };
    bump();
  }, 15_000);
}

// ---- settings, activity, presence ----------------------------------------------

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  app.settings = { ...app.settings, ...patch };
  bump();
}

export function activityOf(userId: string): Activity | null {
  return parseActivity(userId === ME ? app.settings.activity : people.get(userId)?.status ?? '');
}

export const setActivity = (emoji: string, text: string, until = 0): Promise<void> => saveSettings({ activity: packActivity(emoji, text, until) });

export function presenceLine(userId: string): string {
  if (!app.settings.showOnline) return '';
  const user = people.get(userId);
  if (!user) return '';
  if (user.presence === 'online') return 'online';
  return `zuletzt online ${relativeDay(user.lastActive)}`;
}

export const isOnline = (userId: string): boolean => app.settings.showOnline && people.get(userId)?.presence === 'online';

// ---- rooms -------------------------------------------------------------------

export const dmPartner = (room: any): string | null => room.partner;
export const toUserId = (input: string): string => (input.startsWith('@') ? input : `@${input.trim().toLowerCase()}:${SERVER}`);

export async function openDirectChat(userId: string): Promise<string> {
  const existing = rooms.find((r) => r.partner === userId);
  if (existing) return existing.roomId;
  if (!people.has(userId)) throw Object.assign(new Error('unknown'), { errcode: 'M_NOT_FOUND' });
  const room = new DemoRoom(`!dm${++seq}`, '', userId, [userId]);
  room.expire = vault().defaultBurn ?? 0;
  rooms.push(room);
  bump();
  return room.roomId;
}

export async function createGroup(name: string, members: string[]): Promise<string> {
  const room = new DemoRoom(`!g${++seq}`, name, null, members.filter((m) => people.has(m)));
  room.expire = vault().defaultBurn ?? 0;
  room.events.push(new Ev(EventType.RoomCreate, ME, {}, Date.now()));
  rooms.push(room);
  bump();
  return room.roomId;
}

export function isVisibleEvent(ev: any, direct: boolean): boolean {
  const type = ev.getType();
  if (isExpired(ev)) return false;
  if (ev.getContent()[VOTE_FIELD] || ev.getContent()[OPENED_FIELD]) return false;
  if (type === EventType.RoomMessage) return true;
  if (direct) return false;
  return type === EventType.RoomMember || type === EventType.RoomName || type === EventType.RoomCreate;
}

export function lastVisibleEvent(room: any): any {
  const direct = room.partner !== null;
  for (let i = room.events.length - 1; i >= 0; i--) {
    const ev = room.events[i];
    if (isVisibleEvent(ev, direct) && ev.getType() !== EventType.RoomCreate) return ev;
  }
  return undefined;
}

const lastActivity = (room: DemoRoom): number => lastVisibleEvent(room)?.getTs() ?? room.getLastActiveTimestamp();

export const chatRooms = (): any[] => [...rooms].sort((a, b) => Number(b.pinnedChat) - Number(a.pinnedChat) || (a.pinOrder ?? 0.5) - (b.pinOrder ?? 0.5) || lastActivity(b) - lastActivity(a));

export async function movePinned(room: any, step: -1 | 1): Promise<void> {
  const pinned = chatRooms().filter(isPinned);
  const at = pinned.indexOf(room);
  const to = at + step;
  if (at < 0 || to < 0 || to >= pinned.length) return;
  [pinned[at], pinned[to]] = [pinned[to], pinned[at]];
  pinned.forEach((r, i) => (r.pinOrder = (i + 1) / (pinned.length + 1)));
  bump();
}

export async function ackDevices(): Promise<void> {
  app.newDevices = [];
  bump();
}

export const isPinned = (room: any): boolean => room.pinnedChat;
export const isArchived = (room: any): boolean => room.archived;
export async function setPinned(room: any, on: boolean): Promise<void> {
  room.pinnedChat = on;
  if (on) room.archived = false;
  bump();
}
export async function setArchived(room: any, on: boolean): Promise<void> {
  room.archived = on;
  if (on) room.pinnedChat = false;
  bump();
}

export const pinnedMessage = (room: any): string | null => room.pinnedEvent;
export const mayPin = (room: any): boolean => room.myLevel() >= 50;
export async function pinMessage(room: any, eventId: string | null): Promise<void> {
  room.pinnedEvent = eventId;
  bump();
}

export const loadUntil = async (room: any, eventId: string): Promise<boolean> => Boolean(room.findEventById(eventId));

/** The preview never asks where you are. It hands out a spot by a lake instead. */
export const eventAtDate = async (room: any, ts: number): Promise<string | null> =>
  room.events.find((ev: any) => ev.getTs() >= ts && ev.getType() === EventType.RoomMessage)?.getId() ?? null;

export const whereAmI = async (): Promise<{ lat: number; lon: number }> => ({ lat: 47.5596, lon: 10.7498 });

export const isMarkedUnread = (room: any): boolean => room.markedUnread;
export async function setMarkedUnread(room: any, on: boolean): Promise<void> {
  room.markedUnread = on;
  bump();
}

export const isNotes = (room: any): boolean => room.notes;
export async function openNotes(): Promise<string> {
  let room = rooms.find((r) => r.notes);
  if (!room) {
    room = new DemoRoom('!notizen', 'Meine Notizen', null, []);
    room.notes = true;
    room.say(ME, 'WLAN-Passwort Ferienhaus: seeblick2024', 3 * DAY);
    room.say(ME, 'Geschenkidee für Lena: Wanderkarte Allgäu', DAY);
    rooms.push(room);
    bump();
  }
  return room.roomId;
}

export async function rememberOnce(eventId: string): Promise<void> {
  const list = vault().once ?? [];
  if (!list.includes(eventId)) await updateVault({ once: [eventId, ...list] });
  bump();
}
export async function reportOpened(_room: any, ev: any): Promise<void> {
  await rememberOnce(ev.getId());
  ev.redacted = true;
  bump();
}

export function markRead(room: any): void {
  if (room.markedUnread) {
    room.markedUnread = false;
    bump();
  }
  if (room.unread === 0) return;
  room.unread = 0;
  bump();
}

// ---- calls, played through ------------------------------------------------------

let callTimer = 0;

const setCall = (patch: Partial<CallInfo> | null): void => {
  app.call = patch && app.call ? { ...app.call, ...patch } : null;
  bump();
};

/** A few calls from the past days, so the list is not empty on the first look. */
export const callLog = (): CallEntry[] => {
  if (!vault().calls) {
    const dm = chatRooms().filter((r: any) => dmPartner(r));
    const at = (h: number) => Date.now() - h * 3600_000;
    vault().calls = [
      { roomId: dm[0]?.roomId, video: false, out: false, at: at(2), secs: 0, missed: true },
      { roomId: dm[1]?.roomId, video: true, out: true, at: at(20), secs: 754, missed: false },
      { roomId: dm[0]?.roomId, video: false, out: false, at: at(27), secs: 191, missed: false },
      { roomId: dm[2]?.roomId, video: false, out: true, at: at(70), secs: 0, missed: false },
    ].filter((c) => c.roomId) as CallEntry[];
  }
  return vault().calls!;
};
export const missedCalls = (): number => callLog().filter((c) => c.missed && c.at > (vault().callsSeen ?? 0)).length;
export function markCallsSeen(): void {
  if (missedCalls() > 0) void updateVault({ callsSeen: Date.now() }).then(bump);
}
export async function clearCallLog(): Promise<void> {
  await updateVault({ calls: [], callsSeen: Date.now() });
  bump();
}
const logCall = (): void => {
  const c = app.call;
  if (!c) return;
  void updateVault({ calls: [{ roomId: c.roomId, video: c.video, out: c.phase !== 'incoming' && !incomingCall, at: Date.now(), secs: c.since ? Math.round((Date.now() - c.since) / 1000) : 0, missed: false }, ...callLog()].slice(0, 100) });
};
let incomingCall = false;

export const callsSupported = (): boolean => true;
export const refreshCallRelay = (): void => {};

export async function startCall(roomId: string, video: boolean): Promise<void> {
  if (app.call) return;
  app.call = { roomId, video, phase: 'outgoing', since: 0, muted: false, cameraOff: false };
  bump();
  callTimer = window.setTimeout(() => setCall({ phase: 'connected', since: Date.now() }), 2800);
}

export async function answerCall(): Promise<void> {
  incomingCall = true;
  setCall({ phase: 'connecting' });
  callTimer = window.setTimeout(() => setCall({ phase: 'connected', since: Date.now() }), 700);
}

export function endCall(): void {
  clearTimeout(callTimer);
  if (!app.call || app.call.phase === 'ended') return;
  logCall();
  incomingCall = false;
  setCall({ phase: 'ended', note: app.call.since ? 'Anruf beendet' : app.call.phase === 'incoming' ? 'Abgelehnt' : 'Abgebrochen' });
  callTimer = window.setTimeout(() => setCall(null), 1200);
}

export const setCallMuted = (muted: boolean): void => setCall({ muted });
export const setCallCamera = (cameraOff: boolean): void => setCall({ cameraOff });

// ---- contact identities -------------------------------------------------------

export async function changedIdentities(userIds: string[]): Promise<string[]> {
  return userIds.filter((id) => rooms.some((r) => r.partner === id && r.identityChanged));
}

export async function acceptIdentity(userId: string): Promise<void> {
  for (const r of rooms) if (r.partner === userId) r.identityChanged = false;
}

export async function safetyNumber(userId: string): Promise<string | null> {
  let h = 7;
  const groups: string[] = [];
  for (let i = 0; i < 8; i++) {
    for (const c of userId + i) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    groups.push(String(h % 100000).padStart(5, '0'));
  }
  return groups.join(' ');
}

// ---- notifications, drawn inside the page -------------------------------------

export function previewNotification(title: string, body: string): void {
  banner(title, body);
}

let bannerTimer = 0;

/** Looks like a phone's notification. The preview cannot raise real ones. */
function banner(title: string, body: string, label = 'jetzt'): void {
  let el = document.getElementById('preview-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'preview-banner';
    el.setAttribute('role', 'status');
    document.body.append(el);
    el.addEventListener('click', () => el!.classList.remove('show'));
  }
  el.replaceChildren();
  const head = document.createElement('b');
  head.textContent = title;
  const time = document.createElement('i');
  time.textContent = label;
  const text = document.createElement('span');
  text.textContent = body;
  el.append(head, time, text);
  requestAnimationFrame(() => el!.classList.add('show'));
  clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => el!.classList.remove('show'), 4500);
}

function installPreviewExtras(): void {
  // The settings screen asks the browser for permission; here the answer is always yes,
  // and "notifications" are the banner above.
  class PreviewNotification {
    static permission = 'granted';
    static requestPermission = async () => 'granted';
    constructor(title: string, options?: { body?: string }) {
      banner(title, options?.body ?? '');
    }
  }
  try {
    Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: PreviewNotification });
  } catch {
    /* the switch then stays off; everything else works */
  }
  // An embedded preview may not submit forms at all, so the buttons and the
  // Enter key hand the form to the app directly.
  const submit = (form: HTMLFormElement, e: Event): void => {
    e.preventDefault();
    if (form.reportValidity()) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  };
  document.addEventListener('click', (e) => {
    const button = (e.target as Element).closest?.('button');
    if (button?.form && button.type === 'submit' && !button.disabled) submit(button.form, e);
  }, true);
  document.addEventListener('keydown', (e) => {
    const input = e.target as HTMLInputElement;
    if (e.key === 'Enter' && input.tagName === 'INPUT' && input.form) submit(input.form, e);
  }, true);
  document.addEventListener('visibilitychange', () => {
    document.documentElement.classList.toggle('covered', document.hidden && vault().cover);
  });
  const style = document.createElement('style');
  style.textContent = `
#preview-banner { position: fixed; z-index: 1000; top: calc(env(safe-area-inset-top, 0px) + 10px); left: 50%; width: min(92vw, 380px);
  display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 12px 16px; border-radius: 22px; cursor: pointer;
  background: color-mix(in srgb, var(--card) 86%, transparent); backdrop-filter: blur(24px) saturate(1.6); -webkit-backdrop-filter: blur(24px) saturate(1.6);
  box-shadow: 0 10px 40px rgba(0,0,0,.22); color: var(--label); font-size: 15px; line-height: 1.3;
  transform: translate(-50%, -160%); opacity: 0; transition: transform .35s cubic-bezier(.2,.9,.3,1), opacity .25s; }
#preview-banner.show { transform: translate(-50%, 0); opacity: 1; }
#preview-banner b { font-weight: 600; }
#preview-banner i { font-style: normal; font-size: 13px; color: var(--label2); }
#preview-banner span { grid-column: 1 / -1; color: var(--label); }
@media (prefers-reduced-motion: reduce) { #preview-banner { transition: opacity .2s; transform: translate(-50%, 0); } }
`;
  document.head.append(style);
}

// ---- messages that delete themselves ---------------------------------------

export const EXPIRE_EVENT = 'de.kimbo.expire';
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

export function expireMs(room: any): number {
  return Math.max(0, Number(room?.expire) || 0);
}

export async function setExpireMs(room: any, ms: number): Promise<void> {
  await client.sendStateEvent(room.roomId, EXPIRE_EVENT, { ms });
}

export function expiresAt(ev: any): number {
  const ms = Number(ev?.getContent?.()?.[EXPIRE_FIELD]) || 0;
  return ms > 0 ? ev.getTs() + ms : 0;
}

export function isExpired(ev: any): boolean {
  const at = expiresAt(ev);
  return at > 0 && at <= Date.now();
}

// ---- messages waiting for a connection -------------------------------------
// The preview never loses a connection, so nothing ever waits here.

export function offline(): boolean {
  return false;
}

export function waitingToSend(_ev: any): boolean {
  return false;
}

export function waitingCount(): number {
  return 0;
}

export async function sendWaiting(_force = false): Promise<void> {}

export function dropWaiting(_ev: any): void {}

// ---- searching inside messages ---------------------------------------------
// The preview searches the handful of messages it carries, right in memory.

export type Hit = { id: string; roomId: string; ts: number; sender: string; text: string };

export function searchEnabled(): boolean {
  return true;
}

export async function setSearchEnabled(_on: boolean): Promise<void> {}

export function indexLoaded(): void {}

export async function indexSize(): Promise<number> {
  return chatRooms().reduce((n, r: any) => n + r.getLiveTimeline().getEvents().length, 0);
}

export async function findMessages(query: string, limit = 60): Promise<Hit[]> {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const out: Hit[] = [];
  for (const room of chatRooms()) {
    for (const ev of room.getLiveTimeline().getEvents()) {
      const c = ev.getContent?.() ?? {};
      if (c.file || (c.msgtype && c.msgtype !== 'm.text')) continue;
      const text = String(c.body ?? '');
      if (!text.trim() || ev.isRedacted?.()) continue;
      const low = text.toLowerCase();
      if (words.every((w) => low.includes(w))) {
        out.push({ id: ev.getId(), roomId: room.roomId, ts: ev.getTs(), sender: ev.getSender(), text });
      }
    }
  }
  out.sort((a, b) => b.ts - a.ts);
  return out.slice(0, limit);
}

export async function setSearch(_on: boolean): Promise<void> {}

// ---- notifications while the app is closed ---------------------------------
// The preview runs in a frame without a background helper, so this is off.

export function pushSupported(): boolean {
  return false;
}

export async function pushActive(): Promise<boolean> {
  return false;
}

export async function refreshCovers(): Promise<void> {}

export async function turnOnPush(): Promise<'unsupported'> {
  return 'unsupported';
}

export async function turnOffPush(): Promise<void> {}

export function openRoom(roomId: string): void {
  app.openRoomId = roomId;
  bump();
}

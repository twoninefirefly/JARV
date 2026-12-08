// The full emoji set, grouped and searchable in German. The drawings come from
// the device itself: Apple's on iPhone and Mac, the system's own elsewhere.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './bits';

type Row = [emoji: string, group: number, words: string, tones?: string[]];
type Data = { groups: { id: number; name: string }[]; emoji: Row[] };

let cached: Promise<Data> | null = null;
const load = (): Promise<Data> => (cached ??= import('../emoji.json').then((m) => m.default as unknown as Data));

// Storage can be switched off (private mode, embedded previews); the picker works without it.
const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not remembered, nothing else lost */
  }
};

const RECENT_KEY = 'kimbo.emoji.recent';
const TONE_KEY = 'kimbo.emoji.tone';
const GROUP_ICON: Record<number, string> = { 0: '😀', 1: '👋', 3: '🐻', 4: '🍔', 5: '✈️', 6: '⚽', 7: '💡', 8: '❤️', 9: '🏳️' };
const TONES = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];

function recent(): string[] {
  try {
    return JSON.parse(stored(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function rememberEmoji(emoji: string): void {
  store(RECENT_KEY, JSON.stringify([emoji, ...recent().filter((e) => e !== emoji)].slice(0, 24)));
}

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [query, setQuery] = useState('');
  const [tone, setTone] = useState(() => Number(stored(TONE_KEY) ?? 0));
  const [recents] = useState(recent);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void load().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);

  const pick = (emoji: string) => {
    rememberEmoji(emoji);
    onPick(emoji);
  };
  const show = (row: Row): string => (tone && row[3] ? row[3][tone - 1] : row[0]);

  const q = query.trim().toLowerCase();
  const found = useMemo(() => (data && q ? data.emoji.filter((r) => r[2].includes(q) || r[0] === q) : null), [data, q]);
  const sections = useMemo(() => data?.groups.map((g) => ({ ...g, rows: data.emoji.filter((r) => r[1] === g.id) })) ?? [], [data]);

  return (
    <div className="emoji-picker">
      <div className="emoji-top">
        <label className="search">
          <Icon.search />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Emoji suchen" aria-label="Emoji suchen" />
        </label>
        <button
          className="emoji-tone"
          aria-label="Hautfarbe wechseln"
          onClick={() => {
            const next = (tone + 1) % TONES.length;
            setTone(next);
            store(TONE_KEY, String(next));
          }}
        >
          {TONES[tone]}
        </button>
      </div>
      {!found && (
        <div className="emoji-tabs" role="tablist">
          {sections.map((s) => (
            <button key={s.id} role="tab" aria-label={s.name} title={s.name} onClick={() => scroller.current?.querySelector(`[data-group="${s.id}"]`)?.scrollIntoView({ block: 'start' })}>
              {GROUP_ICON[s.id]}
            </button>
          ))}
        </div>
      )}
      <div className="emoji-scroll" ref={scroller}>
        {!data && <div className="emoji-loading"><span className="spinner" /></div>}
        {found && (found.length ? <Grid rows={found.slice(0, 200)} show={show} pick={pick} /> : <p className="hint">Kein Emoji gefunden.</p>)}
        {!found && recents.length > 0 && (
          <section>
            <h5>Zuletzt verwendet</h5>
            <div className="emoji-grid">
              {recents.map((e) => <button key={e} onClick={() => pick(e)}>{e}</button>)}
            </div>
          </section>
        )}
        {!found && sections.map((s) => (
          <section key={s.id} data-group={s.id}>
            <h5>{s.name}</h5>
            <Grid rows={s.rows} show={show} pick={pick} />
          </section>
        ))}
      </div>
    </div>
  );
}

function Grid({ rows, show, pick }: { rows: Row[]; show: (r: Row) => string; pick: (e: string) => void }) {
  return (
    <div className="emoji-grid">
      {rows.map((r) => {
        const e = show(r);
        return <button key={r[0]} onClick={() => pick(e)}>{e}</button>;
      })}
    </div>
  );
}

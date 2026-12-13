// The engraved picture behind the screens: sharp on the lock screen, blurred
// behind the chat list and the chats. Each template is a still picture; the
// app only decides which, how strongly it shows, and remembers the choice.
export const BACKDROPS = [
  { id: 'ringe', label: 'Wellenringe', strength: 1 },
  { id: 'rosetten', label: 'Rosetten', strength: 0.9 },
  { id: 'sonnen', label: 'Sonnenbögen', strength: 0.75 },
  { id: 'boegen', label: 'Bögen', strength: 1 },
  { id: 'wellen', label: 'Wellen', strength: 0.8 },
  { id: 'baender', label: 'Bänder', strength: 0.45 },
  { id: 'raster', label: 'Raster', strength: 0.9 },
  { id: 'kein', label: 'Ohne', strength: 0 },
] as const;
export type Backdrop = (typeof BACKDROPS)[number];
const KEY = 'kimbo.backdrop';

/** Full picture and thumbnail; a skin build hands in its own sources. */
export const backdropImage = (b: Backdrop): string => (b.id === 'kein' ? '' : `/backdrops/${b.id}.webp`);
export const backdropThumb = (b: Backdrop): string => (b.id === 'kein' ? '' : `/backdrops/${b.id}-mini.webp`);

let current: Backdrop = BACKDROPS[0];
export const currentBackdrop = (): Backdrop => current;

export function applyBackdrop(id?: string): Backdrop {
  let wanted = id;
  try {
    wanted ??= localStorage.getItem(KEY) ?? undefined;
  } catch {
    // no storage in a sandboxed viewer
  }
  current = BACKDROPS.find((b) => b.id === wanted) ?? current;
  try {
    localStorage.setItem(KEY, current.id);
  } catch {
    // see above
  }
  const root = document.documentElement;
  const src = backdropImage(current);
  root.dataset.backdrop = current.id;
  root.style.setProperty('--home-pattern', src ? `url("${src}")` : 'none');
  root.style.setProperty('--pattern-strength', String(current.strength));
  return current;
}

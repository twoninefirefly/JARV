// The engraved image behind the screens. Each one is a still picture; the app
// only decides which, how strongly it shows, and remembers the choice.
export const BACKDROPS = [
  // Not a picture: a soft glow in the colour of the chosen look, drawn by the stylesheet.
  { id: 'schlicht', label: 'Schlicht', strength: 1 },
  { id: 'wellen', label: 'Wellen', strength: 0.5 },
  { id: 'baender', label: 'Bänder', strength: 0.2 },
  { id: 'raster', label: 'Raster', strength: 0.55 },
  { id: 'kein', label: 'Ohne', strength: 0 },
] as const;
export type Backdrop = (typeof BACKDROPS)[number];
const KEY = 'kimbo.backdrop';

/** Full picture and thumbnail; a skin build hands in its own sources. */
export const backdropImage = (b: Backdrop): string => (b.id === 'kein' ? '' : `/backdrops/${b.id}.webp`);
export const backdropThumb = (b: Backdrop): string => (b.id === 'kein' ? '' : `/backdrops/${b.id}-mini.webp`);

const HOME_PATTERN = '/backdrops/start.webp';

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
  // The engraved picture behind the home screen. An open chat never shows it.
  root.style.setProperty('--home-pattern', `url("${HOME_PATTERN}")`);
  root.style.setProperty('--pattern', src ? `url("${src}")` : 'none');
  root.style.setProperty('--pattern-strength', String(current.strength));
  return current;
}

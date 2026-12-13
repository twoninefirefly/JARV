// Preview stand-in for the background pictures: they travel inside the page.
import wellen from '../../public/backdrops/wellen.webp';
import baender from '../../public/backdrops/baender.webp';
import raster from '../../public/backdrops/raster.webp';
import start from '../../public/backdrops/start.webp';
import wellenMini from '../../public/backdrops/wellen-mini.webp';
import baenderMini from '../../public/backdrops/baender-mini.webp';
import rasterMini from '../../public/backdrops/raster-mini.webp';

export const BACKDROPS = [
  // Not a picture: a soft glow in the colour of the chosen look, drawn by the stylesheet.
  { id: 'schlicht', label: 'Schlicht', strength: 1 },
  { id: 'wellen', label: 'Wellen', strength: 0.5 },
  { id: 'baender', label: 'Bänder', strength: 0.2 },
  { id: 'raster', label: 'Raster', strength: 0.55 },
  { id: 'kein', label: 'Ohne', strength: 0 },
] as const;
export type Backdrop = (typeof BACKDROPS)[number];

const FULL: Record<string, string> = { wellen, baender, raster };
const MINI: Record<string, string> = { wellen: wellenMini, baender: baenderMini, raster: rasterMini };
export const backdropImage = (b: Backdrop): string => FULL[b.id] ?? '';
export const backdropThumb = (b: Backdrop): string => MINI[b.id] ?? '';

let current: Backdrop = BACKDROPS[0];
export const currentBackdrop = (): Backdrop => current;

export function applyBackdrop(id?: string): Backdrop {
  current = BACKDROPS.find((b) => b.id === id) ?? current;
  const root = document.documentElement;
  const src = backdropImage(current);
  root.dataset.backdrop = current.id;
  root.style.setProperty('--home-pattern', `url("${start}")`);
  root.style.setProperty('--pattern', src ? `url("${src}")` : 'none');
  root.style.setProperty('--pattern-strength', String(current.strength));
  return current;
}

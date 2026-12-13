// Preview stand-in for the background pictures: they travel inside the page.
import wellen from '../../public/backdrops/wellen.webp';
import baender from '../../public/backdrops/baender.webp';
import raster from '../../public/backdrops/raster.webp';
import wellenMini from '../../public/backdrops/wellen-mini.webp';
import baenderMini from '../../public/backdrops/baender-mini.webp';
import rasterMini from '../../public/backdrops/raster-mini.webp';
import ringe from '../../public/backdrops/ringe.webp';
import ringeMini from '../../public/backdrops/ringe-mini.webp';
import rosetten from '../../public/backdrops/rosetten.webp';
import rosettenMini from '../../public/backdrops/rosetten-mini.webp';
import sonnen from '../../public/backdrops/sonnen.webp';
import sonnenMini from '../../public/backdrops/sonnen-mini.webp';
import boegen from '../../public/backdrops/boegen.webp';
import boegenMini from '../../public/backdrops/boegen-mini.webp';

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

const FULL: Record<string, string> = { ringe, rosetten, sonnen, boegen, wellen, baender, raster };
const MINI: Record<string, string> = { ringe: ringeMini, rosetten: rosettenMini, sonnen: sonnenMini, boegen: boegenMini, wellen: wellenMini, baender: baenderMini, raster: rasterMini };
export const backdropImage = (b: Backdrop): string => FULL[b.id] ?? '';
export const backdropThumb = (b: Backdrop): string => MINI[b.id] ?? '';

let current: Backdrop = BACKDROPS[0];
export const currentBackdrop = (): Backdrop => current;

export function applyBackdrop(id?: string): Backdrop {
  current = BACKDROPS.find((b) => b.id === id) ?? current;
  const root = document.documentElement;
  const src = backdropImage(current);
  root.dataset.backdrop = current.id;
  root.style.setProperty('--home-pattern', src ? `url("${src}")` : 'none');
  root.style.setProperty('--pattern-strength', String(current.strength));
  return current;
}

// The picture behind the screens: sharp on the lock screen, blurred behind the
// chat list and the chats. It is one of the engraved templates or a photo of
// the person's own. The app decides which, how strongly it shows and how much
// it blurs, and remembers that on this device only.
import { PICS } from './backdropPics';

export const BACKDROPS = [
  { id: 'ringe', label: 'Wellenringe', strength: 1 },
  { id: 'rosetten', label: 'Rosetten', strength: 0.9 },
  { id: 'sonnen', label: 'Sonnenbögen', strength: 0.75 },
  { id: 'boegen', label: 'Bögen', strength: 1 },
  { id: 'wellen', label: 'Wellen', strength: 0.8 },
  { id: 'baender', label: 'Bänder', strength: 0.45 },
  { id: 'raster', label: 'Raster', strength: 0.9 },
  { id: 'eigen', label: 'Eigenes Foto', strength: 0.75 },
  { id: 'kein', label: 'Ohne', strength: 0 },
] as const;
export type Backdrop = (typeof BACKDROPS)[number];

const KEY = 'kimbo.backdrop';
const OWN = 'kimbo.backdrop.own';
const BLUR = 'kimbo.backdrop.blur';
const CHATS = 'kimbo.backdrop.chats';
export const BLUR_MAX = 20;
const BLUR_DEFAULT = 8;

// Storage can be off limits in a sandboxed viewer; then the choice lasts as long as the page.
const memory = new Map<string, string>();
function load(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
function store(key: string, value: string | null): void {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // kept in memory only
  }
}

/** The person's own picture, already shrunk, as a data address. Empty when none is set. */
export const ownBackdrop = (): string => load(OWN) ?? '';
export function setOwnBackdrop(dataUrl: string): void {
  store(OWN, dataUrl || null);
}

export const backdropImage = (b: Backdrop): string => (b.id === 'kein' ? '' : b.id === 'eigen' ? ownBackdrop() : PICS[b.id]?.full ?? '');
export const backdropThumb = (b: Backdrop): string => (b.id === 'kein' ? '' : b.id === 'eigen' ? ownBackdrop() : PICS[b.id]?.mini ?? '');

let current: Backdrop = BACKDROPS[0];
export const currentBackdrop = (): Backdrop => current;

export function backdropBlur(): number {
  const n = Number(load(BLUR) ?? BLUR_DEFAULT);
  return Number.isFinite(n) ? Math.min(BLUR_MAX, Math.max(0, n)) : BLUR_DEFAULT;
}
export function setBackdropBlur(px: number): void {
  store(BLUR, String(px));
  document.documentElement.style.setProperty('--pattern-blur', `${backdropBlur()}px`);
}

/** The values the stylesheet reads, for the whole app or for one chat. */
export function backdropVars(b: Backdrop): Record<string, string> {
  const src = backdropImage(b);
  return {
    '--home-pattern': src ? `url("${src}")` : 'none',
    '--pattern-strength': String(b.strength),
    // A photo keeps its own colours; the engravings take on the colour of the look.
    ...(b.id === 'eigen' ? { '--pattern-tint': 'brightness(0.9)' } : {}),
  };
}

export function applyBackdrop(id?: string): Backdrop {
  current = BACKDROPS.find((b) => b.id === (id ?? load(KEY))) ?? current;
  store(KEY, current.id);
  const root = document.documentElement;
  root.dataset.backdrop = current.id;
  root.style.removeProperty('--pattern-tint');
  for (const [name, value] of Object.entries(backdropVars(current))) root.style.setProperty(name, value);
  root.style.setProperty('--pattern-blur', `${backdropBlur()}px`);
  return current;
}

// ---- a different background for single chats ---------------------------------

function chatChoices(): Record<string, string> {
  try {
    return JSON.parse(load(CHATS) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function chatBackdrop(roomId: string): Backdrop | null {
  return BACKDROPS.find((b) => b.id === chatChoices()[roomId]) ?? null;
}

export function setChatBackdrop(roomId: string, id: string | null): void {
  const all = chatChoices();
  if (id) all[roomId] = id;
  else delete all[roomId];
  store(CHATS, JSON.stringify(all));
}

/**
 * Tilting the phone shifts the picture a few points, as if it lay a little
 * behind the glass. iPhones ask for permission first, and only after a tap.
 */
export function installTilt(): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('DeviceOrientationEvent' in window)) return;
  const root = document.documentElement;
  let base: { b: number; g: number } | null = null;
  let frame = 0;
  const onTilt = (e: DeviceOrientationEvent): void => {
    if (e.beta === null || e.gamma === null) return;
    base ??= { b: e.beta, g: e.gamma };
    // The resting position follows slowly, so the picture settles however the phone is held.
    base.b += (e.beta - base.b) * 0.02;
    base.g += (e.gamma - base.g) * 0.02;
    const x = Math.max(-12, Math.min(12, (e.gamma - base.g) * 0.6));
    const y = Math.max(-12, Math.min(12, (e.beta - base.b) * 0.6));
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      root.style.setProperty('--tilt-x', `${x.toFixed(1)}px`);
      root.style.setProperty('--tilt-y', `${y.toFixed(1)}px`);
    });
  };
  const listen = (): void => window.addEventListener('deviceorientation', onTilt, { passive: true });
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
  // Listening is harmless everywhere; where permission is needed, nothing arrives before it is given.
  listen();
  if (typeof ask !== 'function') return;
  const onTap = (): void => {
    window.removeEventListener('click', onTap);
    ask.call(DeviceOrientationEvent).catch(() => {});
  };
  window.addEventListener('click', onTap);
}

/** Shrink a picked photo so it is light to keep and quick to draw. */
export async function shrinkPhoto(file: Blob, longest = 1280): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, longest / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL('image/jpeg', 0.8);
}

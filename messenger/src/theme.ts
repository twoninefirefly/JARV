// The colour of the app. Dark looks differ in tone and accent; the light ones
// share the paper rules (data-tone) and bring their own colours and buttons.
// Pink and Creme also change the shapes.
export const THEMES = [
  { id: 'dark', label: 'Dark Mode', bar: '#000000', tone: 'dark', dot: 'linear-gradient(135deg, #2a2a2e, #000)' },
  { id: 'midnight', label: 'Midnight', bar: '#05070d', tone: 'dark', dot: 'linear-gradient(135deg, #c9dbff, #1a2647)' },
  { id: 'gold', label: 'Gold', bar: '#000000', tone: 'dark', dot: 'linear-gradient(135deg, #f6e7c2, #3a2d12)' },
  { id: 'platin', label: 'Platin', bar: '#111214', tone: 'dark', dot: 'linear-gradient(135deg, #eceef2, #3a3c42)' },
  { id: 'smaragd', label: 'Smaragd', bar: '#040807', tone: 'dark', dot: 'linear-gradient(135deg, #a6ebc9, #0f3325)' },
  { id: 'bordeaux', label: 'Bordeaux', bar: '#0a0405', tone: 'dark', dot: 'linear-gradient(135deg, #f2b8c0, #3d1119)' },
  { id: 'pink', label: 'Pink', bar: '#14060d', tone: 'dark', dot: 'linear-gradient(135deg, #f5569d, #14060d)' },
  { id: 'creme', label: 'Creme', bar: '#f3ead9', tone: 'light', dot: 'linear-gradient(135deg, #fbf6ea, #8a5326)' },
  { id: 'champagner', label: 'Champagner', bar: '#f1e9dc', tone: 'light', dot: 'linear-gradient(135deg, #f6e9cb, #bd9b62 55%, #dfc797)' },
  { id: 'silber', label: 'Silber', bar: '#eceef1', tone: 'light', dot: 'linear-gradient(135deg, #ffffff, #b9c0c9 55%, #e6e9ed)' },
  { id: 'hell', label: 'Hell', bar: '#f4f5f7', tone: 'light', dot: 'linear-gradient(135deg, #ffffff, #1f6feb)' },
] as const;
export type Theme = (typeof THEMES)[number];
const KEY = 'kimbo.theme';
let current: Theme = THEMES[0];

export const currentTheme = (): Theme => current;

export function applyTheme(id?: string): Theme {
  let wanted = id;
  try {
    wanted ??= localStorage.getItem(KEY) ?? undefined;
  } catch {
    // no storage in a sandboxed viewer
  }
  current = THEMES.find((t) => t.id === wanted) ?? current;
  try {
    localStorage.setItem(KEY, current.id);
  } catch {
    // see above
  }
  document.documentElement.dataset.theme = current.id;
  document.documentElement.dataset.tone = current.tone;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', current.bar);
  return current;
}

export const nextTheme = (): Theme => applyTheme(THEMES[(THEMES.indexOf(current) + 1) % THEMES.length].id);

// ---- the colour of my own messages ---------------------------------------------

export const BUBBLES = [
  { id: 'auto', label: 'Wie das Farbschema', fill: '', ink: '' },
  { id: 'blau', label: 'Blau', fill: 'linear-gradient(160deg, #3aa2ff, #0a6cf0)', ink: '#ffffff' },
  { id: 'gruen', label: 'Grün', fill: 'linear-gradient(160deg, #46d18a, #159a5a)', ink: '#ffffff' },
  { id: 'violett', label: 'Violett', fill: 'linear-gradient(160deg, #a98bff, #6b46e0)', ink: '#ffffff' },
  { id: 'orange', label: 'Orange', fill: 'linear-gradient(160deg, #ffa85c, #e8651a)', ink: '#ffffff' },
  { id: 'rose', label: 'Rosé', fill: 'linear-gradient(160deg, #ff9cc2, #e0528c)', ink: '#ffffff' },
  { id: 'graphit', label: 'Graphit', fill: 'linear-gradient(160deg, #4a4a52, #2a2a30)', ink: '#ffffff' },
] as const;
export type Bubble = (typeof BUBBLES)[number];
const BUBBLE_KEY = 'kimbo.bubble';
let bubble: Bubble = BUBBLES[0];

export const currentBubble = (): Bubble => bubble;

export function applyBubble(id?: string): Bubble {
  let wanted = id;
  try {
    wanted ??= localStorage.getItem(BUBBLE_KEY) ?? undefined;
  } catch {
    // no storage in a sandboxed viewer
  }
  bubble = BUBBLES.find((b) => b.id === wanted) ?? bubble;
  try {
    localStorage.setItem(BUBBLE_KEY, bubble.id);
  } catch {
    // see above
  }
  const root = document.documentElement;
  if (bubble.fill) {
    root.dataset.bubble = bubble.id;
    root.style.setProperty('--bubble', bubble.fill);
    root.style.setProperty('--bubble-ink', bubble.ink);
  } else {
    delete root.dataset.bubble;
    root.style.removeProperty('--bubble');
    root.style.removeProperty('--bubble-ink');
  }
  return bubble;
}

// ---- how large messages are written ------------------------------------------

export const TEXT_SIZES = [
  { id: 'klein', label: 'Klein', scale: 0.9 },
  { id: 'normal', label: 'Normal', scale: 1 },
  { id: 'gross', label: 'Groß', scale: 1.15 },
  { id: 'riesig', label: 'Sehr groß', scale: 1.32 },
] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

// ---- how much the screen has to work ----------------------------------------
// Frosted glass and the blurred picture behind a chat are the two things that cost
// frames while scrolling. Phones with little power start without them.
export const EFFECTS = [
  { id: 'auto', name: 'Automatisch' },
  { id: 'full', name: 'Alle Effekte' },
  { id: 'light', name: 'Leicht und schnell' },
] as const;
export type Effects = (typeof EFFECTS)[number]['id'];
const FX_KEY = 'kimbo.fx';
let fx: Effects = 'auto';

export const currentEffects = (): Effects => fx;

const weakDevice = (): boolean => {
  const n = navigator as Navigator & { deviceMemory?: number };
  // Only phones that say themselves that they have little memory. iPhones do not tell and handle the glass well.
  return (n.deviceMemory !== undefined && n.deviceMemory <= 4) || matchMedia('(prefers-reduced-transparency: reduce)').matches;
};

export function applyEffects(id?: string): Effects {
  let wanted = id;
  try {
    wanted ??= localStorage.getItem(FX_KEY) ?? undefined;
  } catch {
    // no storage in a sandboxed viewer
  }
  fx = EFFECTS.find((e) => e.id === wanted)?.id ?? fx;
  try {
    localStorage.setItem(FX_KEY, fx);
  } catch {
    // see above
  }
  document.documentElement.dataset.fx = fx === 'light' || (fx === 'auto' && weakDevice()) ? 'light' : 'full';
  return fx;
}
const SIZE_KEY = 'kimbo.textsize';
let size: TextSize = TEXT_SIZES[1];

export const currentTextSize = (): TextSize => size;

export function applyTextSize(id?: string): TextSize {
  let wanted = id;
  try {
    wanted ??= localStorage.getItem(SIZE_KEY) ?? undefined;
  } catch {
    // no storage in a sandboxed viewer
  }
  size = TEXT_SIZES.find((t) => t.id === wanted) ?? size;
  try {
    localStorage.setItem(SIZE_KEY, size.id);
  } catch {
    // see above
  }
  document.documentElement.style.setProperty('--text-scale', String(size.scale));
  return size;
}

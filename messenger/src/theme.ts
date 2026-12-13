// The colour of the app. Most looks are dark and differ in tone and accent;
// Pink and Creme also change the shapes: how round buttons and bubbles are,
// and Creme is the one light look, set like writing paper.
export const THEMES = [
  { id: 'dark', label: 'Dark Mode', bar: '#000000' },
  { id: 'midnight', label: 'Midnight', bar: '#05070d' },
  { id: 'gold', label: 'Gold', bar: '#000000' },
  { id: 'platin', label: 'Platin', bar: '#111214' },
  { id: 'pink', label: 'Pink', bar: '#14060d' },
  { id: 'creme', label: 'Creme', bar: '#f3ead9' },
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
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', current.bar);
  return current;
}

export const nextTheme = (): Theme => applyTheme(THEMES[(THEMES.indexOf(current) + 1) % THEMES.length].id);

// ---- how large messages are written ------------------------------------------

export const TEXT_SIZES = [
  { id: 'klein', label: 'Klein', scale: 0.9 },
  { id: 'normal', label: 'Normal', scale: 1 },
  { id: 'gross', label: 'Groß', scale: 1.15 },
  { id: 'riesig', label: 'Sehr groß', scale: 1.32 },
] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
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

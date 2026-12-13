// How the app presents itself on the home screen and in the browser tab.
// A neutral name and symbol keep it from reading as a messenger at a glance.
export const SKINS = [
  { id: 'kimbo', name: 'Kimbo', tagline: 'Privat. Verschlüsselt. Nur auf Einladung.' },
  { id: 'notizen', name: 'Notizen', tagline: 'Bitte anmelden' },
  { id: 'kalender', name: 'Kalender', tagline: 'Bitte anmelden' },
  { id: 'wetter', name: 'Wetter', tagline: 'Bitte anmelden' },
  { id: 'fitness', name: 'Fitness', tagline: 'Bitte anmelden' },
  { id: 'musik', name: 'Musik', tagline: 'Bitte anmelden' },
  { id: 'sounds', name: 'Sounds', tagline: 'Bitte anmelden' },
  { id: 'podcasts', name: 'Podcasts', tagline: 'Bitte anmelden' },
  { id: 'rechner', name: 'Rechner', tagline: 'Bitte anmelden' },
] as const;

export type Skin = (typeof SKINS)[number];
const KEY = 'kimbo.skin';

export function currentSkin(): Skin {
  const id = localStorage.getItem(KEY);
  return SKINS.find((s) => s.id === id) ?? SKINS[0];
}

export const skinIcon = (skin: Skin = currentSkin()): string => `/skins/${skin.id}/icon.svg`;

/** Point the page's name, symbols and install manifest at the chosen look. */
export function applySkin(id?: string): Skin {
  // An installed app starts with ?skin=… so it keeps the look it was installed with.
  const wanted = id ?? new URLSearchParams(location.search).get('skin') ?? localStorage.getItem(KEY);
  const skin = SKINS.find((s) => s.id === wanted) ?? SKINS[0];
  localStorage.setItem(KEY, skin.id);
  const set = (selector: string, attr: string, value: string): void => document.querySelector(selector)?.setAttribute(attr, value);
  // The stylesheet needs to know, so nothing carrying the real name shows under a disguise.
  document.documentElement.dataset.skin = skin.id;
  document.title = skin.name;
  set('link[rel="manifest"]', 'href', `/skins/${skin.id}/manifest.webmanifest`);
  set('link[rel="icon"]', 'href', skinIcon(skin));
  set('link[rel="apple-touch-icon"]', 'href', `/skins/${skin.id}/icon-180.png`);
  set('meta[name="apple-mobile-web-app-title"]', 'content', skin.name);
  return skin;
}

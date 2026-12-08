// Preview stand-in for the app's look: the symbols travel inside the page.
import kimbo from '../../public/skins/kimbo/icon.svg?raw';
import notizen from '../../public/skins/notizen/icon.svg?raw';
import kalender from '../../public/skins/kalender/icon.svg?raw';
import wetter from '../../public/skins/wetter/icon.svg?raw';

export const SKINS = [
  { id: 'kimbo', name: 'Kimbo', tagline: 'Privat. Verschlüsselt. Nur auf Einladung.' },
  { id: 'notizen', name: 'Notizen', tagline: 'Bitte anmelden' },
  { id: 'kalender', name: 'Kalender', tagline: 'Bitte anmelden' },
  { id: 'wetter', name: 'Wetter', tagline: 'Bitte anmelden' },
] as const;
export type Skin = (typeof SKINS)[number];

const ICONS: Record<string, string> = { kimbo, notizen, kalender, wetter };
let current: Skin = SKINS[0];

export const currentSkin = (): Skin => current;
export const skinIcon = (skin: Skin = current): string => `data:image/svg+xml,${encodeURIComponent(ICONS[skin.id])}`;

export function applySkin(id?: string): Skin {
  current = SKINS.find((s) => s.id === id) ?? current;
  return current;
}

// Preview stand-in for the harmless space: same interface, in memory only.
// The preview comes with it already set up, so the second code can be tried
// out: 9999 opens the decoy, 4444 the ordinary preview.
export type DecoyMessage = { mine: boolean; text: string; at: number };
export type DecoyChat = { id: string; name: string; messages: DecoyMessage[] };
export type Decoy = { name: string; chats: DecoyChat[] };

export function starterDecoy(name = 'Ich'): Decoy {
  const now = Date.now();
  const min = 60_000;
  return {
    name,
    chats: [
      { id: 'd1', name: 'Mama', messages: [
        { mine: false, text: 'Kommst du Sonntag zum Essen?', at: now - 320 * min },
        { mine: true, text: 'Ja, bin da. Soll ich was mitbringen?', at: now - 300 * min },
        { mine: false, text: 'Nur dich 🙂', at: now - 298 * min },
      ] },
      { id: 'd2', name: 'Werkstatt Keller', messages: [
        { mine: false, text: 'Ihr Wagen ist fertig, Sie können ihn abholen.', at: now - 1400 * min },
        { mine: true, text: 'Super, danke. Morgen früh passt?', at: now - 1380 * min },
        { mine: false, text: 'Ab 8 Uhr sind wir da.', at: now - 1370 * min },
      ] },
      { id: 'd3', name: 'Tim', messages: [
        { mine: true, text: 'Hast du die Rechnung noch?', at: now - 50 * min },
        { mine: false, text: 'Schick ich dir nachher', at: now - 44 * min },
      ] },
    ],
  };
}

let code: string | null = '9999';
let data: Decoy = starterDecoy();
let open = false;

export const hasDecoy = (): boolean => code !== null;
export const isDecoyOpen = (): boolean => open;
export const decoy = (): Decoy => data;
export const closeDecoy = (): void => void (open = false);

export async function tryDecoy(entered: string): Promise<boolean> {
  if (code === null || entered !== code) return false;
  open = true;
  return true;
}

export async function setDecoy(next: string | null, content?: Decoy): Promise<void> {
  code = next;
  if (next === null) {
    open = false;
    return;
  }
  if (content) data = content;
}

export async function readDecoy(entered: string): Promise<Decoy | null> {
  return (await tryDecoy(entered)) ? data : null;
}

export async function updateDecoy(next: Decoy): Promise<void> {
  data = next;
}

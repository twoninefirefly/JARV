// Short sounds for a message that arrives while the app is open. They are made
// on the spot, so no sound file travels anywhere.

export const TONES = [
  { id: 'kein', label: 'Kein Ton' },
  { id: 'tropfen', label: 'Tropfen' },
  { id: 'glocke', label: 'Glocke' },
  { id: 'doppel', label: 'Doppelton' },
  { id: 'holz', label: 'Holz' },
] as const;
export type ToneId = (typeof TONES)[number]['id'];

type Note = { f: number; to?: number; at: number; len: number; type: OscillatorType; vol: number };

const SCORES: Record<Exclude<ToneId, 'kein'>, Note[]> = {
  tropfen: [{ f: 880, to: 440, at: 0, len: 0.16, type: 'sine', vol: 0.22 }],
  glocke: [
    { f: 1320, at: 0, len: 0.5, type: 'sine', vol: 0.16 },
    { f: 1980, at: 0, len: 0.3, type: 'sine', vol: 0.07 },
  ],
  doppel: [
    { f: 660, at: 0, len: 0.11, type: 'triangle', vol: 0.2 },
    { f: 880, at: 0.13, len: 0.14, type: 'triangle', vol: 0.2 },
  ],
  holz: [{ f: 420, to: 300, at: 0, len: 0.07, type: 'square', vol: 0.1 }],
};

let ctx: AudioContext | null = null;

export function playTone(id: string | undefined, vibrate = false): void {
  if (vibrate) {
    try {
      navigator.vibrate?.([30, 40, 30]);
    } catch {
      // not every device can
    }
  }
  const score = SCORES[id as Exclude<ToneId, 'kein'>];
  if (!score) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime + 0.01;
    for (const n of score) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.f, now + n.at);
      if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, now + n.at + n.len);
      gain.gain.setValueAtTime(0.0001, now + n.at);
      gain.gain.exponentialRampToValueAtTime(n.vol, now + n.at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.at + n.len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + n.at);
      osc.stop(now + n.at + n.len + 0.03);
    }
  } catch {
    // sound is a nicety; silence is fine
  }
}

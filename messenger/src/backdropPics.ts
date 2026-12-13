// Where the background templates come from. The click-through preview swaps
// this file for one that carries the pictures inside the page.
const pic = (id: string) => ({ full: `/backdrops/${id}.webp`, mini: `/backdrops/${id}-mini.webp` });
export const PICS: Record<string, { full: string; mini: string }> = Object.fromEntries(
  ['ringe', 'rosetten', 'sonnen', 'boegen', 'wellen', 'baender', 'raster'].map((id) => [id, pic(id)]),
);

// Builds src/emoji.json: every emoji a current phone can draw, with German
// names for search. Run after updating emojibase-data:  node scripts/emoji.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const read = (f) => JSON.parse(readFileSync(new URL(`../node_modules/emojibase-data/de/${f}`, import.meta.url)));
const data = read('data.json');
const groups = read('messages.json').groups;

// Emoji newer than this show up as empty boxes on most devices in use today.
const NEWEST = 16;
const SKIP_GROUP = 2; // skin-tone and hair components are not emoji on their own

const out = {
  groups: groups.filter((g) => g.order !== SKIP_GROUP).map((g) => ({ id: g.order, name: g.message })),
  emoji: data
    .filter((e) => e.group !== undefined && e.group !== SKIP_GROUP && e.version <= NEWEST)
    .sort((a, b) => a.order - b.order)
    .map((e) => {
      // [emoji, group, search words, five skin tones light→dark (if any)]
      const row = [e.emoji, e.group, [e.label, ...(e.tags ?? [])].join(' ').toLowerCase()];
      const tones = (e.skins ?? []).filter((s) => typeof s.tone === 'number').sort((a, b) => a.tone - b.tone);
      if (tones.length === 5) row.push(tones.map((s) => s.emoji));
      return row;
    }),
};
writeFileSync(new URL('../src/emoji.json', import.meta.url), JSON.stringify(out));
console.log(`${out.emoji.length} emoji in ${out.groups.length} groups`);

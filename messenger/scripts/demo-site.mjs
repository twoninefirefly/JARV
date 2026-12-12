// Turns the preview build into a small static site that can be added to a phone's
// home screen: ../docs (served by GitHub Pages, or any plain web host).
//   npx vite build -c vite.demo.config.ts && node scripts/demo-site.mjs
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const from = new URL('../dist-demo/', import.meta.url);
const skins = new URL('../public/skins/', import.meta.url);
const out = new URL('../../docs/', import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(new URL('assets/', from), new URL('assets/', out), { recursive: true });

// The page used to carry a drawn-in Kimbo splash so a cold start showed
// something. It showed the name before the app knew which disguise was picked,
// so the neutral placeholder from index.html does that job now.
const html = readFileSync(new URL('index.html', from), 'utf8').replaceAll('"/skins/', '"skins/');
writeFileSync(new URL('index.html', out), html);
writeFileSync(new URL('.nojekyll', out), '');
// The offline helper, so the installed site also opens without a connection.
// The preview build skips the public folder, so it is taken from the source.
cpSync(new URL('../public/sw.js', import.meta.url), new URL('sw.js', out));

for (const id of readdirSync(skins)) {
  cpSync(new URL(`${id}/`, skins), new URL(`skins/${id}/`, out), { recursive: true });
  const file = new URL(`skins/${id}/manifest.webmanifest`, out);
  // Paths relative to the manifest, so the site works under any address or sub-folder.
  const m = JSON.parse(readFileSync(file, 'utf8'));
  m.id = m.start_url = `../../index.html?skin=${id}`;
  m.scope = '../../';
  m.icons = m.icons.map((i) => ({ ...i, src: i.src.split('/').pop() }));
  writeFileSync(file, JSON.stringify(m, null, 2));
}
console.log('docs/ ready:', readdirSync(out).join(', '));

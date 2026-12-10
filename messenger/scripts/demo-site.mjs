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

const icon = `data:image/svg+xml,${encodeURIComponent(readFileSync(new URL('kimbo/icon.svg', skins), 'utf8'))}`;
const html = readFileSync(new URL('index.html', from), 'utf8')
  .replaceAll('"/skins/', '"skins/')
  .replace('<div id="root"></div>', `<div id="root"><div class="splash"><span class="mark"><img src="${icon}" alt=""></span><span class="wordmark">Kimbo</span></div></div>`);
writeFileSync(new URL('index.html', out), html);
writeFileSync(new URL('.nojekyll', out), '');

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

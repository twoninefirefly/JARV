// Folds the preview build into one self-contained page: dist-demo/kimbo-vorschau.html
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const dir = new URL('../dist-demo/assets/', import.meta.url);
const files = readdirSync(dir);
const read = (ext) => files.filter((f) => f.endsWith(ext)).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
const js = read('.js').replaceAll('</script', '<\\/script');
const css = read('.css').replaceAll('</style', '<\\/style');
if (files.filter((f) => f.endsWith('.js')).length !== 1) throw new Error('expected exactly one script');

// The logo is part of the page itself, so it shows at once, before the app has loaded.
const icon = `data:image/svg+xml,${encodeURIComponent(readFileSync(new URL('../public/skins/kimbo/icon.svg', import.meta.url), 'utf8'))}`;
const page = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>Kimbo</title>
<meta name="claude:search" content="Kimbo, ein privater Messenger, zum Durchklicken mit Beispieldaten. Man blättert durch Chatliste, Lobby mit Aktivitäten, Einzel- und Gruppenchats, Emoji-Auswahl, Einstellungen, App-Sperre und getarnte Mitteilungen. Helle und dunkle Oberfläche im Stil einer Handy-App. Nichts wird gesendet oder gespeichert.">
<style>${css}</style>
</head>
<body>
<div id="root"><div class="splash"><span class="mark"><img src="${icon}" alt=""></span><span class="wordmark">Kimbo</span></div></div>
<script type="module">${js}</script>
</body>
</html>
`;
writeFileSync(new URL('../dist-demo/kimbo-vorschau.html', import.meta.url), page);
console.log(`kimbo-vorschau.html: ${(page.length / 1024).toFixed(0)} KB`);

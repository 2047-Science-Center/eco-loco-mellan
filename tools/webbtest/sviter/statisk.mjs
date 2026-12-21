// STATISK: alla asset-referenser i produktionskoden finns på disk, och inget i produktion pekar in i design/.
// Kräver ingen server/webbläsare. Kända, icke-blockerande luckor listas i KANDA (håll listan kort och daterad).
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = process.env.ECO_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const KANDA = {   // referens → varför den får saknas
  'assets/video/narrativ.mp4': 'valfri narrativfilm (platshållare i spec/assets.json, saknas sedan före 2b0a011)',
  'assets/slutdel/elhierro.png': 'slutdel version B-bild (saknas sedan före 2b0a011)',
};
const files = ['spel.html', 'spelledare.html', 'diag.html', 'spec/assets.json'];
const walk = d => readdirSync(join(ROOT, d)).flatMap(n => { const p = d + '/' + n; return statSync(join(ROOT, p)).isDirectory() ? walk(p) : (/\.(js|json)$/.test(n) ? [p] : []); });
for (const d of ['src', 'spec']) files.push(...walk(d));
const refs = new Map();
const re = /(?:^|["'`(\s=])((?:\.\/|\.\.\/)?(?:assets|design|stickers|src|spec)\/[A-Za-z0-9_\-\/.%åäöÅÄÖ ]+?\.(?:png|jpg|jpeg|svg|mp3|mp4|webm|woff2|json|js|html|css))(?=["'`)\s?#])/g;
const stripComments = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');
for (const f of files) {
  const t = stripComments(readFileSync(join(ROOT, f), 'utf8')); let m;
  while ((m = re.exec(t))) { if (m[1].includes('${')) continue; const p = decodeURIComponent(m[1].replace(/^\.\.?\//, '')); if (!refs.has(p)) refs.set(p, f); }
}
const missing = [...refs].filter(([p]) => !existsSync(join(ROOT, p)));
const designDeps = [...refs].filter(([p]) => p.startsWith('design/'));
const blocking = missing.filter(([p]) => !KANDA[p] && !p.startsWith('design/'));
console.log(`statiska referenser: ${refs.size} · saknas: ${missing.length} (varav kända: ${missing.filter(([p]) => KANDA[p]).length})`);
for (const [p, f] of missing) console.log(`  ${KANDA[p] ? 'känd  ' : 'SAKNAS'} ${p}  (i ${f})${KANDA[p] ? ' — ' + KANDA[p] : ''}`);
for (const [p, f] of designDeps) console.log(`  DESIGN-BEROENDE ${p} (i ${f})`);
// Kartans och byggnadsväljarens bilder: en bild per byggnad + en mark per zon
const man = JSON.parse(readFileSync(join(ROOT, 'spec/assets.json'), 'utf8'));
const ids = new Set(); JSON.stringify(man, (k, v) => { if (k === 'id' && typeof v === 'string') ids.add(v); return v; });
const bygg = readdirSync(join(ROOT, 'assets/bygg')).filter(n => n.endsWith('.png'));
const mark = existsSync(join(ROOT, 'assets/bygg/mark')) ? readdirSync(join(ROOT, 'assets/bygg/mark')).filter(n => n.endsWith('.png')) : [];
console.log(`byggnadsbilder: ${bygg.length} · markbilder: ${mark.length} (${mark.join(', ')})`);
const ok = !blocking.length && !designDeps.length && mark.length >= 4;
console.log(ok ? '✓ STATISK OK' : '✗ STATISK FEL');
process.exit(ok ? 0 : 1);

// Alla sidor laddar utan nekade filer (404/403) efter tillåtelselistan i server/publika-filer.js.
import { openTab, BASE, delay, gmcmd, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
await gmcmd('tilllobby'); await gmcmd('variant', { val: 'mellan' });
for (const [namn, vag] of [['spel', 'spel.html?online=1&lag=aker'], ['spel-lokalt', 'spel.html'], ['spelledare', 'spelledare.html'], ['diag', 'diag.html'], ['trailer', 'trailer.html'], ['film', 'assets/trailer-film/skarm.html']]) {
  const t = await openTab(`${BASE}/${vag}`, namn); await delay(9000);
  if (namn === 'spel') { await gmcmd('tillrunda1'); await delay(15000); }
  const e = t.realErrors(); ok(!t.net.filter(x => /^4\d\d/.test(x) && !/favicon/.test(x)).length && !e.runtime.length, `${namn}: inga nekade filer, inga JS-fel ${[...t.net, ...e.runtime].join(' · ')}`);
  if (OUT) await t.shot(`${OUT}/${namn}.png`); await t.close();
}
await gmcmd('tilllobby'); process.exit(fel ? 1 : 0);

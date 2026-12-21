// Spelledarläget följer versionen: Mellan/Skola med, Flash utan. Ingen knapp i pulten.
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const vanta = async (f, s) => { for (let i = 0; i < s * 5; i++) { if (await f()) return true; await delay(200); } return false; };
const bild = async (t, n) => { if (OUT) await t.shot(`${OUT}/lista-${n}.png`); };
await gmcmd('tilllobby');
const tabs = []; for (const l of ['aker', 'skog', 'tundra', 'stad']) tabs.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
const G = await openTab(`${BASE}/spelledare.html`, 'panel', { w: 1280, h: 800 }); await delay(4000);
const [A] = tabs, ps = s => G.ev(`document.querySelector('${s}')?.textContent.trim()`), klick = (t, s) => t.ev(`document.querySelector('${s}').click()`);
const oppen = (t, id) => t.ev(`!!document.getElementById('${id}')?.classList.contains('open')`);
const start = t => t.ev(`(()=>{const b=document.getElementById('btn-start');return !!b&&getComputedStyle(b).display!=='none'&&getComputedStyle(b).visibility!=='hidden'})()`);

console.log('— versionen styr läget');
ok(!(await G.ev(`!!document.getElementById('gm-switch')`)), 'knappen med/utan spelledare är borta');
for (const [v, med] of [['flash', false], ['mellan', true], ['skola', true], ['flash', false]]) {
  await klick(G, `[data-variant="${v}"]`); await delay(700);
  ok(await start(A) === !med, `${v}: STARTA på bänkarna ${med ? 'dold (spelledaren startar)' : 'syns (utan spelledare)'}`);
}
await gmcmd('spelledare', { on: true }); await delay(300); ok(await start(A), 'gammal pult kan inte slå på spelledare i Flash');

for (const x of [...tabs, G]) { const e = x.realErrors(); ok(!e.runtime.length, `${x.label}: inga JS-fel ${e.runtime.slice(0, 2).join(' | ')}`); }
await gmcmd('tilllobby'); for (const x of [...tabs, G]) await x.close(); process.exit(fel ? 1 : 0);

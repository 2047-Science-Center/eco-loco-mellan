// Flash-hjälprutor: "Klar? Tryck AVSLUTA ÅR" vid 15 s kvar av år 1 · "Tryck på en byggnad" (år 2) försvinner vid tryck var som helst.
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
await gmcmd('tilllobby'); await gmcmd('variant', { val: 'flash' }); await gmcmd('spelledare', { on: false }); await delay(500);
const A = await openTab(`${BASE}/spel.html?online=1&lag=aker`, 'A'); await delay(4000);
await A.ev(`document.getElementById('btn-attract').click()`); await delay(500);
await A.ev(`document.getElementById('btn-start').click()`); await delay(5000); await gmcmd('trailerSkip');
const ruta = () => A.ev(`(() => { const b = document.getElementById('tutbox'); return getComputedStyle(b).display === 'none' ? '' : document.getElementById('tut-txt').innerText.replace(/\\s+/g, ' '); })()`);
const tryck = () => A.ev(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
const vantaRuta = async (re, s, rora) => { for (let i = 0; i < s * 4; i++) { if (re.test(await ruta())) return true; if (rora && i % 24 === 0) await tryck(); await delay(250); } return false; };
(async () => { for (let i = 0; i < 80; i++) { await delay(1000); if (await A.ev(`document.getElementById('ov-ready').classList.contains('open')`)) { await delay(1200); await A.ev(`document.getElementById('btn-ready').click()`); return; } } })();
// Popup ovanpå hjälprutan: den syns överst, tar trycken, och rutan finns kvar (samma text) när popupen stängs.
ok(await vantaRuta(/Bygg en byggnad/, 110, true), 'år 1: "Bygg en byggnad"');
const mitt = () => A.ev(`(() => { const r = document.getElementById('tutbox').getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return (e.closest('.overlay')?.id || e.closest('#tutbox')?.id || e.id); })()`);
const klick = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await A.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
for (const id of ['ov-trade', 'ov-tradein']) {
  await A.ev(`document.getElementById('${id}').classList.add('open')`); await delay(300);
  ok(await mitt() === id, `${id} ligger ovanpå hjälprutan (överst: ${await mitt()})`);
  if (OUT) await A.shot(`${OUT}/popup-over-${id}.png`);
  await A.ev(`document.getElementById('${id}').classList.remove('open')`); await delay(300);
  ok(await mitt() === 'tutbox' && /Bygg en byggnad/.test(await ruta()), 'stängd → rutan står kvar med samma text');
}
await klick(960, 250); await delay(400); ok(/Bygg en byggnad/.test(await ruta()), 'tryck någonstans på skärmen byter inte ruta');
ok(await vantaRuta(/AVSLUTA/, 160, true), `"${await ruta()}"`);
const tid = await A.ev(`document.getElementById('timertxt').textContent`); ok(/^0:1[345]$/.test(tid), `visas vid ${tid} kvar, år ${(await serverState()).state?.round}`);
if (OUT) await A.shot(`${OUT}/avsluta.png`);
// Ingen bygger och ingen trycker: rutan är borta så fort byggtiden är slut, och ingen ruta syns i prisceremonin.
let underCer = '', sag = false;
for (let i = 0; i < 160; i++) { const c = await A.ev(`['ov-award','ov-dilemma','ov-result'].find(i => document.getElementById(i)?.classList.contains('open')) || ''`); const t = await ruta();
  if (c === 'ov-award') { sag = true; if (t) underCer = t; } if (c === 'ov-dilemma') break; await delay(250); }
ok(sag && !underCer, `ingen hjälpruta under prisceremonin${underCer ? ': ' + underCer : ''}`);
ok(await vantaRuta(/Tryck på en byggnad/, 120), `år 2: "${await ruta()}"`);
await tryck(); await delay(500); ok(!/byggnad/.test(await ruta()), 'försvinner när man trycker på skärmen');
await gmcmd('tilllobby'); const e = A.realErrors(); ok(!e.runtime.length && !e.consoleErr.length, 'inga JS-fel'); await A.close();
process.exit(fel ? 1 : 0);

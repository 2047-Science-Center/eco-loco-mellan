// BYTE: ett lag har inte råd → stor ruta på båda skärmarna, bytesrutan stängs · byggtiden slut → alla popuper stängs.
import { openTab, BASE, delay, gmcmd, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const oppen = (t, id) => t.ev(`!!document.getElementById('${id}')?.classList.contains('open')`);
const klick = (t, id) => t.ev(`document.getElementById('${id}').click()`);
const vanta = async (f, s) => { for (let i = 0; i < s * 5; i++) { if (await f()) return true; await delay(200); } return false; };
for (const variant of ['flash', 'mellan']) {
  console.log(`  — ${variant}`);
  await gmcmd('tilllobby'); await gmcmd('variant', { val: variant }); await gmcmd('spelledare', { on: false }); await delay(500);
  const A = await openTab(`${BASE}/spel.html?online=1&lag=aker`, 'A'), B = await openTab(`${BASE}/spel.html?online=1&lag=skog`, 'B'); await delay(5000);
  await gmcmd('tillrunda1'); await vanta(() => A.ev(`document.getElementById('roundnum').textContent === '1' && !document.querySelector('.overlay.open')`), 20); await delay(1500);
  const fraga = async () => { await klick(A, 'btn-trade'); await delay(300); await A.ev(`document.querySelector('#partners [data-p=skog]').click(); for (let i = 0; i < 90; i++) document.getElementById('get-plus').click(); document.getElementById('btn-trade-go').click()`); };
  await fraga(); ok(await vanta(() => oppen(B, 'ov-tradein'), 5), 'förfrågan kommer fram');
  await klick(B, 'btn-tradein-ja'); await delay(700);
  const txt = t => t.ev(`document.getElementById('ov-traderes').classList.contains('open') ? document.getElementById('traderes-card').innerText.trim() : ''`);
  const ta = await txt(A), tb = await txt(B);
  ok(ta === 'BJÖRNEN HAR INTE RÅD' && tb === 'DU HAR INTE RÅD', `frågaren ser "${ta}", den andra "${tb}"`);
  if (OUT) { await A.shot(`${OUT}/byte-${variant}-A.png`); await B.shot(`${OUT}/byte-${variant}-B.png`); }
  ok(!await oppen(A, 'ov-trade'), 'bytesrutan stängdes');
  await delay(3200); ok(!await oppen(A, 'ov-traderes') && !await oppen(B, 'ov-traderes'), 'meddelandet försvinner själv');
  await fraga(); await vanta(() => oppen(B, 'ov-tradein'), 5);
  await klick(A, 'btn-end'); await klick(B, 'btn-end'); await delay(1500);
  ok(!await oppen(A, 'ov-trade') && !await oppen(A, 'ov-traderes') && !await oppen(B, 'ov-tradein'), 'byggtiden slut → rutorna stängs på båda');
  for (const t of [A, B]) { const e = t.realErrors(); ok(!e.runtime.length && !e.consoleErr.length, `${t.label}: inga JS-fel`); await t.close(); }
}
await gmcmd('tilllobby'); process.exit(fel ? 1 : 0);

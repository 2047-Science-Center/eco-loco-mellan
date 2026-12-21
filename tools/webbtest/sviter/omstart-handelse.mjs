// OMSTART mitt i en händelse: det gamla partiets popup får inte följa med in i nästa parti eller stänga rutor där.
import { openWithScript, BASE, delay, gmcmd, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const oppen = (t, id) => t.ev(`!!document.getElementById('${id}')?.classList.contains('open')`);
const klick = (t, id) => t.ev(`document.getElementById('${id}').click()`);
const vanta = async (f, s) => { for (let i = 0; i < s * 10; i++) { if (await f()) return true; await delay(100); } return false; };
const txt = t => t.ev(`document.getElementById('ov-traderes').classList.contains('open') ? document.getElementById('traderes-card').innerText.replace(/\\s+/g, ' ').trim() : ''`);
const rad = t => t.ev(`document.getElementById('toasts').innerText.trim()`);
const HOOK = `(() => { const W = window.WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); window.__ws = this; } }; })();`;
await gmcmd('tilllobby'); await gmcmd('variant', { val: 'mellan' }); await gmcmd('spelledare', { on: true }); await delay(500);
const T = []; for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openWithScript(`${BASE}/spel.html?online=1&lag=${l}`, l, HOOK));
const [A, B, C, D] = T; await delay(5000); await gmcmd('tillrunda1'); await delay(6000);
const fraga = async (t, extra = '') => { await klick(t, 'btn-trade'); await delay(250); await t.ev(`document.querySelector('#partners [data-p=skog]').click(); ${extra}; document.getElementById('btn-trade-go').click()`); await vanta(() => oppen(B, 'ov-tradein'), 4); };
const stor = async (t, re, namn) => { ok(await vanta(async () => re.test(await txt(t)), 5), `stor · ${t.label}: "${await txt(t)}"`); await delay(500); await t.shot(`${OUT}/${namn}.png`); };
const liten = async (t, re, namn) => { ok(await vanta(async () => re.test(await rad(t)), 6), `liten · ${t.label}: "${await rad(t)}"`); await t.shot(`${OUT}/${namn}.png`); };
const paus = () => delay(4500);
const logga = `(() => { window.__l = []; const t0 = Date.now(); new MutationObserver(() => window.__l.push(((Date.now()-t0)/1000).toFixed(1) + ' ' + document.getElementById('ov-tradein').className)).observe(document.getElementById('ov-tradein'), { attributes: true }); })()`;
await B.ev(logga);
await fraga(A); await delay(27000); ok(await vanta(async () => /gick ut/.test(await B.ev(`document.getElementById('toasts').innerText`)), 6), 'vanligt parti: raden "gick ut"'); await delay(400); await B.shot(`${OUT}/forsent.png`); console.log(await B.ev('window.__l.join(" | ")')); await paus();
for (const [namn, ms] of [['under ljudet', 1500], ['medan rutan visas', 5000]]) {
  await gmcmd('tilllobby'); await delay(2500); await gmcmd('tillrunda1'); await delay(6000); await gmcmd('gmEvent', { id: 'gm_braskord' }); await delay(ms);
  if (ms > 3000) ok(await oppen(B, 'ov-event'), 'händelserutan visas'); await gmcmd('tilllobby'); await delay(2500); await gmcmd('tillrunda1'); await delay(5000);
  ok(!await oppen(B, 'ov-event') && await B.ev(`document.getElementById('roundnum').textContent`) === '1', `omstart ${namn}: nytt parti, ingen gammal händelse`);
  await fraga(A); await delay(27000); ok(await vanta(async () => /gick ut/.test(await B.ev(`document.getElementById('toasts').innerText`)), 6), 'förfrågan ligger kvar hela tiden → raden "gick ut"');
}
for (const t of T) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime[0] || ''}`); await t.close(); }
await gmcmd('tilllobby'); process.exit(fel ? 1 : 0);

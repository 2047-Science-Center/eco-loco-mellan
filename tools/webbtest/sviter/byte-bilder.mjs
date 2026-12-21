// BILDER av alla bytesmeddelanden (stora rutor + små textrader) från riktiga förlopp.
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
await fraga(A); await delay(400); await A.shot(`${OUT}/0-vantar.png`); await B.shot(`${OUT}/0-forfragan.png`);
await fraga(C); await stor(C, /UPPTAGEN/, 'upptagen'); await klick(A, 'btn-trade-cancel2'); await stor(B, /ÅNGRADE/, 'angrade'); await paus();
await fraga(A, `for (let i = 0; i < 90; i++) document.getElementById('get-plus').click()`); await klick(B, 'btn-tradein-ja'); await stor(A, /BJÖRNEN HAR INTE RÅD/, 'rad-andra'); await B.shot(`${OUT}/rad-du.png`); await paus();
await fraga(A); await klick(B, 'btn-tradein-ja'); await stor(A, /BYTT/, 'bytt'); await liten(D, /bytte/, 'l-bytte'); await paus();
await fraga(A); await klick(B, 'btn-tradein-nej'); await stor(A, /NEJ TACK/, 'nej'); await paus();
await gmcmd('tilllobby'); await delay(2500); await gmcmd('tillrunda1'); await delay(6000);
await fraga(A); await gmcmd('gmEvent', { id: (await import('../../../spec/content/gm-events.js').then(m => Object.values(m).find(Array.isArray)))[0].id }); await stor(A, /AVBRÖTS/, 'avbrots'); ok(/AVBRÖTS/.test(await txt(B)), 'båda ser det vid en händelse');
await gmcmd('tilllobby'); await delay(2500); await gmcmd('tillrunda1'); await delay(6000);
await fraga(A); await delay(28500); await stor(A, /SVARADE INTE/, 'svar'); await B.shot(`${OUT}/forsent.png`); ok(/FÖR SENT/.test(await txt(B)), 'B: FÖR SENT'); await paus();
await fraga(A); await A.ev(`window.__ws.close()`); await stor(A, /INGEN KONTAKT/, 'ingenkontakt'); await B.shot(`${OUT}/inteansluten.png`); ok(/OXEN ÄR INTE ANSLUTEN/.test(await txt(B)), `B: "${await txt(B)}"`); await liten(D, /tappade kontakten/, 'l-tappade'); await delay(6000);
await fraga(A); for (const t of T) await klick(t, 'btn-end'); await Promise.all([liten(A, /hann inte med/, 'l-tid')]); ok(/hann inte med/.test(await rad(B)), 'B: samma textrad'); ok(!await oppen(A, 'ov-trade') && !await oppen(B, 'ov-tradein'), 'rutorna stängda');
for (const t of T) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime[0] || ''}`); await t.close(); }
await gmcmd('tilllobby'); process.exit(fel ? 1 : 0);

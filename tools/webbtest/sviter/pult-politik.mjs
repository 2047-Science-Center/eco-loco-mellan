// Pultens ruta 3 under politiken: vem som har ordet → förslaget direkt när laget tryckt → rösterna medan de kommer → resultatet. Ingen "Säg"-text.
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const vanta = async (f, s) => { for (let i = 0; i < s * 5; i++) { if (await f()) return true; await delay(200); } return false; };
const LAG = ['aker', 'skog', 'tundra', 'stad'], st = async () => (await serverState()).state;
await gmcmd('tilllobby'); await gmcmd('variant', { val: 'mellan' });
const tabs = []; for (const l of LAG) tabs.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
let G = await openTab(`${BASE}/spelledare.html`, 'panel', { w: 1280, h: 800 }); await delay(4000);
const ps = async s => ((await G.ev(`document.querySelector('${s}')?.textContent`)) || '').replace(/\s+/g, ' ').trim();
const roster = () => G.ev(`[...document.querySelectorAll('#vinnare .roster div')].filter(d=>!d.querySelector('.tom')).length`);
await gmcmd('tillrunda1'); await vanta(async () => (await st())?.round === 1, 8); await delay(2500);
// minst ett bygge per lag, annars finns inget pris att dela ut och politiken börjar direkt
for (const t of tabs) { for (let i = 0; i < 2; i++) { await t.ev(`(document.querySelector('#cards .card[data-tier="standard"] .kop, #cards .card[data-tier="standard"] button') || document.querySelector('#cards .card[data-tier="standard"]'))?.click()`); await delay(400); } }
console.log('  byggen:', JSON.stringify((await st()).teams.map(t => t._builtThisYear)));
for (const t of tabs) await t.ev(`document.getElementById('btn-end').click()`);
ok(await vanta(async () => /FÖRSTA PRISET/.test(await ps('#award-btn')), 40), 'prisutdelningen väntar på spelledaren');
let sista = ''; for (let i = 0; i < 6 && !(await st()).orad; i++) { sista = await ps('#award-btn'); await G.ev(`document.getElementById('award-btn').click()`); await delay(1500); }
ok(/POLITISKT BESLUT/.test(sista), `sista knappen: ${sista}`);
ok(await vanta(async () => /Har ordet/.test(await ps('#vinnare')), 3), `ruta 3: ${await ps('#vinnare')}`);
ok(await G.ev(`getComputedStyle(document.getElementById('award-btn')).display`) === 'none', 'NÄSTA PRIS syns inte under politiken');
ok(!/Säg/.test(await ps('#nu-txt')), `gula raden: ${await ps('#nu-txt')}`);
const S = await st(), P = tabs[LAG.indexOf(S.powerTeam)];
await vanta(() => P.ev(`document.getElementById('ov-choose').classList.contains('open')`), 15);
await P.ev(`document.querySelector('#proplist .propchoice').click()`); await delay(200); await P.ev(`document.getElementById('btn-choose-ok')?.click()`);
const t0 = Date.now(); ok(await vanta(async () => /föreslår/.test(await ps('#vinnare')), 3), `förslaget syns direkt (${Date.now() - t0} ms): ${await ps('#vinnare')}`);
ok(await roster() === 1, 'bara förslagsläggarens röst syns'); const andra = tabs.filter(t => t !== P); await delay(1500);
await andra[0].ev(`document.getElementById('btn-ja').click()`); ok(await vanta(async () => await roster() === 2, 2), 'andra rösten syns direkt');
await G.ev('location.reload()'); await delay(3000); ok(await roster() === 2 && !/Säg/.test(await ps('#nu-txt')), 'pulten laddas om mitt i: samma läge');
if (OUT) await G.shot(`${OUT}/pult-politik.png`);
for (const t of andra.slice(1)) { await t.ev(`document.getElementById('btn-nej').click()`); await delay(200); }
ok(await vanta(async () => /Gick igenom|Föll/.test(await ps('#vinnare')), 3), `resultat: ${await ps('#vinnare')}`);
ok(await vanta(async () => await ps('#pris-h2') === 'Prisutdelning', 12), 'sedan tillbaka till Prisutdelning');
for (const t of [...tabs, G]) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime.slice(0, 2).join(' | ')}`); }
await gmcmd('tilllobby'); for (const t of [...tabs, G]) await t.close(); process.exit(fel ? 1 : 0);

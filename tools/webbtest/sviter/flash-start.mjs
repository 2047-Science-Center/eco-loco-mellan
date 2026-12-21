// FLASH-START utan spelledare: varje bänk trycker STARTA → väntskärm direkt → alla tryckt → film, uppdrag, nedräkning, år 1 utan fler tryck.
// Andra varvet: en bänk trycker aldrig → ingen bot, filmen väntar.
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const oppen = (t, id) => t.ev(`!!document.getElementById('${id}')?.classList.contains('open')`);
const vanta = async (f, s) => { for (let i = 0; i < s * 2; i++) { if (await f()) return true; await delay(500); } return false; };
const starta = t => t.ev(`document.getElementById('btn-start').click()`);
await gmcmd('tilllobby'); await gmcmd('variant', { val: 'flash' }); await gmcmd('spelledare', { on: false }); await delay(500);
const A = await openTab(`${BASE}/spel.html?online=1&lag=aker`, 'A'), B = await openTab(`${BASE}/spel.html?online=1&lag=skog`, 'B');
await delay(4000);
await A.ev(`document.getElementById('btn-attract').click()`); await delay(500);
ok(await A.ev(`document.getElementById('lobby-ar').textContent`) === '4', 'lobbyn säger 4 år');
await starta(A); await delay(1500);
const txt = await A.ev(`document.getElementById('cd-lbl').textContent + ' · ' + document.getElementById('cd-sub').textContent`);
ok(await oppen(A, 'ov-countdown') && /LAG BEHÖVS.*1\/2 lag redo$/.test(txt), `väntskärm direkt efter STARTA: "${txt}"`);
if (OUT) await A.shot(`${OUT}/flash-start-vantar.png`);
ok(await oppen(B, 'ov-attract') && !await oppen(B, 'ov-countdown'), 'andra bänken står kvar på startskärmen');
await B.ev(`document.getElementById('btn-attract').click()`); await delay(500);
if (OUT) await B.shot(`${OUT}/flash-start-lobby.png`);
ok(!await oppen(A, 'ov-trailer'), 'filmen väntar tills alla tryckt');
await starta(B);
ok(await vanta(async () => await oppen(A, 'ov-trailer') && await oppen(B, 'ov-trailer'), 5), 'alla tryckt → filmen startar direkt på båda');
ok(!await oppen(A, 'ov-countdown'), 'väntskärmen är borta');
// Riktiga klick mitt på skärmen genom film och uppdrag: inget får gå att trycka förbi.
const klick = async t => { const p = { x: +await t.ev('innerWidth') / 2, y: +await t.ev('innerHeight') / 2 }; for (const type of ['mousePressed', 'mouseReleased']) await t.cmd('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 }); };
for (let i = 0; i < 5; i++) { await klick(A); await delay(700); }
ok(await oppen(A, 'ov-trailer') && await oppen(B, 'ov-trailer'), 'klick under filmen gör inget');
await gmcmd('trailerSkip');
ok(await vanta(() => oppen(A, 'ov-intro'), 10), 'uppdraget startar');
const t0 = Date.now(); while (!await oppen(A, 'ov-ready') && Date.now() - t0 < 60000) { await klick(A); await delay(900); }
const sek = (Date.now() - t0) / 1000; ok(sek > 33 && sek < 45, `klick varje sekund under uppdraget gör inget (ÄR DU REDO? efter ${sek.toFixed(0)} s)`);
ok(await vanta(() => oppen(A, 'ov-ready'), 60) && await vanta(() => oppen(B, 'ov-ready'), 10), 'ÄR DU REDO? på båda');
await delay(1500); await A.ev(`document.getElementById('btn-ready').click()`); await delay(50000);
const v2 = await A.ev(`document.getElementById('cd-lbl').textContent + ' · ' + document.getElementById('cd-sub').textContent`);
ok(await oppen(B, 'ov-ready') && (await serverState()).phase === 'tutorial' && /1\/2/.test(v2), `väntar på B i 50 s: "${v2}"`);
if (OUT) await A.shot(`${OUT}/flash-redo-vantar.png`);
await B.ev(`document.getElementById('btn-ready').click()`);
ok(await vanta(async () => (await serverState()).phase === 'spel', 20), 'alla tryckt JA, KÖR! → nedräkning → år 1');
ok((await serverState()).claims?.skog !== 'bot' && !await oppen(B, 'ov-bot'), 'ingen blev bot på vägen');
await gmcmd('tilllobby'); await delay(1500);
await starta(A); await delay(55000);
ok(!await oppen(A, 'ov-trailer') && (await serverState()).claims?.skog === 'human', 'en bänk trycker inte på 55 s → ingen bot, filmen väntar');
await gmcmd('tilllobby'); await delay(500);
for (const t of [A, B]) { const e = t.realErrors(); ok(!e.runtime.length && !e.consoleErr.length, `${t.label}: inga JS-fel`); await t.close(); }
process.exit(fel ? 1 : 0);

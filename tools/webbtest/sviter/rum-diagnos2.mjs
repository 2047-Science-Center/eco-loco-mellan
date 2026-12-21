// Mellan: spelledarens dilemma i olika lägen → hamnar skärmen i kontrollrummet efteråt?  node kor.mjs "rum-diagnos2 <a|b|c|d>"
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
const FALL = process.argv[2] || 'a', T = [];
const st = async () => { for (;;) { const r = await Promise.race([serverState().catch(() => null), delay(2000)]); if (r?.state) return r.state; } };   // serverState kan missa svaret → försök igen
const snap = t => t.ev(`JSON.stringify({rum:document.getElementById('room-bg').classList.contains('on'),opp:[...document.querySelectorAll('.overlay.open')].map(x=>x.id).join()})`);
const avsluta = t => t.ev(`document.getElementById('btn-end').click()`);
const rosta = () => Promise.all(T.map(t => t.ev(`document.querySelector('#ov-dilemma.open .dchoice')?.click()`)));
const vanta = async (f, s) => { for (let i = 0; i < s * 4; i++) { if (await f()) return true; await delay(250); } return false; };
async function folj(s, vid = {}) { let sist = ''; const gjort = new Set(), t0 = Date.now(); while (Date.now() - t0 < s * 1000) { const nu = (Date.now() - t0) / 1000; for (const k of Object.keys(vid)) if (nu > +k && !gjort.has(k)) { gjort.add(k); await vid[k](); }
  const q = await st(), j = `${await snap(T[0])} år ${q.round} orad ${q.orad}`; if (j !== sist) { console.log(`    ${nu.toFixed(1)}s ${j}`); sist = j; } await delay(250); } }
try {
  await gmcmd('tilllobby'); await gmcmd('variant', { val: 'mellan' }); await gmcmd('gm', { on: true }); await delay(500);
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l)); await delay(3000); await gmcmd('tillrunda1'); await delay(9000);
  const d = (await st()).dilemmaKatalog.map(x => x.id), start = i => gmcmd('gmDecision', { id: d[i], kind: 'dilemma' });
  if (FALL === 'a') {   // år 2, mitt i bygget
    for (const t of T) await avsluta(t); const ok = await vanta(async () => { const q = await st(); if (q.round === 1 && !q.orad) await gmcmd('award_next'); await T[0].ev(`0`); return q.round === 2 && !q.orad && !JSON.parse(await snap(T[0])).rum; }, 100);
    console.log('  a) år 2 nått:', ok); await delay(8000); await start(0); await folj(45, { 9: rosta });
  }
  if (FALL === 'b') { console.log('  b) alla trycker AVSLUTA ÅR inom 3 s efter att dilemmat startats (innan rutan syns)'); await start(0); await delay(600); for (const t of T) await avsluta(t); await folj(45, { 9: rosta }); }
  if (FALL === 'c') { console.log('  c) tre lag har redan avslutat året, det fjärde bygger'); for (const t of T.slice(1)) await avsluta(t); await delay(1000); await start(0); await folj(40, { 9: rosta }); }
  if (FALL === 'd') { console.log('  d) dilemmat startas under prisutdelningen'); for (const t of T) await avsluta(t); await delay(5000); await start(0); await folj(45, { 9: rosta }); }
  if (OUT) await T[0].shot(`${OUT}/rum-${FALL}.png`);
} finally { await gmcmd('gm', { on: false }).catch(() => {}); for (const t of T) await t.close().catch(() => {}); }
process.exit(0);

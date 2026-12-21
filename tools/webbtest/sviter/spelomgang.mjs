// SPELOMGÅNG: en hel (eller avkortad) omgång med flera klienter mot samma testserver.
//   node sviter/spelomgang.mjs <flash|mellan|skola> <utan|med> <normal|tillrunda1> [maxRundor=99] [tidsgräns-min=25]
// Klienter: A = Åker (spelare, bygger 2/år i Mellan/Skola + byter), B = Skog (spelare, grönt), C = åskådare,
// G = spelledarpanelen, D = åskådare som ansluter sent (år 2). B laddas om under år 3.
// Start: utan spelledare = spelaren trycker STARTA (15 s startfönster) · med = GM "STARTA SPELET" ·
//        tillrunda1 = GM "HOPPA DIREKT TILL RUNDA 1". Med spelledare stegas prisutdelningen med award_next
//        och slutdelen startas/stegas av GM efter kröningen. Introfilmen hoppas över efter 5 s (testtid).
// Kontroller: introfilm startar · runda 1 nås · efter varje runda har ALLA klienter identiska byggnader
//   (antal, x/y/bredd/bild, lagerordning) = serverns team.slots · sen anslutning + omladdning ger samma bild ·
//   spelslut/kröning (om omgången körs klart) · omstart till lobbyn · 0 JS-fel, 0 console.error, 0 HTTP-fel.
import { openTab, openWithScript, BASE, OUT as OUTENV, delay, gmcmd, serverState, benign } from '../lib/cdp.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
const [variant = 'flash', sl = 'utan', start = 'normal', maxRounds = '99', minutes = '25'] = process.argv.slice(2);
const MED = sl === 'med', DEADLINE = Date.now() + (+minutes) * 60000, FULL = +maxRounds >= 99;
const AP = readFileSync(new URL('../lib/autospelare.js', import.meta.url), 'utf8');
const DIR = (OUTENV || tmpdir() + '/eco-webbtest'); mkdirSync(DIR, { recursive: true });
const OUT = `${DIR}/spelomgang-${variant}-${sl}-${start}`;
const R = { variant, spelledare: MED, start, milestones: {}, consistency: [], notes: [], errors: {}, fel: [] };
const note = s => { R.notes.push(s); console.log('  ·', s); };
const fail = s => { R.fel.push(s); console.log('  ✗', s); };
const player = (label, url, cfg) => openWithScript(url, label, `window.__APCFG=${JSON.stringify(cfg)};\n${AP}`);

const SNAP = `JSON.stringify((() => { const L=document.querySelector('#map svg g[data-building]')?.parentNode; if(!L) return {n:0,ord:[],pos:{}};
  const gs=[...L.children].filter(g=>g.hasAttribute('data-building')); const pos={};
  for (const g of gs){ const im=g.querySelector('image'); pos[g.getAttribute('data-building')]=[(+im.getAttribute('x')).toFixed(2),(+im.getAttribute('y')).toFixed(2),(+im.getAttribute('width')).toFixed(2),(im.getAttribute('href')||'').split('/').pop()].join(' '); }
  return { n: gs.length, ord: gs.map(g=>g.getAttribute('data-building')), pos }; })())`;
async function snap(t) { const s = await t.ev(SNAP); try { return JSON.parse(s); } catch { return { n: -1, err: String(s && s.__err || s) }; } }
async function compare(tag, tabs, retry = true) {
  if (retry) {   // ett bygge kan vara på väg mellan mätningarna → mät om efter 3 s innan det räknas som fel
    const pre = []; for (const t of tabs) pre.push((await snap(t)).n);
    const st0 = await serverState(); const tot0 = st0?.state ? st0.state.teams.reduce((s, t) => s + t.slots.length, 0) : null;
    if (pre.some(n => n !== pre[0]) || (tot0 != null && pre[0] !== tot0)) await delay(3000);
  }
  const st = await serverState(); const slots = st && st.state ? Object.fromEntries(st.state.teams.map(t => [t.id, t.slots.length])) : null;
  const total = slots ? Object.values(slots).reduce((a, b) => a + b, 0) : null;
  const sn = []; for (const t of tabs) sn.push([t.label, await snap(t)]);
  const ref = sn[0][1]; const diffs = [];
  for (const [lab, s] of sn.slice(1)) {
    if (s.n !== ref.n) diffs.push(`${lab}: ${s.n} byggnader vs ${sn[0][0]} ${ref.n}`);
    else { for (const k of Object.keys(ref.pos)) if (ref.pos[k] !== s.pos[k]) { diffs.push(`${lab}: ${k} ${s.pos[k]} ≠ ${ref.pos[k]}`); break; }
      if (JSON.stringify(ref.ord) !== JSON.stringify(s.ord)) diffs.push(`${lab}: lagerordning skiljer`); }
  }
  if (total != null && ref.n !== total) diffs.push(`DOM ${ref.n} ≠ server team.slots ${total}`);
  const ok = !diffs.length;
  R.consistency.push({ tag, klienter: sn.map(([l, s]) => `${l}:${s.n}`).join(' '), serverSlots: slots, ok, diffs });
  console.log(`  ⇄ ${tag}: ${sn.map(([l, s]) => `${l}:${s.n}`).join(' ')} · server ${total} ${ok ? '✓ identiska' : '✗ ' + diffs.join(' | ')}`);
  if (!ok) R.fel.push(`${tag}: ${diffs.join(' | ')}`);
}
const apState = async t => { const s = await t.ev('JSON.stringify(window.__AP||{})'); try { return JSON.parse(s); } catch { return {}; } };

console.log(`=== ${variant.toUpperCase()} · ${MED ? 'MED' : 'UTAN'} spelledare · start=${start}${FULL ? '' : ` · max ${maxRounds} rundor`} ===`);
await gmcmd('tilllobby'); await delay(1200);
await gmcmd('variant', { val: variant });
await gmcmd('spelledare', { on: MED }); await delay(500);
const A = await player('A-aker', `${BASE}/spel.html?online=1&lag=aker`, { player: true, buildsPerRound: variant === 'flash' ? 1 : 2, trade: true });
const B = await player('B-skog', `${BASE}/spel.html?online=1&lag=skog`, { player: true, buildsPerRound: 2 });
const C = await player('C-åskådare', `${BASE}/spel.html?online=1`, { player: false });
const G = await openTab(`${BASE}/spelledare.html`, 'G-spelledare');
const tabs = [A, B, C, G]; await delay(5000);
await C.ev(`document.getElementById('btn-attract')?.click()`);
const v0 = await serverState(); note(`lobby: variant=${v0?.variant?.selected} läge=${v0?.variant?.mode}`);
if (v0?.variant?.selected !== variant) fail(`servern valde inte ${variant}`);
if (start === 'tillrunda1') { await gmcmd('tillrunda1'); note('GM: HOPPA DIREKT TILL RUNDA 1'); }
else if (MED) { await gmcmd('startspel'); note('GM: STARTA SPELET'); }
else { const r = await A.ev(`(()=>{const b=document.getElementById('btn-start'); if(b && b.offsetParent!==null){b.click(); return 'klick';} return 'osynlig';})()`); note(`spelare A: STARTA (${r})`); if (variant === 'flash') await B.ev(`document.getElementById('btn-attract')?.click(); document.getElementById('btn-start').click()`); if (r !== 'klick') fail('STARTA-knappen syns inte'); }
if (start !== 'tillrunda1') {
  let tr = false; for (let i = 0; i < 40 && !tr; i++) { await delay(1000); tr = await A.ev(`!!document.getElementById('ov-trailer')?.classList.contains('open')`); }
  R.milestones.trailer = tr; note(`introfilm ${tr ? 'startade' : 'STARTADE INTE'}`); if (!tr) fail('introfilmen startade inte');
  await delay(5000); await gmcmd('trailerSkip');
}
let r1 = false; for (let i = 0; i < 150 && !r1; i++) { await delay(2000); const s = await apState(A); r1 = !!(s.seen && s.seen.byggfas); if (Date.now() > DEADLINE) break; }
const a0 = await apState(A);
R.milestones.onboardingA = a0.log; R.milestones.tutorialTexterA = a0.tutTexts;
note(`A onboarding: ${(a0.log || []).filter(x => !/byggfas|AP-fel/.test(x)).join(' → ') || '–'}`);
if ((a0.tutTexts || []).length) note(`tutorial-rutor A (${a0.tutTexts.length}): ${a0.tutTexts.slice(0, 8).join(' | ')}…`);
if (!r1) fail('nådde aldrig runda 1');
let lastRound = '', lateJoin = null, reloaded = false, gameEnd = false, lastAward = 0, stoppad = false;
while (r1 && Date.now() < DEADLINE) {
  await delay(2500);
  if (MED && Date.now() - lastAward > 3000) { await gmcmd('award_next'); lastAward = Date.now(); }
  const rn = await A.ev(`document.getElementById('roundnum')?.textContent||''`);
  const a = await apState(A);
  if (a.seen && a.seen.slut) gameEnd = true;
  if (rn && rn !== lastRound) {
    if (lastRound) await compare(`efter runda ${lastRound}`, [A, B, C, ...(lateJoin ? [lateJoin] : [])]);
    lastRound = rn; console.log(`  ▶ runda ${rn}`);
    if (rn === '2' && !lateJoin) { lateJoin = await player('D-sen', `${BASE}/spel.html?online=1`, { player: false }); tabs.push(lateJoin); await delay(9000); await compare('sen anslutning (D)', [A, B, C, lateJoin]); }
    if (rn === '3' && !reloaded) { reloaded = true; await B.cmd('Page.reload'); await delay(10000); await compare('efter omladdning av B', [A, B, C, ...(lateJoin ? [lateJoin] : [])]); }
    if (+rn > +maxRounds) { note(`stoppar efter ${maxRounds} rundor (avkortad omgång)`); stoppad = true; break; }
  }
  if (gameEnd) break;
}
R.milestones.sistaRunda = lastRound;
if (gameEnd) {
  await delay(6000);
  const a = await apState(A); R.milestones.slut = true; R.milestones.kroning = !!(a.seen && a.seen.kroning);
  note(`SPELSLUT nått · kröning ${R.milestones.kroning ? 'visades' : 'syntes inte'}`);
  await compare('vid spelslut', [A, B, C, ...(lateJoin ? [lateJoin] : [])]);
  await A.shot(OUT + '-slut.png');
  const kn = await A.ev(`document.getElementById('kr-knapp')?.textContent||''`);
  note(`slutrutans knapp: "${kn || 'ingen'}" (förväntat ${MED ? 'ingen — spelledaren leder' : 'SPELA IGEN'})`);
  if (MED === !!kn) fail('slutrutans knapp stämmer inte med spelledarläget');
  if (!MED) {   // RIKTIGT musklick (inte .click()) → avslöjar om något osynligt ligger ovanpå knappen
    await delay(4500);
    const tryck = async t => { const p = JSON.parse(await t.ev(`(()=>{const r=document.getElementById('kr-knapp').getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`));
      for (const type of ['mousePressed', 'mouseReleased']) await t.cmd('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 }); };
    await tryck(A); await delay(1500);
    if (variant === 'flash') {
      const v = await A.ev(`document.getElementById('ov-countdown').classList.contains('startvanta') ? document.getElementById('cd-lbl').textContent + ' · ' + document.getElementById('cd-sub').innerText.replace(/\\s+/g,' ') : ''`);
      note(`A tryckte SPELA IGEN: "${v}"`); if (!/1\/2/.test(v)) fail('väntskärmen kom inte efter SPELA IGEN');
      await A.shot(OUT + '-igen-vantar.png');
      if (!await B.ev(`!!document.getElementById('kr-knapp')`)) fail('B tappade sin slutruta');
      await tryck(B); await delay(13000);
    }
  }
  else {
    await gmcmd('slutdel_start'); await delay(4000);
    let steg = 0; for (let i = 0; i < 14; i++) { const s = await serverState(); if (s?.phase !== 'slutdel') break; steg++; await gmcmd('slutdel_next'); await delay(3000); }
    note(`slutdel: ${steg} steg stegade av GM`); if (!steg) fail('slutdelen startade inte');
    await gmcmd('tilllobby'); note('omstart via GM: TILL LOBBYN');
  }
  await delay(9000);
  const st = await serverState();
  const lobby = await A.ev(`!!(document.getElementById('ov-start')?.classList.contains('open') || document.getElementById('ov-attract')?.classList.contains('open'))`);
  note(`efter omstart: lobby/attract på A = ${lobby} · serverfas ${st?.phase}`);
  if (!lobby && MED) fail('skärmen kom inte tillbaka till lobbyn/attract');
  else if (!MED) {   // SPELA IGEN (vinst som förlust) → rakt in i år 1 på ALLA skärmar, utan film
    if (st?.phase !== 'spel' || st?.state?.over || st?.state?.round !== 1) fail(`SPELA IGEN startade inte år 1 (fas ${st?.phase}, år ${st?.state?.round})`);
    for (const t of [A, B, C]) if (await t.ev(`['ov-kroning','ov-slut','ov-trailer','ov-intro'].some(i => document.getElementById(i)?.classList.contains('open')) || document.getElementById('roundnum').textContent !== '1'`)) fail(`${t.label} är inte i år 1 efter SPELA IGEN`);
    note(`efter SPELA IGEN: servern i år ${st?.state?.round}`);
  } else if (st?.phase !== 'lobby' && MED) fail('servern gick inte till lobbyn efter GM TILL LOBBYN');
} else if (FULL && !stoppad) fail(`spelslut nåddes inte inom ${minutes} min (sista runda ${lastRound})`);
for (const t of tabs) { const e = t.realErrors(); if (e.runtime.length || e.consoleErr.length || e.http.length) R.errors[t.label] = e; }
const all = Object.values(R.errors), nRt = all.reduce((s, e) => s + e.runtime.length, 0), nCe = all.reduce((s, e) => s + e.consoleErr.length, 0), nHttp = all.reduce((s, e) => s + e.http.length, 0);
console.log(`  runtime-fel ${nRt} · console.error ${nCe} · HTTP-fel ${nHttp}`);
for (const [l, e] of Object.entries(R.errors)) { for (const x of [...new Set(e.runtime)].slice(0, 4)) console.log(`    ${l} RUNTIME ${x}`); for (const x of [...new Set(e.consoleErr)].slice(0, 3)) console.log(`    ${l} CONSOLE ${x}`); for (const x of [...new Set(e.http)].slice(0, 5)) console.log(`    ${l} HTTP ${x}`); }
if (nRt || nCe || nHttp) R.fel.push('fel i webbläsaren');
const nTo = tabs.reduce((s, t) => s + t.timeouts.length, 0);
if (nTo) { R.fel.push(`${nTo} webbläsaranrop fick timeout`); console.log(`  ✗ ${nTo} webbläsaranrop fick timeout: ${tabs.flatMap(t => t.timeouts.map(x => t.label + ' ' + x)).slice(0, 4).join(', ')}`); }
writeFileSync(OUT + '.json', JSON.stringify(R, null, 1));
for (const t of tabs) await t.close();
console.log(R.fel.length ? `✗ SPELOMGÅNG ${variant}/${sl}/${start} FEL (${R.fel.length})` : `✓ SPELOMGÅNG ${variant}/${sl}/${start} OK${R.varningar ? ` (⚠ ${R.varningar.length} känd varning)` : ''}`);
process.exit(R.fel.length ? 1 : 0);

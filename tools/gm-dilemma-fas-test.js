// tools/gm-dilemma-fas-test.js — spelledarens dilemman: serverbaserad fasvalidering + KLAR-tryck under dilemmat (2026-12-16).
// Mellan med spelledare (gm på). Isolerat: egen port (ECO_DILEMMA_TEST_PORT+2, default 8797 → använd 8799), rigg stängd.
// (1) gmDecision i byggfasen öppnas (kontroll), (2) KLAR från alla fyra UNDER dilemmat avslutar året när dilemmat är klart,
// (3) gmDecision under prisutdelning och under pågående Ö-råd (politik) AVVISAS och förbrukar inte dilemmat / ändrar inget tillstånd,
// (4) samma dilemma kan startas när byggfasen börjat, (5) gmDecision under pågående dilemma avvisas (ett i taget).
//   node tools/gm-dilemma-fas-test.js
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';

const ROT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.ECO_DILEMMA_TEST_PORT || 8795) + 4, LAG = ['aker', 'skog', 'tundra', 'stad'];
const LAGE = join(ROT, 'data', 'spelledare-lage.json');
const lageFore = existsSync(LAGE) ? readFileSync(LAGE) : null;
process.on('exit', () => { try { if (lageFore) writeFileSync(LAGE, lageFore); else if (existsSync(LAGE)) unlinkSync(LAGE); } catch {} });
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const delay = ms => new Promise(r => setTimeout(r, ms));
const srv = spawn('node', [join(ROT, 'server', 'server.js')], { env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
const klart = code => { try { srv.kill('SIGKILL'); } catch {} process.exit(code); };
async function vanta(pred, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return true; await delay(40); } return false; }
const log = []; let sista = null;
async function bank(lag) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), b = { lag, ws };
  ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'pong') return; if (lag === 'aker') { sista = m; if (m.type === 'event' && !['timer', 'politicsTimer', 'voteUpdate', 'build', 'income'].includes(m.event)) log.push({ ev: m.event, p: m.payload, ar: m.state?.round }); } });
  await new Promise((r, f) => { ws.on('open', r); ws.on('error', f); });
  b.send = o => ws.send(JSON.stringify(o)); b.send({ type: 'hello', lag }); await delay(250); return b;
}
const namn = () => log.map(x => x.ev);
const antal = ev => namn().filter(x => x === ev).length;
const anvanda = () => sista?.state?.gmDecisionsUsed || [];
let reqId = 0;

try {
  await vanta(() => logg.includes(`port ${PORT}`), 8000);
  const bs = []; for (const l of LAG) bs.push(await bank(l)); const [a] = bs;
  a.send({ type: 'gmcmd', cmd: 'variant', val: 'mellan' }); a.send({ type: 'gmcmd', cmd: 'gm', on: true }); a.send({ type: 'gmcmd', cmd: 'tillrunda1' });
  ok(await vanta(() => sista?.state?.round === 1 && sista?.phase === 'spel', 6000), 'Mellan med spelledare: år 1 igång');
  await delay(800);
  const gm = (id, kind = 'dilemma') => a.send({ type: 'gmcmd', cmd: 'gmDecision', id, kind });

  console.log('1) Byggfasen: spelledardilemma öppnas (kontroll)');
  gm('turistboom');
  ok(await vanta(() => antal('dilemmaOpened') === 1, 3000), 'turistboom öppnades i byggfasen');
  ok(anvanda().includes('turistboom') || await vanta(() => anvanda().includes('turistboom'), 1500), 'registrerat som använt');
  console.log('5) Ett dilemma i taget: nytt avvisas medan ett pågår');
  gm('vattenbrist'); await delay(700);
  ok(antal('dilemmaOpened') === 1 && !anvanda().includes('vattenbrist'), 'andra dilemmat avvisat och inte förbrukat');
  console.log('2) KLAR från alla fyra medan dilemmat pågår → året avslutas när dilemmat är klart (inte först när byggtimern gått ut)');
  bs.forEach(b => b.send({ type: 'klar' })); await delay(300);
  bs.forEach(b => b.send({ type: 'vote', choice: 'A' }));
  const t0 = Date.now();
  ok(await vanta(() => antal('roundEnd') >= 1, 20000), `året avslutades efter dilemmat (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

  console.log('3) Under prisutdelningen avvisas spelledardilemman');
  ok(await vanta(() => namn().includes('awardCeremony') || sista?.state?.round === 2, 6000), 'år 2 (prisutdelning/Ö-råd)');
  if (namn().includes('awardCeremony')) {
    const n0 = antal('dilemmaOpened'), u0 = anvanda().length;
    gm('vattenbrist'); await delay(800);
    ok(antal('dilemmaOpened') === n0 && anvanda().length === u0 && !anvanda().includes('vattenbrist'), 'gmDecision under prisutdelning avvisat, inget förbrukat');
    for (let i = 0; i < 12 && !namn().includes('awardDone'); i++) { a.send({ type: 'gmcmd', cmd: 'award_next' }); await delay(300); }
  }
  console.log('3b) Under pågående Ö-råd (politik: HAR ORDET) avvisas spelledardilemman');
  const harOrdet = await vanta(() => namn().includes('politicsStart'), 15000);
  ok(harOrdet, 'Ö-rådet startade (HAR ORDET)');
  if (harOrdet) {
    const n0 = antal('dilemmaOpened'), u0 = anvanda().length;
    gm('vattenbrist'); gm('stormflod'); await delay(900);
    ok(antal('dilemmaOpened') === n0 && anvanda().length === u0, 'gmDecision under Ö-råd avvisat — dilemmat ej öppnat, ej förbrukat');
    ok(sista?.state?.proposal == null || sista.state.proposal.kind !== 'dilemma', 'ingen dilemma-proposal skapades på motorn');
    const power = log.filter(x => x.ev === 'politicsStart').pop()?.p?.power;
    const pl = bs.find(b => b.lag === power) || a; await vanta(() => sista?.type === 'politicsTimer', 9000);
    pl.send({ type: 'openProposal', ptype: sista.state.proposalChoices[0] }); await delay(300); bs.forEach(b => b.send({ type: 'vote', yes: false }));   // ordföranden lägger fram, alla röstar (politicsSkip är avvecklat)
    ok(await vanta(() => namn().includes('politicsDone'), 12000), 'Ö-rådet avslutas normalt efter att spelledarförsöken avvisats');
    await delay(7000);                                                    // årsbanderoll → byggtimern
    console.log('4) Samma dilemma kan startas i byggfasen (inte förbrukat av de avvisade försöken)');
    const n1 = antal('dilemmaOpened'); gm('vattenbrist');
    ok(await vanta(() => antal('dilemmaOpened') === n1 + 1, 3000), 'vattenbrist öppnas i byggfasen efteråt');
  }
} catch (e) { console.error(e); fails++; }
console.log(fails === 0 ? '\n[gm-dilemma-fas] ALLA TESTER OK' : `\n[gm-dilemma-fas] ${fails} TEST MISSLYCKADES`);
klart(fails === 0 ? 0 : 1);

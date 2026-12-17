// tools/flash-dilemma-ar-test.js — Flash: ett pågående dilemma får inte ge dubbel årsövergång / överhoppat år (2026-12-16).
// Serverprov med fyra mänskliga bänkar (ingen spelledare). Isolerat: egen port (ECO_DILEMMA_TEST_PORT, default 8795), rigg stängd.
// Scenarier: (1) alla trycker KLAR medan dilemmat visar resultat (hold) → ingen roundEnd före politicsDone, året byggs normalt,
//            (2) KLAR före dilemmat öppnats / under röstning registreras inte som årsslut,
//            (3) alla spelare tappar anslutningen under dilemmat → året hoppas inte över (ingen roundEnd),
//            (4) efter politicsDone fungerar KLAR normalt (alla klar → nästa år).
//   node tools/flash-dilemma-ar-test.js
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';

const ROT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT0 = Number(process.env.ECO_DILEMMA_TEST_PORT || 8795), LAG = ['aker', 'skog', 'tundra', 'stad'];
const LAGE = join(ROT, 'data', 'spelledare-lage.json');
const lageFore = existsSync(LAGE) ? readFileSync(LAGE) : null;
process.on('exit', () => { try { if (lageFore) writeFileSync(LAGE, lageFore); else if (existsSync(LAGE)) unlinkSync(LAGE); } catch {} });
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const delay = ms => new Promise(r => setTimeout(r, ms));
let srv = null, logg = '', PORT = PORT0;
async function startaServer(port) {          // ny serverprocess per scenario (ett pågående parti kan inte startas om)
  if (srv) try { srv.kill('SIGKILL'); } catch {}
  PORT = port; logg = '';
  srv = spawn('node', [join(ROT, 'server', 'server.js')], { env: { ...process.env, PORT: String(port), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
  if (!await vanta(() => logg.includes(`port ${port}`), 8000)) throw new Error('servern startade inte:\n' + logg);
}
const klart = code => { try { srv.kill('SIGKILL'); } catch {} process.exit(code); };
async function vanta(pred, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return true; await delay(40); } return false; }
let reqId = 0;
async function bank(lag, log) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), b = { lag, ws, sista: null };
  ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'pong') return; b.sista = m; if (m.type === 'event' && lag === 'aker' && !['timer', 'politicsTimer', 'voteUpdate', 'build', 'income'].includes(m.event)) log.push({ ev: m.event, ar: m.state?.round }); });
  await new Promise((r, f) => { ws.on('open', r); ws.on('error', f); });
  b.send = o => ws.readyState === 1 && ws.send(JSON.stringify(o));
  b.send({ type: 'hello', lag }); await delay(250);
  return b;
}
const ar = b => b.sista?.state?.round;
const namn = log => log.map(x => x.ev);
async function nyttParti() {
  const log = []; const bs = []; for (const l of LAG) bs.push(await bank(l, log));
  bs[0].send({ type: 'gmcmd', cmd: 'variant', val: 'flash' }); bs[0].send({ type: 'gmcmd', cmd: 'spelledare', on: false }); bs[0].send({ type: 'startGame' });
  if (!await vanta(() => bs[0].sista?.phase === 'spel' && ar(bs[0]) === 1, 5000)) throw new Error('partiet startade inte:\n' + logg);
  return { log, bs };
}
// Spela år 1 klart (bygg + KLAR) så att år 2 börjar: prisutdelning → Ö-råd (dilemma) före år 2:s byggfas.
async function tillAr2({ log, bs }) {
  for (const b of bs) b.send({ type: 'selectCard', tier: 'standard', reqId: ++reqId });
  await delay(300); for (const b of bs) b.send({ type: 'klar' });
  return await vanta(() => ar(bs[0]) === 2, 8000);
}
const klarAlla = bs => bs.forEach(b => b.send({ type: 'klar' }));

try {
  await startaServer(PORT0);

  console.log('1) KLAR från alla fyra under prisutdelning, dilemma-röstning och resultatvisning → inget årsslut, ingen överhoppning');
  {
    const P = await nyttParti(); const { log, bs } = P;
    ok(await tillAr2(P), 'år 2 har börjat (prisutdelning/Ö-råd väntar)');
    const i0 = namn(log).length;
    let rostat = false; const t0 = Date.now();
    while (!namn(log).slice(i0).includes('politicsDone') && Date.now() - t0 < 45000) {
      klarAlla(bs);                                                            // spamma KLAR under hela Ö-rådsfasen
      const pr = bs[0].sista?.state?.proposal;
      if (pr && !pr.resolved && !rostat) { bs.forEach(b => b.send({ type: 'vote', choice: 'A' })); rostat = true; }
      await delay(300);
    }
    const f = namn(log).slice(i0);
    ok(f.includes('dilemmaOpened') && f.includes('dilemmaResolved'), 'ett dilemma öppnades och avgjordes under år 2:s Ö-råd');
    ok(f.includes('politicsDone'), 'Ö-rådet avslutades normalt (politicsDone)');
    ok(!f.slice(0, f.indexOf('politicsDone') < 0 ? f.length : f.indexOf('politicsDone')).includes('roundEnd'), 'ingen roundEnd före politicsDone (året hoppas inte över)');
    await delay(2500);
    ok(ar(bs[0]) === 2, `året är fortfarande 2 när byggfasen börjar (nu ${ar(bs[0])})`);
    ok(!namn(log).slice(i0).includes('roundEnd'), 'ingen roundEnd alls under hela Ö-rådet');
    console.log('2) Efter Ö-rådet fungerar KLAR normalt');
    klarAlla(bs);                                                            // KLAR i glappet efter Ö-rådet (före byggtimern): sparas, räknas när byggtiden börjar
    await delay(2000);
    ok(ar(bs[0]) === 2, 'KLAR i glappet avslutar inte året före byggtiden');
    ok(await vanta(() => ar(bs[0]) === 3, 9000), 'KLAR från glappet räknas när byggtimern startat → år 3 (ingen låst VÄNTAR-knapp)');
    await delay(100);
    bs.forEach(b => b.ws.close());
  }

  console.log('3) Alla spelare tappar anslutningen mitt i dilemmat → året hoppas inte över');
  {
    await startaServer(PORT0 + 1);
    const P = await nyttParti(); const { log, bs } = P;
    ok(await tillAr2(P), 'år 2 har börjat');
    ok(await vanta(() => namn(log).includes('dilemmaOpened'), 40000), 'dilemma öppnat');
    const nFore = namn(log).length;
    bs.forEach(b => b.ws.close()); await delay(3000);
    const b2 = await bank('aker', log); await delay(500);
    ok(!namn(log).slice(nFore).includes('roundEnd'), 'ingen roundEnd när alla tappat anslutningen under dilemmat');
    ok(ar(b2) === 2 || b2.sista?.phase !== 'spel', `året oförändrat efter återanslutning (nu ${ar(b2)})`);
  }
} catch (e) { console.error(e); fails++; }
console.log(fails === 0 ? '\n[flash-dilemma-ar] ALLA TESTER OK' : `\n[flash-dilemma-ar] ${fails} TEST MISSLYCKADES`);
klart(fails === 0 ? 0 : 1);

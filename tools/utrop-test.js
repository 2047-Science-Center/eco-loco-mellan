// tools/utrop-test.js — REGRESSIONSTEST: spelledarens UTROP (Klara 2026-12-21).
// Kör riktiga servern på en testport. Kontrollerar att UTROP pausar spelet, att riggen får 'utrop' på paus-kanalen,
// att bänkarna får utrop-flaggan, att ingen kan bygga, byta eller trycka KLAR under paus/utrop, och att
// AVSLUTA UTROP (och vanliga FORTSÄTT) släpper allt.   node tools/utrop-test.js
import { spawn } from 'node:child_process';
import { testPort, kravPortLedig } from './testmiljo.js';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = testPort('utrop', 8796); await kravPortLedig(PORT);
const LAG = ['aker', 'skog', 'tundra', 'stad'];
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const delay = ms => new Promise(r => setTimeout(r, ms));
// RIGG_BROKER pekar på en stängd port så att testet aldrig kan nå den riktiga riggen. Riggsignalerna läses ur serverns logg.
const srv = spawn('node', [join(ROT, 'server', 'server.js')], { env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
function klart(code) { srv.kill('SIGKILL'); process.exit(code); }
async function vanta(pred, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return true; await delay(50); } return false; }

let reqId = 0;
async function bank(lag) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), b = { lag, ws, msgs: [], svar: {} };
  ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'pong') return; b.msgs.push(m); if (m.reqId) b.svar[m.reqId] = m; });
  await new Promise((r, f) => { ws.on('open', r); ws.on('error', f); });
  b.send = o => ws.send(JSON.stringify(o));
  b.send({ type: 'hello', lag });
  return b;
}
const sistaPaus = b => [...b.msgs].reverse().find(m => m.type === 'paused');
const riggRad = txt => logg.split('\n').some(l => l.includes('ecoloco/rigg/paus') && l.trim().endsWith(txt));

try {
  await vanta(() => /lyssnar|listening|http:\/\//i.test(logg), 8000); await delay(300);
  const bs = []; for (const l of LAG) bs.push(await bank(l));
  const [a, s] = bs;
  await delay(500);
  a.send({ type: 'gmcmd', cmd: 'variant', val: 'mellan' }); await delay(200);
  a.send({ type: 'gmcmd', cmd: 'utrop', on: true }); await delay(300);
  ok(!sistaPaus(a), 'UTROP i lobbyn gör ingenting');
  a.send({ type: 'startGame' });
  ok(await vanta(() => a.msgs.some(m => m.type === 'timer' && m.state?.round === 1), 8000), 'Mellan-partiet startar');

  console.log('— UTROP');
  logg = '';
  a.send({ type: 'gmcmd', cmd: 'utrop', on: true });
  ok(await vanta(() => sistaPaus(s)?.paused === true && sistaPaus(s)?.utrop === true, 2000), 'bänkarna får paused + utrop');
  ok(await vanta(() => riggRad('utrop'), 1000), "riggen får 'utrop' på paus-kanalen");
  const r1 = ++reqId; a.send({ type: 'selectCard', tier: 'standard', reqId: r1 });
  ok(await vanta(() => a.svar[r1], 1500) && a.svar[r1].res?.ok === false && /paus/.test(a.svar[r1].res.reason), 'bygge nekas under utropet');
  const r2 = ++reqId; a.send({ type: 'tradeOffer', to: 'skog', give: 1, giveCur: 'pengar', get: 1, getCur: 'material', reqId: r2 });
  ok(await vanta(() => a.msgs.some(m => m.type === 'tradeResult' && m.reqId === r2), 1500) && a.msgs.find(m => m.reqId === r2).res.kod === 'paus', 'byte nekas under utropet');
  const klarFore = a.msgs.filter(m => m.type === 'klarUpdate').length;
  a.send({ type: 'klar' }); await delay(400);
  ok(a.msgs.filter(m => m.type === 'klarUpdate').length === klarFore, 'AVSLUTA ÅR ignoreras under utropet');

  logg = '';
  a.send({ type: 'gmcmd', cmd: 'utrop', on: false });
  ok(await vanta(() => sistaPaus(s)?.paused === false && !sistaPaus(s)?.utrop, 2000), 'AVSLUTA UTROP: spelet fortsätter');
  ok(await vanta(() => riggRad(' 0'), 1000), 'riggen får 0 (återställ)');
  const r3 = ++reqId; a.send({ type: 'selectCard', tier: 'standard', reqId: r3 });
  ok(await vanta(() => a.svar[r3], 1500) && !/paus/.test(a.svar[r3].res?.reason || ''), 'bygget går igen efter utropet');

  console.log('— Paus som blir utrop, och FORTSÄTT avslutar');
  a.send({ type: 'gmcmd', cmd: 'pause', on: true });
  ok(await vanta(() => sistaPaus(s)?.paused === true && !sistaPaus(s)?.utrop, 2000), 'vanlig paus: ingen utrop-flagga');
  logg = '';
  a.send({ type: 'gmcmd', cmd: 'utrop', on: true });
  ok(await vanta(() => sistaPaus(s)?.utrop === true, 2000) && await vanta(() => riggRad('utrop'), 1000), 'UTROP under pausen: utrop-flagga + riggsignal');
  a.send({ type: 'gmcmd', cmd: 'pause', on: false });
  ok(await vanta(() => sistaPaus(s)?.paused === false && !sistaPaus(s)?.utrop, 2000), 'FORTSÄTT avslutar även utropet');

  console.log('— Till lobbyn mitt i ett utrop');
  a.send({ type: 'gmcmd', cmd: 'utrop', on: true }); await delay(300);
  a.send({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(500);
  a.send({ type: 'startGame' });
  ok(await vanta(() => a.msgs.filter(m => m.type === 'timer' && m.state?.round === 1).length >= 2, 8000), 'nytt parti startar');
  await delay(300);
  const r4 = ++reqId; a.send({ type: 'selectCard', tier: 'standard', reqId: r4 });
  ok(await vanta(() => a.svar[r4], 1500) && !/paus/.test(a.svar[r4].res?.reason || ''), 'nytt parti är inte pausat (utropet nollställt)');
  bs.forEach(b => b.ws.close());
} catch (e) { console.error('✗', e.message); fails++; }
console.log(fails ? `\n✗ ${fails} fel` : '\n✓ Alla tester gick igenom');
klart(fails ? 1 : 0);

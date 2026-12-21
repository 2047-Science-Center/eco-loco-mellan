// tools/dold-rost-test.js — SERVER-test: hemlig omröstning för generella erbjudanden (Klara 2026-12-07).
// Startar servern i granskningsläge (ECO_GRANSKNING=1) på egen port, öppnar Miljöfonden via spelledarens
// gmDecision och kontrollerar att state-meddelandena bara avslöjar ATT ett lag röstat (null), inte VAD,
// tills beslutet avgjorts — då kommer de riktiga rösterna i proposalResolved. Kontrollerar också att
// granskningsposten INTE går att öppna när servern körs utan testflaggan.
//
//   node tools/dold-rost-test.js
//
// OBS: servern läser/skriver data/spelledare-lage.json (som övriga servertester) — filens innehåll
// sparas före och återställs efter testet.

import { spawn } from 'node:child_process';
import { testPort, serverEnv, kravPortLedig } from './testmiljo.js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const HERE = dirname(fileURLToPath(import.meta.url));
const LAGE = join(HERE, '..', 'data', 'spelledare-lage.json');
const lageFore = existsSync(LAGE) ? readFileSync(LAGE, 'utf8') : null;
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const delay = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(pred, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return true; await delay(50); } return false; }

async function kor(port, granskning) {
  await kravPortLedig(port);
  const env = serverEnv(port);
  if (granskning) env.ECO_GRANSKNING = '1'; else delete env.ECO_GRANSKNING;
  const srv = spawn('node', [join(HERE, '..', 'server', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = []; srv.stdout.on('data', d => log.push(String(d))); srv.stderr.on('data', d => log.push(String(d)));
  await waitFor(() => log.join('').includes(`port ${port}`));
  const ws = new WebSocket(`ws://localhost:${port}`); const msgs = [];
  ws.on('message', d => { try { msgs.push(JSON.parse(d)); } catch {} });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const send = o => ws.send(JSON.stringify(o));
  send({ type: 'hello', lag: 'aker' }); await delay(150);
  send({ type: 'gmcmd', cmd: 'tillrunda1' });
  await waitFor(() => msgs.some(m => m.type === 'timer' && m.left > 0));
  await delay(300);
  send({ type: 'gmcmd', cmd: 'gmDecision', id: 'miljofond', kind: 'event' });
  const oppnad = await waitFor(() => msgs.some(m => m.event === 'proposalOpened' && m.payload?.event?.id === 'miljofond'), 3000);
  return { srv, ws, msgs, send, oppnad, log };
}

try {
  console.log('1) Utan testflagga: miljöfonden (ej i spelledarpanelen) går inte att öppna');
  {
    const r = await kor(testPort('dold-rost-a', 8793), false);
    ok(!r.oppnad, 'miljöfonden öppnades INTE (inte i spelledarpanelen)');
    const st = [...r.msgs].reverse().find(m => m.state)?.state;
    ok(st && !st.rostKatalog.some(x => x.id === 'miljofond') && st.rostKatalog.length === 1 && st.dilemmaKatalog.length === 7 && !st.dilemmaKatalog.some(x => x.id === 'jarnvag' || x.id === 'koncernerbjudande'), 'panelens kataloger = de åtta (7 A/B + sponsrat), utan Flash-only-poster');
    r.ws.close(); r.srv.kill('SIGKILL'); await delay(300);
  }

  console.log('2) Med ECO_GRANSKNING=1: hemlig röst under omröstningen, avslöjas vid avgörandet');
  {
    const r = await kor(testPort('dold-rost-b', 8794), true);
    ok(r.oppnad, 'miljöfonden öppnades via spelledaren');
    const op = r.msgs.find(m => m.event === 'proposalOpened')?.payload?.event || {};
    ok(op.dold === true && op.erbjudande === 'fond' && Array.isArray(op.utfall), 'öppnings-payload bär dold/erbjudande/utfall');
    r.send({ type: 'vote', yes: true });
    const sett = await waitFor(() => r.msgs.some(m => m.state?.proposal?.votes && 'aker' in m.state.proposal.votes && !m.state.proposal.resolved), 3000);
    const medRost = r.msgs.filter(m => m.state?.proposal && !m.state.proposal.resolved && m.state.proposal.votes && Object.keys(m.state.proposal.votes).length);
    ok(sett, 'state visar att Oxen röstat');
    ok(medRost.length > 0 && medRost.every(m => Object.values(m.state.proposal.votes).every(v => v === null)), `inga röstvärden läcker under omröstningen (${medRost.length} state-meddelanden, alla null)`);
    const klar = await waitFor(() => r.msgs.some(m => m.event === 'proposalResolved'), 15000);
    const res = r.msgs.find(m => m.event === 'proposalResolved')?.payload;
    ok(klar && res && Object.values(res.votes).every(v => v === true || v === false), `vid avgörandet avslöjas alla röster (${klar ? JSON.stringify(res.votes) : 'inget avgörande'})`);
    ok(res && res.votes.aker === true, 'Oxens JA syns i resultatet');
    r.ws.close(); r.srv.kill('SIGKILL');
  }
} catch (e) { console.error('  ✗ oväntat fel:', e.message); fails++; }
finally { if (lageFore !== null) writeFileSync(LAGE, lageFore); }

console.log(fails ? `\n[dold-rost] ${fails} TEST MISSLYCKADES` : '\n[dold-rost] ALLA TESTER OK');
process.exit(fails ? 1 : 0);

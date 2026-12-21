// tools/statistik-server-test.js — partistatistiken är inkopplad i servern (Klara 2026-12-21).
// Riktig server på en testport (riggen avstängd). Flash utan spelledare: två mänskliga lag, det ena tappar
// kontakten mitt i spelet → ett avslutat parti ger EXAKT en rad (flash, 2 människor vid start, 1 kvar, 1 blev bot,
// vinst/förlust, dagens lokala datum). Ett parti som avbryts med omstart till lobbyn ger ingen rad.
//   node tools/statistik-server-test.js
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const PORT = 8963, delay = ms => new Promise(r => setTimeout(r, ms));
const FIL = join(mkdtempSync(join(tmpdir(), 'ecostatsrv-')), 'partier.csv');
const srv = spawn('node', [fileURLToPath(new URL('../server/server.js', import.meta.url))], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1', ECO_STATISTIK_FIL: FIL }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
let fel = 0; const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
const rader = () => existsSync(FIL) ? readFileSync(FIL, 'utf8').trim().split('\n').slice(2) : [];
const d = new Date(), IDAG = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const anslut = async lag => { const ws = new WebSocket(`ws://localhost:${PORT}`); await new Promise((r, x) => { ws.on('open', r); ws.on('error', x); }); ws.send(JSON.stringify({ type: 'hello', lag })); return ws; };
try {
  for (let i = 0; i < 80 && !logg.includes(`port ${PORT}`); i++) await delay(100);
  const ws = await anslut('aker'), skog = await anslut('skog');
  const send = o => ws.send(JSON.stringify(o)); let n = 1, slut = false, runda = 0;
  ws.on('message', b => { const m = JSON.parse(b); if (m.type !== 'event') return;
    if (m.event === 'roundStart') { runda++; send({ type: 'selectCard', tier: n++ % 2 ? 'smutsig' : 'standard', reqId: n }); setTimeout(() => send({ type: 'klar' }), 400);
      if (runda === 2 && skog.readyState === 1) skog.terminate(); }   // skog tappar kontakten mitt i spelet → bot
    if (m.event === 'proposalOpened' || m.event === 'dilemmaOpened') setTimeout(() => { send({ type: 'vote', yes: true, choice: 'A' }); if (skog.readyState === 1) skog.send(JSON.stringify({ type: 'vote', yes: true, choice: 'A' })); }, 300);   // rösta direkt → rådet väntar inte ut tiden
    if (m.event === 'politicsStart') setTimeout(() => send({ type: 'politicsSkip' }), 300);
    if (m.event === 'gameEnd') slut = true; });
  skog.on('message', b => { const m = JSON.parse(b); if (m.type === 'event' && m.event === 'roundStart') setTimeout(() => skog.readyState === 1 && skog.send(JSON.stringify({ type: 'klar' })), 400); });
  await delay(200);
  send({ type: 'gmcmd', cmd: 'gm', on: false }); send({ type: 'gmcmd', cmd: 'variant', val: 'flash' }); await delay(300);
  send({ type: 'startGame' });
  const t0 = Date.now(), puls = setInterval(() => send({ type: 'klar' }), 4000);
  while (!slut && Date.now() - t0 < 300000) await delay(300);
  clearInterval(puls); await delay(500);
  ok(slut, `Flash-partiet spelades klart (${runda} rundor)`);
  let r = rader(); const f = (r[0] || '').split(';');
  ok(r.length === 1, `ett avslutat parti → exakt en rad (${r.length})`);
  ok(f[0] === IDAG && /^\d\d:\d\d:\d\d$/.test(f[1]), `dagens lokala datum och starttid (${f[0]} ${f[1]})`);
  ok(f[2] === 'flash' && Number(f[3]) > 0, `variant flash, längd ${f[3]} s`);
  ok(f[5] === '2' && f[6] === '1' && f[7] === '1', `2 människor vid start, 1 kvar, 1 blev bot (${f[5]}/${f[6]}/${f[7]})`);
  ok(['vinst', 'forlust'].includes(f[8]) && Number(f[9]) > 0, `utfall och år (${f[8]}, år ${f[9]})`);

  // Nytt parti som avbryts mitt i → ingen ny rad
  slut = false; runda = 0; send({ type: 'startGame' });
  for (let i = 0; i < 100 && runda < 1; i++) await delay(200);
  send({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(800);
  ok(runda >= 1 && rader().length === 1, 'parti avbrutet med omstart till lobbyn → ingen rad');
  ok(!/statistik|TypeError|ReferenceError/i.test(logg), 'inga fel i serverloggen');
} finally { srv.kill('SIGKILL'); }
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna'); process.exit(fel ? 1 : 0);

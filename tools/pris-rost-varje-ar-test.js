// tools/pris-rost-varje-ar-test.js — Centralmakten läser upp priserna VARJE år, inte bara det första.
// Flash utan spelledare: varje prissteg på skärmen ska ge exakt ett "Årets …" till riggen, i två ceremonier i rad.
//   node tools/pris-rost-varje-ar-test.js
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';
const PORT = 8961, delay = ms => new Promise(r => setTimeout(r, ms));
const srv = spawn('node', [fileURLToPath(new URL('../server/server.js', import.meta.url))], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
let fel = 0; const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
try {
  for (let i = 0; i < 80 && !logg.includes(`port ${PORT}`); i++) await delay(100);
  const ws = new WebSocket(`ws://localhost:${PORT}`); await new Promise((r, x) => { ws.on('open', r); ws.on('error', x); });
  const send = o => ws.send(JSON.stringify(o)); const ar = []; let klara = 0, n = 1;   // ar = antal prissteg per ceremoni
  ws.on('message', d => { const m = JSON.parse(d); if (m.type !== 'event') return;
    if (m.event === 'roundStart') { send({ type: 'selectCard', tier: n++ % 2 ? 'smutsig' : 'standard', reqId: n }); setTimeout(() => send({ type: 'klar' }), 400); }
    if (m.event === 'awardCeremony') ar.push(0); if (m.event === 'awardStep') ar[ar.length - 1]++; if (m.event === 'awardDone') klara++; });
  send({ type: 'hello', lag: 'aker' }); await delay(200);
  send({ type: 'gmcmd', cmd: 'gm', on: false }); send({ type: 'gmcmd', cmd: 'variant', val: 'flash' }); send({ type: 'gmcmd', cmd: 'rostAuto', on: null }); await delay(300);
  send({ type: 'startGame' });
  const t0 = Date.now(), puls = setInterval(() => send({ type: 'klar' }), 4000);
  while (klara < 2 && Date.now() - t0 < 150000) await delay(200);
  clearInterval(puls); ok(klara >= 2, `två prisutdelningar kördes (${ar.join(' + ')} priser)`);
  const steg = ar.reduce((a, b) => a + b, 0), intro = (logg.match(/rost:(led|eld|sab)_intro/g) || []).length;
  ok(steg > 0 && intro === steg, `${steg} priser på skärmen → ${intro} upplästa`);
} finally { srv.kill('SIGKILL'); }
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna'); process.exit(fel ? 1 : 0);

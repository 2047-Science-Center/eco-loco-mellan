// tools/intro-rost-test.js — Centralmakten-rösten i introt går till riggen (ecoloco/rigg/intro "rost:<id>"),
// EN gång per replik fast alla skärmar ber om den, och tystas när sista skärmen är klar.
// Kör en egen testserver mot en rigg-port som inte finns → når aldrig den skarpa riggen. Exit 1 vid fel.
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 8951;   // isolerat worktree: reserverad testportrymd 8950–8999 (rör inte 8765/8766)
const delay = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, log = '';
const ok = (c, m) => { console[c ? 'log' : 'error'](`  ${c ? '✓' : '✗'} ${m}`); if (!c) fails++; };
const antal = s => log.split('\n').filter(l => l.trim() === `[rigg→] ecoloco/rigg/intro ${s}`).length;

const srv = spawn('node', [join(HERE, '..', 'server', 'server.js')], { env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
try {
  for (let i = 0; i < 100 && !log.includes(`port ${PORT}`); i++) await delay(50);
  if (srv.exitCode !== null || log.includes('EADDRINUSE')) throw new Error(`testservern startade inte på port ${PORT} (upptagen?)`);
  await delay(200);
  const skarm = async lag => {
    const ws = new WebSocket(`ws://localhost:${PORT}`); ws.on('message', () => {});
    await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
    const send = o => ws.send(JSON.stringify(o)); send({ type: 'hello', lag }); return send;
  };
  const a = await skarm('aker'), b = await skarm('skog'); await delay(200);
  a({ type: 'introRost', id: 'intro_meddelande' }); await delay(150);
  ok(antal('rost:intro_meddelande') === 0, 'ingen röst från en skärm som inte kör introt');
  for (const s of [a, b]) s({ type: 'tutIntro', on: true });
  for (const id of ['intro_meddelande', 'uppdrag_flash']) for (const s of [a, b]) s({ type: 'introRost', id });
  a({ type: 'introRost', id: '../../hemligt' }); await delay(200);
  ok(antal('1') === 1, 'musikbädden startar en gång');
  ok(antal('rost:intro_meddelande') === 1 && antal('rost:uppdrag_flash') === 1, 'varje replik sägs en gång trots två skärmar');
  ok(!log.includes('hemligt'), 'okänt id släpps inte igenom');
  a({ type: 'tutIntro', on: false }); await delay(150);
  ok(antal('ovning') + antal('0') === 0, 'rösten/bädden får fortsätta medan en skärm är kvar');
  b({ type: 'tutIntro', on: false }); await delay(150);
  // Sista skärmen klar → bädd/ljus-övergång. Mellansessionens övningsläge skickar 'ovning'; detta isolerade
  // basträd (1813af5) skickar ännu '0'. Testet godtar båda tills Mellan-integrationen fastställer 'ovning'.
  ok(antal('ovning') + antal('0') === 1, "sista skärmen klar → en övergång (ovning efter Mellan-integration, 0 i basträdet)");
} catch (e) { ok(false, e.message); }
srv.kill('SIGKILL');
console.log(fails ? `\nFAIL: ${fails}` : '\nOK');
process.exit(fails ? 1 : 0);

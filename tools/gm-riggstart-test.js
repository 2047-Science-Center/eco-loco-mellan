// tools/gm-riggstart-test.js — spelledarens beslut startar på riggen som övriga händelser (Klara 2026-12-17):
// happening-ljud + wave i 3 s, sedan wave av + guldpuls, sedan ev. eget ljud. Omstart mitt i svepet släcker det.
// Riggen kan inte nås: ett låtsas-mosquitto_pub (först i PATH) skriver bara ner signalerna, brokern är 127.0.0.1:1.
//   node tools/gm-riggstart-test.js
import { spawn } from 'node:child_process';
import net from 'node:net';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
let fel = 0; const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
const delay = ms => new Promise(r => setTimeout(r, ms));
const PORT = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const bas = mkdtempSync(join(tmpdir(), 'eco-riggstart-')), LOGG = join(bas, 'logg.txt');
writeFileSync(join(bas, 'mosquitto_pub'), `#!${process.execPath}\nconst a=process.argv;require('fs').appendFileSync(${JSON.stringify(LOGG)},JSON.stringify({ms:Date.now(),t:a[a.indexOf('-t')+1],m:a[a.indexOf('-m')+1]})+'\\n');`);
chmodSync(join(bas, 'mosquitto_pub'), 0o755);
const srv = spawn(process.execPath, ['server/server.js'], { cwd: REPO, env: { ...process.env, PORT: String(PORT), PATH: bas + ':' + process.env.PATH, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: 'ignore' });
// ljud/wave/handelse (utom grundloopar) sedan t0, sorterade i tid
const cues = t0 => (existsSync(LOGG) ? readFileSync(LOGG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [])
  .filter(x => x.ms >= t0 && /^ecoloco\/rigg\/(ljud|wave|handelse)$/.test(x.t)).sort((a, b) => a.ms - b.ms).map(x => ({ s: (x.ms - t0) / 1000, n: x.t.split('/').pop(), m: x.m }));
const vid = (c, s) => c && Math.abs(c.s - s) < 0.9;
let ws;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/time`)).ok) break; } catch { /* startar */ } await delay(150); }
  ws = new WebSocket(`ws://127.0.0.1:${PORT}`); await new Promise(r => ws.on('open', r));
  ws.send(JSON.stringify({ type: 'hello', lag: 'aker' })); await delay(300);   // en mänsklig bänk: utan människor löser inaktivitetsvakten rundan direkt (rena bot-bord)
  let sista = null; ws.on('message', d => { try { const m = JSON.parse(d); if (m.state) sista = m.state; } catch { /* ej json */ } });
  const gm = (cmd, x = {}) => ws.send(JSON.stringify({ type: 'gmcmd', cmd, ...x }));
  const start = async () => { gm('variant', { val: 'mellan' }); await delay(200); gm('tillrunda1'); await delay(2500); };
  await start();
  for (const [id, kind] of [['markkonflikt', 'dilemma'], ['sponsrat', 'event']]) {
    const t0 = Date.now(); gm('gmDecision', { id, kind }); await delay(4300);
    const c = cues(t0), hit = (n, m) => c.find(x => x.n === n && x.m.includes(m));
    const happ = hit('ljud', 'happening'), pa = hit('wave', '1'), av = hit('wave', '0'), val = hit('handelse', '"val"');
    ok(vid(happ, 0) && vid(pa, 0), `${id}: händelseljud + svep direkt`);
    ok(vid(av, 3) && vid(val, 3), `${id}: efter 3 s slutar svepet och guldpulsen tänds (${val ? val.s.toFixed(1) : 'saknas'} s)`);
    if (id === 'sponsrat') { const e = hit('ljud', 'event_sponsrat'); ok(e && e.s > 2.9 && e.s >= val?.s - 0.15, `sponsrat: eget ljud efter svepet (${e ? e.s.toFixed(1) : 'saknas'} s), inte ovanpå händelseljudet`); }
    for (let i = 0; i < 400 && sista?.proposal && !sista.proposal.resolved; i++) await delay(250);
    await delay(800); ok(cues(t0).some(x => x.n === 'handelse' && x.m.includes('"av"')), `${id}: guldpulsen släcks när beslutet är taget`);
    await delay(8500);
  }
  gm('tilllobby'); await delay(800); await start();
  const t1 = Date.now(); gm('gmDecision', { id: 'markkonflikt', kind: 'dilemma' }); await delay(1000); gm('tilllobby'); await delay(4000);
  const o = cues(t1);
  ok(o.some(x => x.n === 'wave' && x.m === '0' && x.s < 2.5) && !o.some(x => x.n === 'handelse' && x.m.includes('"val"')), 'omstart mitt i svepet: svepet släcks, ingen guldpuls tänds i lobbyn');
} finally { ws?.close(); srv.kill(); rmSync(bas, { recursive: true, force: true }); }
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna'); process.exit(fel ? 1 : 0);

// orad-rost-ordning-test.js — "Örådet samlas" måste skickas EFTER scen awards: hjärnan tystar rösten vid
// scenbyte, så skickas den före hörs den aldrig (Klara 2026-12-17).
// Kör Flash (självspel) och Mellan (med spelledare, rösterna PÅ). RIGG_PORT=1 → når aldrig riggen. Port 8963–8964.
// Flash (2026-12-21): rösten väntar på att skärmen visat ÖRÅD-skylten (introRost 'orad_samlas', som spel.html skickar)
// och första priset kommer först när rösten talat klart. Testklienten gör som skärmen, med en konstlad bokslutsfördröjning.
const SKYLT_FORDROJNING = 2500;
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';

const vila = ms => new Promise(r => setTimeout(r, ms));
let fel = 0;
for (const [namn, port, variant, gm] of [['Flash utan spelledare', 8963, 'flash', false], ['Mellan med spelledare', 8964, 'mellan', true]]) {
  const srv = spawn('node', [fileURLToPath(new URL('../server/server.js', import.meta.url))],
    { env: { ...process.env, PORT: String(port), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' } });
  let logg = '';
  const tid = {};
  srv.stdout.on('data', d => { logg += d; for (const k of ['scen awards', 'rost:orad_samlas']) if (String(d).includes(k)) tid[k] ||= Date.now(); }); srv.stderr.on('data', d => { logg += d; });
  const vanta = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms;) { if (f()) return true; await vila(50); } return false; };
  await vanta(() => logg.includes('port ' + port), 10000);
  const ev = [], ws = new WebSocket('ws://localhost:' + port);
  ws.on('message', d => { const m = JSON.parse(d); if (m.type !== 'event') return; ev.push(m.event); tid[m.event] ||= Date.now();
    if (m.event === 'awardCeremony') setTimeout(() => { tid.skylt = Date.now(); ws.send(JSON.stringify({ type: 'introRost', id: 'orad_samlas' })); }, SKYLT_FORDROJNING); });
  await new Promise(r => ws.on('open', r));
  const s = o => ws.send(JSON.stringify(o));
  s({ type: 'hello', lag: 'aker' }); await vila(200);
  s({ type: 'gmcmd', cmd: 'gm', on: false });
  s({ type: 'gmcmd', cmd: 'variant', val: variant });
  s({ type: 'gmcmd', cmd: 'rostAuto', on: variant === 'flash' ? null : true }); await vila(300);
  s({ type: 'startGame' });
  await vanta(() => ev.includes('roundStart'), 8000);
  if (gm) { s({ type: 'gmcmd', cmd: 'gm', on: true }); await vila(200); }   // spelledaren styr priserna
  s({ type: 'selectCard', tier: 'standard', reqId: 1 }); await vila(300);
  s({ type: 'klar' });
  await vanta(() => ev.includes('awardCeremony'), 15000); await vila(1000 + (gm ? 0 : SKYLT_FORDROJNING));
  const rader = logg.split('\n').map(x => x.trim());
  const scen = rader.lastIndexOf('[rigg→] ecoloco/rigg/scen awards');
  const roster = rader.map((x, i) => x.endsWith('rost:orad_samlas') ? i : -1).filter(i => i >= 0);
  const ordning = scen >= 0 && roster.length === 1 && roster[0] > scen && !rader.slice(roster[0]).some(x => /rigg\/scen/.test(x));
  const gap = tid['rost:orad_samlas'] - tid['scen awards'];
  const bra = ordning && gap >= 300 && (!gm || gap < 1500);   // Flash: väntar på skylten (kontrolleras nedan)
  console.log(`  ${bra ? '✓' : '✗'} ${namn}: rösten kommer en gång, efter scenbytet (scen på rad ${scen}, röst på rad ${roster}, ${gap} ms emellan)`);
  if (!bra) fel++;
  if (!gm) {   // Flash: rösten först efter skylten, och första priset först när rösten talat klart (3,5 s)
    await vanta(() => ev.includes('awardStep'), 12000);
    const efterSkylt = tid['rost:orad_samlas'] - tid.skylt, tillPris = tid.awardStep - tid['rost:orad_samlas'];
    const ok2 = efterSkylt >= 0 && efterSkylt < 1000 && tillPris >= 3700;
    console.log(`  ${ok2 ? '✓' : '✗'} ${namn}: rösten ${efterSkylt} ms efter skylten, första priset ${tillPris} ms efter rösten`);
    if (!ok2) fel++;
  }
  ws.close(); srv.kill('SIGKILL');
}
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna');
process.exit(fel ? 1 : 0);

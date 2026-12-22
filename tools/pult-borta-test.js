// tools/pult-borta-test.js — REGRESSIONSTEST: prisutdelningen i Mellan (med spelledare) fastnar inte när pulten är borta
// (Klara 2026-12-22). Pult ansluten → ceremonin väntar på NÄSTA PRIS. Pulten stängs → ceremonin stegar själv efter
// PULT_BORTA_SEK. Pulten tillbaka → den väntar igen. Partiet stannar i spelledarläge.   node tools/pult-borta-test.js
import { spawn } from 'node:child_process';
import { testPort, kravPortLedig } from './testmiljo.js';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = testPort('pult-borta', 8795); await kravPortLedig(PORT);
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const delay = ms => new Promise(r => setTimeout(r, ms));
// RIGG_BROKER pekar på en stängd port så att testet aldrig kan nå den riktiga riggen.
const srv = spawn('node', [join(ROT, 'server', 'server.js')], { env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1', PULT_BORTA_SEK: '3' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
function klart(code) { srv.kill('SIGKILL'); process.exit(code); }
async function vanta(pred, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return true; await delay(50); } return false; }
async function anslut(hello) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), k = { ws, msgs: [] };
  ws.on('message', d => { const m = JSON.parse(d); if (m.type !== 'pong') k.msgs.push(m); });
  await new Promise((r, f) => { ws.on('open', r); ws.on('error', f); });
  k.send = o => ws.send(JSON.stringify(o));
  k.send({ type: 'hello', ...hello });
  return k;
}
const steg = k => k.msgs.filter(m => m.type === 'event' && m.event === 'awardStep').length;
const ev = (k, e) => k.msgs.some(m => m.type === 'event' && m.event === e);

try {
  await vanta(() => /http:\/\//i.test(logg), 8000); await delay(300);
  const bank = await anslut({ lag: 'aker' });
  let pult = await anslut({ lag: null }); pult.send({ type: 'gmcmd', cmd: 'pultHej' });
  await delay(300);
  pult.send({ type: 'gmcmd', cmd: 'variant', val: 'mellan' }); await delay(200);
  pult.send({ type: 'startGame' });
  ok(await vanta(() => bank.msgs.some(m => m.type === 'timer' && m.state?.round === 1), 8000), 'Mellan-partiet startar med spelledare');
  ok(bank.msgs.some(m => m.state?.gmMode === true), 'partiet kör i spelledarläge');
  for (let i = 0; i < 3; i++) { bank.send({ type: 'selectCard', tier: 'smutsig', reqId: 100 + i }); await delay(150); }   // ger något att dela ut pris för
  bank.send({ type: 'klar' });
  ok(await vanta(() => ev(bank, 'awardCeremony'), 20000), 'år 1 slut → prisutdelningen öppnar');

  console.log('— Pulten ansluten');
  await delay(5000);
  ok(steg(bank) === 0, 'ceremonin väntar på NÄSTA PRIS (inget pris på 5 s)');
  pult.send({ type: 'gmcmd', cmd: 'award_next' });
  ok(await vanta(() => steg(bank) === 1, 2000), 'NÄSTA PRIS stegar ett pris');

  console.log('— Pulten stängs');
  pult.ws.close(); await delay(300);
  const t0 = Date.now();
  ok(await vanta(() => steg(bank) >= 2, 6000), `ceremonin stegar själv utan pult (efter ${Math.round((Date.now() - t0) / 100) / 10} s)`);
  ok(/ingen spelledarpult ansluten/.test(logg), 'servern loggar att den stegar själv');
  ok(!bank.msgs.some(m => m.state && m.state.gmMode === false), 'partiet stannar i spelledarläge');

  console.log('— Pulten tillbaka');
  const fore = ev(bank, 'awardDone');
  if (!fore) {
    pult = await anslut({ lag: null });
    ok(await vanta(() => pult.msgs.some(m => m.type === 'event' && (m.event === 'awardStep' || m.event === 'awardCeremony')), 2000), 'den nya pulten landar på aktuellt pris');
    pult.send({ type: 'gmcmd', cmd: 'pultHej' });
    const n = steg(bank); await delay(5000);
    ok(steg(bank) === n, 'med pulten tillbaka väntar ceremonin igen');
    pult.send({ type: 'gmcmd', cmd: 'award_next' });
    ok(await vanta(() => steg(bank) > n || ev(bank, 'awardDone'), 2000), 'pulten kan stega vidare');
  } else console.log('  (ceremonin hann bli klar — kortare än väntat, pulten-tillbaka-delen hoppas över)');
  bank.ws.close(); pult.ws.close();
} catch (e) { console.error('✗', e.message); fails++; }
console.log(fails ? `\n✗ ${fails} fel` : '\n✓ Alla tester gick igenom');
klart(fails ? 1 : 0);

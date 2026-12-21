// tools/rost-slut-test.js — Centralmaktens röster EFTER spelstart (öråd + pris) går till riggen SERVERDRIVET,
// en gång per tillfälle. Reglaget rostAuto gatar örådsrösten + prisceremonins röster; kröning/kris kör alltid.
//   Flash          → PÅ → örådet samlas + prisrösterna (intro → lagnamn → kommentar) går ut.
//   Mellan         → AV → inga öråds- eller prisröster alls (default; kröning/kris nås inte i testet).
//   Mellan + toggel → PÅ → spelledaren slog på "centralmeddelanden" → öråd + prisröster går ut.
// Röstläget skickas EXPLICIT i varje delprov (gmcmd rostAuto) så den sparade lägesfilen inte smittar mellan
// proven. Kör mot en rigg-port som inte finns (RIGG_PORT=1) → når aldrig den skarpa riggen; granskar serverns
// [rigg→]-logg. Reserverad testportrymd 8950–8999. Exit 1 vid fel.
//   node tools/rost-slut-test.js
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const delay = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const isEv = ev => m => m.type === 'event' && m.event === ev;

function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const got = [];
  ws.on('message', d => { let m; try { m = JSON.parse(d); } catch { return; } got.push(m);
    // som spel.html: säg till när ÖRÅD-skylten syns → servern skickar örådsrösten och startar priserna (selfplay, 2026-12-21)
    if (m.type === 'event' && m.event === 'awardCeremony') ws.send(JSON.stringify({ type: 'introRost', id: 'orad_samlas' })); });
  const open = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const send = o => ws.send(JSON.stringify(o));
  const wait = async (pred, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = got.find(pred); if (h) return h; await delay(30); } return null; };
  return { ws, got, open, send, wait };
}

// Driv ett parti till (och en bit in i) prisceremonin, returnera serverloggen.
async function korParti(port, variant, { vantaRost, rost } = {}) {
  const srv = spawn('node', [join(HERE, '..', 'server', 'server.js')], { env: { ...process.env, PORT: String(port), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const buf = [];
  srv.stdout.on('data', d => buf.push(d.toString())); srv.stderr.on('data', d => buf.push(d.toString()));
  const logg = () => buf.join('');
  const waitLog = async (pred, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred(logg())) return true; await delay(50); } return false; };
  try {
    if (!await waitLog(l => l.includes(`port ${port}`), 8000)) throw new Error(`testservern startade inte på port ${port}`);
    await delay(200);
    const a = client(port); await a.open;
    a.send({ type: 'hello', lag: 'aker' });
    if (!await a.wait(m => m.type === 'hello-ack', 3000)) throw new Error('ingen hello-ack');
    a.send({ type: 'gmcmd', cmd: 'gm', on: false }); await delay(150);   // tvinga SELFPLAY (server kan ha ärvt GM-läge ur data/spelledare-lage.json) → auto-stegaren kör priserna
    if (variant) { a.send({ type: 'gmcmd', cmd: 'variant', val: variant }); await delay(250); }   // välj version (GM-kommando) → gäller nästa newEngine()
    a.send({ type: 'gmcmd', cmd: 'rostAuto', on: rost === undefined ? null : rost }); await delay(200);   // sätt röstläget EXPLICIT (null=variantens default) → isolerat från sparad lägesfil
    a.send({ type: 'startGame' });
    if (!await a.wait(isEv('roundStart'), 5000)) throw new Error('runda 1 startade aldrig');
    a.send({ type: 'selectCard', tier: 'standard', reqId: 1 });
    await a.wait(m => m.type === 'actionResult' && m.reqId === 1, 2500);
    a.send({ type: 'klar' });
    if (!await a.wait(isEv('awardCeremony'), 6000)) throw new Error('prisceremonin startade aldrig (ingen prisförändring?)');
    // Vänta tills Flash-rösterna hunnit ut (intro→namn→kommentar i första priset), eller en kort stund för Mellan.
    if (variant !== 'flash') { await delay(800); a.send({ type: 'gmcmd', cmd: 'award_next' }); }   // Örådet samlas går ut 0,5 s efter scenbytet
    if (vantaRost) await waitLog(l => /rost:(led|eld|sab)_komm_[1-5]/.test(l), 14000);
    else await delay(9000);
    try { a.ws.close(); } catch {}
    return logg();
  } finally { srv.kill('SIGKILL'); }
}

const rostRader = (log, re) => log.split('\n').filter(l => /^\[rigg→\] ecoloco\/rigg\/intro rost:/.test(l.trim()) && re.test(l));
const antal = (log, id) => log.split('\n').filter(l => l.trim() === `[rigg→] ecoloco/rigg/intro rost:${id}`).length;

try {
  // ——— FLASH: variantens default = rostAuto PÅ ———
  console.log('Flash (default: rostAuto på):');
  const flog = await korParti(8952, 'flash', { vantaRost: true, rost: null });   // null = följ variant → Flash på
  ok(antal(flog, 'orad_samlas') === 1, 'örådet samlas-rösten går ut exakt en gång (en tillfälles-spärr)');
  ok(rostRader(flog, /rost:(led|eld|sab)_intro/).length >= 1, 'minst ett pris-intro ("Årets …") går ut');
  ok(rostRader(flog, /rost:namn_(oxen|bjornen|raven|ornen)/).length >= 1, 'minst ett lagnamn går ut');
  ok(rostRader(flog, /rost:(led|eld|sab)_komm_[1-5]/).length >= 1, 'minst en slumpad kommentar går ut');
  // ingen slutröst får läcka på fel kanal (ljud) eller som okänd nyckel
  ok(!/rost:(namn_aker|namn_skog|namn_tundra|namn_stad)/.test(flog), 'lagnamn skickas med djurnyckel (oxen/bjornen/…), inte lag-id');

  // ——— FLASH + reglaget AV (kvar från ett Mellan-parti) → rösterna går ändå ut: Flash körs obemannat ———
  console.log('Flash + centralmeddelanden AV (kvar från Mellan):');
  const falog = await korParti(8955, 'flash', { vantaRost: true, rost: false });
  ok(antal(falog, 'orad_samlas') === 1 && rostRader(falog, /rost:(led|eld|sab)_intro/).length >= 1, 'reglaget kan inte tysta Flash');

  // ——— MELLAN: default = öråd + prisröster AV ———
  console.log('Mellan (default: öråd + prisröster av):');
  const mlog = await korParti(8953, null, { rost: null });   // null = följ variant → Mellan: av
  ok(antal(mlog, 'orad_samlas') === 0, 'örådsrösten är tyst (gatad av reglaget, default av i Mellan)');
  ok(rostRader(mlog, /./).length === 0, 'inga öråds- eller prisröster alls (kröning/kris nås inte i testet)');

  // ——— MELLAN + SPELLEDARTOGGEL: rostAuto PÅ ———
  console.log('Mellan + centralmeddelanden PÅ (spelledartoggel):');
  const tlog = await korParti(8954, null, { vantaRost: true, rost: true });   // override PÅ → rösterna ska gå ut i Mellan
  ok(antal(tlog, 'orad_samlas') === 1, 'örådet samlas-rösten går ut exakt en gång (toggeln slog på rösterna)');
  ok(rostRader(tlog, /rost:(led|eld|sab)_intro/).length >= 1, 'minst ett pris-intro går ut när spelledaren slagit på');
} catch (e) { ok(false, e.message); }

// Städa: nollställ röst-overriden i den sparade lägesfilen så proven inte lämnar Mellan med rösterna på.
try {
  const LAGE = join(HERE, '..', 'data', 'spelledare-lage.json');
  const l = JSON.parse(readFileSync(LAGE, 'utf8'));
  if (l.rostAutoOverride !== null) { l.rostAutoOverride = null; writeFileSync(LAGE, JSON.stringify(l)); }
} catch { /* ingen lägesfil → inget att städa */ }

console.log(fails ? `\nFAIL: ${fails}` : '\nALLA KONTROLLER GRÖNA — slutröster serverdrivna, gatade av rostAuto');
process.exit(fails ? 1 : 0);

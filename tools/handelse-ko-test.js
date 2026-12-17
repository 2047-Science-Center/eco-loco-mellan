// tools/handelse-ko-test.js — händelser visas bara UNDER byggtiden, aldrig i årsslutet (Klara 2026-12-17).
// Spelar flera Mellan-år mot en riktig server. Krav: ingen händelse skickas till skärmarna när byggtiden är slut eller har
// högst 3 s kvar · spelet fryses vid varje händelse · kön nollställs vid årets slut, det som inte visats är inte förbrukat · kön fastnar aldrig.
//   node tools/handelse-ko-test.js
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';
const PORT = 8962, AR = +(process.env.AR || 4), delay = ms => new Promise(r => setTimeout(r, ms));
const srv = spawn('node', [fileURLToPath(new URL('../server/server.js', import.meta.url))], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
let fel = 0; const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
const post = []; let ar = 0, kvar = null, bygger = false, koKvar = [], S = null;
try {
  for (let i = 0; i < 80 && !logg.includes(`port ${PORT}`); i++) await delay(100);
  const ws = new WebSocket(`ws://localhost:${PORT}`); await new Promise((r, x) => { ws.on('open', r); ws.on('error', x); });
  const send = o => ws.send(JSON.stringify(o)); let req = 1, startT = 0, klarT = null, slut = false;
  ws.on('message', d => {
    const m = JSON.parse(d); if (m.state) S = m.state; const p = m.payload || {};
    if (m.type === 'resolveStart') { bygger = false; kvar = 0; post.push({ ar, slut: true, ko: (S?.companyEventQueue || []).length }); }
    if (m.type === 'paused' && m.auto) { const h = post.filter(x => x.id).at(-1); if (h && Date.now() - h.t < 400) h.fryst = true; }
    if (m.type !== 'event') return;
    if (m.event === 'timer') {
      const ny = p.left === p.full && !p.paused; kvar = p.left;
      if (ny) { bygger = true; ar = S?.round || ar; startT = Date.now();
        for (let i = 0; i < 2; i++) setTimeout(() => send({ type: 'selectCard', tier: 'smutsig', reqId: req++ }), 300 + i * 250);
        // år 2: två spelledarhändelser tätt, och KLAR i pausen mellan dem → den andra nollställs och går att köra igen år 3. År 4: kön lever fortfarande.
        if (ar === 2) setTimeout(() => ['gm_braskord', 'gm_leveransstopp'].forEach(id => send({ type: 'gmcmd', cmd: 'gmEvent', id })), 100);
        if (ar === 3) { post.push({ ar, ledig: !(S?.firedCompanyEvents || []).includes('gm_leveransstopp') }); setTimeout(() => send({ type: 'gmcmd', cmd: 'gmEvent', id: 'gm_leveransstopp' }), 100); }
        if (ar === 4) setTimeout(() => send({ type: 'gmcmd', cmd: 'gmEvent', id: 'gm_ekonomisktstod' }), 100);
        clearTimeout(klarT); klarT = setTimeout(function k() { if (!bygger) return; send({ type: 'eventDismiss' }); send({ type: 'klar' }); klarT = setTimeout(k, 1500); }, 2500); }
    }
    if (m.event === 'companyEvent') { post.push({ t: Date.now(), ar, id: p.id, bygger, kvar }); setTimeout(() => send({ type: 'eventDismiss' }), 3500); }
    if (m.event === 'awardCeremony' || m.event === 'awardStep') setTimeout(() => send({ type: 'gmcmd', cmd: 'award_next' }), 150);
    if (m.event === 'politicsStart' && S?.powerTeam === 'aker') setTimeout(() => send({ type: 'politicsSkip' }), 100);
    if (m.event === 'gameEnd') slut = true;
  });
  // timer kommer som egen meddelandetyp → samma hantering
  ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'timer') ws.emit('message', JSON.stringify({ type: 'event', event: 'timer', payload: m })); });
  send({ type: 'hello', lag: 'aker' }); await delay(200);
  send({ type: 'gmcmd', cmd: 'gm', on: true }); send({ type: 'gmcmd', cmd: 'variant', val: 'mellan' }); await delay(300);
  send({ type: 'startGame' });
  const t0 = Date.now(); while (!slut && ar <= AR && Date.now() - t0 < 420000) await delay(300);
} finally { srv.kill('SIGKILL'); }
console.log('Motorn:');
{ const { EcoLoco } = await import('../spec/engine.js'), { buildEngineConfig } = await import('../server/variant-config.js'), { readFileSync } = await import('node:fs');
  const man = JSON.parse(readFileSync(new URL('../spec/assets.json', import.meta.url), 'utf8')), e = new EcoLoco(buildEngineConfig(man.config || {}, 'mellan')); e.start();
  const visade = []; e.on('companyEvent', p => visade.push(p.id));
  e.fireGmEvent('gm_braskord'); e.fireGmEvent('gm_marknadskrasch'); e.S.pendingOhalsa = ['storm']; const fore = JSON.stringify(e.S.teams.map(t => [t.pengar, t.material]));
  e.handelseStopp(true); e.companyEventResolved();
  ok(visade.join() === 'gm_braskord' && !e.S.companyEventQueue.length && !e.S.pendingOhalsa.length && !e.S.activeCompanyEvent, 'stopp: kön och väntande händelser är tömda');
  ok(e.S.firedCompanyEvents.join() === 'gm_braskord' && JSON.stringify(e.S.teams.map(t => [t.pengar, t.material])) === fore, 'det som inte visats: ingen effekt, inte förbrukat');
  ok(!e.fireGmEvent('gm_marknadskrasch').ok && visade.length === 1, 'under stoppet utlöses inget');
  e.handelseStopp(false); ok(e.fireGmEvent('gm_marknadskrasch').ok && visade.length === 2, 'nästa år går den att utlösa igen'); }
console.log('Servern:');
const h = post.filter(x => x.id);
if (process.env.VISA) for (const x of post.filter(x => x.id || x.slut)) console.log('   ', x.slut ? `— år ${x.ar} slut, ${x.ko} i kö` : `år ${x.ar} ${x.id} · byggtid ${x.bygger ? x.kvar + ' s kvar' : 'SLUT'}${x.fryst ? ' · fryst' : ' · EJ FRYST'}`);
ok(ar > 4 && h.length >= 3, `${ar} år spelade, ${h.length} händelser`);
const sena = h.filter(x => !x.bygger || x.kvar <= 3); ok(!sena.length, `ingen händelse i årsslutet (${sena.map(x => `år ${x.ar}: ${x.id}`).join(', ') || 'inga'})`);
const ofrysta = h.filter(x => !x.fryst); ok(!ofrysta.length, `spelet fryser vid varje händelse (${ofrysta.map(x => `år ${x.ar}: ${x.id}`).join(', ') || 'alla'})`);
ok(new Set(h.map(x => x.id)).size === h.length, 'ingen händelse visas två gånger');
const gm = id => h.find(x => x.id === id)?.ar;
ok(post.some(x => x.ledig) && !h.some(x => x.id === 'gm_leveransstopp' && x.ar === 2), 'två händelser tätt: den andra nollställs vid årets slut och räknas som oanvänd');
ok(gm('gm_leveransstopp') >= 3, `den går att köra igen och visas då (år ${gm('gm_leveransstopp') ?? 'aldrig'})`);
ok(gm('gm_ekonomisktstod') >= 4, `kön låser sig inte: händelsen från år 4 visas (${gm('gm_ekonomisktstod') ?? 'aldrig'})`);
const sagda = (S?.firedCompanyEvents || []).filter(id => !h.some(x => x.id === id)); ok(!sagda.length, `inget är förbrukat utan att ha visats (${sagda.join(', ') || 'ok'})`);
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna'); process.exit(fel ? 1 : 0);

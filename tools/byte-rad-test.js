// tools/byte-rad-test.js — REGRESSIONSTEST: byte utan täckning + byten stängs när byggtiden är slut.
import { spawn } from 'node:child_process';
import { testPort, serverEnv, kravPortLedig } from './testmiljo.js';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROT = join(dirname(fileURLToPath(import.meta.url)), '..'), LAGE = join(ROT, 'data', 'spelledare-lage.json');
const fore = existsSync(LAGE) ? readFileSync(LAGE) : null, PORT = testPort('byte-rad', 8798);
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const delay = ms => new Promise(r => setTimeout(r, ms));
const vanta = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await delay(30); } return false; };
const srv = spawn('node', [join(ROT, 'server', 'server.js')], { env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
async function bank(lag) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), b = { ws, m: [], send: o => ws.send(JSON.stringify(o)) };
  ws.on('message', d => b.m.push(JSON.parse(d)));
  await new Promise((r, f) => { ws.on('open', r); ws.on('error', f); });
  b.send({ type: 'hello', lag }); await vanta(() => b.m.length, 2000);
  b.sist = t => b.m.filter(x => x.type === t).at(-1);
  return b;
}
try {
  if (!await vanta(() => logg.includes(`port ${PORT}`), 8000)) throw new Error(logg);
  const a = await bank('aker'), b = await bank('skog'), c = await bank('stad');
  for (const variant of ['flash', 'mellan']) {
    console.log(`— ${variant}`);
    a.send({ type: 'gmcmd', cmd: 'tilllobby' }); a.send({ type: 'gmcmd', cmd: 'variant', val: variant }); a.send({ type: 'gmcmd', cmd: 'spelledare', on: false });
    a.m = []; b.m = []; a.send({ type: 'startGame' });
    await vanta(() => a.sist('timer') && a.sist('timer').state?.round === 1 && !a.sist('timer').paused, 8000); await delay(300);
    const offer = (give, get, reqId) => a.send({ type: 'tradeOffer', to: 'skog', give, giveCur: 'pengar', get, getCur: 'material', reqId });
    offer(9999, 1, 1);
    ok(await vanta(() => a.sist('tradeResult')?.res.utanRad === 'aker', 1000), 'den som frågar saknar täckning → "DU HAR INTE RÅD"');
    offer(1, 9999, 2); await vanta(() => b.sist('tradeIncoming'), 1000);
    b.send({ type: 'tradeAnswer', offerId: b.sist('tradeIncoming').offerId, accept: true });
    ok(await vanta(() => a.sist('tradeResult').reqId === 2 && a.sist('tradeResult').res.utanRad === 'skog' && b.sist('tradeUtanRad')?.lag === 'skog', 1000), 'den som svarar ja saknar täckning → båda skärmarna får veta det');
    b.m = b.m.filter(x => x.type !== 'tradeIncoming'); offer(1, 1, 3); await vanta(() => b.sist('tradeIncoming'), 1000);
    b.send({ type: 'tradeAnswer', offerId: b.sist('tradeIncoming').offerId, accept: true });
    ok(await vanta(() => a.sist('tradeResult').reqId === 3 && a.sist('tradeResult').res.ok, 1000), 'vanligt byte fungerar');
    ok(b.sist('tradeInfo')?.kod === 'bytt', 'den som sa ja får också en bekräftelse');
    const ny = async (give, get, reqId) => { b.m = b.m.filter(x => !/^trade/.test(x.type)); offer(give, get, reqId); await vanta(() => b.sist('tradeIncoming'), 1000); return b.sist('tradeIncoming')?.offerId; };
    const svar = (x, reqId, kod) => vanta(() => x.sist('tradeResult')?.reqId === reqId && x.sist('tradeResult').res.kod === kod, 1500);
    let oid = await ny(1, 1, 31);
    c.send({ type: 'tradeOffer', to: 'skog', give: 1, giveCur: 'pengar', get: 1, getCur: 'material', reqId: 32 });
    ok(await svar(c, 32, 'upptagen') && b.m.filter(x => x.type === 'tradeIncoming').length === 1, 'två lag frågar samma lag → den andra får "upptagen", den första ligger kvar');
    a.send({ type: 'tradeCancel' });
    ok(await svar(a, 31, 'avbruten') && b.sist('tradeStang')?.kod === 'avbruten', 'AVBRYT → förfrågan försvinner hos det andra laget');
    const fore2 = JSON.stringify(b.sist('tradeStang').state.teams.map(t => [t.pengar, t.material]));
    b.send({ type: 'tradeAnswer', offerId: oid, accept: true });
    ok(await vanta(() => b.sist('tradeInfo')?.kod === 'forsent', 1000) && JSON.stringify(b.sist('tradeInfo').state.teams.map(t => [t.pengar, t.material])) === fore2, 'JA efter avbruten förfrågan → "för sent", inget byte sker');
    oid = await ny(1, 1, 33); a.send({ type: 'gmcmd', cmd: 'pause', on: true }); await delay(1200);
    ok(a.sist('tradeResult')?.reqId !== 33 && !b.sist('tradeStang'), 'paus avbryter inte ett byte som väntar');
    a.send({ type: 'gmcmd', cmd: 'pause', on: false }); await delay(200); b.send({ type: 'tradeAnswer', offerId: oid, accept: true });
    ok(await vanta(() => a.sist('tradeResult').reqId === 33 && a.sist('tradeResult').res.ok, 1000), 'bytet går att godkänna efter pausen');
    const d = await bank('tundra'); await delay(200);
    a.send({ type: 'tradeOffer', to: 'tundra', give: 1, giveCur: 'pengar', get: 1, getCur: 'material', reqId: 35 }); await vanta(() => d.sist('tradeIncoming'), 1000);
    d.ws.terminate(); ok(await svar(a, 35, 'kontakt'), 'laget tappar kontakten → den som frågade får veta det direkt');
    b.m = b.m.filter(x => x.type !== 'tradeIncoming'); offer(1, 1, 4); await vanta(() => b.sist('tradeIncoming'), 1000);
    const id = b.sist('tradeIncoming').offerId;
    a.send({ type: 'klar' }); b.send({ type: 'klar' }); c.send({ type: 'klar' });
    ok(await vanta(() => a.sist('tradeResult').reqId === 4 && a.sist('tradeResult').res.why === 'tiden är slut' && b.sist('tradeStang')?.offerId === id, 2000), 'byggtiden slut → öppen förfrågan stängs på båda skärmarna');
    offer(1, 1, 5);
    ok(await vanta(() => a.sist('tradeResult').reqId === 5 && a.sist('tradeResult').res.why === 'tiden är slut', 1000), 'inga byten efter byggtiden');
  }
} catch (e) { console.error('✗', e.message); fel++; }
srv.kill('SIGKILL'); if (fore) writeFileSync(LAGE, fore); else rmSync(LAGE, { force: true });
console.log(fel ? `✗ ${fel} fel` : '✓ Alla tester gick igenom'); process.exit(fel ? 1 : 0);

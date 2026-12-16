// tools/byte-rad-test.js — REGRESSIONSTEST: byte utan täckning + byten stängs när byggtiden är slut.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROT = join(dirname(fileURLToPath(import.meta.url)), '..'), LAGE = join(ROT, 'data', 'spelledare-lage.json');
const fore = existsSync(LAGE) ? readFileSync(LAGE) : null, PORT = 8798;
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const delay = ms => new Promise(r => setTimeout(r, ms));
const vanta = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await delay(30); } return false; };
const srv = spawn('node', [join(ROT, 'server', 'server.js')], { env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
async function bank(lag) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), b = { m: [], send: o => ws.send(JSON.stringify(o)) };
  ws.on('message', d => b.m.push(JSON.parse(d)));
  await new Promise((r, f) => { ws.on('open', r); ws.on('error', f); });
  b.send({ type: 'hello', lag }); await vanta(() => b.m.length, 2000);
  b.sist = t => b.m.filter(x => x.type === t).at(-1);
  return b;
}
try {
  if (!await vanta(() => logg.includes(`port ${PORT}`), 8000)) throw new Error(logg);
  const a = await bank('aker'), b = await bank('skog');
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
    b.m = b.m.filter(x => x.type !== 'tradeIncoming'); offer(1, 1, 4); await vanta(() => b.sist('tradeIncoming'), 1000);
    const id = b.sist('tradeIncoming').offerId;
    a.send({ type: 'klar' }); b.send({ type: 'klar' });
    ok(await vanta(() => a.sist('tradeResult').reqId === 4 && a.sist('tradeResult').res.why === 'tiden är slut' && b.sist('tradeStang')?.offerId === id, 2000), 'byggtiden slut → öppen förfrågan stängs på båda skärmarna');
    offer(1, 1, 5);
    ok(await vanta(() => a.sist('tradeResult').reqId === 5 && a.sist('tradeResult').res.why === 'tiden är slut', 1000), 'inga byten efter byggtiden');
  }
} catch (e) { console.error('✗', e.message); fel++; }
srv.kill('SIGKILL'); if (fore) writeFileSync(LAGE, fore); else rmSync(LAGE, { force: true });
console.log(fel ? `✗ ${fel} fel` : '✓ Alla tester gick igenom'); process.exit(fel ? 1 : 0);

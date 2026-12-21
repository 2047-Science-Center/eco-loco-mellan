// tools/sjalvspel-atergang-test.js — REGRESSIONSTEST: stationen klarar sig UTAN spelledare.
// Kör riktiga servern på en testport (korta väntetider via env) och spelar Flash till förlust.
//   · SPELA IGEN → år 1 på alla skärmar, utan film · STARTA från lobbyn fungerar efteråt
//   · ingen trycker → automatiskt till attract · alla går mitt i → attract, och bänkarna har kvar sina lag
//   · mitt i ett parti eller MED spelledare gör knappen/automatiken ingenting
// Spelledarläget följer versionen: Flash utan, Mellan med.   node tools/sjalvspel-atergang-test.js
import { spawn } from 'node:child_process';
import { testPort, serverEnv, kravPortLedig } from './testmiljo.js';
import { WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = testPort('sjalvspel-atergang', 8797); await kravPortLedig(PORT); const LAG = ['aker', 'skog', 'tundra', 'stad'];
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const delay = ms => new Promise(r => setTimeout(r, ms));
// RIGG_BROKER pekar på en stängd port så att testet aldrig kan nå den riktiga riggen.
const srv = spawn('node', [join(ROT, 'server', 'server.js')], { env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1', SLUT_ATERGANG_SEK: '4', OVERGIVET_SEK: '4', START_OVERGIVEN_SEK: '4', IGEN_VANTA_SEK: '4' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logg = ''; srv.stdout.on('data', d => logg += d); srv.stderr.on('data', d => logg += d);
function klart(code) { srv.kill('SIGKILL'); process.exit(code); }

async function vanta(pred, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return true; await delay(50); } return false; }
let reqId = 0;
async function bank(lag) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), b = { lag, ws, ev: [], sista: null };
  ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'pong') return; b.sista = m; b.ev.push(m.type === 'event' ? m.event : m.type); if (m.event === 'tilllobby') b.orsak = m.payload?.orsak; });
  await new Promise((r, f) => { ws.on('open', r); ws.on('error', f); });
  b.send = o => ws.send(JSON.stringify(o));
  b.send({ type: 'hello', lag });
  await vanta(() => b.ev.includes('hello-ack'), 3000);
  return b;
}
const fas = b => b.sista?.phase, over = b => !!b.sista?.state?.over;
const rensa = bs => bs.forEach(b => { b.ev = []; b.orsak = null; });

// Alla bygger smutsigt tills ön kollapsar → förlust på något/några år.
async function spelaTillForlust(bs) {
  const t0 = Date.now();
  while (!over(bs[0]) && Date.now() - t0 < 400000) {
    for (const b of bs) { b.send({ type: 'selectCard', tier: 'smutsig', reqId: ++reqId }); }
    await delay(150);
    for (const b of bs) b.send({ type: 'klar' });
    bs[0].send({ type: 'gmcmd', cmd: 'award_next' });                          // Mellan/Skola kör alltid med spelledare: prisutdelningen väntar på award_next
    { const S = bs[0].sista?.state; if (S && !S.proposal && S.proposalChoices?.length && S.powerTeam) bs.find(b => b.lag === S.powerTeam)?.send({ type: 'openProposal', ptype: S.proposalChoices[0] }); }   // Ö-rådet: ordföranden lägger fram
    const p = bs[0].sista?.state?.proposal;
    if (p && !p.resolved) for (const b of bs) b.send({ type: 'vote', choice: 'A' });
    await delay(250);
  }
  return over(bs[0]);
}

try {
  if (!await vanta(() => logg.includes(`port ${PORT}`), 8000)) throw new Error('servern startade inte:\n' + logg);
  const bs = []; for (const l of LAG) bs.push(await bank(l));
  const [a] = bs;

  for (const variant of ['flash']) {
    console.log(`— ${variant.toUpperCase()} utan spelledare`);
    a.send({ type: 'gmcmd', cmd: 'variant', val: variant });
    a.send({ type: 'startGame' });
    ok(await vanta(() => fas(a) === 'spel' && a.sista.state?.round === 1, 4000), 'partiet startar');
    rensa(bs);
    a.send({ type: 'startGame' }); await delay(400);
    ok(fas(a) === 'spel' && !a.ev.includes('start'), 'SPELA IGEN gör inget mitt i ett parti');

    ok(await spelaTillForlust(bs), `partiet slut (år ${a.sista.state?.round}, öh ${a.sista.state?.oh})`);
    rensa(bs);
    bs[1].send({ type: 'spelaIgen' });
    if (variant === 'flash') {                                           // Flash: alla fyra måste trycka
      await delay(2500); ok(over(a) && a.sista.claims.aker === 'human' && a.ev.includes('igenVantar'), 'en har tryckt SPELA IGEN → väntar på de andra');
      bs.forEach(b => b.send({ type: 'spelaIgen' }));
      ok(await vanta(() => a.ev.includes('startCountdown'), 2000), 'alla fyra tryckt → nedräkning'); await vanta(() => fas(a) === 'spel' && !over(a), 12000);
    } else bs[2].send({ type: 'spelaIgen' });                            // två bänkar samtidigt
    ok(await vanta(() => bs.every(b => b.ev.includes('start') && fas(b) === 'spel' && b.sista.state?.round === 1 && !over(b)), 3000), 'SPELA IGEN: ALLA fyra skärmar i år 1');
    await delay(300);
    ok(bs.every(b => b.ev.filter(e => e === 'start').length === 1 && !b.ev.includes('trailer')), 'bara en omstart, ingen film');
    a.send({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(300);
    rensa(bs);
    bs.forEach(b => b.send({ type: 'startWindow' }));
    ok(await vanta(() => bs.every(b => b.ev.includes('startGo')), variant === 'flash' ? 3000 : 18000), 'STARTA fungerar igen (startGo på alla)');

    a.send({ type: 'startGame' }); await vanta(() => fas(a) === 'spel', 3000);
    ok(await spelaTillForlust(bs), 'nästa parti också slut');
    rensa(bs);
    a.send({ type: 'startWindow' });
    ok(await vanta(() => a.ev.includes('tilllobby') && a.ev.includes('startWindow'), 3000), 'STARTA direkt på ett avslutat parti städar och startar');
    a.send({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(300);
  }

  console.log('— Ingen trycker på slutrutan');
  a.send({ type: 'startGame' }); await vanta(() => fas(a) === 'spel', 3000);
  await spelaTillForlust(bs); rensa(bs);
  ok(await vanta(() => bs.every(b => b.ev.includes('tillattract')), 120000), 'alla skärmar till attract av sig själva');
  ok(a.orsak === 'auto', 'orsak = auto (ingen "Spelledaren…"-text)');

  console.log('— Flash: en trycker SPELA IGEN, de andra inte');
  a.send({ type: 'startGame' }); await vanta(() => fas(a) === 'spel', 3000);
  await spelaTillForlust(bs); rensa(bs);
  bs[0].send({ type: 'spelaIgen' });
  for (let i = 0; i < 3; i++) { await delay(1500); a.send({ type: 'rord' }); }   // någon rör skärmen → förlänger INTE väntan
  ok(await vanta(() => bs.every(b => b.ev.includes('tillattract')), 4000) && !a.ev.includes('startCountdown'), 'alla tryckte inte inom tiden → attract, trots att skärmen rörs');

  console.log('— Alla går under övningsåret');
  rensa(bs);
  a.send({ type: 'phaseTutorial' }); await delay(1300);
  for (const b of bs) b.send({ type: 'tutIdle' });
  ok(await vanta(() => LAG.every(l => a.sista?.claims?.[l] === 'bot'), 2000), 'alla lag har blivit botar');
  ok(await vanta(() => a.ev.includes('tillattract'), 9000), 'stationen går till attract i stället för att fastna');
  await delay(300);
  ok(LAG.every(l => a.sista.claims[l] === 'human'), 'bänkarna har fått tillbaka sina lag');
  rensa(bs);
  for (const b of bs) b.send({ type: 'tutReady' });
  ok(await vanta(() => a.ev.includes('startCountdown'), 3000), 'nästa grupps nedräkning startar');
  a.send({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(300);

  console.log('— Flash: alla lag måste trycka STARTA');
  for (const b of bs.slice(0, 3)) b.send({ type: 'startWindow' });
  for (let i = 0; i < 4; i++) { await delay(2000); a.send({ type: 'rord' }); }   // någon är kvar och rör skärmen
  ok(!a.ev.includes('startGo') && LAG.every(l => a.sista.claims[l] === 'human'), '3 av 4 har tryckt → spelet väntar, ingen blir bot');
  bs[3].send({ type: 'startWindow' });
  ok(await vanta(() => bs.every(b => b.ev.includes('startGo')), 1500), 'fjärde trycker → startar direkt');
  a.send({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(300); rensa(bs);
  a.send({ type: 'startWindow' });
  ok(await vanta(() => bs.every(b => b.ev.includes('tillattract')), 7000) && !a.ev.includes('startGo'), 'gruppen gick → startskärmen, inget spel startar');
  await delay(300); rensa(bs);

  console.log('— Flash: inaktiv bänk → bot före byggårets 60 s');
  a.send({ type: 'startGame' }); await vanta(() => a.sista?.type === 'timer' && a.sista.state?.round === 1, 9000);
  const t0 = Date.now();
  a.send({ type: 'selectCard', tier: 'standard', reqId: ++reqId });      // Åker bygger och väntar sedan
  await delay(30000); bs[1].send({ type: 'rord' });                      // Skog bläddrar bland korten
  ok(LAG.every(l => a.sista.claims[l] === 'human'), 'ingen är bot efter 30 s');
  const blev = await vanta(() => a.sista.claims.tundra === 'bot' && a.sista.claims.stad === 'bot', 25000);
  ok(blev && Date.now() - t0 < 58000, `orörda bänkar blev botar efter ${Math.round((Date.now() - t0) / 1000)} s`);
  ok(a.sista.claims.aker === 'human' && a.sista.claims.skog === 'human', 'laget som byggt och laget som rör skärmen är kvar');
  a.send({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(300);

  console.log('— Mellan: alltid MED spelledare');
  a.send({ type: 'gmcmd', cmd: 'variant', val: 'mellan' }); await delay(200); rensa(bs);
  a.send({ type: 'startWindow' }); await delay(400); ok(a.sista.spelledare !== false && !a.ev.includes('startWindow'), 'STARTA från en bänk gör inget');
  a.send({ type: 'startGame' }); await vanta(() => fas(a) === 'spel', 3000);
  await spelaTillForlust(bs);
  rensa(bs);
  await delay(7000);
  ok(!a.ev.includes('tilllobby') && over(a), 'automatiken rör inte partiet — spelledaren bestämmer');
} catch (e) { console.error('✗', e.message); fails++; }
console.log(fails ? `\n✗ ${fails} fel` : '\n✓ Alla tester gick igenom');
klart(fails ? 1 : 0);

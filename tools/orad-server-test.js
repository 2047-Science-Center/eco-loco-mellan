// tools/orad-server-test.js — SERVERTEST för Ö-rådet i Mellan och Skola (steg 3, 2026-12-16): timeout, sena och dubbla
// klick, paus, återanslutning, privata betalningar, sista rådet i Skola och partiloggen. Kör mot en riktig server på egen
// port, utan rigg, med snabb klocka (tools/testhjalp-orad.mjs). Exit 1 vid fel.
//
//   node tools/orad-server-test.js

import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROT = join(HERE, '..');
const PORT = parseInt(process.env.TEST_PORT) || 8930, FART = 20, LAG = ['aker', 'skog', 'tundra', 'stad'];
let fails = 0;
const ok = (c, m, extra = '') => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m} ${extra}`); fails++; } };
const delay = ms => new Promise(r => setTimeout(r, ms));
const spelsek = s => delay(s * 1000 / FART);
async function vanta(pred, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = pred(); if (v) return v; await delay(10); } return null; }

const LAGE = join(ROT, 'data', 'spelledare-lage.json'), lageFore = existsSync(LAGE) ? readFileSync(LAGE) : null;   // återställs efteråt
const srv = spawn('node', ['--import', join(HERE, 'testhjalp-orad.mjs'), join(ROT, 'server', 'server.js')],
  { env: { ...process.env, PORT: String(PORT), FART: String(FART), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
let logg = ''; srv.stdout.on('data', d => { logg += d; }); srv.stderr.on('data', d => { logg += d; });
let ipcId = 0; const ipc = new Map(); srv.on('message', m => { ipc.get(m.id)?.(m.S); ipc.delete(m.id); });
const motor = (satt = null) => new Promise(res => { const id = ++ipcId; ipc.set(id, res); srv.send({ id, ...(satt ? { satt } : {}) }); });

// En skärm. raa = alla mottagna meddelanden som text (läckagekontrollen söker i dem).
async function skarm(lag) {
  const ws = new WebSocket(`ws://localhost:${PORT}`), b = { lag, ws, m: [], raa: [] };
  ws.on('message', d => { b.raa.push(String(d)); b.m.push(JSON.parse(d)); });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  b.send = o => ws.send(JSON.stringify(o));
  b.ev = (namn, fran = 0) => b.m.slice(fran).filter(x => x.type === 'event' && x.event === namn).map(x => x.payload);
  b.send({ type: 'hello', lag });
  await vanta(() => b.m.some(x => x.type === 'hello-ack'));
  b.agare = b.m.find(x => x.type === 'hello-ack').lag;
  return b;
}
const stang = async b => { b.ws.close(); await vanta(() => b.ws.readyState === 3); await delay(30); };
const rigg = fran => logg.slice(fran).split('\n').filter(l => l.startsWith('[rigg→]')).map(l => l.slice(8).trim());

let B = {}, pult;
setInterval(() => { const x = pult?.m.filter(y => ['awardCeremony','awardStep','awardDone'].includes(y.event)).at(-1); if (x && x.event !== 'awardDone' && pult.ws.readyState === 1) pult.send({ type: 'gmcmd', cmd: 'award_next' }); }, 60);
const alla = () => LAG.map(l => B[l]);
const tick = (b, steg) => b.m.filter(x => x.type === 'politicsTimer' && (!steg || x.stage === steg)).at(-1)?.left;
async function starta(variant) {
  for (const b of [...Object.values(B), pult].filter(Boolean)) if (b.ws.readyState === 1) await stang(b);
  B = {}; pult = await skarm(null);
  pult.send({ type: 'gmcmd', cmd: 'spelledare', on: false }); pult.send({ type: 'gmcmd', cmd: 'tilllobby' }); pult.send({ type: 'gmcmd', cmd: 'variant', val: variant }); await delay(50);
  for (const l of LAG) B[l] = await skarm(l);
  pult.send({ type: 'gmcmd', cmd: 'tillrunda1' });
  await vanta(() => B.aker.m.some(x => x.type === 'timer'));
}
// Väntar på byggtid, avslutar året och kör fram till att förslagstiden räknar ner. Returnerar rådets ordförande.
async function tillRad({ round, forslagstid = true } = {}) {
  await vanta(() => { const t = pult.m.filter(x => x.type === 'timer').at(-1); return t && !t.paused && t.left > 0; });
  if (round) await motor({ round });
  const i = pult.m.length;
  alla().forEach(b => b.ws.readyState === 1 && b.send({ type: 'klar' }));
  const start = await vanta(() => pult.ev('politicsStart', i)[0], 12000);
  if (!start) throw new Error('rådet startade aldrig');
  if (forslagstid) await vanta(() => pult.m.slice(i).some(x => x.type === 'politicsTimer' && x.stage === 'propose'));
  return start.power;
}
const radetSlut = i => vanta(() => pult.ev('politicsDone', i)[0], 8000);
const nastaAr = i => vanta(() => pult.m.slice(i).some(x => x.type === 'timer' && !x.paused), 8000);
const RIKA = [[60, 60], [60, 60], [60, 60], [60, 60]];

try {
  if (!await vanta(() => logg.includes(`port ${PORT}`)) || logg.includes('EADDRINUSE')) throw new Error(`servern startade inte på port ${PORT}:\n${logg}`);

  console.log('1) Mellan, råd 1: rätt ordförande, dubbelklick, en röst per lag, omladdning, privata betalningar');
  await starta('mellan');
  {
    const ordf = await tillRad(), i = alla().map(b => b.m.length), o = B[ordf];
    ok(ordf === 'aker', 'Oxen är ordförande');
    await motor({ saldon: [[30, 5], [5, 25], [4, 2], [50, 50]], val: ['gron', 'skatt', 'forbud', 'kustvakt'], oh: 50 });
    B.skog.send({ type: 'openProposal', ptype: 'gron' }); B.skog.send({ type: 'markeraForslag', ptype: 'skatt' });
    o.send({ type: 'openProposal', ptype: 'allians' });
    for (const t of ['skatt', 'skatt', 'gron']) o.send({ type: 'markeraForslag', ptype: t });
    await delay(60);
    ok(B.skog.ev('oradNekad').at(-1)?.orsak === 'ordforande', 'annat lag än ordföranden nekas');
    ok(o.ev('oradNekad').at(-1)?.orsak === 'ogiltigt', 'förslag som inte erbjudits nekas');
    ok(!pult.ev('proposalOpened').length, 'ingen omröstning har öppnats av de nekade trycken');
    // omladdad ordförande: egen markering följer med, tiden startar inte om
    const fore = tick(pult); await stang(o); B.aker = await skarm('aker');
    const lage = (await vanta(() => B.aker.ev('oradLage')[0])) || {};
    ok(B.aker.agare === 'aker' && lage.stage === 'propose' && lage.markerat === 'gron' && lage.left <= fore, 'omladdad ordförande: samma steg, egen markering, tiden fortsätter', JSON.stringify({ lage, fore }));
    B.aker.send({ type: 'openProposal', ptype: 'gron' }); B.aker.send({ type: 'openProposal', ptype: 'gron' });
    await vanta(() => pult.ev('proposalOpened').length); await delay(60);
    ok(pult.ev('proposalOpened').length === 1 && B.aker.ev('oradNekad').at(-1)?.orsak === 'fas', 'dubbelklick: ett förslag, andra trycket nekas');
    B.skog.send({ type: 'vote', yes: true }); B.skog.send({ type: 'vote', yes: false }); B.aker.send({ type: 'vote', yes: false });
    await delay(60);
    let S = await motor();
    ok(S.proposal.votes.skog === true && S.proposal.votes.aker === true && B.skog.ev('oradNekad').at(-1)?.orsak === 'rostat', 'första rösten gäller, även ordförandens JA');
    // omladdning utan röst, rösta, omladdning med röst
    const r0 = tick(pult, 'vote') ?? 20; await stang(B.tundra); B.tundra = await skarm('tundra');
    let l = await vanta(() => B.tundra.ev('oradLage')[0]);
    ok(l?.stage === 'vote' && l.rostat === false && l.left <= r0, 'omladdad under röstningen: rösttiden fortsätter, inte röstat', JSON.stringify(l));
    B.tundra.send({ type: 'vote', yes: true }); await delay(40);
    await stang(B.tundra); B.tundra = await skarm('tundra'); l = await vanta(() => B.tundra.ev('oradLage')[0]);
    B.tundra.send({ type: 'vote', yes: false }); await delay(60); S = await motor();
    ok(l?.rostat === true && S.proposal.votes.tundra === true && B.tundra.ev('oradNekad').at(-1)?.orsak === 'rostat', 'omladdad efter sin röst: kan inte rösta igen');
    const gammal = B.tundra, kopia = await skarm('tundra');   // en andra skärm som bara påstår sig vara laget
    ok(kopia.agare === null && gammal.ws.readyState === 1, 'en andra skärm får inte laget så länge den första lever');
    B.stad.send({ type: 'vote', yes: true });
    await vanta(() => pult.ev('proposalResolved').length); await delay(80); S = await motor();
    ok(S.oh === 64 && JSON.stringify(S.teams.map(t => [t.pengar, t.material])) === '[[27,0],[5,17],[0,0],[42,50]]', 'beslutet verkställs en gång, med rätt betalning', JSON.stringify(S.teams.map(t => [t.pengar, t.material])));
    const bet = Object.fromEntries(LAG.map(x => [x, B[x].ev('oradBetalning')]));
    ok(LAG.every(x => bet[x].length === 1), 'varje lag får en betalningsuppgift');
    ok(JSON.stringify([bet.aker[0].betalt, bet.aker[0].saknades, bet.tundra[0].betalt, bet.tundra[0].saknades, bet.skog[0].saknades]) === '[{"pengar":3,"material":5},"material",{"pengar":4,"material":2},"allt",null]', 'rätt belopp och rätt orsak till rätt lag', JSON.stringify(bet));
    // återanslutning efter avgörandet: bara den egna, och inget verkställs igen
    pult.send({ type: 'gmcmd', cmd: 'pause', on: true });
    await stang(B.aker); B.aker = await skarm('aker'); const ask = await skarm(null); await vanta(() => ask.ev('oradLage').length, 2000); await delay(60); pult.send({ type: 'gmcmd', cmd: 'pause', on: false });
    ok(B.aker.ev('oradLage')[0]?.stage === 'done' && B.aker.ev('oradLage')[0].resultat?.passed === true && B.aker.ev('oradBetalning').length === 1 && B.aker.ev('oradBetalning')[0].betalt.material === 5, 'omladdad efter avgörandet: resultatet och egen betalning igen');
    ok(ask.ev('oradLage').length === 1 && ask.ev('oradBetalning').length === 0 && kopia.ev('oradBetalning').length === 0, 'åskådare och skärm utan lag får ingen betalning');
    S = await motor(); ok(S.oh === 64 && S.teams[0].material === 0 && pult.ev('proposalResolved').length === 1, 'återanslutningen verkställer ingenting igen');
    const lackor = [...alla(), pult, ask, kopia].flatMap(b => b.raa.filter(x => /betalt|begart|saknades|uppgorelse|kalla"/.test(x)).map(x => JSON.parse(x)).filter(x => x.event !== 'oradBetalning').map(x => `${b.lag}:${x.event || x.type}`));
    ok(lackor.length === 0, 'inget annat meddelande innehåller betalningsuppgifter', lackor.join(' '));
    const mark = [...[B.skog, B.tundra, B.stad], pult, ask].some(b => b.raa.some(x => /"markerat":"/.test(x)));
    ok(!mark, 'ingen annan skärm har fått veta vad ordföranden markerade');
    await stang(ask); await stang(kopia); await radetSlut(0); await nastaAr(pult.m.length);
  }

  console.log('2) Sent tryck under bygget');
  {
    const i = pult.m.length; await motor({ val: ['gron', 'skatt', 'forbud', 'kustvakt'] });
    LAG.forEach(l => { B[l].send({ type: 'openProposal', ptype: 'skatt' }); B[l].send({ type: 'vote', yes: true }); }); await delay(100);
    const S = await motor();
    ok(!pult.ev('proposalOpened', i).length && LAG.every(l => B[l].ev('oradNekad').length) && !S.usedProposals.includes('skatt'), 'inget förslag och ingen röst godtas');
  }

  console.log('3) Råd 2: paus, AVSLUTA ÅR mitt i rådet, och tiden går ut');
  {
    const ordf = await tillRad(), o = B[ordf]; ok(ordf === 'skog', 'Björnen är ordförande');
    await motor({ saldon: RIKA, oh: 55 }); let S = await motor(); const val = S.proposalChoices[0], i = pult.m.length, iB = LAG.map(l => B[l].m.length);
    o.send({ type: 'markeraForslag', ptype: val });
    alla().forEach(b => b.send({ type: 'klar' })); await delay(80);
    ok(!pult.m.slice(i).some(x => x.type === 'resolveStart'), 'AVSLUTA ÅR från alla fyra under rådet löser inte året');
    pult.send({ type: 'gmcmd', cmd: 'pause', on: true }); await delay(80);
    const kvar = tick(pult); o.send({ type: 'openProposal', ptype: val }); await spelsek(60);
    ok(tick(pult) === kvar && !pult.ev('oradUtanForslag', i).length, `60 s paus: tiden står still (${kvar} s kvar)`, String(tick(pult)));
    ok(o.ev('oradNekad').at(-1)?.orsak === 'paus' && !pult.ev('proposalOpened', i).length, 'förslag under paus nekas');
    await stang(o); B.skog = await skarm('skog'); await delay(60);
    ok(B.skog.ev('oradLage')[0]?.left === kvar && B.skog.ev('oradLage')[0].markerat === val, 'omladdad under paus: samma tid kvar');
    pult.send({ type: 'gmcmd', cmd: 'pause', on: false });
    await vanta(() => pult.ev('oradUtanForslag', i).length, 6000);
    B.skog.send({ type: 'openProposal', ptype: val }); B.skog.send({ type: 'vote', yes: true }); await delay(80);
    ok(B.skog.ev('oradNekad').length === 2, 'tryck direkt efter tidens slut nekas');
    const med = [pult.ev('oradUtanForslag', i), ...LAG.map((l, k) => B[l].ev('oradUtanForslag', l === 'skog' ? 0 : iB[k]))];
    ok(med.every(x => x.length === 1 && x[0].rubrik === 'INGET FÖRSLAG ANTOGS' && JSON.stringify(x) === JSON.stringify(med[0])), 'alla skärmar får samma meddelande en gång');
    pult.send({ type: 'gmcmd', cmd: 'pause', on: true });   // håll kvar meddelandet medan skärmen laddas om (det visas bara 5,4 s)
    await stang(B.stad); B.stad = await skarm('stad'); await vanta(() => B.stad.ev('oradLage').length, 2000); pult.send({ type: 'gmcmd', cmd: 'pause', on: false });
    ok(B.stad.ev('oradLage')[0]?.stage === 'timeout' && B.stad.ev('oradLage')[0].utanForslag?.rubrik === 'INGET FÖRSLAG ANTOGS', 'omladdad skärm får meddelandet igen');
    S = await motor();
    ok(!pult.ev('proposalOpened', i).length && S.oh === 55 && S.teams.every(t => t.pengar === 60 && t.material === 60) && !S.usedProposals.length, 'ingen omröstning och ingen effekt');
    await radetSlut(i); await nastaAr(pult.m.length);
  }

  console.log('4) Råd 3: rösttiden går ut, utebliven röst = NEJ');
  {
    const ordf = await tillRad(); let S = await motor({ saldon: RIKA, val: ['gron', 'skatt', 'forbud', 'kustvakt'], oh: 50 }); const i = pult.m.length;
    ok(S.proposalKarens.length === 0, 'ingen karens efter rådet utan förslag');
    B[ordf].send({ type: 'openProposal', ptype: 'gron' }); B.aker.send({ type: 'vote', yes: true });
    await vanta(() => pult.ev('proposalResolved', i).length, 5000); S = await motor();
    ok(pult.ev('proposalResolved', i).length === 1 && S.proposal.passed === false && S.oh === 50, 'två uteblivna röster räknas som NEJ, förslaget faller');
    B.stad.send({ type: 'vote', yes: true }); await delay(60); S = await motor();
    ok(S.proposal.votes.stad === false && pult.ev('proposalResolved', i).length === 1, 'sen röst ändrar ingenting');
    await radetSlut(i); await nastaAr(pult.m.length);
  }

  console.log('5) Råd 4: alla skärmar tappas, och bot som ordförande');
  {
    const ordf = await tillRad(), i = pult.m.length; let S = await motor(); const ar = S.round;
    ok(S.proposalKarens[0] === 'gron' && !S.proposalChoices.includes('gron'), 'nedröstat förslag har karens');
    for (const l of LAG) await stang(B[l]);
    await spelsek(5); S = await motor();
    ok(S.round === ar && !pult.m.slice(i).some(x => x.type === 'resolveStart'), 'året hoppas inte över när alla skärmar försvinner');
    for (const l of LAG) B[l] = await skarm(l);
    await vanta(() => B[ordf].ev('oradLage').length, 2000);
    ok(LAG.every(l => B[l].agare === l) && B[ordf].ev('oradLage')[0]?.stage === 'propose', 'alla får tillbaka sina lag mitt i rådet');
    await vanta(() => pult.ev('oradUtanForslag', i).length, 6000); await radetSlut(i); await nastaAr(pult.m.length);
    await stang(B.aker); const j = pult.m.length; const bot = await tillRad({ forslagstid: false });
    ok(bot === 'aker', 'råd 5: Oxen styrs av en bot');
    pult.send({ type: 'gmcmd', cmd: 'pause', on: true }); await spelsek(30);
    ok(!pult.ev('proposalOpened', j).length, 'boten lägger inget förslag under paus');
    pult.send({ type: 'gmcmd', cmd: 'pause', on: false });
    ok(!!await vanta(() => pult.ev('proposalOpened', j)[0], 4000), 'boten lägger sitt förslag när pausen släpps');
    LAG.slice(1).forEach(l => B[l].send({ type: 'vote', yes: false })); await radetSlut(j);
  }

  console.log('6) Partiloggen');
  {
    await delay(150);
    const fil = readdirSync(join(ROT, 'data', 'sessions')).filter(f => f.endsWith('.jsonl')).sort().at(-1);
    const rad = readFileSync(join(ROT, 'data', 'sessions', fil), 'utf8').trim().split('\n').map(x => JSON.parse(x)), av = t => rad.filter(r => r.type === t).map(r => r.payload);
    const st = av('oradStart');
    ok(st.map(x => x.nr).join() === '1,2,3,4,5' && st.every(x => x.erbjudna.length === 4) && st[0].ordforandeTyp === 'manniska' && st[4].ordforandeTyp === 'bot', 'rådets nummer, erbjudna förslag och typ av ordförande');
    ok(av('forslagMarkerat').filter(x => x.nr === 1).map(x => x.forslag).join() === 'skatt,gron', 'markerade kort, en rad per byte');
    ok(av('forslagFramlagt').map(x => `${x.nr}${x.avBot ? 'b' : ''}`).join() === '1,3,5b', 'framlagda förslag, människa och bot');
    const t = av('oradUtanForslag'); ok(t.map(x => x.nr).join() === '2,4' && t[0].orsak === 'tid' && !!t[0].markerat && t[1].markerat === null, 'timeout, med det som i så fall var markerat');
    const a = av('oradAvgjort');
    ok(a.length === 3 && a[0].utfall === 'antaget' && a[1].utfall === 'foll' && a[0].karensNasta[0] === 'gron' && a[0].ohDelta === 14, 'utfall, öhälsa och karens');
    ok(a[0].roster.stad.kalla === 'manniska' && a[1].roster.stad.kalla === 'tid' && a[2].roster.aker.kalla === 'bot', 'varje röst: människa, utgången tid eller bot');
    ok(JSON.stringify(a[0].lag[2]) === '{"teamId":"tundra","begart":{"pengar":8,"material":0},"betalt":{"pengar":4,"material":2},"fatt":{"pengar":0,"material":0}}', 'verkliga betalningar per lag', JSON.stringify(a[0].lag[2]));
    ok(['start', 'proposalOpened', 'proposalResolved', 'roundEnd'].every(x => av(x).length), 'de gamla raderna finns kvar');
    const hamta = async p => (await fetch(`http://localhost:${PORT}${p}`)).status;
    ok(await hamta(`/data/sessions/${basename(fil)}`) === 404 && await hamta(`/DATA/sessions/${basename(fil)}`) === 404 && await hamta('/spel.html') === 200, 'loggen kan inte hämtas av en skärm');
  }

  for (const utanForslag of [false, true]) {
    console.log(`7) Skola, sista rådet ${utanForslag ? 'utan förslag' : 'med beslut'} → slutskärmen`);
    await starta('skola');
    const ordf = await tillRad({ round: 10 }); let S = await motor({ saldon: RIKA, val: ['gron', 'allians', 'skatt', 'kustvakt'], oh: 50 });
    const i = pult.m.length, l0 = logg.length;
    ok(S.finalOrad && S.round === 10 && !S.over, 'rådet hålls efter år 10');
    await stang(B.tundra); B.tundra = await skarm('tundra'); await delay(40);
    ok(B.tundra.ev('oradLage')[0]?.sista === true, 'omladdad i sista rådet');
    if (utanForslag) { await vanta(() => pult.ev('oradUtanForslag', i).length, 6000); }
    else { B[ordf].send({ type: 'openProposal', ptype: 'gron' }); await delay(30); LAG.forEach(l => B[l].send({ type: 'vote', yes: true })); await vanta(() => pult.ev('proposalResolved', i).length); }
    ok(!pult.ev('gameEnd', i).length, 'domen faller inte före resultatet');
    const slut = await radetSlut(i); const t0 = Date.now();
    ok(slut?.slut === true, 'rådet avslutas som det sista');
    const klar = await vanta(() => pult.ev('awardDone', i).find(x => x.over), 4000), sek = (Date.now() - t0) * FART / 1000;
    ok(klar && sek < 5, `slutskärmen kommer efter ${sek.toFixed(1)} s`);
    ok(pult.ev('gameEnd', i).length === 1 && pult.ev('gameEnd', i)[0].won === !utanForslag, utanForslag ? 'öhälsa 50 → förlust' : 'öhälsa 50 + 14 → vinst');
    await spelsek(20); const r = rigg(l0);
    ok(r.filter(x => x.startsWith('ecoloco/rigg/final')).length === 1 && r.findIndex(x => x === 'ecoloco/rigg/scen slut') < r.findIndex(x => x.startsWith('ecoloco/rigg/final')) && r.includes('ecoloco/rigg/scen slut'), 'riggen: mörkt, sedan slutsignalen en gång');
    ok(!pult.ev('kroning', i).length && pult.ev('awardDone', i).filter(x => x.over).length === 1 && !pult.m.slice(i).some(x => x.type === 'timer' && !x.paused), 'ingen kröning, ett slut, inget nytt år');
    await stang(B.stad); B.stad = await skarm('stad'); await delay(50);
    ok(B.stad.ev('gameEnd').length === 1 && B.stad.ev('awardDone')[0]?.over === true, 'omladdad efter slutet får slutskärmen');
  }

  console.log('8) Mellan, sista rådet utan förslag → kröningen');
  {
    await starta('mellan'); await tillRad({ round: 8 }); const i = pult.m.length;
    await vanta(() => pult.ev('oradUtanForslag', i).length, 6000); await radetSlut(i);
    await vanta(() => pult.ev('kroning', i).length, 4000); await spelsek(10);
    ok(pult.ev('kroning', i).length === 1 && !pult.ev('awardDone', i).length, 'kröningen startar en gång, som förut');
  }

  console.log('9) Omstart mitt i rådet');
  {
    await starta('mellan'); const o = await tillRad(); const S = await motor(); B[o].send({ type: 'openProposal', ptype: S.proposalChoices[0] }); await delay(30);
    LAG.forEach(l => B[l].send({ type: 'vote', yes: true })); await vanta(() => pult.ev('proposalResolved').length);
    await starta('mellan'); await tillRad({ forslagstid: false }); const i = pult.m.length; await spelsek(7);
    ok(!pult.ev('politicsDone', i).length, 'en gammal väntan avslutar inte det nya partiets råd');
  }

  for (const variant of ['mellan', 'skola']) {
    console.log(`10) ${variant}: AVSLUTA ÅR i glappet mellan rådet och byggtiden`);
    await starta(variant); await tillRad(); const i = pult.m.length;
    const tryck = () => alla().forEach(b => b.ws.readyState === 1 && b.send({ type: 'klar' }));
    const klarUt = fran => pult.m.slice(fran).filter(x => x.type === 'klarUpdate' && x.klar.length).length;
    const slut = fran => pult.m.slice(fran).findIndex(x => x.type === 'resolveStart');
    tryck(); await delay(60);
    ok(!klarUt(i), 'under rådet nekas trycket');
    await radetSlut(i); const g = pult.m.length; tryck(); await delay(60);
    ok(klarUt(g) === LAG.length && slut(g) < 0, 'i glappet sparas trycken, men året avslutas inte före byggtiden', `${klarUt(g)} ${slut(g)}`);
    await vanta(() => slut(g) >= 0, 6000);
    const t = pult.m.slice(g).findIndex(x => x.type === 'timer' && !x.paused);
    ok(t >= 0 && slut(g) > t && pult.m.slice(g + t, g + slut(g)).filter(x => x.type === 'timer').length === 1, 'året avslutas direkt när byggtiden börjar, utan nytt tryck');
    ok(!!await vanta(() => pult.ev('politicsStart', g)[0], 12000), 'nästa råd kommer');
    await delay(60); ok((await motor()).round === 3 && pult.m.slice(g).filter(x => x.type === 'resolveStart').length === 1, 'bara ett år har gått');
  }

  console.log('11) AVSLUTA ÅR i glappet och sedan paus');
  {
    await starta('mellan'); await tillRad(); const r = pult.m.length; await radetSlut(r); const i = pult.m.length;
    alla().forEach(b => b.send({ type: 'klar' })); await delay(40); pult.send({ type: 'pause', on: true }); await spelsek(12);
    const slut = () => pult.m.slice(i).filter(x => x.type === 'resolveStart').length;
    ok(slut() === 0, 'året står still under pausen');
    pult.send({ type: 'pause', on: false }); ok(await vanta(() => slut() === 1, 2000), 'och avslutas när pausen släpps');
  }
  ok(!/TypeError|ReferenceError|Unhandled/.test(logg), 'inga fel i serverloggen', logg.match(/.*(TypeError|ReferenceError).*/)?.[0]);
} catch (e) { ok(false, `oväntat fel: ${e.stack}`); console.error(logg.split('\n').filter(l => !l.startsWith('[rigg')).slice(-15).join('\n')); }
srv.kill('SIGKILL');
if (lageFore) writeFileSync(LAGE, lageFore);
console.log(fails ? `\n[orad-server] ${fails} TEST MISSLYCKADES` : '\n[orad-server] ALLA TESTER OK');
process.exit(fails ? 1 : 0);

// tools/orad-urval-test.js — RIKTAT test för Ö-rådets urval i Mellan och Skola (beslut Klara 2026-12-16).
// Fyra förslag med fast fördelning, ett råds karens, sista rådet utan Framtid, Skolas sista råd efter år 10.
// Assertions → exit 1 vid fel.
//
//   node tools/orad-urval-test.js

import { EcoLoco } from '../spec/engine.js';
import { PROPOSALS, proposalById } from '../spec/content/proposals.js';
import { VARIANTS } from '../spec/config/variants/index.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const VANLIGT = 'cooperation1 future1 polluter1 sector1', SISTA = 'cooperation2 polluter1 sector1';
const fordelning = ids => {
  const m = {}; for (const id of ids) { const c = proposalById(id).category; m[c] = (m[c] || 0) + 1; }
  return Object.keys(m).sort().map(k => k + m[k]).join(' ');
};
const rattUrval = (S, vantad) => S.proposalChoices.length === 4 && new Set(S.proposalChoices).size === 4
  && fordelning(S.proposalChoices) === vantad && !S._proposalWarnings;

// Spelar ett helt parti utan byggen. lagg(S, nr) → id att lägga fram, eller null (inget förslag i tid). Alla råd returneras.
function parti(id, seed, { lagg = S => S.proposalChoices[0], ja = 3 } = {}) {
  const e = new EcoLoco({ ...VARIANTS[id], seed }), rad = [], slut = [];
  const radet = sista => {
    const S = e.getState();
    const r = { sista, round: S.round, ordf: S.powerTeam, val: [...S.proposalChoices], karens: [...(S.proposalKarens || [])], ratt: rattUrval(S, sista ? SISTA : VANLIGT), over: S.over };
    const typ = lagg(S, rad.length + 1);
    if (typ) {
      e.openProposal(typ, S.powerTeam);
      S.teams.forEach((t, i) => e.vote(t.id, i < ja));
      r.lagt = typ; r.antaget = S.proposal.passed;
    }
    rad.push(r);
  };
  e.on('gameEnd', p => slut.push(p));
  e.on('finalOrad', () => { radet(true); e.avslutaSistaOradet(); });
  e.start();
  for (let i = 0; i < 40 && !e.getState().over; i++) {
    e.endRound();
    if (!e.getState().over) radet(false);
  }
  return { e, rad, slut };
}

console.log('1) Fördelningen i hela partier, och rätt antal råd');
for (const [id, antal] of [['mellan', 8], ['skola', 10]]) {
  let ratt = true, rader = true, sist = true, framtidNastSist = true, sistFramtid = false;
  for (let seed = 1; seed <= 200; seed++) {
    const { rad, slut } = parti(id, seed);
    if (!rad.every(r => r.ratt)) ratt = false;
    if (rad.length !== antal || slut.length !== 1) rader = false;
    const s = rad.at(-1), n = rad.at(-2);
    if (!(s.sista && rad.filter(r => r.sista).length === 1)) sist = false;
    if (!n.val.some(x => proposalById(x).category === 'future')) framtidNastSist = false;
    if (s.val.some(x => proposalById(x).category === 'future')) sistFramtid = true;
  }
  ok(ratt, `${id}: alltid fyra olika förslag, rätt fördelning och inga varningar (200 partier)`);
  ok(rader, `${id}: ${antal} råd och ett slut per parti`);
  ok(sist, `${id}: exakt ett sista råd, och det ligger sist`);
  ok(framtidNastSist, `${id}: Framtid finns i det näst sista rådet`);
  ok(!sistFramtid, `${id}: Framtid finns aldrig i det sista rådet`);
}

console.log('2) Urvalet räcker vid varje möjlig karens');
for (const id of ['mellan', 'skola']) {
  let fel = 0, n = 0;
  for (const sista of [false, true]) for (const oh of [50, 15]) for (const k of [null, ...PROPOSALS.map(p => p.id)]) {
    const e = new EcoLoco(VARIANTS[id]); e.start();
    const S = e.getState(); S.oh = oh; S.finalOrad = sista; S.proposalKarens = k ? [k] : [];
    for (let i = 0; i < 100; i++) {
      e._rollProposalChoices(); n++;
      if (!rattUrval(S, sista ? SISTA : VANLIGT) || S.proposalChoices.includes(k) || (oh >= 20 && S.proposalChoices.includes('krispaket'))) fel++;
    }
  }
  ok(fel === 0, `${id}: ${n} lottningar utan fel (${fel} fel)`);
}

console.log('3) Karens: ett råd, oavsett utfall');
for (const id of ['mellan', 'skola']) for (const [namn, ja] of [['antaget', 3], ['nedröstat', 1]]) {
  let sparrat = true, utfall = true, bara = true, tillbaka = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { rad } = parti(id, seed, { ja });
    rad.forEach((r, i) => {
      if (r.lagt !== 'marknadsavtal' && r.antaget !== (ja === 3)) utfall = false;
      if (!i) return;
      const fore = rad[i - 1].lagt;
      if (r.val.includes(fore)) sparrat = false;
      if (JSON.stringify(r.karens) !== JSON.stringify([fore])) bara = false;
      if (i > 1 && r.val.includes(rad[i - 2].lagt)) tillbaka++;
    });
  }
  ok(utfall, `${id}, ${namn}: utfallet är det avsedda`);
  ok(sparrat, `${id}, ${namn}: erbjuds aldrig i nästa råd`);
  ok(bara, `${id}, ${namn}: bara det framlagda har karens, inte de som bara visats`);
  ok(tillbaka > 0, `${id}, ${namn}: kan erbjudas igen rådet därefter (${tillbaka} gånger)`);
}

console.log('4) Inget framlagt förslag → ingen karens');
for (const id of ['mellan', 'skola']) {
  const { rad } = parti(id, 7, { lagg: (S, nr) => nr === 1 ? S.proposalChoices[0] : null });
  ok(rad[1].karens.length === 1 && rad.slice(2).every(r => r.karens.length === 0), `${id}: karens efter råd 1, sedan tom`);
  ok(rad.every(r => r.ratt), `${id}: fördelningen stämmer ändå`);
}

console.log('5) Skola: domen faller efter sista rådet');
{
  const prova = (oh, typ) => {
    const e = new EcoLoco({ ...VARIANTS.skola, seed: 3 }), slut = []; let fore = null;
    e.on('gameEnd', p => slut.push(p));
    e.on('finalOrad', () => {
      const S = e.getState(); fore = { over: S.over, slut: slut.length, round: S.round };
      S.oh = oh; S.teams.forEach(t => { t.pengar = 100; }); S.proposalChoices = ['gron', 'allians', 'skatt', 'kustvakt'];
      if (typ) { e.openProposal(typ, S.powerTeam); S.teams.forEach(t => e.vote(t.id, true)); }
      e.avslutaSistaOradet();
    });
    e.start(); for (let i = 0; i < 10; i++) e.endRound();
    return { fore, slut, S: e.getState() };
  };
  const utan = prova(50, null), med = prova(50, 'gron');
  ok(utan.fore && !utan.fore.over && utan.fore.slut === 0 && utan.fore.round === 10, 'rådet hålls efter år 10, innan partiet är avgjort');
  ok(utan.slut.length === 1 && utan.slut[0].won === false, 'öhälsa 50 utan beslut → förlust');
  ok(med.slut.length === 1 && med.slut[0].won === true && med.S.oh === 64, 'öhälsa 50 + Grön satsning (+14) → vinst');
}

console.log('6) Utan inställningarna är motorn oförändrad');
{
  const naken = new EcoLoco({ seed: 1, rounds: 2 }); let sista = 0; naken.on('finalOrad', () => sista++);
  naken.start(); naken.endRound(); naken.endRound();
  ok(sista === 0 && naken.getState().over, 'naken motor: inget sista råd');
  ok(naken.getState().proposalKarens === undefined, 'naken motor: ingen karens');
  const fl = new EcoLoco({ ...VARIANTS.flash, seed: 1 }); let f = 0; fl.on('finalOrad', () => { f++; fl.avslutaSistaOradet(); });
  fl.start(); for (let i = 0; i < 4; i++) fl.endRound();
  ok(f === 1 && fl.getState().proposalKarens === undefined && fl.getState().proposalChoices === undefined, 'Flash: sista dilemmat kvar, ingen politik eller karens');
}

console.log(fails === 0 ? '\n[orad-urval] ALLA TESTER OK' : `\n[orad-urval] ${fails} TEST MISSLYCKADES`);
process.exit(fails === 0 ? 0 : 1);

// tools/mellan-balans-test.js — Balansbesluten för Mellan 2026-12-16 (design/MELLAN-BALANS-IMPLEMENTERINGSPLAN.md).
// Byggs ut ett steg i taget. Nu: STEG 1–4 (config, värden, prestationsmotorn, ingen automatisk popup år 1) — de variantstyrda nycklarna och Mellans nya värden (standard −2,
// liten kris −3, stor kris −6, Uppror 0, Miljölyft +18); Flash och Skola bevisas oförändrade.
// Steg 3–4 (prestationsvillkor, modell C, inga popuper år 1) läggs till här.
//
//   node tools/mellan-balans-test.js

import { EcoLoco, handFor } from '../spec/engine.js';
import { VARIANTS } from '../spec/config/variants/index.js';
import { PROPOSALS } from '../spec/content/proposals.js';
import { DILEMMAS } from '../spec/content/dilemmas.js';
import { GM_EVENTS } from '../spec/content/gm-events.js';
import { readFileSync } from 'node:fs';

let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };

const motor = (variant, extra = {}) => {
  const e = new EcoLoco({ seed: 3, ...VARIANTS[variant], ...extra });
  e.start();
  return e;
};
const kris = e => {                             // tvinga fram båda krisgraderna för Åker och läs deras öhälsoeffekt
  const t = e.team('aker'); t.impactNeg = -99; e.S.round = 8;
  const oh = {}; e.on('companyEvent', p => { if (p.id === 'aker_minor') oh.minor = p.ohalsa; if (p.id === 'aker_major') oh.major = p.ohalsa; });
  e.fireDueCrises();
  for (let g = 0; e.getState().activeCompanyEvent && g < 10; g++) e.companyEventResolved();
  return oh;
};
const uppror = e => { let oh = null; e.on('companyEvent', p => { if (p.id === 'uppror') oh = p.ohalsa; }); e._queuePrestation('uppror', 'aker'); return oh; };
const miljolyftVantar = (e, netto) => {          // vid bokslut: vilket netto krävs för att MILJÖLYFT ska bli väntande?
  e.S.ohAtYearStart = 40; e.S.oh = 40 + netto; e.S.pendingOhalsa = []; e.S.firedCompanyEvents = [];
  e._qualifyPendingOhalsa();
  return e.S.pendingOhalsa.includes('miljolyft');
};

// Förväntade värden per version EFTER beslutet 2026-12-16 (omfattar nu Mellan OCH Skola; standard −2 gäller alla tre).
// Mellan och Skola delar samma balansregler (spec/config/shared-balance.js). Flash lämnas för egen balansering (Miljölyft +15).
const DELAD = { standard: -2, minor: -3, major: -6, uppror: 0, miljolyft: 18 };
const FORV = {
  flash:  { standard: -2, minor: null, major: null, uppror: null, miljolyft: 15 },   // Flash saknar företagskriser/prestationer
  mellan: DELAD,
  skola:  DELAD,
};

console.log('1) Varje version har precis sina värden (standard −2 gemensamt; Mellan = Skola; Flash +15)');
for (const v of ['flash', 'mellan', 'skola']) {
  const f = FORV[v], e = motor(v);
  const hand = r => handFor(r, e.cfg);
  ok(['aker', 'skog', 'tundra', 'stad'].every(r => hand(r).find(c => c.tier === 'standard').oh === f.standard), `${v}: standardbyggnad ${f.standard} i alla fyra områden`);
  ok(['aker', 'skog', 'tundra', 'stad'].every(r => hand(r).find(c => c.tier === 'smutsig').oh === -6 && hand(r).find(c => c.tier === 'gron').oh === 3), `${v}: smutsig −6 och grön +3`);
  ok(motor(v).selectCard('aker', 'standard').card.oh === f.standard, `${v}: bygge av standard ger ${f.standard}`);
  ok(e.cfg.miljolyftNetto === f.miljolyft, `${v}: Miljölyft kräver +${f.miljolyft}`);
  ok(miljolyftVantar(e, f.miljolyft) && !miljolyftVantar(e, f.miljolyft - 1), `${v}: Miljölyft slår vid +${f.miljolyft} men inte vid +${f.miljolyft - 1}`);
  if (VARIANTS[v].features?.companyCrises) {
    const k = kris(motor(v));
    ok(k.minor === f.minor && k.major === f.major, `${v}: liten kris ${f.minor}, stor kris ${f.major} (fick ${k.minor}/${k.major})`);
  } else ok(!VARIANTS[v].features?.companyCrises, `${v}: har inga företagskriser`);
  if (VARIANTS[v].features?.companyEvents) ok(uppror(motor(v)) === f.uppror, `${v}: Uppror ${f.uppror} öhälsa`);
  else ok(!VARIANTS[v].features?.companyEvents, `${v}: har inga prestationshändelser`);
}

console.log('1b) Mellan och Skola DELAR balansregler (ingen duplicerad konfiguration); Skola behåller sina versionsegenskaper; Flash orörd');
{
  const NYCKLAR = ['crisisOhalsa', 'companyEventOverride', 'miljolyftNetto', 'prestation'];
  ok(NYCKLAR.every(k => JSON.stringify(VARIANTS.mellan[k]) === JSON.stringify(VARIANTS.skola[k]) && VARIANTS.mellan[k] !== undefined), 'Mellan och Skola har identiska balansnycklar (kommer från samma delade fil)');
  ok(VARIANTS.mellan.prestation === VARIANTS.skola.prestation, 'samma objekt delas (inte kopierat per variant)');
  ok(VARIANTS.skola.rounds === 10 && VARIANTS.mellan.rounds === 8 && VARIANTS.flash.rounds === 4, 'spelår: Skola 10, Mellan 8, Flash 4 (versionsegenskaper behålls)');
  ok(VARIANTS.skola.timerSec === 180 && VARIANTS.skola.features.complexEvents === true, 'Skola behåller byggtid 180 s och Resursbrist (complexEvents)');
  ok(NYCKLAR.every(k => VARIANTS.flash[k] === undefined), 'Flash har INGA av de delade balansnycklarna (balanseras separat)');
  ok(motor('flash').cfg.prestation === null && motor('flash').cfg.miljolyftNetto === 15 && motor('flash').cfg.crisisOhalsa === null, 'Flash: gamla prestationsregler, Miljölyft +15, inga krisöverstyrningar');
  const s = motor('skola', { ...{ } }); s.S.round = 1; s.S.oh = 25;
  ok(s.cfg.features.complexEvents && s.cfg.resursbristProdFaktor === 0.8, 'Skolas Resursbrist-konfiguration orörd (produktion ×0,8)');
}

console.log('2) Oförändrat i Mellan: spärrar, trösklar, resursförluster och Uppror-ekonomin');
{
  const e = motor('mellan');
  ok(JSON.stringify(e.cfg.companyCrisisThreshold) === JSON.stringify({ minor: -15, major: -25 }), 'kriströsklar −15/−25');
  ok(JSON.stringify(e.cfg.companyCrisisMinRound) === JSON.stringify({ minor: 2, major: 4 }), 'krisernas årtalsspärrar år 2/4');
  let k = null; e.on('companyEvent', p => { if (p.id === 'aker_minor') k = p; });
  e.team('aker').impactNeg = -99; e.S.round = 8; e.fireDueCrises();
  ok(k && k.dMaterial === -10, 'liten kris förlorar fortfarande 10 material');
  const u = motor('mellan'); let up = null; u.on('companyEvent', p => { if (p.id === 'uppror') up = p; }); u._queuePrestation('uppror', 'aker');
  ok(up && up.dPengar === -15 && up.dMaterial === -10, 'Uppror: −15 pengar, −10 material kvar');
}

console.log('3) Byggnadsbanken: standard −2 är en gemensam grundregel; cfg.buildingImpact finns kvar för framtida variantavvikelser');
{
  ok(['aker', 'skog', 'tundra', 'stad'].every(r => handFor(r).find(c => c.tier === 'standard').oh === -2), 'handFor utan cfg ger bankens −2 för alla områden');
  const e = motor('mellan', { buildingImpact: { standard: -4 } });
  ok(handFor('aker', e.cfg).find(c => c.tier === 'standard').oh === -4 && handFor('aker', motor('skola').cfg).find(c => c.tier === 'standard').oh === -2, 'en variant KAN överstyra per nivå (arkitekturen tillåter framtida avvikelser) utan att påverka andra');
}

// ═══════════════ STEG 3: prestationsmotorn (cfg.prestation, bara Mellan) ═══════════════
const PREST = ['framtidsvisionar', 'gronomstallning', 'gronafonden', 'expansion'];
const prestMotor = (variant = 'mellan', extra = {}) => {
  const e = motor(variant, extra); const evs = [];
  e.on('companyEvent', p => evs.push({ id: p.id, team: p.teamId }));
  return { e, evs };
};
// Ett bygge med fulla fickor. nollaAntal=true håller Expansion borta (byggen/år nollas) när testet gäller något annat.
const bygg = (m, lag, tier, nollaAntal = true) => {
  const t = m.e.team(lag); t.pengar = 999; t.material = 999; if (nollaAntal) t._builtThisYear = 0;
  const r = m.e.selectCard(lag, tier);
  for (let g = 0; m.e.getState().activeCompanyEvent && g < 20; g++) m.e.companyEventResolved();
  return r;
};
const prest = m => m.evs.filter(x => PREST.includes(x.id)).map(x => x.id);
const ar = (m, n) => { m.e.S.round = n; };
// Sätt lagets produktionskapacitet utan att bygga: lägger slots direkt (smutsig 9, standard 7, grön 5 per år).
const slotsFor = (m, lag, tiers) => { for (const tier of tiers) m.e.team(lag).slots.push({ tier, asset: `${lag}_${tier}` }); };
const andraHog = (m, utom = 'aker', tiers = ['smutsig', 'smutsig', 'smutsig']) => { for (const l of ['skog', 'tundra', 'stad']) if (l !== utom) slotsFor(m, l, tiers); };

console.log('3) GRÖNA FONDEN: 5 gröna totalt, tidigast år 2');
{
  let m = prestMotor(); ar(m, 1); for (let i = 0; i < 6; i++) bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('gronafonden'), 'år 1: slår inte ens med 6 gröna');
  m = prestMotor(); ar(m, 2); for (let i = 0; i < 4; i++) bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('gronafonden'), 'år 2: 4 gröna räcker inte (var 3)');
  bygg(m, 'aker', 'gron');
  ok(prest(m).join() === 'gronafonden', 'år 2: slår på femte gröna');
}

console.log('3b) GRÖNA FONDEN: eget miljönetto från alla egna byggen minst 0 (tillägg 2026-12-16)');
for (const v of ['mellan', 'skola']) {
  const P = VARIANTS[v].prestation.gronafonden, fick = m => prest(m).join() === 'gronafonden';
  ok(P.minYear === 2 && P.minGron === 5 && P.minNetto === 0, `${v}: år 2, 5 gröna, netto 0`);
  // Smutsiga och standard först, gröna sist. År 2: ingen annan prestation kan slå.
  const parti = (gron, std, smu, extra) => { const m = prestMotor(v, extra); ar(m, 2);
    for (const [n, tier] of [[smu, 'smutsig'], [std, 'standard'], [gron, 'gron']]) for (let i = 0; i < n; i++) bygg(m, 'aker', tier); return m; };
  for (const [g, s, d, netto, ja] of [[5, 0, 2, 3, true], [5, 1, 2, 1, true], [5, 2, 2, -1, false], [5, 0, 3, -3, false], [6, 0, 3, 0, true]]) {
    const m = parti(g, s, d);
    ok(m.e.team('aker').totalImpact === netto && fick(m) === ja, `${v}: ${g} gröna + ${s} standard + ${d} smutsiga = ${netto} → ${ja ? 'ja' : 'nej'}`);
  }
  // Blockerad: inget förbrukat, köat eller reserverat. Samma lag kan kvalificera sig senare, eller ett annat lag före.
  let m = parti(5, 0, 3);
  ok(!m.e.S.firedCompanyEvents.includes('gronafonden') && !m.e.S.companyEventQueue.length && !m.e.team('aker')._prestThisYear, `${v}: stoppad av nettot → inte förbrukad, köad eller räknad mot taket`);
  ar(m, 4); m.e.team('aker')._gronStreak = 0; const p0 = 999 - handFor('aker', m.e.cfg).find(c => c.tier === 'gron').kp; bygg(m, 'aker', 'gron');
  ok(fick(m) && m.e.team('aker').pengar === p0 + 5, `${v}: samma lag kvalificerar sig senare (−3 → 0) och får +5 pengar`);
  m = parti(5, 0, 3); for (let i = 0; i < 5; i++) bygg(m, 'skog', 'gron');
  ok(fick(m) && m.evs.at(-1).team === 'skog', `${v}: ett annat lag kan få den i stället`);
  bygg(m, 'aker', 'gron');
  ok(fick(m), `${v}: bara en gång per parti`);
  // Det nyss uppförda bygget ingår, även när det sänker nettot (5 gröna år 1, +15; smutsiga år 2).
  m = prestMotor(v); ar(m, 1); for (let i = 0; i < 5; i++) bygg(m, 'aker', 'gron'); m.e.team('aker').totalImpact = 5; ar(m, 2); bygg(m, 'aker', 'smutsig');
  ok(!prest(m).length && m.e.team('aker').totalImpact === -1, `${v}: netto 5 före och −1 efter bygget → nej`);
  // Värdena kommer ur konfigurationen: med smutsig −7 blir 5 gröna + 2 smutsiga +1 och 6 + 3 blir −3.
  ok(fick(parti(5, 0, 2, { buildingImpact: { smutsig: -7 } })) && !prest(parti(6, 0, 3, { buildingImpact: { smutsig: -7 } })).length, `${v}: räknas på konfigurationens värden`);
  // Inget annat än egna byggen rör nettot: alla förslag, spelledarhändelser, dilemman, kriser och årsskiften.
  m = parti(5, 0, 3); const e = m.e, netto = () => e.S.teams.map(t => t.totalImpact).join(), fore = netto(); let ohRort = 0;
  const tom = () => { for (let g = 0; e.getState().activeCompanyEvent && g < 50; g++) e.companyEventResolved(); };
  const kor = fn => { e.S.oh = 50; e.S.over = false; e.S.teams.forEach(t => { t.pengar = t.material = 100; }); fn(); tom(); if (e.S.oh !== 50) ohRort++; };
  const rosta = val => e.S.teams.forEach(t => { if (e.S.proposal) e.vote(t.id, val(t.id)); });
  for (const p of PROPOSALS) kor(() => { e.S.proposal = { type: p.type, by: 'aker', votes: {}, resolved: false, passed: false }; rosta(id => id !== 'stad'); });
  for (const g of GM_EVENTS) kor(() => e.fireGmEvent(g.id));
  for (const d of DILEMMAS) for (const a of ['A', 'B']) kor(() => { e.S.proposal = null; e.openDilemma(d.id); rosta(() => a); });
  kor(() => { e.team('aker').impactNeg = -99; e.S.round = 8; e.fireDueCrises(); });
  kor(() => { e.S.round = 5; e.S.proposal = null; e.endRound(); });
  ok(netto() === fore && ohRort > 10, `${v}: politik, dilemman, kriser och händelser rör inte nettot (${ohRort} av dem ändrade öns hälsa)`);
}

console.log('4) EXPANSION: 3 byggen samma år, tidigast år 3');
{
  let m = prestMotor(); ar(m, 2); for (let i = 0; i < 3; i++) bygg(m, 'aker', 'standard', false);
  ok(!prest(m).includes('expansion'), 'år 2: slår inte (var år 1)');
  m = prestMotor(); ar(m, 3); bygg(m, 'aker', 'standard', false); bygg(m, 'aker', 'standard', false);
  ok(!prest(m).includes('expansion'), 'år 3: två byggen räcker inte');
  bygg(m, 'aker', 'standard', false);
  ok(prest(m).join() === 'expansion', 'år 3: slår på tredje bygget samma år');
}

console.log('5) GRÖN OMSTÄLLNING: ≥2 faktiskt smutsiga någon gång före + 3 gröna i obruten följd, tidigast år 3');
{
  let m = prestMotor(); ar(m, 3);
  bygg(m, 'aker', 'smutsig'); bygg(m, 'aker', 'standard'); bygg(m, 'aker', 'smutsig'); bygg(m, 'aker', 'standard');   // standard får ligga emellan och efter
  bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('gronomstallning'), 'två gröna räcker inte (var 2 i följd)');
  bygg(m, 'aker', 'gron');
  ok(prest(m).join() === 'gronomstallning', 'slår på tredje gröna i följd efter två smutsiga (standard emellan godkänt)');
  m = prestMotor(); ar(m, 3); for (let i = 0; i < 5; i++) bygg(m, 'aker', 'standard'); for (let i = 0; i < 3; i++) bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('gronomstallning'), 'standardbyggnader räknas INTE som smutsiga (5 standard + 3 gröna ger inget)');
  m = prestMotor(); ar(m, 3); bygg(m, 'aker', 'smutsig'); for (let i = 0; i < 4; i++) bygg(m, 'aker', 'standard'); for (let i = 0; i < 3; i++) bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('gronomstallning'), 'bara EN smutsig räcker inte');
  m = prestMotor(); ar(m, 3); bygg(m, 'aker', 'smutsig'); bygg(m, 'aker', 'smutsig'); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'standard'); bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('gronomstallning'), 'bruten svit (standard mitt i) ger ingen utlösning');
  m = prestMotor(); ar(m, 2); bygg(m, 'aker', 'smutsig'); bygg(m, 'aker', 'smutsig'); for (let i = 0; i < 3; i++) bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('gronomstallning'), 'år 2: slår inte (tidigast år 3)');
}

console.log('5b) Inget krav på företagets RELATIVA miljöpåverkan: öns största förorenare kan belönas (Grön omställning, Gröna fonden)');
for (const v of ['mellan', 'skola']) {
  const m = prestMotor(v); ar(m, 3);
  for (const l of ['skog', 'tundra', 'stad']) m.e.team(l).impactNeg = -2;                       // de andra är nästan rena
  bygg(m, 'aker', 'smutsig'); bygg(m, 'aker', 'smutsig'); bygg(m, 'aker', 'smutsig');          // Åker blir klart största förorenare (−18)
  const störst = ['skog', 'tundra', 'stad'].every(l => m.e.team('aker').impactNeg < m.e.team(l).impactNeg);
  for (let i = 0; i < 3; i++) bygg(m, 'aker', 'gron');
  ok(störst && m.e.team('aker').impactNeg === -18, `${v}: Åker är största förorenaren (impactNeg −18 mot −2)`);
  ok(prest(m).join() === 'gronomstallning', `${v}: ...och får ändå Grön omställning (ingen relativ miljökrav)`);
  const g = prestMotor(v); ar(g, 2); for (const l of ['skog', 'tundra', 'stad']) g.e.team(l).impactNeg = 0;
  bygg(g, 'aker', 'smutsig'); bygg(g, 'aker', 'smutsig'); for (let i = 0; i < 5; i++) bygg(g, 'aker', 'gron');
  ok(prest(g).join() === 'gronafonden', `${v}: största förorenaren får även Gröna fonden vid 5 gröna och netto +3`);
}

console.log('6) FRAMTIDSVISIONÄR: obruten svit om 3 över ≥2 spelår, lägsta produktion (delad lägsta räknas, mäts EFTER bygget), tidigast år 4');
{
  // Fyrar: svit över två år, lägst produktion
  let m = prestMotor(); andraHog(m); ar(m, 3); bygg(m, 'aker', 'gron'); ar(m, 4); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron');
  ok(prest(m).join() === 'framtidsvisionar', 'svit över år 3–4 och lägst produktion (15 mot 27) → slår');
  // Alla tre gröna samma år
  m = prestMotor(); andraHog(m); ar(m, 4); for (let i = 0; i < 3; i++) bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('framtidsvisionar'), 'tre gröna men alla under samma spelår → slår inte');
  // Bruten svit
  m = prestMotor(); andraHog(m); ar(m, 3); bygg(m, 'aker', 'gron'); ar(m, 4); bygg(m, 'aker', 'standard'); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('framtidsvisionar'), 'bruten svit (standard mitt i) → slår inte');
  // År
  m = prestMotor(); andraHog(m); ar(m, 2); bygg(m, 'aker', 'gron'); ar(m, 3); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('framtidsvisionar'), 'år 3: slår inte (tidigast år 4)');
  // Ej lägst produktion (en annan har lägre)
  m = prestMotor(); slotsFor(m, 'skog', ['smutsig']); slotsFor(m, 'tundra', ['smutsig']); /* stad: 0 */ ar(m, 3); bygg(m, 'aker', 'gron'); ar(m, 4); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron');
  ok(!prest(m).includes('framtidsvisionar'), 'Staden har lägre produktion (0) → Åker är inte lägst → slår inte');
  // Delad lägsta räknas
  m = prestMotor(); for (const l of ['skog', 'tundra', 'stad']) slotsFor(m, l, ['gron', 'gron', 'gron']);   // 15 var
  ar(m, 3); bygg(m, 'aker', 'gron'); ar(m, 4); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron');         // Åker 15 = delad lägsta
  ok(prest(m).join() === 'framtidsvisionar', 'delad lägsta produktion (15 = 15) räknas');
  // Mäts EFTER bygget: före bygget var Åker lägst (10 mot 14), efter är den 15 > 14
  m = prestMotor(); for (const l of ['skog', 'tundra', 'stad']) slotsFor(m, l, ['standard', 'standard']);   // 14 var
  ar(m, 3); bygg(m, 'aker', 'gron'); ar(m, 4); bygg(m, 'aker', 'gron'); bygg(m, 'aker', 'gron');           // Åker: 3 gröna = 15 > 14
  ok(!prest(m).includes('framtidsvisionar'), 'mäts efter det aktuella bygget: 15 > 14 → inte lägst, slår inte');
  ok(m.e._produktion(m.e.team('aker')) === 15 && m.e._produktion(m.e.team('skog')) === 14, 'produktionskapacitet = summa pengar + material ur byggnadsbanken');
}

console.log('7) Taket: max EN individuell prestation per företag och spelår + prioritet');
{
  // Samtidig kvalificering av alla fyra: Framtidsvisionär vinner
  const sam = pre => {
    const m = prestMotor(); andraHog(m); ar(m, 4);
    const t = m.e.team('aker'); t.gronBuilt = 4; t.smutsigBuilt = 2; t._gronStreak = 2; t._gronStreakYears = [3, 4]; t._builtThisYear = 2;
    m.e.S.firedCompanyEvents = [...pre];
    bygg(m, 'aker', 'gron', false);
    return m;
  };
  let m = sam([]);
  ok(prest(m).join() === 'framtidsvisionar', 'alla fyra kvalificerar samtidigt → bara Framtidsvisionär fyrar');
  ok(!m.e.S.firedCompanyEvents.some(x => ['gronomstallning', 'gronafonden', 'expansion'].includes(x)), 'de bortprioriterade är INTE förbrukade');
  ok(m.e.S.companyEventQueue.length === 0, 'de bortprioriterade är INTE köade');
  ok(prest(sam(['framtidsvisionar'])).join() === 'gronomstallning', 'prioritet 2: Grön omställning när Framtidsvisionär redan slagit');
  ok(prest(sam(['framtidsvisionar', 'gronomstallning'])).join() === 'gronafonden', 'prioritet 3: Gröna fonden');
  ok(prest(sam(['framtidsvisionar', 'gronomstallning', 'gronafonden'])).join() === 'expansion', 'prioritet 4: Expansion');
  // Tak: nästa bygge samma år ger inget mer till samma företag
  m = sam([]);
  bygg(m, 'aker', 'gron', false);
  ok(prest(m).join() === 'framtidsvisionar', 'samma företag får inget mer samma spelår (taket)');
  // Samma företag senare år: den blockerade händelsen är fortfarande tillgänglig
  m.e.endRound(); for (let g = 0; m.e.getState().activeCompanyEvent && g < 20; g++) m.e.companyEventResolved();
  ok(m.e.team('aker')._prestThisYear === false, 'taket nollställs vid årsskiftet');
  ar(m, 5); bygg(m, 'aker', 'gron', false);
  ok(prest(m).join() === 'framtidsvisionar,gronomstallning', 'nästa år: den blockerade Grön omställning fyrar för samma företag (villkoren gäller fortfarande)');
  // Ett annat företag får en blockerad händelse samma år
  m = prestMotor(); ar(m, 3);
  const a = m.e.team('aker'); a._prestThisYear = true; a._builtThisYear = 3;            // Åker har redan fått en prestation i år och är blockerad på Expansion
  bygg(m, 'aker', 'standard', false);
  ok(prest(m).length === 0 && !m.e.S.firedCompanyEvents.includes('expansion'), 'blockerad Expansion: inte avfyrad, inte förbrukad, inte köad');
  m.e.team('skog')._builtThisYear = 2; bygg(m, 'skog', 'standard', false);
  ok(prest(m).join() === 'expansion' && m.evs.find(x => x.id === 'expansion').team === 'skog', 'ett ANNAT företag (Skog) får den blockerade Expansion samma år (inte reserverad)');
  // Engångsregeln per parti
  m = prestMotor(); ar(m, 3); m.e.S.firedCompanyEvents = ['expansion'];
  for (let i = 0; i < 3; i++) bygg(m, 'tundra', 'standard', false);
  ok(!prest(m).includes('expansion'), 'engångsregeln: en händelse slår aldrig två gånger i samma parti');
}

console.log('8) Utanför taket: Gemensam satsning, Uppror och företagskriser');
{
  let m = prestMotor(); ar(m, 3);
  for (const l of ['aker', 'skog', 'tundra', 'stad']) m.e.team(l)._gronThisYear = 1;
  m.e.team('aker')._prestThisYear = true;
  bygg(m, 'aker', 'gron');
  ok(m.evs.some(x => x.id === 'gemensamsatsning'), 'Gemensam satsning fyrar trots att företaget redan fått sin prestation i år');
  m = prestMotor(); ar(m, 3); m.e.team('aker')._prestThisYear = true; m.e.team('aker').pengar = 999; m.e.team('aker').material = 999;
  m.e._checkUppror();
  for (let g = 0; m.e.getState().activeCompanyEvent && g < 20; g++) m.e.companyEventResolved();
  ok(m.evs.some(x => x.id === 'uppror'), 'Uppror fyrar utanför taket');
  m = prestMotor(); m.e.team('aker')._prestThisYear = true; m.e.team('aker').impactNeg = -99; ar(m, 8); m.e.fireDueCrises();
  ok(m.evs.some(x => x.id === 'aker_minor'), 'företagskriser omfattas inte av taket');
}

console.log('9) Taket efter återanslutning och årsskifte');
{
  let m = prestMotor(); ar(m, 3); const t = m.e.team('aker'); t.gronBuilt = 4; bygg(m, 'aker', 'gron');       // 5 gröna → Gröna fonden
  ok(prest(m).join() === 'gronafonden' && m.e.team('aker')._prestThisYear, 'Åker fick Gröna fonden och är taksatt i år');
  const snap = JSON.parse(JSON.stringify(m.e.S));                                                              // återanslutning: tillståndet går via JSON
  const e2 = motor('mellan'); const evs2 = []; e2.on('companyEvent', p => evs2.push(p.id)); e2.S = snap;
  ok(e2.team('aker')._prestThisYear === true && e2.team('aker').smutsigBuilt === 0 && Array.isArray(e2.team('aker')._gronStreakYears), 'tillståndet (tak, svit, smutsigt) överlever återanslutning');
  e2.team('aker')._builtThisYear = 2; e2.team('aker').pengar = 999; e2.team('aker').material = 999; e2.selectCard('aker', 'standard');
  ok(!evs2.includes('expansion'), 'efter återanslutning: taket gäller fortfarande (Expansion blockerad)');
  const klon = structuredClone(m.e.S); m.e.S = klon;                                                           // rundsnapshot (structuredClone)
  ok(m.e.team('aker')._prestThisYear === true, 'taket överlever structuredClone-snapshot');
  m.e.endRound(); for (let g = 0; m.e.getState().activeCompanyEvent && g < 20; g++) m.e.companyEventResolved();
  ok(m.e.team('aker')._prestThisYear === false, 'årsskifte nollställer taket');
}

console.log('10) Skola kör samma prestationsmotor som Mellan; Flash har sina gamla regler');
{
  ok(motor('skola').cfg.prestation !== null && motor('mellan').cfg.prestation !== null && motor('flash').cfg.prestation === null, 'Mellan och Skola har prestationsmotorn, Flash inte');
  let m = prestMotor('skola'); ar(m, 1); for (let i = 0; i < 3; i++) bygg(m, 'aker', 'gron', false);
  ok(prest(m).length === 0, 'Skola: tre gröna år 1 ger ingenting längre (nya villkor, tidigast år 2/3)');
  m = prestMotor('skola'); ar(m, 2); for (let i = 0; i < 5; i++) bygg(m, 'aker', 'gron');
  ok(prest(m).join() === 'gronafonden', 'Skola: Gröna fonden vid 5 gröna år 2');
  m = prestMotor('skola'); ar(m, 3); const t = m.e.team('aker'); t.gronBuilt = 4; t._builtThisYear = 2; bygg(m, 'aker', 'gron', false);
  ok(prest(m).join() === 'gronafonden' && !m.e.S.firedCompanyEvents.includes('expansion'), 'Skola: taket och prioriteten gäller (Gröna fonden före Expansion, Expansion inte förbrukad)');
  m.e.team('skog')._builtThisYear = 2; bygg(m, 'skog', 'standard', false);
  ok(prest(m).join() === 'gronafonden,expansion' && m.evs.find(x => x.id === 'expansion').team === 'skog', 'Skola: blockerad Expansion går till ett annat företag samma år');
  const f = prestMotor('flash'); for (let i = 0; i < 3; i++) bygg(f, 'aker', 'gron', false);
  ok(prest(f).length === 0, 'Flash: inga prestationshändelser alls');
}

console.log('11) STEG 4: ingen automatisk händelsepopup år 1 (Uppror och Gemensam satsning tidigast år 2) — Mellan och Skola');
for (const v of ['mellan', 'skola']) {
  // Gemensam satsning
  let m = prestMotor(v); ar(m, 1);
  for (const l of ['skog', 'tundra', 'stad']) m.e.team(l)._gronThisYear = 1;
  bygg(m, 'aker', 'gron');
  ok(!m.evs.some(x => x.id === 'gemensamsatsning') && !m.e.S.firedCompanyEvents.includes('gemensamsatsning') && m.e.S.companyEventQueue.length === 0, `${v}: Gemensam satsning år 1: ingen händelse, inte förbrukad, inte köad`);
  m.e.endRound(); for (let g = 0; m.e.getState().activeCompanyEvent && g < 20; g++) m.e.companyEventResolved();
  ok(!m.evs.some(x => x.id === 'gemensamsatsning'), `${v}: …och den dyker inte upp av sig själv vid årsskiftet (kräver nytt bygge)`);
  ar(m, 2); bygg(m, 'aker', 'gron');
  ok(!m.evs.some(x => x.id === 'gemensamsatsning'), `${v}: år 2: gröna från FÖREGÅENDE år räknas inte (bara tre lag har byggt grönt i år 2)`);
  for (const l of ['skog', 'tundra', 'stad']) m.e.team(l)._gronThisYear = 1;
  bygg(m, 'aker', 'gron');
  ok(m.evs.some(x => x.id === 'gemensamsatsning'), `${v}: år 2: slår när alla fyra byggt grönt under det aktuella året`);
  // Uppror
  m = prestMotor(v); ar(m, 1); m.e.team('aker').pengar = 999; m.e.team('aker').material = 999; m.e._checkUppror();
  ok(!m.evs.some(x => x.id === 'uppror') && !m.e.S.firedCompanyEvents.includes('uppror') && m.e.S.companyEventQueue.length === 0, `${v}: Uppror år 1: ingen händelse, inte förbrukad, inte köad`);
  ar(m, 2); m.e._checkUppror(); for (let g = 0; m.e.getState().activeCompanyEvent && g < 20; g++) m.e.companyEventResolved();
  ok(m.evs.some(x => x.id === 'uppror'), `${v}: Uppror slår år 2 när villkoret fortfarande är uppfyllt (utvärderas på nytt)`);
  // Spelledarhändelser och kris omfattas inte
  m = prestMotor(v); ar(m, 1);
  const r = m.e.fireGmEvent('gm_braskord'); for (let g = 0; m.e.getState().activeCompanyEvent && g < 20; g++) m.e.companyEventResolved();
  ok(r.ok && m.evs.some(x => x.id === 'gm_braskord'), `${v}: manuell spelledarhändelse fungerar år 1`);
  m = prestMotor(v); ar(m, 1); m.e.S.oh = 0; m.e.endRound();
  ok(m.e.getState().over === true, `${v}: öns kollaps (öhälsa 0) avslutar partiet även år 1 (spärren rör inte kollapsregeln)`);
}
{
  // Flash och oförändrade regler: Uppror/Gemensam finns inte i Flash
  ok(!motor('flash').cfg.features.companyEvents, 'Flash: inga prestationshändelser (och därmed ingen år-1-spärr att ändra)');
}

console.log('12) Tutorialens övningsmotor och Flash-coachen får samma byggnadsvärden (config sammansatt som src/ui.js:3317 gör)');
{
  const manifest = JSON.parse(readFileSync(new URL('../spec/assets.json', import.meta.url)));
  for (const v of ['flash', 'mellan', 'skola']) {
    const baseCfg = { ...(manifest.config || {}), ...VARIANTS[v] };                               // = ui.js: baseCfg för övningsmotorn
    const e = new EcoLoco({ ...baseCfg, humanTeam: 'aker', startPengar: 26, startMaterial: 26 });  // = makeTutorial()
    e.start();
    ok(['smutsig', 'standard', 'gron'].map(tr => handFor('aker', e.cfg).find(c => c.tier === tr).oh).join() === '-6,-2,3', `${v}: övningsmotorns kort visar −6, −2, +3`);
    ok(e.selectCard('aker', 'standard').card.oh === -2, `${v}: bygge i övningen ger −2`);
    ok(!!e.cfg.prestation === (v !== 'flash'), `${v}: övningsmotorn ${v === 'flash' ? 'saknar' : 'har'} prestationsreglerna (som versionen)`);
  }
}

console.log(fails ? `\n[mellan-balans] ${fails} TEST MISSLYCKADES` : '\n[mellan-balans] ALLA TESTER OK');
process.exit(fails ? 1 : 0);

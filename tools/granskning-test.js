// tools/granskning-test.js — RIKTAT test för de nya besluten under granskning (Klara 2026-12-07):
// sex A/B-dilemman + två generella erbjudanden (godkända 2026-12-16) (miljöfond, klimatavtal). Verifierar:
//   • AKTIVA i Flash-poolen (Klara 2026-12-16), DOLDA för spelledaren (GM) i Mellan/Skola, PÅ med cfg.granskningTest (true|'only')
//   • delade förstaplatser (richestShared/worstPolluterShared) → kostnaden delas, lagordningen avgör inte
//   • man betalar det man har (golv 0) · "Förorenaren betalar" visas inte om ingen förorenat
//   • miljöfonden: öhälsa +4 per JA, bara JA-lagen betalar · klimatavtalet: bara vid 4/4 JA
//   • uteblivna röster räknas som NEJ (avtalet stoppas) · Sponsrat oförändrad (golden-test täcker eventström)
// Balansvärdena är PRELIMINÄRA — testet kontrollerar mekaniken, inte att siffrorna är rätt avvägda.
//
//   node tools/granskning-test.js

import { EcoLoco } from '../spec/engine.js';
import { VARIANTS } from '../spec/config/variants/index.js';
import { DILEMMAS } from '../spec/content/dilemmas.js';
import { EVENTS } from '../spec/content/events.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const IDS = ['aker', 'skog', 'tundra', 'stad'];   // Oxen, Björnen, Räven, Örnen
const NYA_D = ['turistboom', 'stormflod', 'fororenaren_betalar', 'jarnvag', 'vattenbrist', 'overgiven_industri'];
const NYA_E = ['miljofond', 'klimatavtal'];

const flash = (extra = {}) => { const e = new EcoLoco({ ...VARIANTS.flash, seed: 7, autoEventAtStart: false, ...extra }); e.start(); return e; };
// Sätt ett känt läge: pengar/material/miljöskada per lag + öhälsa. Avsluta ev. öppet beslut först.
function lage(e, { pengar = [20, 20, 20, 20], material = [20, 20, 20, 20], neg = [0, 0, 0, 0], oh = 40 } = {}) {
  const S = e.getState();
  S.proposal = null;
  IDS.forEach((id, i) => { const t = e.team(id); t.pengar = pengar[i]; t.material = material[i]; t.impactNeg = neg[i]; });
  S.oh = oh;
}
const P = e => IDS.map(id => e.team(id).pengar);
const M = e => IDS.map(id => e.team(id).material);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Kör ett A/B-dilemma: alla röstar samma alternativ.
function dilemma(e, id, alt) {
  const r = e.openOradDecision({ id, kind: 'dilemma' });
  if (!r.ok) return r;
  IDS.forEach(t => e.vote(t, alt));
  return r;
}
// Kör ett erbjudande: votes = { teamId: true|false } (utelämnat = röstade inte).
function erbjudande(e, id, votes, forceResolve = false) {
  const r = e.openOradDecision({ id, kind: 'event' });
  if (!r.ok) return r;
  for (const [t, v] of Object.entries(votes)) e.vote(t, v);
  if (forceResolve) e.resolveOpenDecision();
  return r;
}

console.log('1) Godkända 2026-12-16: aktiva i Flash; spelledarpanelen (Mellan/Skola) styrs av gm-panel.js, inte av granskningsflaggor');
{
  const e = flash();
  const pool = e._decisionPool().map(p => p.id);
  ok(pool.length === 16, `Flash-poolen är de 8 tidigare + 8 nya = 16 (nu ${pool.length})`);
  ok([...NYA_D, ...NYA_E].every(id => pool.includes(id)), 'alla nya beslut finns i Flash-poolen');
  ok(DILEMMAS.filter(d => d.granskning).length === 0 && EVENTS.filter(x => x.granskning).length === 0, 'inga poster är längre märkta granskning (alla åtta godkända)');
  const m2 = new EcoLoco({ ...VARIANTS.mellan, seed: 1 }); m2.start(); m2.getState().oh = 30;
  ok(m2.gmOpenDecision({ id: 'stormflod', kind: 'dilemma' }).ok, 'panelen kan öppna stormflod (i panelen, eligible)');
  for (const id of ['fororenaren_betalar', 'jarnvag', 'overgiven_industri']) {
    const m = new EcoLoco({ ...VARIANTS.mellan, seed: 1 }); m.start();
    ok(!m.gmOpenDecision({ id, kind: 'dilemma' }).ok, `${id} är Flash-only och kan inte aktiveras från spelledarpanelen`);
  }
  for (const id of ['miljofond', 'klimatavtal']) {
    const m = new EcoLoco({ ...VARIANTS.mellan, seed: 1 }); m.start();
    ok(!m.gmOpenDecision({ id, kind: 'event' }).ok, `${id} kan inte aktiveras från spelledarpanelen`);
  }
}

console.log('2) Granskningsmekanismen finns kvar för framtida poster (cfg.granskningTest)');
{
  ok(flash({ granskningTest: true })._decisionPool().length === 16, 'granskningTest=true ändrar inte poolen när inget är flaggat');
  ok(flash({ granskningTest: 'only' })._decisionPool().length === 0, "granskningTest='only' → tom pool (inga flaggade poster)");
  // temporär flagga på en post: dold för en variant utan egen pool-lista, aktiv i Flash (poolen namnger den)
  const d = DILEMMAS.find(x => x.id === 'jarnvag'); d.granskning = true;
  try {
    ok(flash({ granskningTest: 'only' })._decisionPool().map(p => p.id).join() === 'jarnvag', "'only' ger bara den flaggade posten");
    ok(flash()._decisionPool().some(p => p.id === 'jarnvag'), 'Flash (pool namnger posten) har den aktiv trots flaggan');
  } finally { delete d.granskning; }
}

const T = () => flash({ granskningTest: true });

console.log('3) Turistboomen · Järnvägen · Vattenbristen · Övergivna industrin (rent innehåll)');
{
  let e = T(); lage(e); dilemma(e, 'turistboom', 'A');
  ok(eq(P(e), [20, 20, 30, 30]) && e.getState().oh === 34, `Turism A: Räven+Örnen +10, ö −6 (${P(e)}, ö ${e.getState().oh})`);
  e = T(); lage(e); dilemma(e, 'turistboom', 'B');
  ok(eq(P(e), [24, 24, 24, 24]) && e.getState().oh === 42, 'Turism B: alla +4, ö +2');
  e = T(); lage(e); dilemma(e, 'jarnvag', 'A');
  ok(eq(P(e), [28, 28, 28, 28]) && e.getState().oh === 34, 'Järnväg A: alla +8, ö −6');
  e = T(); lage(e, { pengar: [2, 20, 20, 20] }); dilemma(e, 'jarnvag', 'B');
  ok(eq(P(e), [0, 16, 16, 16]) && e.getState().oh === 46, 'Järnväg B: alla −4 (Oxen med 2 betalar 2, golv 0), ö +6');
  e = T(); lage(e); dilemma(e, 'vattenbrist', 'A');
  ok(eq(M(e), [30, 30, 20, 20]) && e.getState().oh === 36, 'Vatten A: Oxen+Björnen +10 material, ö −4');
  e = T(); lage(e); dilemma(e, 'vattenbrist', 'B');
  ok(eq(P(e), [20, 20, 30, 30]) && e.getState().oh === 36, 'Vatten B: Räven+Örnen +10 pengar, ö −4');
  e = T(); lage(e, { oh: 80 });
  ok(e.openOradDecision({ id: 'vattenbrist', kind: 'dilemma' }).ok, 'Vattenbristen visas oavsett öhälsa (öh 80)');
  e = T(); lage(e); dilemma(e, 'overgiven_industri', 'A');
  ok(eq(M(e), [28, 28, 28, 28]) && e.getState().oh === 42, 'Industri A: alla +8 material, ö +2');
  e = T(); lage(e); dilemma(e, 'overgiven_industri', 'B');
  ok(eq(P(e), [16, 16, 16, 16]) && e.getState().oh === 52, 'Industri B: alla −4, ö +12');
}

console.log('4) Stormfloden — rikast = totalt kapital, delas vid lika, betala det man har');
{
  let e = T(); lage(e, { pengar: [20, 20, 20, 30] }); dilemma(e, 'stormflod', 'A');
  ok(eq(P(e), [20, 20, 20, 14]) && e.getState().oh === 46, `A: Örnen (rikast) −16, ö +6 (${P(e)})`);
  e = T(); lage(e, { pengar: [10, 20, 20, 20], material: [40, 20, 20, 20] }); dilemma(e, 'stormflod', 'A');
  ok(eq(P(e), [0, 20, 20, 20]), `rikast räknas på pengar+material: Oxen (10+40) betalar det den har → 0 (${P(e)})`);
  e = T(); lage(e, { pengar: [30, 20, 20, 30] }); dilemma(e, 'stormflod', 'A');
  ok(eq(P(e), [22, 20, 20, 22]), `lika förstaplats (Oxen=Örnen) → delar 16 = 8 var (${P(e)})`);
  e = T(); lage(e, { pengar: [30, 30, 30, 20] }); dilemma(e, 'stormflod', 'A');
  ok(eq(P(e), [25, 25, 25, 20]), `tre delar förstaplatsen → 16/3 ≈ 5 var (${P(e)})`);
  e = T(); lage(e); dilemma(e, 'stormflod', 'B');
  ok(eq(P(e), [16, 16, 16, 16]) && e.getState().oh === 46, 'B: alla −4, ö +6 (stormflod: samma öhälsa i båda alternativen)');
  e = T(); lage(e, { oh: 55 });
  ok(!e.openOradDecision({ id: 'stormflod', kind: 'dilemma' }).ok, 'visas inte när öhälsan ≥ 55');
  e = T(); lage(e, { oh: 54 });
  ok(e.openOradDecision({ id: 'stormflod', kind: 'dilemma' }).ok, 'visas när öhälsan är 54 (< 55)');
}

console.log('5) Förorenaren betalar — mest miljöskada, delas vid lika, visas inte om ingen förorenat');
{
  let e = T(); lage(e, { neg: [-5, -12, 0, -3] }); dilemma(e, 'fororenaren_betalar', 'A');
  ok(eq(P(e), [20, 8, 20, 20]) && e.getState().oh === 48, `A: Björnen (−12) betalar 12, ö +8 (${P(e)})`);
  e = T(); lage(e, { neg: [-6, 0, -6, 0] }); dilemma(e, 'fororenaren_betalar', 'A');
  ok(eq(P(e), [14, 20, 14, 20]), `lika (Oxen=Räven) → 6 var (${P(e)})`);
  e = T(); lage(e, { neg: [-4, 0, 0, 0] }); dilemma(e, 'fororenaren_betalar', 'B');
  ok(eq(P(e), [17, 17, 17, 17]) && e.getState().oh === 48, 'B: alla −3, ö +8');
  e = T(); lage(e, { neg: [0, 0, 0, 0] });
  ok(!e.openOradDecision({ id: 'fororenaren_betalar', kind: 'dilemma' }).ok, 'visas INTE om inget företag har förorenat');
  let drog = false;   // det automatiska urvalet (Flash Ö-råd) ska heller aldrig dra den när ingen förorenat
  for (let s = 0; s < 60; s++) {
    const f = flash({ granskningTest: 'only', seed: s }); lage(f, { neg: [0, 0, 0, 0] });
    f.getState().usedDecisions = []; f._rollRoundDecisions();
    if ((f.getState().decisionChoices || []).some(c => c.id === 'fororenaren_betalar')) drog = true;
  }
  ok(!drog, 'Ö-rådets urval drar den aldrig när ingen förorenat (60 seeds)');
}

console.log('6) Miljöfonden — −5 per JA-lag, öhälsa +4 per JA');
for (let n = 0; n <= 4; n++) {
  const e = T(); lage(e, { pengar: [20, 20, 20, 3] });
  const votes = Object.fromEntries(IDS.map((id, i) => [id, i < n]));
  erbjudande(e, 'miljofond', votes);
  const want = IDS.map((id, i) => i < n ? Math.max(0, [20, 20, 20, 3][i] - 5) : [20, 20, 20, 3][i]);
  ok(e.getState().oh === 40 + 4 * n && eq(P(e), want), `${n} JA → ö +${4 * n}, bara JA-lagen betalar (${P(e)})`);
}
{
  const e = T(); lage(e); const ut = [];
  e.on('proposalResolved', p => ut.push(p));
  erbjudande(e, 'miljofond', { aker: true, skog: false, tundra: true, stad: false });
  ok(ut[0]?.passed === true && ut[0]?.yesCount === 2 && ut[0]?.ohDelta === 8, 'resultat-event: passed, 2 JA, ohDelta +8');
}

console.log('7) Klimatavtalet — bara om alla 4 skriver under');
{
  let e = T(); lage(e); erbjudande(e, 'klimatavtal', { aker: true, skog: true, tundra: true, stad: true });
  ok(eq(P(e), [15, 15, 15, 15]) && e.getState().oh === 64, '4/4 JA → alla −5, ö +24');
  e = T(); lage(e); erbjudande(e, 'klimatavtal', { aker: true, skog: true, tundra: true, stad: false });
  ok(eq(P(e), [20, 20, 20, 20]) && e.getState().oh === 40, '3/4 JA → avtalet stoppas, ingen betalar, öhälsan oförändrad');
  e = T(); lage(e); const ut = [];
  e.on('proposalResolved', p => ut.push(p));
  erbjudande(e, 'klimatavtal', { aker: true, skog: true, tundra: true }, true);   // Örnen röstade inte
  ok(ut[0]?.passed === false && e.getState().oh === 40, 'utebliven röst → räknas inte som JA → avtalet stoppas');
  e = T(); lage(e, { pengar: [2, 20, 20, 20] }); erbjudande(e, 'klimatavtal', { aker: true, skog: true, tundra: true, stad: true });
  ok(eq(P(e), [0, 15, 15, 15]), 'lag med 2 pengar betalar det det har (golv 0)');
}

console.log('8) Sponsrat oförändrad');
{
  const e = T(); lage(e); const ut = [], op = [];
  e.on('proposalOpened', p => op.push(p)); e.on('proposalResolved', p => ut.push(p));
  erbjudande(e, 'sponsrat', { aker: true, skog: false, tundra: false, stad: true });
  ok(eq(P(e), [35, 20, 20, 35]) && e.getState().oh === 34, 'JA-lagen +15, ö −6 (en gång)');
  ok(!('utfall' in (op[0]?.event || {})) && !('ohDelta' in (ut[0] || {})), 'inga nya fält i sponsrats events');
}

console.log(fails ? `\n[granskning] ${fails} TEST MISSLYCKADES` : '\n[granskning] ALLA TESTER OK');
process.exit(fails ? 1 : 0);

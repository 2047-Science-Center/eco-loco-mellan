// overvaka-test.js — enhetstest för spec/overvaka-vy.js (spelledarens övervakningspaneler).
// Ren funktion av state → ingen server/DOM behövs. Kör: node tools/overvaka-test.js
import { ohLage, globalStatus, lagStatus, allaLag, LAG_ORDNING } from '../spec/overvaka-vy.js';

let fel = 0;
const ok = (v, msg) => { if (v) console.log('  ✓ ' + msg); else { console.error('  ✗ ' + msg); fel++; } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (fick ${JSON.stringify(a)})`);

// ───────── öhälsoläge: samma trösklar som engine.ohMode ─────────
console.log('ohLage-trösklar:');
eq(ohLage(10), 'superdaligt', '≤20 → superdaligt');
eq(ohLage(20), 'superdaligt', '20 → superdaligt (gräns)');
eq(ohLage(40), 'daligt', '40 → daligt (gräns)');
eq(ohLage(60), 'neutralt', '60 → neutralt (gräns)');
eq(ohLage(80), 'bra', '80 → bra (gräns)');
eq(ohLage(81), 'mycketbra', '81 → mycketbra');
eq(ohLage(null), null, 'icke-tal → null');

// ───────── globalStatus ─────────
console.log('globalStatus:');
const g0 = globalStatus(null);
ok(g0.aktiv === false, 'inget state → inte aktiv');
ok(g0.oh === null && g0.beslut === null, 'inget state → tomma fält');

const S = {
  round: 3, oh: 55, inCrisis: false, over: false, powerTeam: 'skog',
  proposal: { kind: 'dilemma', dilemmaId: 'vindkraft', resolved: false, votes: { skog: 'A', stad: 'B' } },
  teams: [
    { id: 'skog', namn: 'Björnen', farg: '#3F8F4A', sektor: 'skog', pengar: 90, material: 41, impactPos: 12, impactNeg: -4, choice: 'gron', _roundCards: [{}, {}] },
    { id: 'aker', namn: 'Oxen', farg: '#E7C24C', sektor: 'åker', pengar: 142, material: 0, impactPos: 2, impactNeg: -31, choice: 'smutsig', _roundCards: [{}] },
    { id: 'tundra', namn: 'Räven', farg: '#D98A3C', sektor: 'tundra', pengar: 60, material: 44, impactPos: 0, impactNeg: 0, choice: null, _roundCards: [] },
    { id: 'stad', namn: 'Örnen', farg: '#8A8F96', sektor: 'stad', pengar: 70, material: 18, impactPos: 5, impactNeg: -9, choice: 'neutral', _roundCards: [{}] },
  ],
};
const g = globalStatus(S);
ok(g.aktiv === true, 'state med lag → aktiv');
eq(g.ar, 3, 'år = round');
eq(g.oh, 55, 'öhälsa');
eq(g.ohLage, 'neutralt', 'öhälsoläge');
ok(g.kris === false, 'ingen kris');
eq(g.beslut, { typ: 'dilemma', id: 'vindkraft' }, 'öppet dilemma rapporteras');
// resolverat beslut räknas inte som öppet
ok(globalStatus({ ...S, proposal: { ...S.proposal, resolved: true } }).beslut === null, 'resolverat beslut → inget öppet');
// kris flaggas
ok(globalStatus({ ...S, inCrisis: true }).kris === true, 'inCrisis → kris');

// ───────── lagStatus ─────────
console.log('lagStatus:');
const skog = lagStatus(S, 'skog', { klar: ['skog'], claims: { skog: 'human', aker: 'bot' } });
eq(skog.kapital, 131, 'kapital = pengar+material');
eq(skog.pengar, 90, 'pengar');
eq(skog.material, 41, 'material');
eq(skog.klimatskada, -4, 'klimatskada = impactNeg');
eq(skog.val, 'gron', 'senaste val (tier)');
eq(skog.byggenIRunda, 2, 'antal byggen i rundan');
ok(skog.klar === true, 'klar (står i klar-listan)');
ok(skog.rost === 'A', 'dilemma-röst A');
ok(skog.typ === 'human', 'typ = human');
ok(skog.styrande === true, 'styr öråd (powerTeam)');

const stad = lagStatus(S, 'stad', { klar: ['skog'] });
ok(stad.rost === 'B', 'dilemma-röst B');
ok(stad.klar === false, 'inte klar');
ok(stad.styrande === false, 'styr inte');

// lag utan avgiven röst → null
const tundra = lagStatus(S, 'tundra', {});
ok(tundra.rost === null, 'ingen röst → null');
ok(tundra.val === null, 'inget byggval → null');
eq(tundra.byggenIRunda, 0, 'noll byggen');

// politik (ja/nej) i stället för dilemma
const Spol = { ...S, proposal: { type: 'naturreservat', by: 'tundra', resolved: false, votes: { skog: true, aker: false } } };
ok(lagStatus(Spol, 'skog', {}).rost === 'JA', 'politik true → JA');
ok(lagStatus(Spol, 'aker', {}).rost === 'NEJ', 'politik false → NEJ');
eq(globalStatus(Spol).beslut, { typ: 'forslag', id: 'naturreservat', av: 'tundra' }, 'förslag med avsändare');

// okänt lag → null
ok(lagStatus(S, 'finns-ej', {}) === null, 'okänt lag → null');

// ───────── allaLag ─────────
console.log('allaLag:');
const alla = allaLag(S, {});
eq(alla.map(l => l.id), LAG_ORDNING, 'fast lagordning skog→aker→tundra→stad');
// saknade lag hoppas över
const tvaLag = allaLag({ ...S, teams: S.teams.filter(t => t.id === 'skog' || t.id === 'stad') }, {});
eq(tvaLag.map(l => l.id), ['skog', 'stad'], 'saknade lag hoppas över, ordning behålls');

console.log('');
if (fel) { console.error(`✗ ${fel} kontroll(er) föll`); process.exit(1); }
console.log('ALLA KONTROLLER GRÖNA — övervakningssummeringen läser state rätt (åskådarvy)');

// tools/orad-betalning-test.js — RIKTAT test för betalning, omfördelning och ändrade förslag i Ö-rådet
// (Mellan + Skola, beslut Klara 2026-12-16). Assertions → exit 1 vid fel.
//
//   node tools/orad-betalning-test.js

import { EcoLoco } from '../spec/engine.js';
import { PROPOSALS } from '../spec/content/proposals.js';
import { VARIANTS } from '../spec/config/variants/index.js';
import { makeRng } from '../spec/systems/proposal-selector.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const lika = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` — fick ${JSON.stringify(a)}, väntade ${JSON.stringify(b)}`}`);
const LAG = ['aker', 'skog', 'tundra', 'stad'];

// saldon: [[pengar, material] × 4] i ordningen Oxen, Björnen, Räven, Örnen. rost: fyra JA/NEJ.
function avgor(variant, typ, saldon, rost, { oh = 50, neg = [-1, -2, -3, -4] } = {}) {
  const e = new EcoLoco({ ...VARIANTS[variant] }); e.start();
  const S = e.getState(); S.oh = oh;
  S.teams.forEach((t, i) => { [t.pengar, t.material] = saldon[i]; t.impactNeg = neg[i]; });
  let upp = null, res = null;
  e.on('proposalSettled', p => { upp = p; }); e.on('proposalResolved', p => { res = p; });
  S.proposal = { type: typ, by: 'aker', votes: {}, resolved: false, passed: false };
  LAG.forEach((id, i) => e.vote(id, rost[i]));
  return { saldo: S.teams.map(t => [t.pengar, t.material]), oh: S.oh, upp, res, S };
}
const JA4 = [true, true, true, true], JA3 = [true, true, true, false], R = 100;

for (const v of ['mellan', 'skola']) {
  console.log(`\n══ ${v} ══\n1) Betalning: angiven resurs först, resten ur den andra`);
  {
    const r = avgor(v, 'gron', [[25, 5], [5, 30], [4, 2], [0, 0]], JA4);
    lika(r.saldo, [[22, 0], [5, 22], [0, 0], [0, 0]], 'Grön satsning: material täckt med pengar, fullt i material, allt, ingenting');
    ok(r.oh === 64, 'Grön satsning: full effekt +14 fast två lag inte kunde betala allt');
    const b = r.upp.teams.map(t => [t.begart.pengar, t.begart.material, t.betalt.pengar, t.betalt.material]);
    lika(b, [[0, 8, 3, 5], [0, 8, 0, 8], [8, 0, 4, 2], [8, 0, 0, 0]], 'uppgörelsen visar begärt och betalt per lag');
    for (const [typ, n, oh] of [['gron', 8, 64], ['krispaket', 15, 38]]) {
      const x = avgor(v, typ, [[R, R], [R, R], [R, R], [R, R]], JA3, { oh: typ === 'krispaket' ? 10 : 50 });
      lika([x.saldo, x.oh], [[[R, R - n], [R, R - n], [R - n, R], [R, R]], oh], `${typ}: Oxen och Björnen betalar material, Räven pengar, NEJ-laget inget`);
    }
    lika(avgor(v, 'skogsvard', [[5, 30], [20, 3], [R, R], [R, R]], JA3).saldo, [[5, 22], [15, 0], [R, R], [R, R]], 'Skogsvård: 8 material var, brist täcks med pengar');
  }
  {
    const r = avgor(v, 'kustvakt', [[R, R], [R, R], [3, 20], [20, 3]], JA3);
    lika(r.saldo, [[R, R], [R, R], [0, 15], [12, 3]], 'Kustvakt: Räven täcker med material, Örnen betalar 8');
  }

  console.log('2) Omfördelning i pengar, och resten till den fattigaste');
  {
    const skatt = (p, m, andra = [[10, 0], [20, 0], [30, 0]]) => avgor(v, 'skatt', [...andra, [p, m]], JA3).saldo;
    lika(skatt(25, 0), [[17, 0], [27, 0], [36, 0], [5, 0]], 'Miljöskatt, 25 pengar: 7 + 7 + 6');
    lika(skatt(5, 30), [[17, 0], [27, 0], [36, 0], [0, 15]], 'Miljöskatt, 5 pengar + 30 material: 20 pengar delas ut');
    lika(skatt(4, 8), [[14, 0], [24, 0], [34, 0], [0, 0]], 'Miljöskatt, 4 + 8: allt betalas, 12 pengar delas ut');
    lika(skatt(25, 0, [[10, 0], [10, 0], [10, 0]]), [[17, 0], [17, 0], [16, 0], [5, 0]], 'lika fattiga: ordningen Oxen, Björnen, Räven');
    lika(avgor(v, 'naturbruksskatt', [[5, 30], [40, 4], [10, 0], [12, 0]], JA3).saldo, [[5, 18], [32, 0], [10, 12], [12, 12]], 'Naturbruksskatt: 24 material in och 24 material ut, brist täcks med pengar');
    lika(avgor(v, 'grannskatt', [[50, 0], [2, 40], [5, 0], [6, 0]], JA3).saldo, [[38, 0], [0, 30], [17, 0], [18, 0]], 'Grannskatt: de två rikaste till de två fattigaste');
    const u = avgor(v, 'utslappshandel', [[10, 0], [R, 0], [R, 0], [5, 30]], JA3);
    lika(u.saldo, [[25, 0], [R, 0], [R, 0], [0, 20]], 'Utsläppshandel: 15 till det grönaste');
    ok(u.oh === 44, 'Utsläppshandel: fortfarande −6');
  }

  console.log('3) Solidaritetsskatt: pengadelen som pengar, materialdelen som material');
  // Örnen betalar (rikast). De tre andra är fattigare men olika, så att restordningen syns: Oxen, Björnen, Räven.
  for (const [p, m, kvar, ut] of [[20, 20, [5, 10], [15, 10]], [3, 40, [0, 18], [15, 10]], [40, 4, [19, 0], [15, 10]],
    [20, 2, [0, 0], [15, 7]], [6, 9, [0, 0], [6, 9]], [0, 12, [0, 0], [2, 10]]]) {
    const r = avgor(v, 'solidaritet', [[0, 0], [1, 0], [2, 0], [p, m]], JA3);
    const fick = [0, 1].map(k => r.saldo.slice(0, 3).reduce((s, x) => s + x[k], 0) - (k === 0 ? 3 : 0));
    lika([r.saldo[3], fick], [kvar, ut], `${p} pengar + ${m} material → ${ut[0]} pengar + ${ut[1]} material delas ut`);
  }
  lika(avgor(v, 'solidaritet', [[0, 0], [1, 0], [2, 0], [20, 20]], JA3).saldo.slice(0, 3), [[5, 4], [6, 3], [7, 3]], 'resten av materialet går till den fattigaste');

  console.log('4) Riktat grönt stöd');
  {
    const r = avgor(v, 'gronstod', [[20, 0], [20, 0], [3, 20], [20, 0]], JA4);
    lika(r.saldo, [[44, 0], [12, 0], [0, 15], [12, 0]], 'fyra JA: 32 till det grönaste, som själv betalat 8');
    ok(r.oh === 52, 'ön +2');
    // Lika miljöpåverkan: lägst kapital avgör. Örnen (26) är grönast före betalningen men röstar NEJ; Räven (30) skulle
    // ha 22 efter sin betalning och felaktigt gå förbi om mottagaren valdes efteråt.
    const t = avgor(v, 'gronstod', [[R, 0], [R, 0], [30, 0], [26, 0]], JA3, { neg: [-9, -9, 0, 0] });
    lika(t.saldo, [[92, 0], [92, 0], [22, 0], [50, 0]], 'mottagaren är den som var grönast före betalningen');
  }

  console.log('5) Exakt tre JA: Allians och Marknadsavtal');
  for (const typ of ['allians', 'marknadsavtal']) for (let n = 0; n <= 4; n++) {
    const start = [[50, 0], [50, 0], [50, 0], [5, 30]], r = avgor(v, typ, start, LAG.map((_, i) => i < n));
    const vantat = n !== 3 ? start : typ === 'allians' ? [[58, 0], [58, 0], [58, 0], [0, 27]] : [[58, 0], [58, 0], [58, 0], [13, 30]];
    const oh = n === 3 && typ === 'marknadsavtal' ? 52 : 50;
    lika([r.saldo, r.oh, r.res.passed, !!r.res.misslyckat, r.upp.misslyckat], [vantat, oh, n === 3, n === 4, n === 4], `${typ}, ${n} JA: ${n === 3 ? 'genomförs' : n === 4 ? 'misslyckas, ingen effekt' : 'faller'}`);
  }

  console.log('6) Alla förslag med slumpade saldon');
  {
    const rng = makeRng(77), d = k => Math.floor(rng() * k), POTT = ['gronstod', 'skatt', 'utslappshandel', 'solidaritet', 'grannskatt', 'sektorskatt', 'naturbruksskatt'];
    let neg = 0, varde = 0, offentligt = 0, ohFel = 0, n = 0, heltal = 0, uppFel = 0;
    for (const p of PROPOSALS) for (let i = 0; i < 1000; i++) {
      const tak = [6, 15, 60][d(3)], saldon = LAG.map(() => [d(tak), d(tak)]), rost = LAG.map(() => rng() < 0.75);
      const r = avgor(v, p.id, saldon, rost, { neg: LAG.map(() => -d(4)) }); n++;
      const platt = r.saldo.flat();
      if (platt.some(x => x < 0)) neg++;
      if (platt.some(x => !Number.isInteger(x))) heltal++;
      const fore = saldon.flat().reduce((a, b) => a + b, 0), efter = platt.reduce((a, b) => a + b, 0);
      if (POTT.includes(p.id) && fore !== efter) varde++;
      if (r.upp.teams.some((t, k) => ['pengar', 'material'].some((c, j) => saldon[k][j] - t.betalt[c] + t.fatt[c] !== r.saldo[k][j]))) uppFel++;
      if (r.upp.teams.some(t => t.betalt.pengar + t.betalt.material !== Math.min(t.begart.pengar + t.begart.material, saldon[LAG.indexOf(t.teamId)][0] + saldon[LAG.indexOf(t.teamId)][1]))) uppFel++;
      if ('betalningar' in r.res || 'teams' in r.res || JSON.stringify(r.S.proposal).includes('betalt')) offentligt++;
      const e = p.effects.filter(x => x.type === 'ohalsa').reduce((s, x) => s + new EcoLoco(VARIANTS[v]).cfg[x.cfgKey], 0);
      if (r.oh !== 50 + (r.res.passed ? e : 0)) ohFel++;
    }
    ok(neg === 0 && heltal === 0, `${n} avgöranden: inget saldo under 0, alltid hela tal`);
    ok(varde === 0, 'omfördelning: allt inbetalt värde delas ut');
    ok(uppFel === 0, 'betalt = det begärda, eller allt laget har; uppgörelsen stämmer med saldona');
    ok(ohFel === 0, 'öhälsan ändras alltid fullt ut');
    ok(offentligt === 0, 'betalningen ligger inte i det som skickas till alla');
  }
}

console.log('\n7) Utan inställningen gäller den gamla betalningen');
{
  const e = new EcoLoco(); let upp = 0; e.on('proposalSettled', () => upp++); e.start(); const S = e.getState();
  S.teams.forEach(t => { t.pengar = t.sektor === 'pengar' ? 3 : 30; t.material = t.sektor === 'pengar' ? 30 : 3; });
  S.proposal = { type: 'gron', by: 'aker', votes: {}, resolved: false, passed: false };
  LAG.forEach(id => e.vote(id, true));
  ok(S.teams.every(t => t[t.sektor] === 0 && t.pengar + t.material === 30) && upp === 0, 'naken motor: ingen fyllning och ingen uppgörelse');
  ok(VARIANTS.flash.politics === undefined, 'Flash har ingen politikinställning');
}

console.log(fails === 0 ? '\n[orad-betalning] ALLA TESTER OK' : `\n[orad-betalning] ${fails} TEST MISSLYCKADES`);
process.exit(fails === 0 ? 0 : 1);

// tools/slutfilm-split-test.js — SLUTFILMEN INLAGD MITT I KRÖNINGEN (Klara 2026-12-17):
// ö-domen (mätaren → överlevde/föll) → FILM → borgmästaren. Verifierar den rena tidslinjen
// kroningSteg(data, filmPaus): ö-domen står kvar, borgmästardelen skjuts filmPaus sekunder,
// ett 'film'-steg läggs in mellan dem. filmPaus = 0 → oförändrad ceremoni (Skola/saknat paket).
//   node tools/slutfilm-split-test.js
import { kroningSteg, kroningLangd, SLUTFILM_SPLIT_T } from '../spec/kroning.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };

const dataVinst = { vunnet: true, vinnare: 'skog', oh: 72, mal: 60, ar: 8,
  placering: [{ teamId: 'stad', kapital: 10 }, { teamId: 'tundra', kapital: 20 }, { teamId: 'aker', kapital: 30 }, { teamId: 'skog', kapital: 40 }] };
const dataForlust = { vunnet: false, vinnare: null, oh: 18, mal: 60, ar: 8,
  placering: [{ teamId: 'stad', kapital: 10 }, { teamId: 'tundra', kapital: 20 }, { teamId: 'aker', kapital: 30 }, { teamId: 'skog', kapital: 40 }] };

const REVEAL = ['rum', 'meddelande', 'meddelande_bort', 'rakna'];   // + overlevde/foll
const PAUS = 44;

for (const [namn, d, domen, krona] of [['VINST', dataVinst, 'overlevde', 'krona'], ['FÖRLUST', dataForlust, 'foll', 'ingen']]) {
  console.log(`${namn}:`);
  const bas = kroningSteg(d);                 // filmPaus = 0
  const split = kroningSteg(d, PAUS);

  ok(!bas.some(x => x.steg === 'film'), 'utan filmPaus finns inget film-steg (Skola rörs inte)');
  ok(split.filter(x => x.steg === 'film').length === 1, 'med filmPaus: exakt ETT film-steg');

  const film = split.find(x => x.steg === 'film');
  ok(film.t === SLUTFILM_SPLIT_T, `film-steget ligger vid SLUTFILM_SPLIT_T (${SLUTFILM_SPLIT_T} s)`);

  // ö-domen (mätaren + domen) har SAMMA tider som förr — spelas före filmen
  const t = (list, steg) => list.find(x => x.steg === steg)?.t;
  ok([...REVEAL, domen].every(s => t(split, s) === t(bas, s)), 'ö-domen (rum→mätare→domen) står kvar oförändrad');
  ok(t(split, domen) < film.t, 'domen (överlevde/föll) spelas FÖRE filmen');

  // övergången: lamporna blinkar ut (slack) FÖRE filmen, efter ö-domen
  ok(t(split, 'slack') === SLUTFILM_SPLIT_T - 1.5, 'slack (lamporna blinkar ut) ligger strax före filmen = mjuk övergång in');
  ok(t(split, domen) < t(split, 'slack') && t(split, 'slack') < film.t, 'ordning: domen → slack (släckning) → film');

  // resten av borgmästardelen är framskjuten exakt filmPaus och ligger EFTER filmen
  ok(t(split, 'vagg') === +(t(bas, 'vagg') + PAUS).toFixed(3), 'emblemväggen (vagg) framskjuten exakt filmPaus');
  ok(t(split, krona) === +(t(bas, krona) + PAUS).toFixed(3), `${krona} framskjuten exakt filmPaus`);
  ok(t(split, krona) > film.t, 'borgmästaren avgörs EFTER filmen');
  ok(t(split, 'kort') === +(t(bas, 'kort') + PAUS).toFixed(3), 'slutrutan (kort) framskjuten exakt filmPaus');

  // tidslinjen är sorterad och längden räknar med filmpausen
  const tider = split.map(x => x.t);
  ok(tider.every((v, i) => i === 0 || v >= tider[i - 1]), 'tidslinjen är sorterad i tid');
  ok(kroningLangd(d, PAUS) === kroningLangd(d) + PAUS, 'kroningLangd ökar med filmPaus (återgångsklockan)');

  // inga steg tappas: split = bas + film-steget
  ok(split.length === bas.length + 1, 'alla ursprungliga steg finns kvar + film-steget');
}

console.log(fails ? `\nFAIL: ${fails}` : '\nALLA KONTROLLER GRÖNA — slutfilmen delar kröningen rätt (ö-domen → film → borgmästaren)');
process.exit(fails ? 1 : 0);

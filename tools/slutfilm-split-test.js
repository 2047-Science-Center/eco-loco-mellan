// tools/slutfilm-split-test.js — SLUTFILMEN INLAGD MITT I KRÖNINGEN (Klara 2026-12-17, förlust-ordning 2026-12-21):
// VINST: ö-domen (mätaren → överlevde) → FILM (vid SLUTFILM_SPLIT_T) → borgmästaren.
// FÖRLUST: ö-domen (föll) → vägg → "ingen borgmästare" (rösten hinner höras klart) → dämpa →
//          FILM (vid SLUTFILM_SPLIT_FOLL) → ön-föll-bilden. Domslutet sägs alltså FÖRE filmen.
// Verifierar den rena tidslinjen kroningSteg(data, filmPaus): borgmästar-/ön-föll-delen skjuts filmPaus
// sekunder, ett 'film'-steg läggs in. filmPaus = 0 → oförändrad ceremoni (Skola/saknat paket).
//   node tools/slutfilm-split-test.js
import { kroningSteg, kroningLangd, SLUTFILM_SPLIT_T, SLUTFILM_SPLIT_FOLL } from '../spec/kroning.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };

const dataVinst = { vunnet: true, vinnare: 'skog', oh: 72, mal: 60, ar: 8,
  placering: [{ teamId: 'stad', kapital: 10 }, { teamId: 'tundra', kapital: 20 }, { teamId: 'aker', kapital: 30 }, { teamId: 'skog', kapital: 40 }] };
const dataForlust = { vunnet: false, vinnare: null, oh: 18, mal: 60, ar: 8,
  placering: [{ teamId: 'stad', kapital: 10 }, { teamId: 'tundra', kapital: 20 }, { teamId: 'aker', kapital: 30 }, { teamId: 'skog', kapital: 40 }] };

const REVEAL = ['rum', 'meddelande', 'meddelande_bort', 'rakna'];   // + overlevde/foll
const PAUS = 44;
const t = (list, steg) => list.find(x => x.steg === steg)?.t;

for (const [namn, d, domen] of [['VINST', dataVinst, 'overlevde'], ['FÖRLUST', dataForlust, 'foll']]) {
  console.log(`${namn}:`);
  const bas = kroningSteg(d);                 // filmPaus = 0
  const split = kroningSteg(d, PAUS);
  const film = split.find(x => x.steg === 'film');

  // ---- gemensamt för båda utfallen ----
  ok(!bas.some(x => x.steg === 'film'), 'utan filmPaus finns inget film-steg (Skola rörs inte)');
  ok(split.filter(x => x.steg === 'film').length === 1, 'med filmPaus: exakt ETT film-steg');
  ok([...REVEAL, domen].every(s => t(split, s) === t(bas, s)), 'ö-domen (rum→mätare→domen) står kvar oförändrad');
  ok(t(split, domen) < film.t, 'domen (överlevde/föll) spelas FÖRE filmen');
  ok(t(split, 'kort') === +(t(bas, 'kort') + PAUS).toFixed(3), 'slutrutan (kort) framskjuten exakt filmPaus');
  const tider = split.map(x => x.t);
  ok(tider.every((v, i) => i === 0 || v >= tider[i - 1]), 'tidslinjen är sorterad i tid');
  ok(kroningLangd(d, PAUS) === kroningLangd(d) + PAUS, 'kroningLangd ökar med filmPaus (återgångsklockan)');
  ok(split.length === bas.length + 1, 'alla ursprungliga steg finns kvar + film-steget');

  if (d.vunnet) {
    // ---- VINST: filmen mellan ö-domen och borgmästaren ----
    ok(film.t === SLUTFILM_SPLIT_T, `film-steget ligger vid SLUTFILM_SPLIT_T (${SLUTFILM_SPLIT_T} s)`);
    ok(t(split, 'slack') === SLUTFILM_SPLIT_T - 1.5, 'slack (lamporna blinkar ut) ligger strax före filmen = mjuk övergång in');
    ok(t(split, domen) < t(split, 'slack') && t(split, 'slack') < film.t, 'ordning: domen → slack (släckning) → film');
    ok(t(split, 'vagg') === +(t(bas, 'vagg') + PAUS).toFixed(3), 'emblemväggen (vagg) framskjuten exakt filmPaus');
    ok(t(split, 'krona') === +(t(bas, 'krona') + PAUS).toFixed(3), 'krona framskjuten exakt filmPaus');
    ok(t(split, 'krona') > film.t, 'borgmästaren avgörs EFTER filmen');
  } else {
    // ---- FÖRLUST (Klara 2026-12-21): domslutet ("ingen borgmästare", ~4,3 s röst) sägs FÖRE filmen ----
    ok(film.t === SLUTFILM_SPLIT_FOLL, `film-steget ligger vid SLUTFILM_SPLIT_FOLL (${SLUTFILM_SPLIT_FOLL} s)`);
    // vägg, "ingen borgmästare" och dämpa ligger kvar oförändrade FÖRE filmen (ska hinna höras klart)
    for (const s of ['vagg', 'ingen', 'dampa']) {
      ok(t(split, s) === t(bas, s) && t(split, s) < film.t, `${s} oförändrad och FÖRE filmen`);
    }
    ok(t(bas, 'ingen') < t(bas, 'dampa') && t(bas, 'dampa') < film.t, 'ordning: ingen (domslut) → dämpa → film');
    // ön-föll-delen (bilden + "ÖN FÖLL") är framskjuten exakt filmPaus och ligger EFTER filmen
    ok(t(split, 'on_dod') === +(t(bas, 'on_dod') + PAUS).toFixed(3) && t(split, 'on_dod') > film.t, 'ön-föll-bilden (on_dod) framskjuten exakt filmPaus, EFTER filmen');
    ok(t(split, 'on_foll') === +(t(bas, 'on_foll') + PAUS).toFixed(3), '"ÖN FÖLL" (on_foll) framskjuten exakt filmPaus');
  }
}

console.log(fails ? `\nFAIL: ${fails}` : '\nALLA KONTROLLER GRÖNA — slutfilmen delar kröningen rätt (vinst: domen → film → borgmästaren · förlust: domen → ingen borgmästare → film → ön föll)');
process.exit(fails ? 1 : 0);

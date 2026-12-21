// spec/kroning.js — KRÖNINGSCEREMONIN: gemensam tidslinje + data. Ren modul (ingen DOM/nät).
// Samma tidslinje läses av skärmen (src/kroning.js) och servern (riggens steg) → bild, ljus och ljud i takt.
// Design: design/kroning-forslag.html (Klara 2026-11-27). Tider i sekunder från ceremonins start.

export const LAG_ORDNING = ['skog', 'aker', 'tundra', 'stad'];   // samma ordning som emblemen på väggen (vänster → höger)
export const DUELL_SEK = 5.2;

// Data ur motorns slutläge + gameEnd. placering: sämst först; vinnaren (motorns winner) alltid sist.
export function kroningData(state, ge) {
  const vinnare = ge?.winner?.teamId || null;
  const placering = (state?.teams || [])
    .map(t => ({ teamId: t.id, namn: t.namn, kapital: t.pengar + t.material }))
    .sort((a, b) => (a.teamId === vinnare) - (b.teamId === vinnare) || a.kapital - b.kapital);
  return {
    vunnet: !!(ge?.won && vinnare), vinnare, oh: ge?.oh ?? state?.oh ?? 0, mal: ge?.threshold ?? 60,
    ar: state?.round ?? 8, placering, bov: ge?.klimatbov || null,
  };
}

// Kröning-tid (s) då slutfilmen läggs in: EFTER ö-domen (overlevde/foll), FÖRE borgmästar-delen (Klara 2026-12-17).
export const SLUTFILM_SPLIT_T = 18;
export const SLUTFILM_SPLIT_FOLL = 30.5;   // FÖRLUST: filmen läggs efter 'dampa' → domslutet ("ingen borgmästare", ~4,3 s röst) hinner höras klart först, sedan filmen (Klara punkt 5)

// Steglista [{ t, steg, lag? }] för utfallet.
// filmPaus > 0 (sekunder) delar ceremonin: ö-domen (mätaren räknas upp → överlevde/föll) spelas, sedan ett
// 'film'-steg (vid SLUTFILM_SPLIT_T) som triggar slutfilmen, och HELA borgmästardelen skjuts filmPaus sekunder
// framåt så den spelas EFTER filmen. filmPaus = 0 → oförändrad ceremoni (t.ex. Skola, eller saknat filmpaket).
export function kroningSteg(d, filmPaus = 0) {
  const s = [];
  const at = (t, steg, extra) => s.push({ t, steg, ...extra });
  at(0.3, 'rum');
  at(2, 'meddelande');
  at(8, 'meddelande_bort');                // panelen ligger kvar tills Centralmakten-rösten ("X år har gått", ~4 s) talat klart
  at(8, 'rakna');                          // öns hälsa räknas upp (5,5 s)
  at(14.1, d.vunnet ? 'overlevde' : 'foll');
  if (!d.vunnet) {
    at(20, 'slack');                       // lamporna blinkar ut
    at(21.5, 'vagg');                      // den mörka emblemväggen (inget emblem tänds)
    at(24.2, 'ingen');                     // INGEN BLIR BORGMÄSTARE + röst kroning_ingen (~4,3 s)
    at(29, 'dampa');                       // först när "ingen borgmästare"-rösten tystnat (Klara 2026-12-21: lite längre tid där)
    at(30.5, 'on_dod');                    // bilden av ön + saftblandaren (= filmens delningspunkt vid förlust)
    at(33.4, 'on_foll');
    at(35.5, 'lugn');
    at(38.9, 'kort');
  } else {
    const [fyra, tre, tva, ett] = d.placering.map(p => p.teamId);
    at(20.5, 'slack');
    at(22, 'vagg');
    LAG_ORDNING.forEach((lag, i) => at(24.8 + i * 0.7, 'tand', { lag }));
    at(30.3, 'ut', { lag: fyra, plats: 4 });
    at(33.3, 'ut', { lag: tre, plats: 3 });
    at(35.3, 'duell', { lag: [tva, ett] });  // ljuset hoppar mellan de två sista
    at(40.9, 'ut', { lag: tva, plats: 2 });
    at(40.9, 'kvar', { lag: ett, plats: 1 });
    at(44.3, 'blixt', { lag: ett });
    at(45.2, 'krona', { lag: ett });
    at(53.3, 'kort');
  }
  if (filmPaus > 0) {
    if (d.vunnet) {
      // VINST (oförändrat): filmen efter ö-domen, före borgmästardelen; lamporna blinkar ut strax före.
      for (const x of s) {
        if (x.steg === 'slack') x.t = SLUTFILM_SPLIT_T - 1.5;               // lamporna blinkar ut FÖRE filmen = mjuk övergång in (Klara 2026-12-17)
        else if (x.t > 14.1) x.t = +(x.t + filmPaus).toFixed(3);           // resten av borgmästardelen skjuts till efter filmen
      }
      s.push({ t: SLUTFILM_SPLIT_T, steg: 'film' });                        // ljuset har slocknat → spela slutfilmen
    } else {
      // FÖRLUST (Klara punkt 5, 2026-12-21): filmen EFTER vägg → INGEN BLIR BORGMÄSTARE → dämpa,
      // och klipper sedan till ön-föll-bilden. Domslutet ("ingen borgmästare") sägs alltså först.
      for (const x of s) {
        if (x.t >= SLUTFILM_SPLIT_FOLL) x.t = +(x.t + filmPaus).toFixed(3); // on_dod/on_foll/lugn/kort skjuts till efter filmen
      }
      s.push({ t: SLUTFILM_SPLIT_FOLL, steg: 'film' });
    }
    s.sort((a, b) => a.t - b.t);
  }
  return s;
}

export const kroningLangd = (d, filmPaus = 0) => kroningSteg(d, filmPaus).at(-1).t;

// Duellens hopp: tidpunkter (s efter duellens start) då ljuset byter sida, snabbare och snabbare.
export function duellHopp() {
  const ut = [];
  for (let t = 0, d = 0.55; t < DUELL_SEK; t += d, d = Math.max(0.16, d * 0.92)) ut.push(+t.toFixed(3));
  return ut;
}

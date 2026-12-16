// spec/config/shared-balance.js — GEMENSAMMA BALANSREGLER för Mellan och Skola (beslut Klara 2026-12-16).
// Mellan och Skola delar samma grundläggande balansregler; vi underhåller INTE två uppsättningar. Båda varianternas
// config sprider ut detta objekt (`...DELAD_BALANS_MELLAN_SKOLA`), och en variant kan därefter överstyra enskilda
// värden om den senare behöver avvika. Flash använder INTE den här filen (balanseras separat).
//
// Byggnadernas miljöpåverkan (smutsig −6, standard −2, grön +3) är en GRUNDREGEL för alla tre versioner och ligger
// i byggnadsbanken (spec/content/buildings.js), inte här. Se design/MELLAN-BALANS-IMPLEMENTERINGSPLAN.md.

export const DELAD_BALANS_MELLAN_SKOLA = {
  crisisOhalsa: { minor: -3, major: -6 },            // företagskriser: liten −4 → −3, stor −8 → −6 (spärrar/trösklar/förluster oförändrade)
  companyEventOverride: { uppror: { ohalsa: 0 } },   // Uppror: miljöpåverkan −3 → 0 (övriga villkor/ekonomi oförändrade)
  miljolyftNetto: 18,                                // Miljölyft: årets nettoförbättring +15 → +18
  // Prestationshändelser: nya villkor, tidigaste år, prioritet och tak (modell C: max 1 individuell prestation/företag/spelår).
  prestation: {
    prioritet: ['framtidsvisionar', 'gronomstallning', 'gronafonden', 'expansion'],
    framtidsvisionar: { minYear: 4, svit: 3, minSpelar: 2, lagstProduktion: true },   // 3 gröna i följd över ≥2 spelår + lägst total årlig produktion (delad lägsta räknas, mäts efter bygget)
    gronomstallning:  { minYear: 3, svit: 3, smutsiga: 2 },                           // ≥2 faktiskt smutsiga (nivån smutsig) någon gång före + 3 gröna i obruten följd
    gronafonden:      { minYear: 2, minGron: 5, minNetto: 0 },                        // minst 5 gröna totalt + ackumulerat netto från egna byggen (t.totalImpact) minst 0
    expansion:        { minYear: 3, minByggen: 3 },                                   // minst 3 byggen samma år
    // Ingen automatisk händelsepopup under år 1 (steg 4): Uppror och Gemensam satsning får tidigast kvalificera år 2.
    // Det som skulle ha slagit år 1 köas/förbrukas/reserveras inte; villkoren ska vara uppfyllda på nytt från år 2.
    uppror:           { minYear: 2 },
    gemensamsatsning: { minYear: 2 },
  },
};

// spec/config/shared-politics.js — GEMENSAMMA REGLER FÖR Ö-RÅDET i Mellan och Skola (beslut Klara 2026-12-16).
// Båda varianterna använder samma objekt, så att reglerna bara finns på ett ställe. Flash använder INTE den här
// filen (Flash har dilemman, inte politik). Urvalet görs av spec/systems/proposal-selector.js.

export const DELAD_POLITIK_MELLAN_SKOLA = {
  proposalCount: 4,                   // ordföranden väljer mellan fyra förslag
  // Fast fördelning per kategori. Summan av kvoterna = proposalCount, och slumpfyllnaden är avstängd: en fördelning
  // som inte går ihop ska synas som en varning (S._proposalWarnings) i stället för att döljas.
  selection: {
    quotas: { future: 1, cooperation: 1, polluter: 1, sector: 1 },
    fillRemaining: 'none',
  },
  // Sista Ö-rådet (motorns S.finalOrad): inget byggår återstår, så Framtid (byggstopp) saknar mening där.
  finalSelection: {
    quotas: { cooperation: 2, polluter: 1, sector: 1 },
    fillRemaining: 'none',
  },
  // KARENS: ett förslag som lagts fram, antaget eller inte, erbjuds inte i nästa råd. Att bara ha visats ger ingen karens.
  karens: true,
  // BETALNING: räcker inte den angivna resursen tas resten 1:1 ur den andra, annars betalar laget allt det har.
  // Omfördelat värde delas ut helt, i pengar (Solidaritetsskatt: i båda resurserna). Se spec/effects.js (betala, fyllPot).
  fyllBetalning: true,
};

// 40 s för ordföranden att välja, 20 s för alla att rösta.
export const DELADE_ORADSTIDER_MELLAN_SKOLA = { politik: 60, forslag: 40, rostning: 20 };

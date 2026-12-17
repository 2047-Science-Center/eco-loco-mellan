// server/statistik.js — partiloggning för Eco Loco (lokal CSV, gjord för Excel).
//
// FRISTÅENDE MODUL: servern anropar startaParti/lagBlevBot/avslutaParti. En rad skrivs per AVSLUTAT
// parti till data/statistik/partier.csv (git-ignorerad, maskinspecifik → stannar på NUC:en). Alla
// varianter loggas, märkta i variant-kolumnen → filtrera fram Flash i Excel. Statistik får ALDRIG
// krascha spelet: alla filfel sväljs tyst. Svensk Excel: första raden "sep=;" gör att kolumnerna
// hamnar rätt direkt. Antal Flash-partier per dag = filtrera variant=flash + gruppera på datum.
//
// ─── INKOPPLING I server.js (görs EFTER integrationen; 3 anropspunkter) ───────────────────────────
//   import * as stat from './statistik.js';
//   • Partistart  (i beginGame/newEngine, när runningVariant är satt):
//       stat.startaParti({ variant: runningVariant, manniskor: humanIds().length });
//   • Lag → bot   (där en mänsklig anslutning tappas/ersätts av bot, t.ex. ws-hjärtslaget / claim=bot):
//       stat.lagBlevBot();
//   • Partislut   (där motorn blir över / kröningen når slut):
//       stat.avslutaParti({ manniskorKvar: humanIds().length, utfall: vunnet ? 'vinst' : 'forlust', ar: S.round });
//   • (valfritt) omstart till lobby utan avslut: stat.avbrytParti();   // då loggas inget
// ──────────────────────────────────────────────────────────────────────────────────────────────────

import { mkdirSync, appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR_DEFAULT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'statistik');
// ECO_STATISTIK_FIL låter test/drift peka om filen; annars data/statistik/partier.csv i detta träd.
const FIL = process.env.ECO_STATISTIK_FIL || join(DIR_DEFAULT, 'partier.csv');
const SEP = ';';
const KOLUMNER = [
  'datum', 'starttid', 'variant',
  'langd_s', 'langd_mmss',
  'lag_start_manniska',   // antal mänskliga lag när partiet startade
  'lag_slut_manniska',    // antal fortfarande mänskliga lag vid slutet (aktiva hela vägen)
  'lag_blev_bot',         // antal lag som lämnade och blev bot under partiet
  'utfall',               // vinst | forlust | ''
  'ar',                   // vilket år/runda partiet slutade på
];

let aktivt = null;   // { start: Date, variant, manniskorStart, botByten }

const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const falt = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

// Ett parti börjar: nollställ räknare och tidsstämpla. En ev. tidigare oavslutad post kastas.
export function startaParti({ variant, manniskor = 0 } = {}) {
  aktivt = { start: new Date(), variant: variant || 'okand', manniskorStart: manniskor, botByten: 0 };
}

// En mänsklig spelare gick därifrån → laget blev bot. Räknas bara om ett parti pågår.
export function lagBlevBot() { if (aktivt) aktivt.botByten++; }

// Omstart till lobby utan att partiet spelades klart → logga ingenting.
export function avbrytParti() { aktivt = null; }

// Partiet slutade: räkna ut längden och skriv EN CSV-rad. Utan pågående parti gör den inget.
export function avslutaParti({ manniskorKvar = null, utfall = '', ar = '' } = {}) {
  if (!aktivt) return;
  const nu = new Date();
  const langd = Math.max(0, Math.round((nu - aktivt.start) / 1000));
  const rad = {
    datum: nu.toISOString().slice(0, 10),
    starttid: nu.toTimeString().slice(0, 8),
    variant: aktivt.variant,
    langd_s: langd,
    langd_mmss: mmss(langd),
    lag_start_manniska: aktivt.manniskorStart,
    lag_slut_manniska: manniskorKvar == null ? '' : manniskorKvar,
    lag_blev_bot: aktivt.botByten,
    utfall,
    ar,
  };
  aktivt = null;
  try {
    mkdirSync(dirname(FIL), { recursive: true });
    if (!existsSync(FIL)) writeFileSync(FIL, 'sep=;\n' + KOLUMNER.join(SEP) + '\n');   // header en gång (Excel-vänlig)
    appendFileSync(FIL, KOLUMNER.map(k => falt(rad[k])).join(SEP) + '\n');
  } catch { /* statistik får aldrig krascha spelet */ }
}

// Endast för test/inspektion.
export const _internt = { get fil() { return FIL; }, get aktivt() { return aktivt; }, KOLUMNER };

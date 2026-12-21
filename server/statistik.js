// server/statistik.js — partiloggning för Eco Loco (lokal CSV, gjord för Excel).
//
// FRISTÅENDE MODUL: servern anropar startaParti/lagBlevBot/avslutaParti. En rad skrivs per AVSLUTAT
// parti till data/statistik/partier.csv (git-ignorerad, maskinspecifik → stannar på NUC:en). Alla
// varianter loggas, märkta i variant-kolumnen → filtrera fram Flash i Excel. Statistik får ALDRIG
// krascha spelet: alla filfel sväljs tyst. Svensk Excel: första raden "sep=;" gör att kolumnerna
// hamnar rätt direkt. Antal Flash-partier per dag = filtrera variant=flash + gruppera på datum.
//
// ─── INKOPPLING I server.js (inkopplad 2026-12-21; anropspunkterna nedan) ───────────────────────────
//   import * as stat from './statistik.js';
//   • Partistart  (i beginGame/newEngine, när runningVariant är satt):
//       stat.startaParti({ variant: runningVariant, manniskor: humanIds().length });
//   • Lag → bot   (där en mänsklig anslutning tappas/ersätts av bot, t.ex. ws-hjärtslaget / claim=bot):
//       stat.lagBlevBot();
//   • Partislut   (där motorn blir över / kröningen når slut):
//       stat.avslutaParti({ manniskorKvar: humanIds().length, utfall: vunnet ? 'vinst' : 'forlust', ar: S.round });
//   • (valfritt) omstart till lobby utan avslut: stat.avbrytParti();   // då loggas inget
// ──────────────────────────────────────────────────────────────────────────────────────────────────

import { mkdirSync, appendFileSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR_DEFAULT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'statistik');
// ECO_STATISTIK_FIL låter test/drift peka om filen; annars data/statistik/partier.csv i detta träd.
const FIL = process.env.ECO_STATISTIK_FIL || join(DIR_DEFAULT, 'partier.csv');
const FIL_SAMMANFATTNING = join(dirname(FIL), 'sammanfattning.csv');   // snabböversikt, skrivs om vid varje avslut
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

const lokaltDatum = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
    datum: lokaltDatum(aktivt.start),                  // lokal (svensk) dag när partiet startade, inte UTC
    starttid: aktivt.start.toTimeString().slice(0, 8), // klockslag när partiet startade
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
    uppdateraSammanfattning();   // skriv om snabböversikten
  } catch { /* statistik får aldrig krascha spelet */ }
}

// ─── Snabböversikt: BARA Flash (snitt över blandade varianter är inte meningsfullt), omskriven vid
//     varje avslut. Detaljloggen partier.csv har kvar alla varianter märkta. ─────────────────────────
const SAM_KOL = [
  'variant', 'antal_partier',
  'total_tid_s', 'total_tid_hhmmss',   // sammanlagd speltid (alla partier av varianten)
  'snitt_langd_s', 'snitt_langd_mmss',
  'snitt_lag_start', 'snitt_lag_slut', // snitt mänskliga lag vid start resp. slut
  'lag_blev_bot_totalt',               // totalt antal lag som lämnade → bot
  'vinster', 'forluster',
];
const hhmmss = s => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`; };
const snitt1 = (summa, antal) => antal ? (summa / antal).toFixed(1).replace('.', ',') : '';   // komma-decimal för svensk Excel

function aggregera(rader) {   // rader = datarader (objekt) → { variant|'TOTALT': aggregat }
  const g = {};
  const lagg = (nyckel, r) => {
    const a = g[nyckel] || (g[nyckel] = { antal: 0, tid: 0, lagStartSum: 0, lagStartN: 0, lagSlutSum: 0, lagSlutN: 0, bot: 0, vinster: 0, forluster: 0 });
    a.antal++;
    a.tid += Number(r.langd_s) || 0;
    if (r.lag_start_manniska !== '') { a.lagStartSum += Number(r.lag_start_manniska) || 0; a.lagStartN++; }
    if (r.lag_slut_manniska !== '') { a.lagSlutSum += Number(r.lag_slut_manniska) || 0; a.lagSlutN++; }
    a.bot += Number(r.lag_blev_bot) || 0;
    if (r.utfall === 'vinst') a.vinster++;
    else if (r.utfall === 'forlust') a.forluster++;
  };
  for (const r of rader) { lagg(r.variant || 'okand', r); lagg('TOTALT', r); }
  return g;
}

function laesDatarader() {   // läs partier.csv → objekt per datarad (hoppar sep=; + header)
  if (!existsSync(FIL)) return [];
  const rader = readFileSync(FIL, 'utf8').trim().split('\n');
  const start = rader.findIndex(l => l.startsWith('datum' + SEP));   // header-raden
  if (start < 0) return [];
  return rader.slice(start + 1).filter(Boolean).map(linje => {
    const f = linje.split(SEP);
    return Object.fromEntries(KOLUMNER.map((k, i) => [k, f[i] ?? '']));
  });
}

export function uppdateraSammanfattning() {
  try {
    const flashRader = laesDatarader().filter(r => r.variant === 'flash');   // översikten = bara Flash
    const g = aggregera(flashRader);
    const rader = (g.flash ? ['flash'] : []).map(nyckel => {
      const a = g[nyckel];
      const o = {
        variant: nyckel, antal_partier: a.antal,
        total_tid_s: a.tid, total_tid_hhmmss: hhmmss(a.tid),
        snitt_langd_s: a.antal ? Math.round(a.tid / a.antal) : '',
        snitt_langd_mmss: a.antal ? mmss(Math.round(a.tid / a.antal)) : '',
        snitt_lag_start: snitt1(a.lagStartSum, a.lagStartN),
        snitt_lag_slut: snitt1(a.lagSlutSum, a.lagSlutN),
        lag_blev_bot_totalt: a.bot, vinster: a.vinster, forluster: a.forluster,
      };
      return SAM_KOL.map(k => falt(o[k])).join(SEP);
    });
    mkdirSync(dirname(FIL_SAMMANFATTNING), { recursive: true });
    writeFileSync(FIL_SAMMANFATTNING, 'sep=;\n' + SAM_KOL.join(SEP) + '\n' + rader.join('\n') + (rader.length ? '\n' : ''));
  } catch { /* statistik får aldrig krascha spelet */ }
}

// Endast för test/inspektion.
export const _internt = { get fil() { return FIL; }, get sammanfattning() { return FIL_SAMMANFATTNING; }, get aktivt() { return aktivt; }, KOLUMNER, SAM_KOL };

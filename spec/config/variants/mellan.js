// spec/config/variants/mellan.js — VERSIONSKONFIGURATION: Mellan (~15–25 min). Etapp 3a, 2026-11-16.
// Jämbördig variant ovanpå SAMMA motor — Mellan är INTE motorns inbyggda standard längre, utan en
// explicit config som Flash/Skola. Skickas som `new EcoLoco(mellanConfig)`.
//
// OBS: den här configen beskriver MÅL-Mellan (nytt generellt urval, alla förslag jämbördiga). Den är
// INTE kopplad till live-servern än — live-Mellan kör fortfarande legacy (grund-3 + extra) tills vi
// aktiverar i Etapp 3b. Inga balansvärden ändrade (de ligger i motorns DEFAULT_CONFIG).

import { DELAD_BALANS_MELLAN_SKOLA } from '../shared-balance.js';
import { DELAD_POLITIK_MELLAN_SKOLA, DELADE_ORADSTIDER_MELLAN_SKOLA } from '../shared-politics.js';
import { GM_PANEL } from '../gm-panel.js';

export default {
  id: 'mellan',
  namn: 'Mellan',

  // ── Spelstruktur ──
  rounds: 8,                 // ~8 år
  // ⚠ SKILLNAD MOT STANDARD/LEGACY: dagens live-Mellan (Standard) har byggtimer 120 s. Schemat/
  // configen anger 100 s. Servern använder nu phases.bygga för varianter → Mellan-VARIANTEN spelar
  // 100 s (Standard/legacy fortsatt 120 s, orört). Bekräfta om 100 är rätt för Mellan-varianten.
  timerSec: 100,             // = phases.bygga (intern konsekvens; motorns timerSecFor i lokalt läge)
  earlyRounds: 0,            // varianten har uniform byggtimer (phases.bygga) → ingen inlärnings-skillnad
  phases: { bygga: 100, prisutdelning: 30, ...DELADE_ORADSTIDER_MELLAN_SKOLA },   // välja 40 s, rösta 20 s (gemensamt med Skola)

  // ── Beslutssystem: Ö-rådet kör POLITIK (förslag + ja/nej) ──
  // Fyra förslag med fast fördelning, sista rådet och karens: gemensamt med Skola (spec/config/shared-politics.js).
  decisionSystem: 'politics',
  politics: DELAD_POLITIK_MELLAN_SKOLA,

  // ── BALANSBESLUT 2026-12-16: gemensamma med Skola (spec/config/shared-balance.js); standard −2 ligger i byggnadsbanken ──
  ...DELAD_BALANS_MELLAN_SKOLA,

  // ── Valfria mekaniker / toggles (3b) ──
  kroning: true,             // sista årets öråd avgör → kröningsceremonin (spec/kroning.js)
  features: { trade: true, companyCrises: true, companyEvents: true, ohalsaEvents: true },
  modules: [],

  // ── Innehållsbanker som används (deklarativt) ──
  content: {
    buildings: 'all',
    events: { triggers: ['foretag', 'ohalsa', 'gm'] },   // foretag + ohalsa auto; gm manuellt
    proposals: 'all',
    dilemmas: 'gm',                   // dilemman återanvänds som spelledarstyrda händelser
  },

  // Spelledarpanelens urval av dilemman/erbjudanden (exakt åtta) — se spec/config/gm-panel.js.
  gmPanel: GM_PANEL,

  // ── Onboarding-standard ──
  mode: 'tutorial',          // dagens Mellan-standard

  // ⚠ ATT STÄMMA AV: exakt fas-tider, vilka händelse-triggers
  //   som faktiskt ska gälla. Se design/FLERVERSION-ARKITEKTUR.md.
};

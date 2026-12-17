// spec/config/variants/skola.js — VERSIONSKONFIGURATION: Skola (~45 min). Etapp 3a, 2026-11-16.
// Jämbördig variant ovanpå SAMMA motor. Förbereder avancerade mekaniker men implementerar dem INTE
// (modules deklareras men motorn kör dem inte än). Skickas som `new EcoLoco(skolaConfig)`.
// Balansregler: gemensamma med Mellan sedan 2026-12-16 (spec/config/shared-balance.js); övrigt i motorns DEFAULT_CONFIG.

import { DELAD_BALANS_MELLAN_SKOLA } from '../shared-balance.js';
import { DELAD_POLITIK_MELLAN_SKOLA, DELADE_ORADSTIDER_MELLAN_SKOLA } from '../shared-politics.js';

import { GM_PANEL } from '../gm-panel.js';

export default {
  id: 'skola',
  namn: 'Skola',

  // ── Spelstruktur ──
  rounds: 10,                // ~10 år ⚠ exakt antal ej fastställt
  timerSec: 180,             // ⚠ preliminär, längre byggfas för strategi
  earlyRounds: 0,
  phases: { bygga: 180, prisutdelning: 30, ...DELADE_ORADSTIDER_MELLAN_SKOLA },   // bygga/pris ⚠ preliminära; Ö-rådet 40 + 20 s som Mellan

  // ── Beslutssystem: Ö-rådet kör POLITIK ──
  // Samma politikbank och samma regler som Mellan sedan 2026-12-16 (spec/config/shared-politics.js).
  decisionSystem: 'politics',
  politics: DELAD_POLITIK_MELLAN_SKOLA,
  sistaOrad: true,           // ett sista Ö-råd efter år 10, utan kröning (Mellan och Flash får sitt via kroning)

  // ── Balansregler: GEMENSAMMA med Mellan (beslut 2026-12-16, spec/config/shared-balance.js) ──
  // Skola behåller sina egna versionsegenskaper (spellängd, antal spelår, Resursbrist m.m.). Variantspecifika
  // avvikelser läggs efter spridningen nedan om de behövs.
  ...DELAD_BALANS_MELLAN_SKOLA,

  // ── Valfria mekaniker / toggles ──
  features: { trade: true, companyCrises: true, companyEvents: true, ohalsaEvents: true, complexEvents: true },
  // ⚠ DEKLARERADE men EJ IMPLEMENTERADE (Etapp D/framtid): staplade/beroende byggnader, driftkostnad,
  //   produktionsstopp, långsiktiga effekter, investeringar. Motorn ignorerar okända modules tills vidare.
  modules: ['upgrades', 'dependencies', 'production-effects'],

  // ── Innehållsbanker som används (deklarativt) ──
  content: {
    buildings: 'all',
    events: { triggers: ['foretag', 'ohalsa', 'gm'], complex: true },   // complex (Resursbrist) = features.complexEvents
    proposals: 'all',
    dilemmas: 'gm',
  },

  // Spelledarpanelens urval av dilemman/erbjudanden (exakt åtta) — se spec/config/gm-panel.js.
  gmPanel: GM_PANEL,

  // ── Onboarding-standard ──
  mode: 'tutorial',

  // ⚠ ATT STÄMMA AV: rundantal, fas-tider, vilka avancerade mekaniker som
  //   faktiskt ska byggas och hur slutanalysen ser ut. Se design/FLERVERSION-ARKITEKTUR.md.
};

// spec/config/gm-panel.js — SPELLEDARPANELENS URVAL AV DILEMMAN/ERBJUDANDEN (Klara 2026-12-16). En enda definition.
// Exakt åtta knappar i spelledarstyrt Mellan och Skola: sju kollektiva A/B-dilemman + ett individuellt JA/NEJ-erbjudande.
// Importeras av variant-configen (mellan.js, skola.js → cfg.gmPanel), motorn (gmOpenDecision/slump), servern (kataloger)
// och spelledarpanelen (knapparna). Ordningen här = ordningen i panelen. Flash använder INTE listan (egen pool i flash.js).
// Ändra urvalet = redigera bara den här filen. Poster som inte står här kan aldrig aktiveras från panelen.
export const GM_PANEL = [
  { id: 'sponsrat',            kind: 'event' },     // JA/NEJ — individuell röst per företag
  { id: 'turistboom',          kind: 'dilemma' },
  { id: 'vattenbrist',         kind: 'dilemma' },
  { id: 'stormflod',           kind: 'dilemma' },
  { id: 'overgiven_industri',  kind: 'dilemma' },   // ersatte leveransstopp_flash 2026-12-17 (Klara); leveransstopp_flash finns kvar i Flash
  { id: 'markkonflikt',        kind: 'dilemma' },
  { id: 'algblomning',         kind: 'dilemma' },
  { id: 'urskog',              kind: 'dilemma' },
];

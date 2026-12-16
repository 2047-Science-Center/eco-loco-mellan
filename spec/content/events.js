// spec/content/events.js — RÖST-ERBJUDANDEN (individuell ja/nej), ingen logik.
//
// Det GAMLA FULLT SLUMPADE händelsesystemet (EVENT_CONFIG + 'auto'-händelserna storm/skogsbrand/
// uppror/torka/godskord/gronafonden/marknadskrasch som drogs slumpmässigt varje år) är BORTTAGET
// 2026-11-19. Händelser kommer nu BARA ur de tre kategorierna foretag (company-crises/-events),
// ohalsa (ohalsa-events) och gm (gm-events). De gamla auto-händelsernas motsvarigheter lever vidare
// där (t.ex. skogsbrand → company-crises `skog_major`, marknadskrasch → gm `gm_marknadskrasch`).
//
// KVAR här: 'rost'-erbjudanden — individuella ja/nej-frestelser som Ö-rådets beslutspool kan dra
// (dilemmas.js + dessa). `sponsrat` är det enda i drift (Flash Ö-råd). Fältreferens:
//   id          stabilt ID (matchar ljud-nyckel event_<id> + assets/event_<id>.png). ÄNDRA ALDRIG.
//   typ         'rost' → varje lag röstar själv (individuell frestelse).
//   pengarTillJa pengar till varje ja-röstare. oh  öhälsoförändring (hela ön om minst ett ja).
//   rostFraga   frågetext vid röst-händelse. rubrik/text presentationstext. ljud  central-rigg-ljud.
//   category/tags/eligibility  styr Ö-rådets urval (spec/systems/proposal-selector.js).
//
// GENERELLA ERBJUDANDEN (2026-12-07, Klara). Har en post `utfall` går den via motorns _resolveOffer i
// stället för sponsrat-vägen (sponsrat är OFÖRÄNDRAD). Fält:
//   erbjudande  'fond' | 'avtal' (typ, styr bot-logik + texter). dold  true → hemlig röst (man ser VEM
//               som röstat, inte VAD; allt avslöjas samtidigt vid avgörandet).
//   jaEffekter  effekter som ALLTID drabbar JA-lagen (spec/effects.js, target 'yesVoters').
//   utfall      effekter som verkställs om `villkor` uppfylls (ohalsa perYes → × antal JA).
//   villkor     conditions: [{ allYes:true }] (enhällighet) · [{ minYes:N }] · utelämnat = alltid.
//   texter      { ja, nej, nejKons, villkor, utfallJa, utfallNej } — {n} = antal JA.
//   bild        assets/dilemma/<id>.png (visas i beslutsrutan).
//   granskning  true → DOLD i aktivt spel tills godkänd (lokalt test: ECO_GRANSKNING=1|only).
//   preliminary true → balansvärden ej granskade.

export const EVENTS = [
  { id:'sponsrat', typ:'rost', category:'mojlighet', pengarTillJa:15, oh:-6, rostFraga:'Ska ön anta koncernens erbjudande?', rubrik:'Ett erbjudande ni knappast kan tacka nej till', text:'En vänligt sinnad koncern vill investera i ön — mot att vi blundar för lite smuts. Rösta nu: tar ni pengarna?', ljud:'assets/audio/rigg/event_sponsrat.mp3' },

  // ── GODKÄNDA 2026-12-16 (Klara): flyttade ur granskning. Flash använder dem; spelledarpanelen bara om de står i spec/config/gm-panel.js. Balansvärden preliminära. ──
  { id:'miljofond', typ:'rost', erbjudande:'fond', dold:true, preliminary:true,
    category:'mojlighet', tags:['environment'], eligibility:{},
    rubrik:'Den gemensamma miljöfonden',
    text:'Centralmakten har startat en fond för att återställa öns natur. Ju fler företag som bidrar, desto mer kan räddas.',
    rostFraga:'Vill ert företag bidra?', bild:'assets/dilemma/miljofond.png',
    jaEffekter:[ { type:'resource', target:'yesVoters', currency:'pengar', amount:5, op:'sub', floor:0 } ],
    utfall:[ { type:'ohalsa', value:4, perYes:true, when:'immediate' } ],
    texter:{ ja:'BIDRA', nej:'BEHÅLL PENGARNA', nejKons:'Ingen egen kostnad',
             utfallJa:'{n} BIDROG', utfallNej:'Ingen bidrog · ön fick ingen hjälp' } },
  { id:'klimatavtal', typ:'rost', erbjudande:'avtal', dold:true, preliminary:true,
    category:'mojlighet', tags:['environment'], eligibility:{},
    rubrik:'Öns klimatavtal',
    text:'Centralmakten föreslår ett gemensamt klimatavtal. Avtalet kan bara genomföras om alla fyra företag skriver under.',
    rostFraga:'Vill ert företag skriva under?', bild:'assets/dilemma/klimatavtal.png',
    villkor:[ { allYes:true } ],
    utfall:[ { type:'resource', target:'all', currency:'pengar', amount:5, op:'sub', floor:0 },
             { type:'ohalsa', value:24, when:'immediate' } ],
    texter:{ ja:'SKRIV UNDER', nej:'AVSTÅ', nejKons:'Avtalet stoppas — ingen betalar',
             villkor:'Gäller bara om ALLA 4 skriver under',
             utfallJa:'AVTALET GÄLLER · {n} av 4 skrev under', utfallNej:'AVTALET STOPPADES · {n} av 4 skrev under' } },
];

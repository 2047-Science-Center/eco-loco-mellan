// spec/content/spelledarmanus.js — TEXTERNA i spelledarpultens manusstöd (bara innehåll, ingen logik).
// Här byts texterna när replikbanken är klar. Spara filen och ladda om pulten, inget annat behöver ändras.
// Texterna visas bara på spelledarens skärm. De inspelade rösterna ligger i assets/audio/rost och styrs av servern.
//
// SÅ FUNGERAR DET: pulten vet vilket moment spelet är i (src/spelledarstod.js) och visar rätt post i raden högst upp.
//   av      Centralmaktens meddelanden AV: spelledaren talar.
//   pa      Centralmaktens meddelanden PÅ: Centralmakten talar, spelledaren är tyst.
//   alltid  samma text i båda lägena (film, roller, kröning, kris och sådant som inte är en replik).
// Varje läge kan ha:
//   sag     repliken, utan citattecken. En lista = en av dem väljs (samma så länge momentet varar).
//   gor     kort instruktion.
// Ryms: sag ca 150 tecken, gor ca 85 tecken. tools/centralmakten-reglage-test.js säger till om något är för långt.
// FYLLS I AV SPELET: {lag} {ordforande} {forslag} {ar} {namn} {text} (namn/text = händelsens eller dilemmats).
//
// UTKAST 2026-12-17: replikerna är hämtade ur dagens pult, Centralmaktens inspelningar och manusförslaget.

export const MANUS = {
  // ── Före spelåren ──
  lobby_tom:    { alltid: { gor: 'Väntar på lag: välj lag på minst en spelskärm.' } },
  lobby:        { alltid: { gor: 'Lagen anslutna? Mellan/Skola: läs intro i fliken MANUS. Tryck sedan STARTA SPELET.' } },
  film:         { alltid: { gor: 'Film, information och roller. Centralmakten talar, du är tyst.' } },
  ovning:       { alltid: { gor: 'Lagen övar. Spelet börjar när alla är redo.' } },

  // ── Spelåren ──
  forsta_aret:  { av: { sag: ['Ert första år börjar nu.', 'Första året. Ön väntar på era beslut.', 'Centralmakten övervakar. Ert första år börjar nu.'], gor: 'Låt lagen själva upptäcka att de behöver varandra.' },
                  pa: { gor: 'Första året har börjat. Var tyst och observera.' } },
  nytt_ar:      { av: { sag: ['År {ar} börjar nu.', 'Ett nytt år börjar. År {ar}.', 'År {ar}. Ön väntar.'] },
                  pa: { gor: 'År {ar} har börjat. Var tyst och observera.' } },
  bygge:        { av: { gor: 'Lagen bygger och byter. Vill du påverka finns dina val i ruta 2.' },
                  pa: { gor: 'Lagen bygger och byter. Observera. Dina val finns i ruta 2.' } },
  handelse:     { av: { sag: '{namn}. {text}', gor: 'Läs upp händelsen när rutan syns på skärmarna.' },
                  pa: { gor: '{namn} visas på skärmarna. Var tyst.' } },
  dilemma:      { av: { sag: '{namn}. {text}', gor: 'Läs upp dilemmat. Lagen röstar på sina skärmar.' },
                  pa: { gor: '{namn}: lagen röstar på sina skärmar. Var tyst.' } },
  kris:         { alltid: { gor: 'Centralmakten varnar: ön står inför kollaps. Var tyst tills rösten är klar.' } },

  // ── Prisceremonin ──
  radet_samlas: { av: { sag: ['Örådet samlas. Hur har det gått i år?', 'Året är slut. Örådet samlas.', 'Centralmakten kallar till Örådet.'], gor: 'Tryck VISA FÖRSTA PRISET när alla lyssnar.' },
                  pa: { gor: 'Centralmakten öppnar Örådet. Tryck VISA FÖRSTA PRISET när rösten är klar.' } },
  // Ledande = kapitalet ökade mest UNDER ÅRET (inte rikast totalt) → skriv inte "rikast" eller "mest kapital".
  pris_led:     { av: { sag: ['Årets ledande företag är {lag}!', 'Årets ledande företag: {lag}. Störst vinst i år.', 'Ingen växte mer i år än {lag}.'], gor: 'Tryck vidare när du är klar.' },
                  pa: { gor: 'Centralmakten läser upp priset. Tryck vidare när rösten är klar.' } },
  pris_eld:     { av: { sag: ['Årets eldsjäl är {lag}!', 'Årets eldsjäl: {lag}. Ön tackar.', 'Oväntat ansvarsfullt: {lag}.'], gor: 'Tryck vidare när du är klar.' },
                  pa: { gor: 'Centralmakten läser upp priset. Tryck vidare när rösten är klar.' } },
  pris_sab:     { av: { sag: ['Årets sabotör är {lag}.', 'Årets sabotör: {lag}. Ön minns det här.', 'Centralmakten noterar {lag}.'], gor: 'Tryck vidare när du är klar.' },
                  pa: { gor: 'Centralmakten läser upp priset. Tryck vidare när rösten är klar.' } },
  pris_ingen:   { av: { sag: ['Ingen sabotör i år, ön andas ut!', 'Ingen utsågs till sabotör. Ön andas ut.'], gor: 'Tryck vidare när du är klar.' },
                  pa: { gor: 'Ingen sabotör i år. Tryck vidare när rösten är klar.' } },

  // ── Örådet (politiskt beslut) ──
  ordforande:   { av: { sag: ['{ordforande} har ordet. Vilket förslag lägger ni fram?', '{ordforande} har ordet.', 'Ordföranden har ordet. Välj ett förslag.'], gor: '{ordforande} väljer på sin skärm.' },
                  pa: { gor: '{ordforande} väljer ett förslag på sin skärm. Var tyst.' } },
  omrostning:   { av: { sag: ['{ordforande} föreslår {forslag}. Rösta nu.', 'Alla röstar nu: {forslag}.', 'Ett förslag ligger. Rösta.'], gor: 'Se till att alla fyra lag hinner rösta.' },
                  pa: { gor: 'Lagen röstar om {forslag}. Var tyst.' } },
  forslag_ja:   { av: { sag: ['Förslaget gick igenom: {forslag}.', 'Beslutet står: {forslag}.'] },
                  pa: { gor: '{forslag} gick igenom. Resultatet visas på skärmarna.' } },
  forslag_nej:  { av: { sag: ['Förslaget föll: {forslag}.', 'Beslutet föll: {forslag}.'] },
                  pa: { gor: '{forslag} föll. Resultatet visas på skärmarna.' } },
  utan_forslag: { av: { sag: ['Inget förslag lades fram i tid.', 'Tiden gick ut utan förslag.'] },
                  pa: { gor: 'Inget förslag lades fram i tid. Spelet går vidare av sig självt.' } },
  radet_klart:  { alltid: { gor: 'Örådet är klart. Spelet går vidare av sig självt.' } },

  // ── Avslutet ──
  kroning:      { alltid: { gor: 'Kröningen. Centralmakten talar, du är tyst. Samla alla så att de ser skärmarna.' } },
  slut:         { alltid: { gor: 'Spelet är slut. Tryck Ny grupp eller Spela igen när ni är klara.' } },
  slutdel:      { alltid: { gor: 'Slutdelen pågår. Stega den under fliken SKOLA.' } },
};

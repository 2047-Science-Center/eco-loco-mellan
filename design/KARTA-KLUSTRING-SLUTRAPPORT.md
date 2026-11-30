# Organisk klustring — slutrapport inför produktionsintegration

> **✅ VISUELL KARTDESIGN GODKÄND av Klara 2026-11-30.** Integrerad i produktion lokalt (`src/map.js` +
> `src/placering.js`, commit `05abe97`). Ingen push än — samordnas i den gemensamma releasen med drift-sessionen.

*Prototyp, 2026-11-30. Produktionen är orörd. Ingen commit/push. Beslut: organisk klustring med
styrka **0,70** (medelstark) som slutligt val — visuellt tydligare verksamhetsområden, och tekniskt
minst lika bra som 0,40 (se §2b).*

*Slutlig design: klustring 0,70 · finjustering PÅ · fast byggnadsstorlek · stabil successiv placering ·
utökad vindkrafts-footprint · inga förutbestämda delområden. Prototyp: `design/karta-kluster-prototyp.html`. Algoritm:
`design/karta-3-placering.js` (`placeClustered`/`makeClusterPlacer`). Teknisk beskrivning:
`design/KARTA-KLUSTRING.md`.*

## 1. Genomförda visuella finjusteringar
- **Fast byggnadsstorlek** (`N_TARGET = 14`): storleken beror INTE längre på antalet byggnader →
  redan byggda krymper aldrig när fler tillkommer. (Tidigare skalades storleken med antalet.)
- **Per-typ-footprint** (`FOOTR`): vindkraft fick större kärn-footprint (0,30 mot default 0,23) →
  vindkraftsparken glesas, rotorbladen överlappar mindre, men parken hänger ihop.
- **Aldrig-tappa-fallback:** finns ingen kollisionsfri plats väljs den giltiga punkt med minst
  överlapp i stället för att byggnaden försvinner. En byggnad försvinner aldrig visuellt.
- **Svävande skugga borttagen** (gäller redan produktionens map.js): de beskurna stickersen har egen
  mark/skugga → den extra skugg-ellipsen togs bort.
- **Kantutnyttjande:** spridnings-termen (vikt vid låg styrka) drar byggnader mot lediga ytor, så
  Skogs högerkant/platåer och Stads främre kust fylls bättre; Åkern är i princip oförändrad (bra).
- Mål uppnått: inga onödigt koncentrerade byggnader när det finns lämplig mark nära — men naturliga
  öppna ytor bevaras (ingen jakt på att fylla varje kvadratmeter).

## 2. Stabilitet & determinism (automattest, 1920 körningar: 12 seeds × 8 strategier × 4 zoner × N)
| N/område | Flyttas | Icke-determ. | Fel zon | Havsspill | Försvunna | Kärnkollisioner |
|---|---|---|---|---|---|---|
| 4 | 0 | 0 | 0 | 0 | 0 | 0 |
| 8 | 0 | 0 | 0 | 0 | 0 | 0 |
| 13 | 0 | 0 | 0 | 0 | 0 | **0** |
| 16 | 0 | 0 | 0 | 0 | 0 | ~7–9 |
| 20 | 0 | 0 | 0 | 0 | 0 | många (stress) |

- **Befintliga byggnader flyttas aldrig** och **krymper aldrig** (append-only + fast storlek).
- **Fullt deterministiskt** och reproducerbart (ingen slump i placeringen; "slump"-sekvenser är
  seedstyrda). Samma byggordning ⇒ exakt samma karta.
- **Rätt zon, ingen havsspill, ingen försvunnen byggnad** — i samtliga körningar.
- **Kärnkollisioner = 0 upp till och med N=13** (dimensioneringsnivån). Vid N≥16 uppstår ett fåtal
  kontrollerade överlapp via fallbacken (fast-storlek-kompromissen), nästan enbart i täta en-typs-
  kluster (t.ex. 16 vindkraftverk). Vid 20 (stresstest) är överlappen många men inget försvinner.

## 1b. Riktad kust-finjustering (Stad & Tundra, framkantens plana mark)
**Diagnos:** framkantens kandidatpunkter förkastades nästan uteslutande av **intern-kant-marginalen**
(`need`, zon-dt) — INTE av kustmarginal/kust-prober (0 avvisade i Stad; 2+5 i Tundra). Dessutom drog
**poängsättningen** (kluster + rymlighet) byggnaderna inåt så framkanten valdes aldrig.
**Fix (bara Stad/Tundra, Åker/Skog oförändrade):**
1. Intern-kant-marginalen är redundant vid kusten (islandDT + kust-prober skyddar redan) → släpps mot
   `SAFE_INT` nära kusten (`needAt`). Full marginal kvar vid interna gränser → inget hav/branter.
2. Mild **framkants-bonus** (`0.6·frontN·spreadN`) lockar mot LEDIG framkant utan att ändra klustringsstyrkan.
**Resultat:** 12 & 16/område (nyckelspannet): **0 kollisioner, mer framkant använd** (Tundra tydligt — park
ut mot kusten; Stad något, har genuint liten plan framkant pga vatten i SV). Vid 20 (stress): Tundra klart
bättre; Stad tar inte mer framkant (vattenbunden) med ett par extra mjuka överlapp. Inga byggnader i
hav/branter. Åker/Skog, storlekar, 0,70, stabilitet och determinism oförändrade.

## 2b. Styrka 0,70 vs 0,40 (kvantitativt, 72 körningar/nivå: 6 seeds × 3 strategier × 4 zoner)
| N/område | Kollisioner 0,40 → 0,70 | Max överlapp-djup | Kluster/typ (lägre=bättre expansion) | Ytutnyttjande |
|---|---|---|---|---|
| 13 | 3 → 8 (av 936) | 0,16 → 0,16 | 1,35 → 1,38 | 50% → 51% |
| 16 | 136 → **85** | 0,28 → **0,14 (snitt)** | 1,75 → **1,64** | 58% → 59% |
| 20 | 684 → **474** | 0,21 (snitt) | 1,96 → **1,91** | 71% → 72% |

**0,70 är tekniskt minst lika bra som 0,40** — färre kollisioner vid hög täthet, färre sekundärkluster
(bättre expansion), lika/bättre ytutnyttjande. Stark klustring försämrar alltså inte kapacitet/kvalitet.

## 2c. Fallback-överlapp (de "6 överlapp vid 67 byggnader")
Reproducerat exakt: vid 17/område (68 byggnader), 0,70 → **6 överlapp, alla i SKOG, alla 16 % kärn-djup.**
- **Inte fasta byggnader inuti varandra** (det vore ~100 % djup). De grå sågverkshallarna står distinkt;
  16 %-överlappen är **mjuka landskapselement** (timmerstaplar, mark, skogskant) som möts och ritas
  back-to-front. Acceptabelt per kriteriet "naturliga visuella överlapp, inte byggnader inuti varandra".
- **Bara i Skog** (tre fragmenterade platåer → överflödet hamnar där först) och **bara vid hög täthet**
  (≤13/område ≈ 0 överlapp). Normalt Mellan/Flash-spel: ~0.
- **FIN-fallback tillagd** (lokalt finare sök kring en överlapps-plats): flyttar BARA overflow-byggnaden,
  aldrig en kollisionsfri byggnad → normal-kompositionen oförändrad. Resultat 17/område: 6 → **3 överlapp,
  djup 16 % → 12 %**. Ingen stor visuell förändring.

## 3. Varierande byggsekvenser (testade)
Enbart smutsig / enbart standard / enbart grön / jämn blandning / smutsig-först / grön-först /
dominerande typ + enstaka / helt slumpmässig / olika strategi per område. Resultat: **algoritmen är
inte beroende av byggordningen.** Enbart-en-typ fyller hela zonen; blandat ger naturliga typ-kluster;
grön-först resp. smutsig-först etablerar sina områden och den andra typen växer i resten.

## 4. Determinism & synk mellan spelbänkar — DESIGNBESLUT
**Rekommendation: rekonstruera placeringen deterministiskt ur den kronologiska byggnadshistoriken.
Lagra INTE positionerna explicit i spelets state.**

Motivering (passar befintlig arkitektur, minst komplexitet):
- Placeringen är en **ren deterministisk funktion** av (kartbild, styrka, byggsekvens per område).
  Byggsekvensen finns redan i statet: `team.slots` (ordnad lista av byggda byggnader/lag).
- Servern är auktoritativ och varje state-meddelande bär hela statet; klienterna är statslösa vyer
  som redan får `team.slots`. Varje klient kör samma `placeClustered` ⇒ **identiska positioner,
  storlekar och lagerordning** på alla klienter — oberoende av vem som tittar, skärmstorlek eller
  upplösning (allt i kartbildens pixelkoordinater).
- **Omladdning / återanslutning / sen anslutning / nytt spel** ger automatiskt rätt karta, eftersom
  kartan härleds ur statet (full rebuild = kör om placeringen). Inget extra att spara eller synka.
- Alternativet (lagra positioner i state) skulle kräva serverberäkning + mer state + synk utan att
  tillföra något, eftersom resultatet ändå är deterministiskt. Avråds.
- **Kravet:** samtliga klienter kör exakt samma segmenterings- och placeringskod mot exakt samma
  kartbild (`assets/karta-kandidat-4.png`). JS-doubles (IEEE-754) + heltalsrutnät ⇒ plattforms-
  oberoende. Måste verifieras på två faktiska bänkar vid integration.

**`team.slots` VERIFIERAD (spec/engine.js, server/server.js):**
- `t.slots` = **append-only ordnad lista** `{tier, asset}`; push vid bygge (rad 247), index = byggordning
  ⇒ exakt den stabila kronologiska historik algoritmen behöver.
- **Inga mutationer** (splice/pop/filter/omindexering) någonstans i spec/server/src ⇒ **ingen rivning
  eller ersättning** av byggnader förekommer; historiken ändras aldrig.
- **Hela statet (inkl. `teams[].slots`) skickas i VARJE servermeddelande** (server.js rad 293) ⇒
  reconnect / sen anslutning / omladdning får komplett historik och återskapar identisk karta.
- **`reset()` = `start()`** ⇒ `slots:[]` nollställs ⇒ nytt spel återställer kartan korrekt.
- Slutsats: reconstruction-approachen stöds fullt av befintlig arkitektur — **ingen justering behövs.**

## 5. Kvarstående placeringsproblem (kända)
- **Fast-storlek vs hög täthet:** vid >14 byggnader i EN zon (särskilt en-typs vindkraft) överlappar
  kärnor något (fallback) i stället för att krympa. Normal blandad spel ≈ 0 kollisioner. Kan lösas
  genom att dimensionera `N_TARGET` efter största footprint per zon om stresstätheter blir vanliga.
- **Stads främre kust** och **Skogs ytterkanter** kan ha naturliga öppna ytor vid låg täthet — önskat
  enligt briefen, men kan justeras med spridnings-vikten om du vill ha ännu tätare mot kanterna.

## 6. Produktionsfiler som behöver ändras vid integration (EJ gjort)
1. **`src/placering.js`** — lägg till `placeClustered` / `makeClusterPlacer` / `FOOTR` / `N_TARGET`
   (finns nu bara i `design/`-kopian). Trivial kopiering.
2. **`src/map.js`** — byt från `placeForLoad` (jämn spridning, förberäknade N-platser) till en
   **stateful klusterplacerare per zon**: placera varje byggnad i sin typs kluster allteftersom laget
   bygger (anropa `.add(tier)` på `build`-eventet; härled zon+tier ur `assetId`). Fast storlek.
3. **Inget** i `spec/engine.js`, `spec/assets.json` eller `server/server.js` — placeringen härleds
   klientsidan ur `team.slots` (ingen regel-/balans-/state-ändring).
4. `src/ui.js` — build-handlern skickar redan `assetId`; endast map.js:s placeringslogik ändras.

## 6b. Kompatibilitet med befintliga kartfunktioner (verifierat i koden)
- **Tutorial:** interagerar med kartan via `map.svg.querySelectorAll('g[data-building]')` + klickbarhet
  (`src/ui.js`), **inte** via specifika positioner ⇒ fungerar med klustring så länge `placeBuilding`
  skapar klickbara `g[data-building]`-grupper (det gör den).
- **Bygganimationer:** `.ecoloco-drop` sätts på byggnadsbilden i `placeBuilding` ⇒ bevaras.
- **Markörer:** uppdateras till nya geografin vid integration (Åker bak-V, Skog bak-H, Stad fram-V, Tundra fram-H).
- **Visuella effekter:** öhälso-overlay/rök/gnistor klipps till öns siluett (`islandClip`, nya OUTLINE) ⇒ oförändrat.
- **API oförändrat:** `placeBuilding / clearBuildings / setOhalsaMode / showSlots` behålls; klustringen är
  en stateful placerare per zon bakom samma API. (OBS: `src/map.js` har redigerats av Klara/Josef sedan
  förra integrationen — porten utgår från den aktuella filen.)

## 7. Kvarstående tester i det faktiska spelet
- Kör på **två NUC:ar** samtidigt och verifiera att öarna är pixelidentiska (determinism över maskiner).
- **Prestanda på NUC:** segmenteringen (distanstransform/morfologi på 1448×1086) körs en gång vid
  kartladdning — mät tiden på en NUC (förväntat ~2–4 s under introt). Använd stateful `.add()` per
  bygge i stället för full replay för snabbhet.
- Flash (0–4), Mellan (8/12/16), Skola (20 stress) i riktigt spel; reconnect/sen-join/nytt spel.
- Visuell kontroll i spelets faktiska kartruta (skalning/overlay/markörer tillsammans med klustringen).

## 8. Slutliga designbeslut (låsta)
- **Organisk klustring, styrka 0,70** (medelstark), mjuk preferens, inga fasta delområden, hela ytan användbar.
- Terräng/kollision/kust/footprints/storleksharmoni från v5 **väger tyngre** än klustring.
- Fast storlek (`N_TARGET=14`), per-typ-footprint (vindkraft 0,30), aldrig-tappa-fallback + **fin-fallback**.
- Placering rekonstrueras ur byggnadshistoriken (`team.slots`, inget positions-state).
- Finjustering PÅ.

Produktionen är orörd. Ingen integration/commit/push före Klaras godkännande.

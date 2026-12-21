# Mellan + Skola: implementeringsplan för balansbesluten 2026-12-16

> **AVGRÄNSNING ÄNDRAD 2026-12-16 (senare):** besluten gäller **Mellan och Skola** (delade regler i `spec/config/shared-balance.js`), och **standardbyggnad −2 gäller alla tre versioner** (byggnadsbanken). Flash är i övrigt oförändrad (Miljölyft +15). Där texten nedan säger "bara Mellan" gäller nu "Mellan + Skola". Steg 1–4 är genomförda lokalt.

*Status: PLAN. Inget i spelkoden eller balansvärdena är ändrat. Ingen push eller driftsättning.
Besluten står i `Kontext/beslut.md` (2026-12-16) och punkterna i `Kontext/att-gora.md`.
Underlag: speltesterna 1 december, rapporterna i `Kontext/speltest/2026-12-01/`.*

## 1. Kärnproblemet: värdena är gemensamma för alla tre versioner

Beslutet gäller **bara Mellan**. Flash och Skola ska inte påverkas. Men nästan alla värden som ska
ändras ligger i filer som alla tre versionerna delar:

| Värde som ska ändras | Var det ligger idag | Delas av |
|---|---|---|
| Standardbyggnad −3 → −2 | `spec/content/buildings.js` (`impact`, 4 byggnader) | Flash, Mellan, Skola. **Beslut: −2 i alla tre (gemensam grundregel, ändrad direkt i banken).** |
| Små kriser −4, stora −8 | `spec/content/company-crises.js` (`ohalsa`, 8 kriser) | Mellan, Skola (Flash har inga företagskriser) |
| Uppror öhälsa −3 | `spec/content/company-events.js` | Mellan, Skola |
| Prestationsvillkoren | hårdkodade i `spec/engine.js` `_checkCompanyAchievements` (rad ~794–814) | Mellan, Skola |
| Miljölyft +15 | hårdkodat i `spec/engine.js` (rad ~864 och ~907) | **alla tre** (Flash har Miljölyft) |

**Lösning:** nya config-nycklar i `DEFAULT_CONFIG` (`spec/engine.js`) vars standardvärden är exakt
dagens värden. Bara `spec/config/variants/mellan.js` sätter de nya värdena. Då är Flash och Skola
oförändrade per konstruktion, och det går att bevisa med test.

| Ny config-nyckel (förslag) | Standard (= idag) | Mellan |
|---|---|---|
| `buildingImpact: {}` | inga överstyrningar | `{ standard: -2 }` |
| `crisisOhalsa: null` | använd `ohalsa` ur company-crises.js | `{ minor: -3, major: -6 }` |
| `companyEventOverride: {}` | inga | `{ uppror: { ohalsa: 0 } }` |
| `miljolyftNetto: 15` | 15 | 18 |
| `prestation: null` | gamla reglerna | ny regeluppsättning, se §3 |
| `inteAutoYear1: false` | av | `true` |

## 2. Berörda filer

| Fil | Ändring |
|---|---|
| `spec/engine.js` | Nya config-nycklar med standardvärden. Bygget läser `buildingImpact` (kortets `oh`). Krisen läser `crisisOhalsa`. `_checkCompanyAchievements` skrivs om (se §3). `_queuePrestation` får Uppror-överstyrning. `_pendIf('miljolyft')` och `_checkMiljolyft` läser `miljolyftNetto`. Nytt per-lag-tillstånd (se §4). Återställning vid årsskifte (rad ~573) utökas. |
| `spec/config/variants/mellan.js` | Sätter de nya värdena. Enda filen med Mellan-värden. |
| `spec/content/buildings.js`, `company-crises.js`, `company-events.js` | **Orörda** (värdena är det gemensamma standardläget). Bara kommentarer om att Mellan överstyr. |
| `spec/bot-policy.js`, `spec/mock-opponents.js` | Kontrollera att botarna inte har egna antaganden om −3, tre gröna eller trösklarna (grep visade inga uppenbara, men det ska verifieras). |
| `spec/content/tutorial.js`, `spelledare.html` (?-guiden), hjälptexter | Texter som nämner värden (−3, "tre gröna" m.m.). Måste sökas igenom och bara ändras för Mellan om de visas där. |
| `RAMVERK.md`, `SPELINFO.md`, `design/handelser-spec.html` | Uppdateras efter implementeringen (regeländringarna dokumenteras). |
| `tools/golden/mellan-baseline-v5.json`, `events-baseline.json` | Medvetet ny baseline för Mellan. Flash- och Skola-baselines ska vara **oförändrade**. |
| `tools/simulera.js`, `tools/handelsetathet.js`, `tools/mellan-*-test.js` | Kör om och jämför före/efter. |

## 3. Motorändringar (prestationshändelserna) — efter förtydligandena 2026-12-16

Ny logik i `_checkCompanyAchievements(teamId, card)`, bara när `cfg.prestation` finns:

1. **Kandidatlista per bygge**, i prioritetsordning: Framtidsvisionär, Grön omställning, Gröna fonden, Expansion.
   - Gröna fonden: `gronBuilt >= 5`, `round >= 2` och (tillägg 2026-12-16) `totalImpact >= 0`, dvs. summan av miljövärdena för lagets alla egna byggen sedan start, inklusive det nyss uppförda. Politik, dilemman, kriser och öhändelser ingår inte.
   - Expansion: `_builtThisYear >= 3` och `round >= 3`.
   - Grön omställning: bygget är grönt, `_gronStreak >= 3` (obruten följd av gröna), `smutsigBuilt >= 2` (bara nivån smutsig, räknas *någon gång före* sviten; standardbyggnader får ligga emellan), `round >= 3`.
   - Framtidsvisionär: bygget är grönt, `_gronStreak >= 3` fördelad över minst 2 spelår, `round >= 4`, och lagets totala årliga produktionskapacitet (pengar + material, summerat över alla lagets byggnader, **efter** det aktuella bygget) är lägre än eller lika med alla andra lags (delad lägsta räknas).
2. **Befintlig engångsregel behålls:** en händelse slår högst en gång per parti för alla företag tillsammans (`firedCompanyEvents`).
3. **Taket (modell C):** har laget redan fått en individuell prestation detta spelår (`_prestThisYear`) avfyras inget för laget.
4. **Annars avfyras den första kandidaten** i prioritetsordningen. De övriga köas inte och markeras inte som avfyrade. De är fortsatt tillgängliga för **alla** företag och utvärderas igen vid nästa bygge, även samma år av ett annat företag eller ett senare år av samma.
5. **Utanför taket** (oförändrade kodvägar): Gemensam satsning, Uppror, företagskriser, öhälsohändelser.
6. **Inga automatiska popuper år 1:** Uppror och Gemensam satsning får `round >= 2`. Det som skulle ha slagit år 1 köas inte och förbrukas inte; villkoret måste uppfyllas på nytt från år 2 (Gemensam satsning räknar gröna byggnader under det *aktuella* spelåret via `_gronThisYear`, som redan nollställs vid årsskiftet). Övriga händelser har redan årsgrindar (kriser 2/4, prestationer enligt ovan, öhälsohändelser först vid bokslut).

## 4. Nytt tillstånd i motorn (per lag)

- `_prestThisYear` (bool): nollställs vid årsskifte, bredvid `_builtThisYear` och `_gronThisYear`.
- `_gronStreakYears` (mängd av spelår): fylls när ett grönt bygge ökar sviten, nollas när sviten bryts.
- `smutsigBuilt`: antal byggnader av nivån smutsig. Skilt från det befintliga `dirtyBuilt`, som även räknar standardbyggnader och används av andra delar (lämnas oförändrat).
- Produktionskapacitet: räknas ur lagets byggnader (`slots` × byggnadsbankens `production`, pengar + material), inget nytt lagrat värde behövs. Ny hjälpfunktion, ingen ändring av hur inkomst beräknas.

Alla nya fält ska ligga med i `getState()`-serialiseringen och återanslutnings-/rebuild-flödet (klienterna är statslösa vyer), annars tappas de vid återanslutning.

## 5. Regressionstester

Ny fil `tools/mellan-balans-test.js` (deterministiska scenarier utan slump):
1. **Versionsisolering:** med Flash- och Skola-config ger standardbyggnad fortfarande −3, små kriser −4, stora −8, Uppror −3, Miljölyft vid +15, gamla prestationsvillkor. Mellan ger de nya.
2. **Byggnader/kriser:** standard −2, smutsig −6, grön +3 i Mellan. Krisernas årtalsspärrar (2/4), trösklar (−15/−25) och resursförluster oförändrade. Tröskeln nås senare när standard ger −2 (accepterad följdeffekt).
3. **Prestationer:** varje villkor och varje tidigaste år (Gröna fonden 5/år 2, Expansion 3/år 3, Grön omställning, Framtidsvisionär/år 4). Nära-missar (4 gröna, år 1) ska inte slå.
4. **Modell C och prioritet:** ett bygge som kvalificerar flera ger bara den högsta; de bortprioriterade är inte avfyrade och slår vid ett senare bygge; max 1 per lag och år; en blockerad händelse kan slå samma år för ett annat lag; taket gäller inte Gemensam satsning/Uppror/kriser/öhälsa; olika lag påverkar inte varandras tak.
   - **Definitionstester:** bara smutsig (−6) räknas som smutsig (standard räknas inte); standard mellan smutsiga och sviten bryter inte kravet på smutsiga men bryter sviten; delad lägsta produktionskapacitet kvalificerar; produktionen mäts efter det aktuella bygget.
5. **Engångsregeln:** samma händelse slår inte två gånger i ett parti.
6. **År 1:** inga automatiska företags- eller öhälsopopuper; Uppror och Gemensam satsning köas inte och förbrukas inte år 1 och måste uppfylla villkoren på nytt från år 2; spelledarhändelser och kollapsregeln fungerar som förut.
7. **Miljölyft:** +18 i Mellan, +15 i Flash/Skola.
8. **Uppror:** öhälsa 0 i Mellan, ekonomisk effekt (−15 pengar, −10 material) oförändrad.

Befintliga tester som ska förbli gröna utan ändring: `company-event-test`, `company-crisis-test`, `ohalsa-event-test`, `gm-event-test`, `variants-test`, `golden-test` (Flash/Skola-delen). `golden-test` för Mellan får en ny baseline som granskas rad för rad innan den skrivs.

## 6. Genomförande (förslag, i ordning, ett steg i taget, ok inför varje)

| Steg | Innehåll | Gate |
|---|---|---|
| 0 | Förtydliganden (§7) | **Klart 2026-12-16** |
| 1 | **KLART 2026-12-16 (lokalt, ej committat).** Config-nycklarna `buildingImpact`, `crisisOhalsa`, `companyEventOverride`, `miljolyftNetto` med standardvärden = idag, inkopplade i motorn (`handFor(areaId, cfg)`, `_maybeQueueCrisis`, `_queuePrestation`, Miljölyft). Nytt test `tools/mellan-balans-test.js`. Golden-baselinen fick bara de 4 nya config-nycklarna (verifierat: inga andra skillnader). | tester |
| 2 | **KLART 2026-12-16 (lokalt, ej committat).** Mellan-config sätter standard −2, kriser −3/−6, Uppror 0, Miljölyft +18. Flash och Skola bevisat oförändrade (identisk händelseström före/efter i deterministiskt botparti). Fem befintliga tester uppdaterade till de nya Mellan-värdena. Obs: `golden-test` använder motorns standardconfig, inte `variants/mellan.js`, och fångar därför inte Mellans värden (läggs till i steg 5). | tester + Klaras ok |
| 3 | **KLART 2026-12-16 (lokalt, ej committat).** Ny prestationsmotor bakom `cfg.prestation` (bara Mellan): fyra villkor med tidigaste år, bara nivån smutsig, produktion efter bygget med delad lägsta, obruten svit över ≥2 spelår, tak 1/företag/år, prioritet, blockerade förbrukas/köas/reserveras inte. 71 kontroller i `tools/mellan-balans-test.js`. Flash/Skola bevisat oförändrade. | tester + Klaras ok |
| 2b | **KLART 2026-12-16 (lokalt).** Ändrad avgränsning: balansreglerna flyttade till `spec/config/shared-balance.js` och sprids av `mellan.js` och `skola.js` (ingen duplicering); standard −2 i byggnadsbanken (alla tre versioner); `cfg.buildingImpact` kvar för framtida avvikelser. Skola behåller 10 spelår, byggtid 180 s, Resursbrist. | tester |
| 4 | **KLART 2026-12-16 (lokalt).** Uppror och Gemensam satsning tidigast år 2 (`prestation.uppror.minYear`/`gemensamsatsning.minYear`); inget köas/förbrukas/reserveras år 1; spelledarhändelser och kollaps ej berörda. Mellan + Skola. | tester + Klaras ok |
| 5 | **KLART 2026-12-16 (lokalt, ej committat).** Variantspecifika golden-baselines för Flash, Mellan och Skola (`tools/golden-variant-test.js`, `tools/golden/variant-*-baseline.json`). Webbläsarverifiering (Chrome mot riktiga servrar): byggnadskort −6/−2/+3 i alla tre; Mellan + Skola genom fyra spelår med återanslutning och omladdning; händelserutornas effekter. Specifikationer, balansdokument, förhandsvisning och SPELINFO/RAMVERK uppdaterade; historiska rapporter har fått tydlig notering. Gamla prestationslogiken orörd (se §9). | granskning |
| 6 | Lokal provkörning med botar. **Speltest med grupp** (se §8) innan något pushas. | Klara |

## 7. Förtydliganden (avgjorda av Klara 2026-12-16)

De sex frågorna är besvarade (fullständig text i `Kontext/beslut.md`). I korthet: produktionskapacitet = total årlig produktion av pengar + material, delad lägsta räknas, mäts efter bygget · bara nivån smutsig räknas · Uppror och Gemensam satsning tidigast år 2 utan köande/förbrukning år 1 · Grön omställning kräver 2 smutsiga någon gång före en obruten svit om 3 gröna · krisfördröjningen med standard −2 är accepterad · en blockerad händelse förblir tillgänglig för alla företag.

**Kvarstående att bevaka:**
- Spelledarguide och hjälptexter som nämner värden (planens §2): söks igenom i steg 5.
- Följdeffekt som verifieras i speltest: kriserna kan slå senare med standard −2, och Grön omställning slår i 3 av 5 partier med slutlig definition (se analysrapporten §9).

## 8. Kontroll mot stabiliseringsfasen och RAMVERK

- **Stabilisering (från 2026-12-07):** balansändringar kräver Klaras godkännande. Besluten 2026-12-16 är ett beslut om *vad*. Själva ändringen i koden görs först på ett uttryckligt "kör" per steg i §6. Ingen push, ingen NUC-uppdatering och ingen omstart av spelledare01 utan ja just då.
- **RAMVERK.md** är inte längre en spärr (beslut 2026-12-07: Klara får ändra motorn), men dokumentet ska hållas uppdaterat. Berörda avsnitt: §Händelser (rad ~186–193: företagshändelser, prestationer, öhälsohändelser). Uppdateras i steg 5.
- **Flerversionsprincipen** (beslut 2026-11-11): en gemensam motor, olikheter via config. Planen följer den: motorn får generella nycklar, bara `mellan.js` sätter värdena.
- **Det heliga** (överlämningen): ändringarna rör inte tre-val-strukturen, den delade mätaren eller konflikten mellan individuell vinst och kollektiv överlevnad. Miljöpåverkan från händelser sker fortsatt direkt under byggfasen.
- **Speltest** efter implementeringen: de nya villkoren (särskilt Framtidsvisionär, som utlöstes i bara 3 av 5 partier i analysen) och krisernas timing med standard −2 kan bara verifieras med riktiga grupper.


## 9. Möjlig framtida kodstädning (ej gjord, medvetet utanför steg 5)

Den gamla prestationslogiken i `spec/engine.js` (`_checkCompanyAchievements`, grenen när `cfg.prestation` är `null`: Gröna fonden vid 3 gröna, Expansion utan årskrav, Grön omställning/Framtidsvisionär vid 2 gröna i rad, kapitalbaserad `_liggerSist`) används sedan 2026-12-16 inte av någon version (Mellan och Skola kör nya motorn, Flash har prestationer avstängda). Den kan tas bort senare tillsammans med config-nyckeln `prestation: null`-grenen, `_liggerSist`, de gamla räknarna som bara den använder (`dirtyBuilt` används även av andra delar och ska utredas), och testet `tools/company-event-test.js` som idag kör den gamla grenen via `prestation: null`. **Ingen sådan städning ska blandas med verifieringen av de nya reglerna.** Gör den som en egen, separat ändring med egen regression.


## 10. Kvarstående verifiering inför nästa fysiska speltest (2026-12-16)

Den automatiska balanseringen är godkänd som färdigimplementerad och regressionstestad. Kvar att se live: **Framtidsvisionär** (Mellan + Skola), **Gemensam satsning**, **Ekonomiskt stöd i Mellan** och **fullständig tutorial** (övningsåret och Flash-coachen) i en riktig webbläsarsession. Se även `Kontext/att-gora.md`.

**Om webbläsartestet som inte kom förbi STARTA SPELET:** orsaken var testuppställningen, inte spelet. Startskärmens knapp heter `#btn-attract` (`src/ui.js` rad ~2129) och stänger bara startskärmen; testet klickade fel element. Dessutom ignorerar servern STARTA när spelledare är på (Mellan/Skola, `gmMode`), så partiet startas av spelledaren (`gmcmd startspel`). Med rätt knapp och spelledarens start nåddes intro och spel i Chrome utan problem.


## 11. Filer som tillhör balanseringen och förslag för säker versionshantering (2026-12-16, ej utfört)

**Helt mina (inga hunkar från den andra sessionen, verifierat hunk för hunk):** `spec/engine.js`, `spec/config/variants/mellan.js`, `spec/config/variants/skola.js`, `spec/content/buildings.js`, `spec/mock-opponents.js`, `spec/assets.json`, `tools/company-crisis-test.js`, `tools/company-event-test.js`, `tools/fordrojd-ohalsa-test.js`, `tools/ohalsa-event-test.js`, `tools/golden/mellan-baseline-v5.json`, `RAMVERK.md`, `SPELINFO.md`, `design/BALANS.md`, åtta historiska designdokument (två rader var).
**Nya (ospårade):** `spec/config/shared-balance.js`, `tools/mellan-balans-test.js`, `tools/golden-variant-test.js`, `tools/golden/variant-{flash,mellan,skola}-baseline.json`, `design/MELLAN-BALANS-IMPLEMENTERINGSPLAN.md`. Valfria dokument: `design/handelser-spec.html`, `design/byggnadsvaljare-preview.html`.
**Blandade:** `server/server.js` (mina hunkar: `rigghandelse()`-blocket, `riggEvTimers`/`RIGG_PAUS_MS`, två insättningar av `riggEvTimers.forEach(clearTimeout)` i `resetToLobby`/`newEngine`) och `tools/paus-test.js` (min hunk: `gmEvent`-triggern).
**Den andra sessionens (rörs inte):** resten av `server/server.js`, `server/variant-config.js`, `spec/config/variants/flash.js`, `spelledare.html`, `spel.html`, `src/net.js`, `src/rigg.js`, `tools/hjarna-stubb.py`, `RIGG-KONTRAKT.md`, `tools/byte-rad-test.js`, `ceremoni-reload-test.js`, `dold-rost-test.js`, `orad-event-leak-test.js`, `sjalvspel-atergang-test.js`.
**Redan committat (via den andra sessionens commits):** mina `src/ui.js`-ändringar (sex `handFor(…, E().cfg)` och `vantaPaRiggCue()` i `companyEvent`-handlern) och `RIGG_CUE_S * 1000 + EVENT_PAUSE_MS` i `server.js`.

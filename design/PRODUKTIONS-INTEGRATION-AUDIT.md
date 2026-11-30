# Produktions­integrations-audit — Eco Loco / Maktspelet

*Granskning 2026-11-27 (Claude Code). Syfte: reda ut varför lokalt utvecklade + testade ändringar
inte nödvändigtvis syns på bänkarna, och skilja på **produktionsintegration**, **deployment** och
**avsiktlig funktionalitet**. Läsning + analys — **ingen commit, push eller deployment**. Den fysiska
2047-installationen är orörd.*

Markering: **[VERIFIERAT]** = bevisat i kod/skript · **[SANNOLIKT]** = starkt indikerat, ej bevisat på plats ·
**[KRÄVER BÄNK]** = kan bara verifieras med fysisk/SSH-åtkomst till NUC:arna.

---

## 0. Sammanfattning (TL;DR)

1. **Git-versionerna stämmer, men det är inte samma sak som att funktioner är integrerade.** Lokalt
   HEAD = `bf42260`, i synk med `upstream/main`. ALLA godkända *spel*-ändringar ligger på upstream.
2. **Klient-/server-arkitektur [VERIFIERAT]:** `server/server.js` är en **statisk filserver** som levererar
   HELA spelet (spel.html, src/, assets/) till klientbänkarna över HTTP med `no-store`. **Bara server-NUC:ens
   kod avgör vad som spelas.** Klientbänkarna är tunna kiosker.
3. **Den stora fällan [VERIFIERAT]:** "Uppdatera spelet" på en **klient** uppdaterar klientens irrelevanta
   repo, försöker starta om en server-tjänst som inte finns där, och dödar webbläsaren — men **spelet
   (som servern levererar) uppdateras inte**. Knappen säger ändå "Klart! Uppdaterad".
4. **Verifierade deploy-svagheter:** bart `git pull` (ingen upstream-garanti), ingen kiosk-watchdog trots
   att skripten antar en, pull avbryts tyst vid lokala ändringar.
5. **Funktionsintegration:** nästan all godkänd spel-logik/UI ÄR i produktion online. **Kart-omarbetningen
   (ny ö, placering v2, landskaps-stickers, byggnadsväljar-komposition) är design/-PROTOTYPER — INTE
   integrerade** (avsiktligt, pausat).
6. **Avsiktliga startval:** GM-knappen "HOPPA DIREKT TILL RUNDA 1" skippar film+tutorial *by design*.
   Det är inte en bugg — men förklarar "ingen tutorial syntes".

---

## 1. Funktionsgranskning — integrerat i produktion (online) eller prototyp?

| Funktion | Produktionsväg | Online? | Status |
|---|---|---|---|
| **Karta** | `src/map.js` `MAP_IMAGE='assets/Karta 1.2.png'` + fasta slots (`spec/assets.json→slots`) | ja | **Gammal karta i produktion.** Ny karta = prototyp |
| **Byggnadsplacering** | `map.placeBuilding(area,slot,b.file,135)` — fasta slots per `assets.json` | ja | Produktion = fasta slots. **Placering v2 = prototyp** (`design/karta-3-placering.js`) |
| **Byggnads-sprites** | `manifest.buildings[asset].file` = `assets/<område>_<nivå>.png` (regenererade) | ja | **INTEGRERAT** (regenererade sprites används i byggmeny + på kartan) |
| **Landskaps-stickers** (`design/stickers/`) | — | nej | **PROTOTYP** — inte inwirade i produktionen alls |
| **Byggnadsväljare-komposition** | — | nej | **EJ BYGGD** (prototyp stoppad) |
| **Händelser + händelsebilder** | `server.js` event-system → `ui.js` event-handler → `assets/event_<id>.png` | ja | **INTEGRERAT** |
| **Politik/dilemman** | `server.js` öråds-dispatcher (`decisionSystem`) → `ui.js` `#ov-dilemma`/politik-UI | ja | **INTEGRERAT**, variantstyrt (se §5) |
| **Tutorial + intro** | online: `startGo`→`beginStartFlow`→`computeFortsatt`→`runTutorial`/`runIntro`; `spec/content/tutorial.js` | ja | **INTEGRERAT** (kräver mode=tutorial + lag) |
| **Prisceremoni + kröning** | `ui.js` `game.on('award'/'awardCeremony')`, `#ov-award`, kröning; backdrops `assets/kontrollrum_*.jpg` | ja | **INTEGRERAT** |
| **Ljud + rigg** | `src/audio.js` (lokalt UI-ljud) + `src/rigg.js`→MQTT (`ecoloco/rigg/*`); masterljud centralt | ja | **INTEGRERAT** (`bf087c4`) |
| **GM-panel** | `spelledare.html` → WS `gmcmd` → `server.js handleGmCmd` | ja | **INTEGRERAT** |
| **Variantkonfig** | `spec/config/variants/{flash,mellan,skola}.js` via `server/variant-config.js` | ja | **INTEGRERAT** |

**Slutsats §1:** gapet mellan "testat lokalt" och "syns på bänken" beror **inte** på att spel-logik saknas i
produktionskoden. Den finns där, online. Det som INTE är i produktion (kartan/stickers/placering) är
avsiktligt prototyp. Problemet ligger i **deployment (§2–§3)** och **hur spelet startas (§5)**.

---

## 2. Arkitektur: central server + tunna klientbänkar  [VERIFIERAT]

`server/server.js` rad 84–112: `http.createServer` serverar valfri fil under repo-roten, `Cache-Control:
no-store` på html/js/css/bild (rad 112), range-stöd på video. `/` → `/spel.html`. Kiosk-URL (ur
`installera-mint.sh`): `http://<server-ip>:8765/spel.html?online=1`.

- **Vad måste finnas på SERVER-NUC:en?** Hela repot (server.js, spel.html, `src/`, `assets/`, `spec/`),
  Node 22, `eco-loco-server` systemd --user-tjänst. **Endast denna maskins kod avgör spelet.**
- **Vad måste finnas på KLIENT-NUC:arna?** Bara en kiosk-webbläsare + de lokala skripten (kiosk.sh,
  skrivbordsknappar). Klienten laddar spelet från serverns URL.
- **Behöver klienterna uppdatera sitt git-repo för nya spelfunktioner?** **NEJ.** Spelet kommer från
  servern. Klientens repo behövs bara för *skripten* (kiosk/knappar). Vill man ändra ett lokalt skript
  måste klienten `git pull`:a — men spelfunktioner kräver det inte.
- **Kan en klient rapportera "uppdaterat" fast servern kör gammal version?** **JA [VERIFIERAT].** Kör man
  "Uppdatera spelet" på en klient: pull av klientens repo (irrelevant för spelet) + `systemctl --user
  restart eco-loco-server` som **misslyckas tyst** (klienten har ingen server-tjänst) + webbläsaren dödas.
  Spelet (serverns filer) är oförändrat. Skriptet skriver ändå "✔ Klart! Eco Loco är uppdaterad".
- **Hur säkerställa att klienterna ansluter till rätt server?** Kiosk-URL:en (SERVER_URL) bakas in vid
  install. Pekar en klient på fel/gammal server laddas den serverns spel. **[KRÄVER BÄNK]** att verifiera
  varje klients kiosk-URL.

**Regel som följer av detta:** för nya spelfunktioner uppdaterar man **server-NUC:en**, startar om dess
server-tjänst, och **laddar om klienternas webbläsare**. Att uppdatera en klient gör inget för spelet.

---

## 3. Verifierade svagheter i `drift/mint/` + föreslagna fixar

> Obs (avsiktlig design, Klara 2026-11-27): kiosken startas **manuellt** och man ska kunna återvända till
> skrivbordet. Vi inför **inte** permanent watchdog/autostart utan avstämning. Fixarna nedan löser
> uppdateringen utan att röra det arbetsflödet.

### 3a. `uppdatera.sh` — Git [VERIFIERAT]
- **Problem:** bart `git pull` (rad "git pull") → hämtar det `main` råkar spåra. Ingen garanti att det är
  2047. Pull avbryts tyst vid lokala ändringar. Inget build-steg behövs (ren JS/HTML).
- **Förslag (fast-forward-only mot verifierad källa):**
  ```bash
  EXPECTED="2047-Science-Center/eco-loco-mellan"
  # hitta remoten (origin ELLER upstream) som pekar på rätt repo
  REMOTE="$(git remote -v | awk -v e="$EXPECTED" '$2 ~ e && $3=="(fetch)"{print $1; exit}')"
  [ -z "$REMOTE" ] && { echo "✖ Ingen remote pekar på $EXPECTED — AVBRYT"; exit 1; }
  BRANCH="$(git rev-parse --abbrev-ref HEAD)"   # förväntat: main
  [ -n "$(git status --porcelain)" ] && { echo "✖ Lokala ändringar — AVBRYT (skriver aldrig över)"; git status --short; exit 1; }
  git fetch "$REMOTE" "$BRANCH" || { echo "✖ fetch misslyckades"; exit 1; }
  git merge --ff-only "$REMOTE/$BRANCH" || { echo "✖ Avvikande historik (ej fast-forward) — AVBRYT"; exit 1; }
  ```
  Tillåter att remoten heter origin ELLER upstream, så länge den pekar på 2047. Avbryter tydligt vid
  lokala ändringar/avvikande historik. Skriver aldrig över.

### 3b. `uppdatera.sh` — Server [VERIFIERAT]
- **Problem:** skriptet skriver "✔ Klart!" även om serveromstart/hälsa misslyckas.
- **Förslag:** bara på server-NUC:en (där tjänsten finns): verifiera att `WorkingDirectory`/`ExecStart`
  pekar på DENNA repo-mapp, starta om, och **hälsokolla** innan "Klart":
  ```bash
  systemctl --user restart eco-loco-server || { echo "✖ Omstart misslyckades"; exit 1; }
  for i in $(seq 1 10); do curl -fsS localhost:8765/version >/dev/null && break; sleep 1; done
  curl -fsS localhost:8765/version >/dev/null || { echo "✖ Servern svarar inte efter omstart"; exit 1; }
  # kontrollera att körande commit == installerad commit (via /version, se §4)
  ```
  På en KLIENT (ingen server-tjänst): skriv INTE "server omstartad" — säg "klient: ladda om webbläsaren;
  spelet uppdateras på SERVER-NUC:en".

### 3c. `uppdatera.sh` / `starta-om.sh` — Klient-omladdning [VERIFIERAT]
- **Problem:** `pkill -f chromium || pkill -f chrome` förlitar sig på en **watchdog som inte finns**
  (`eco-loco-kiosk.sh`: "Körs EN gång. Ingen watchdog-loop"). Dessutom kan `pkill -f chrome` råka döda
  **orelaterade** Chrome-processer.
- **Cache:** servern skickar redan `no-store` → en **omladdning** hämtar ny HTML/JS/bild/ljud. Problemet är
  bara att webbläsaren faktiskt laddas om. Riskfria alternativ (utan att införa watchdog):
  - Skicka en **mjuk reload** till den körande kiosken i stället för att döda den: t.ex. via WS-kommandot
    `reloadScreens` (finns redan i server.js rad 1317 — "hård omladdning av ALLA spelskärmar"). Då laddar
    varje ansluten klient om sig själv, oberoende av process-pkill.
  - Om man ändå dödar processen: matcha **exakt** kioskens egen `--user-data-dir`/`--app`-URL (pgrep på den
    unika profil-sökvägen), inte brett på "chrome".

### 3d. Enhetlig mekanism
- **[KRÄVER BÄNK]** verifiera att alla bänkar har samma `uppdatera.sh`/kiosk-skript och samma SERVER_URL,
  och att server-NUC:en är den som faktiskt uppdateras.

---

## 4. Versionsdiagnostik (design — byggs lokalt, se separat implementation)

**Mål:** i GM-panelen direkt se serverns och varje ansluten klients faktiska version, med varning vid skillnad.

**Server `/version`-endpoint** (additivt i `server/server.js`): returnerar
`repo/branch/remote`, `bootCommit` (git HEAD läst EN gång vid serverstart), `serverStarted`,
`diskCommit` (git HEAD läst NU), `codeChanged` (boot≠disk → installerad kod skiljer från körande),
`clientHash` (sha av serverns nuvarande klientfiler: spel.html + src/*.js), `selectedVariant`,
`runningVariant`, `started`, node-version.

**Klientversion som FÖLJER levererad+laddad kod (inte en manuell konstant):** servern injicerar vid
serve-time `<meta name="eco-build" content="<clientHash>">` i spel.html. Klienten läser metan ur sin
**laddade** DOM → det är hashen för koden den FAKTISKT kör. En klient som kör gammal cachad spel.html bär
den gamla hashen → flaggas som avvikande. (Manuell konstant i ui.js vore fel: den speglar inte den
levererade koden.)

**Per ansluten klient** (via `hello`, lagras per ws): lag/id, `build` (meta-hashen), ansluten server,
aktiv variant, effektivt mode, online/local, spelfas, senaste anslutning, **buildMatchesServer**.

**Vy:** `diag.html` i repo-roten (`http://<server-ip>:8765/diag.html`, pollar `/version`) + VERSION-kortet i `spelledare.html`. Tydlig **varning** när
någon klients `build` ≠ serverns `clientHash`, eller när serverns `codeChanged=true` (installerad kod ≠
körande → servern behöver startas om).

**Caveat:** `no-store` gör normalt att en reload ger färsk kod. Kvarvarande risk = en klient som ALDRIG
laddades om (gammal flik) — fångas korrekt av meta-hash-jämförelsen ovan.

---

## 5. Avsiktlig funktionalitet (ej buggar) + verifiera normalflödet

**Behålls som avsiktligt:** hoppa direkt till runda 1, manuellt lagval, manuell kioskstart, med/utan
spelledare.

**GM-start [VERIFIERAT] (`server.js handleGmCmd`):**
- `startspel` ("STARTA SPELET") → `broadcast startGo` → **fullt flöde: film → intro → tutorial** ✅
- `tillrunda1` ("HOPPA DIREKT TILL RUNDA 1") → `beginGame()` + `trailerDone` → **skippar film+tutorial** (avsiktligt)
- `forcestart` ("TVINGA START") → `startSharedCountdown()` direkt (förbi startGo) — skippar tutorial om man kör det från lobbyn

**Att verifiera per variant (×med/utan spelledare):** att "STARTA SPELET" från GM-panelen aktiverar rätt
intro+tutorial för vald variant:
- **Flash:** mode `tutorial`, men INGET övningsår — intro + ceremoni + flash-coach på riktiga år 1 (`tutorial.js flash.coach`). Politik = **dilemma** (decisionSystem). 4 år, 1 bygge/år.
- **Mellan:** mode `tutorial`, fullt övningsår (sequence). Politik = **politics**. 8 år.
- **Skola:** mode `tutorial`, ärver Mellans flöde tills vidare. Politik = **politics** (gemensam bank). 10 år.
- **Variantspecifika skillnader bevaras** (Flash får inte Mellans övningsår/politik). Gemensamma
  förbättringar når alla tre via den innehållstomma motorn + `spec/content/*`.

---

## 6. Regressionstest (plan — byggs härnäst)

Behov: tester som kör **produktionsservern + produktionsklienten** (inte local/mock), från en **ren
checkout** (inga prototypfiler/ospårade assets).

| Variant | Utan spelledare | Med spelledare |
|---|---|---|
| Flash | STARTA→(film→intro→coach-år1), dilemma, 4 år, 1 bygge | GM startspel = samma; GM tillrunda1 = skip |
| Mellan | STARTA→(film→intro→övningsår), politik, 8 år | GM startspel = samma; GM tillrunda1 = skip |
| Skola | STARTA→(film→intro→övningsår), politik, 10 år | d:o |

Per fall verifiera: rätt variantregler, rätt UI, rätt grafik, rätt händelser, rätt tutorial. Teknik:
starta `node server/server.js` på en temp-port, headless Chrome mot `spel.html?online=1`, driv lobby→lag→STARTA
och GM-kommandon via WS, assert mot DOM/events. Körs mot en **ren git-checkout** i temp-mapp.

---

## 7. Öppna integrationsrisker (att rapportera)

- **[KRÄVER BÄNK]** Vilken remote/branch varje NUC spårar; om någon bänk pekar på forken.
- **[KRÄVER BÄNK]** Vilken NUC som är servern; att "Uppdatera" körs på DEN.
- **[KRÄVER BÄNK]** Varje klients kiosk-URL (rätt server-IP).
- **[VERIFIERAT]** Kiosk reloadas inte automatiskt efter uppdatering (ingen watchdog) — kräver mjuk
  reload (reloadScreens) eller manuell omstart.
- **[VERIFIERAT]** "Uppdatera" på klient ljuger om framgång.
- **[SANNOLIKT]** `pkill -f chrome` kan döda orelaterade Chrome-fönster.

## 8. Diagnostik att köra på varje NUC (ingen fjärråtkomst här)
Se `drift/mint/VERIFIERA-UPPDATERING.md` (driftchecklista för personalen).

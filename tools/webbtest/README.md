# Webbläsarregression — Maktspelet

Automatiska tester som kör det riktiga spelet i en riktig webbläsare (headless Chrome) mot en riktig
testserver, med flera klienter samtidigt. De kompletterar enhetstesterna i `tools/*-test.js` (som bara testar
motorn) genom att testa det spelarna faktiskt ser: intro, tutorial/coach, kartan, prisutdelning, kröning,
omstart, sen anslutning och omladdning, samt driftdiagnostiken.

Kör dem **före varje release** och efter större ändringar (t.ex. Skola, kartan, spelledarpanelen).

## Krav

- Node 22+ (inbyggd `fetch`/`WebSocket`, inga npm-paket behövs).
- Google Chrome eller Chromium. Hittas automatiskt på macOS och Linux, annars `CHROME=/sökväg/till/chrome`.
- Ledig port 8799 (testservern) och 9222 (Chrome-felsökningsporten). Ändra med `ECO_PORT` / `ECO_CDP_PORT`.

## Köra

```bash
node tools/webbtest/kor.mjs            # snabb  (≈ 15 min)
node tools/webbtest/kor.mjs full       # allt   (≈ TID_FULL)
node tools/webbtest/kor.mjs karta drift statisk          # valda sviter (≈ 1 min)
node tools/webbtest/kor.mjs "spelomgang mellan med normal 3"   # en enskild omgång, avkortad till 3 rundor
```

Köraren startar själv en testserver från **detta repo** (den kod som ligger på disk) och en headless Chrome,
kör sviterna i tur och ordning och stänger allt efteråt. Exitkod 0 = allt grönt.

- Mot en redan körande server: `ECO_BASE=http://localhost:8799 node tools/webbtest/kor.mjs …`
  (kör **aldrig** mot en server där människor spelar — testerna skickar spelledarkommandon som TILL LOBBYN).
- Release-test på exakt en commit: gör en ren utcheckning (`git worktree add /tmp/rel <commit>`), kopiera in
  `tools/webbtest/` om den inte finns där, och kör köraren därifrån.
- Utdata (skärmdumpar, JSON per omgång) hamnar i `$TMPDIR/eco-webbtest/<tid>/` — sökvägen skrivs ut sist.
  Inget skrivs i repot (serverns `data/` är git-ignorerad).

## Sviter

| Svit | Vad den kontrollerar | Tid |
|---|---|---|
| `enhet` | Alla `tools/*-test.js` (motorn, varianter, tutorial-config, dilemman, paus …) | < 1 min |
| `statisk` | Alla asset-referenser i produktionskoden finns; inget i produktion pekar in i `design/`; 12 byggnads- + 4 markbilder. Kända luckor listas i `KANDA` i filen. Behöver ingen server. | < 5 s |
| `drift` | `/version`, `/diag.html`, byggstämpel `spel.html` = `src/ui.js` = serverns `diskClientHash`, körande = installerad kod, VERSION-kortet finns, en spelflik rapporterar matchande build. (Anropar aldrig `/admin/reload`.) | ≈ 10 s |
| `karta` | Placeringsalgoritmen på riktiga kartbilden: 40 byggnader per zon placeras två gånger oberoende → alla får plats, identiskt resultat, inga sammanfallande punkter. Rapporterar varifrån överlapp börjar och segmenteringstid. | ≈ 10 s |
| `flash-coach` | Flash (inget övningsår): introt + de fyra coachrutorna i år 1 i rätt ordning — "Bygg en byggnad" → "Du tjänar +N / år" → "Men öns hälsa −X" → "Byt". | ≈ 2,5 min |
| `spelomgang <variant> <utan\|med> <normal\|tillrunda1> [maxRundor] [min]` | En hel omgång med fem klienter (se nedan). | se nedan |

### Spelomgång — vad som händer

Klienter, var och en i ett **eget synligt fönster** (som bänkarnas helskärmsfönster):
A = Åker (spelare, bygger 2/år i Mellan/Skola, byter), B = Skog (spelare, väljer grönt), C = åskådare,
G = spelledarpanelen, D = åskådare som ansluter sent (år 2). B laddas om under år 3.

- **Start:** `utan` = spelaren trycker STARTA (15 s startfönster) · `med` = spelledaren "STARTA SPELET" ·
  `tillrunda1` = spelledaren "HOPPA DIREKT TILL RUNDA 1". Introfilmen hoppas över efter 5 s (testtid).
- **Med spelledare:** prisutdelningen stegas med `award_next`; efter kröningen startas och stegas slutdelen.
- **Efter varje runda:** alla klienters karta jämförs — antal byggnader, x/y/bredd/bild per byggnad och
  lagerordning — mot varandra och mot serverns `team.slots`. (Mäts om efter 3 s om ett bygge var på väg.)
- **Slut:** kröningen visas; slutrutans knapp finns utan spelledare och saknas med; omstart → lobbyn.
- **Fel:** varje runtime-undantag, `console.error` och HTTP-fel (≥ 400) i någon klient underkänner omgången.

Ungefärliga tider (Mac, hela omgångar): TID_OMGANGAR

`snabb` = enhet + statisk + drift + karta + flash-coach + Flash utan spelledare.
`full` = allt ovan + Flash med, Mellan utan/med, Skola utan/med (direktstart till runda 1).

## Filer

```
kor.mjs              köraren (startar server + Chrome, kör sviter, sammanfattning)
lib/cdp.mjs          Chrome DevTools-hjälpare: fönster, fel-fångst, spelledarkommandon, serverns state
lib/autospelare.js   injiceras i spelflikarna och spelar som en människa (konfig via window.__APCFG)
sviter/*.mjs         en fil per svit — kan också köras direkt med ECO_BASE/ECO_CDP satta
```

## Kända fallgropar

- **Dolda flikar ger falska fel.** Chrome stryper timers och animationer i flikar som inte syns, så deras
  händelsekö släpar och kartan ser ut att "missa" byggnader. Därför öppnar `lib/cdp.mjs` varje klient i ett eget
  fönster. Skriv inte om det till `/json/new` (flikar i samma fönster).
- **Autospelaren är medvetet enkel.** Ändras knapp-id:n eller overlay-namn i `spel.html` kan den fastna; då
  rapporterar sviten "nådde aldrig runda 1" eller en tidsgräns. Uppdatera `lib/autospelare.js` i så fall.
- **Kartsviten speglar `src/map.js`.** Ändras `wMin`/`wMax`/`CLUSTER_STRENGTH` där — ändra samma värden i
  `sviter/karta.mjs`.
- Testerna mäter funktion, inte utseende. Visuella ändringar granskas med skärmdumparna i utdatakatalogen.
- Det som kräver hårdvara testas **inte** här: touch-mappning, ljud ur högtalare, riggen (MQTT/ljus),
  NUC-prestanda och uppdateringsskriptets omstart av systemd-tjänster. Se `drift/mint/VERIFIERA-UPPDATERING.md`.

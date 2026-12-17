# Observatörsskärmar — spelledare02

En dedikerad NUC med **fyra små skärmar** som speglar lagens spelvyer så en spelledare kan se
allt som händer under spelet i realtid: byten, bytesfönster, händelser, dilemman och topplista.

## Hur det fungerar

- Varje skärm visar **ett lags riktiga spelvy** i observatörsläge: `spel.html?online=1&observe=<lag>`.
- Observatörsläget (`?observe=`) ansluter som **åskådare** (räknas aldrig som spelare), är helt
  **skrivskyddat** (inga knappar skickar något), **ljudlöst**, och **speglar**:
  - lagets hela spelvy (karta, byggnader, öhälsa, hand, dilemman),
  - inkommande **bytesförslag** och svar,
  - lagets egen **bytesfönster-komposition** (när de själva håller på att föreslå ett byte),
  så spelledaren ser direkt om händelser och bytesfönster krockar.
- NUC:en har **ingen egen server** — den är en ren kioskklient som pekar på spelservern
  (spelledare01, port 8765). Sidorna återansluter själva om servern startar om.

## Installation på NUC:en (Linux Mint, X11)

1. Grundinstallation enligt `README-MINT.md` (Node behövs inte här — bara Chromium).
2. Klona repot (samma som övriga stationer) och ställ in konfigen:
   ```bash
   cp drift/mint/overvakning.env.exempel drift/mint/overvakning.env
   nano drift/mint/overvakning.env
   ```
   Sätt `SERVER` till spelledare01:s IP på 2047-wifin, t.ex. `http://192.168.0.70:8765`.
   `TEAMS` är lagordningen vänster→höger, uppifrån och ner (giltiga: `skog aker tundra stad`).
   Den riktiga `overvakning.env` är git-ignorerad (maskinspecifik) — använd **nano**, inte en
   grafisk editor (osynliga tecken ställer till det).
3. Testa direkt:
   ```bash
   bash drift/mint/overvakning-kiosk.sh
   ```
   Fyra skärmar → ett lag per skärm. Färre skärmar (t.ex. testdator) → alla fyra i ett 2×2-rutnät
   på första skärmen, så det går att prova utan riggen.
4. Autostart vid inloggning: redigera `@HERE@` i `eco-loco-overvakning.desktop` till repots
   absoluta sökväg och kopiera filen till autostart:
   ```bash
   mkdir -p ~/.config/autostart
   sed "s#@HERE@#$(cd "$(git rev-parse --show-toplevel)" && pwd)#" \
     drift/mint/eco-loco-overvakning.desktop > ~/.config/autostart/eco-loco-overvakning.desktop
   ```
   Autologin (Mint: *Meny → Inloggningsfönster → Användare → Automatisk inloggning*) gör att
   skärmarna kommer upp av sig själva efter strömpåslag.

## Skärmordning

`xrandr` upptäcker skärmarna och sorterar dem vänster→höger, sedan uppifrån och ner. Det lag som
hamnar på fel skärm rättas genom att byta ordning i `TEAMS` (enklast) eller flytta skärmarnas
fysiska placering i *Skärm*-inställningarna. Kör om `overvakning-kiosk.sh` efter ändring.

## Drift

- **Starta om fönstren:** `bash drift/mint/overvakning-kiosk.sh` (stänger gamla, öppnar nya).
- **Stäng ett fönster av misstag:** kör samma kommando igen.
- Observatörs-NUC:en rör aldrig spelet — den kan startas om när som helst utan att påverka ett
  pågående parti.

## Att verifiera på plats (fysisk install, v.50)

Det här paketet är skrivet och testat digitalt (headless end-to-end: åskådare får full state,
byten och bytes-komposition speglas). **Återstår att prova på riktig hårdvara:**

- att `--window-position`/`--kiosk` lägger rätt lag på rätt fysisk skärm (justera `TEAMS`),
- att fyra Chromium-fönster går smidigt på NUC:ens grafik (små skärmar, låg last),
- att autostart + autologin tar upp alla fyra efter strömpåslag.

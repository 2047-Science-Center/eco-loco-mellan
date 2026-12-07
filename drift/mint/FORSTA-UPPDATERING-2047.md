# Första uppdateringen på 2047 — steg för steg

*Släpper den senaste godkända spelversionen till NUC:arna OCH installerar det nya, säkra
uppdateringssystemet. **Den gamla "Uppdatera spelet"-knappen kan vi inte lita på för detta steg** —
därför görs den FÖRSTA uppdateringen manuellt i terminalen. Efter det fungerar knappen igen.*

> Förutsättning: releasen är publicerad på `2047-Science-Center/eco-loco-mellan`, gren `main`.
> Nätverket mellan NUC:arna fungerar. Du vet server-NUC:ens IP (t.ex. `172.20.1.10`).

---

## Vilken dator är vilken?
- **Server-NUC** = den som kör spelservern (kör tjänsten `eco-loco-server`). De andra ansluter till den.
- **Klientbänkar (×4)** = Åker, Skog, Tundra, Stad. De öppnar bara `http://<server-ip>:8765/spel.html?online=1`.
- **Spelledardatorn** = öppnar `http://<server-ip>:8765/spelledare.html` (kan vara samma som en klient).

Osäker på vilken som är servern? På en dator: öppna en terminal och kör
`systemctl --user list-unit-files | grep eco-loco-server` → finns den = server-NUC.

---

## A. SERVER-NUC (gör denna FÖRST)

Öppna en terminal och kör rad för rad. Byt `~/eco-loco-mellan` mot repots sökväg om den är en annan.

```bash
cd ~/eco-loco-mellan

# 1 — kontrollera att en remote pekar på 2047 (inte en privat fork)
git remote -v
#    Ser du INGEN rad med "2047-Science-Center/eco-loco-mellan"? Lägg till den:
git remote add upstream https://github.com/2047-Science-Center/eco-loco-mellan.git   # (hoppa om den redan finns)

# 2 — avbryt om det finns lokala ändringar (skriv ALDRIG över dem — ring Klara/Josef i så fall)
git status --porcelain            # ska vara TOM. Om inte: STOPP, kontakta Klara/Josef.

# 3 — hämta och gå till senaste produktionsversionen (fast-forward, skriver inte över)
git fetch upstream main
git checkout main                 # om du inte redan står på main
git merge --ff-only upstream/main

# 4 — starta om servern och verifiera
systemctl --user restart eco-loco-server
sleep 3
curl -s http://localhost:8765/version     # ska svara med JSON. Kolla att "codeChanged": false.
```

Om `curl .../version` svarar med JSON och `codeChanged` är `false` → **servern kör nu nya koden.** ✅
(Kör `systemctl --user restart eco-loco-hjarna` också om rigg-hjärnan finns på denna NUC.)

Från och med NU finns den nya, säkra `uppdatera.sh` på servern → framtida uppdateringar görs med
skrivbordsknappen **"Uppdatera spelet"**. (Om knappen tidigare pekats om till en tillfällig kopia i
`~/.local/bin` pekar skriptet själv tillbaka den till repots version vid första körningen.)

## B. DE FYRA KLIENTBÄNKARNA

Klientbänkarna kör INGEN egen spelkod — de hämtar allt från servern. Spelet uppdateras alltså redan
i och med steg A. Det som återstår är att (1) ladda om skärmen och (2) ge bänken det nya skriptet så
knappen fungerar rätt framåt. **Gör detta en gång per bänk:**

1. Tryck **"Uppdatera spelet"** på bänkens skrivbord. Första gången körs den GAMLA versionen: den
   hämtar det nya skriptet men stänger spelfönstret utan att öppna det igen (skärmen visar skrivbordet).
2. Öppna spelet igen via skrivbordsikonen **"Starta spelare"** (eller "Starta <lag>").
3. Klart. Från och med nu gör knappen rätt: den hämtar skripten, laddar om skärmen och öppnar spelet igen.

> Visar steg 1 "lokala ändringar" eller "avvikande historik": rör inget, kontakta Klara/Josef.
> Spelet på bänken är ändå uppdaterat så fort skärmen öppnats igen (steg 2).

## C. SPELLEDARDATORN (om separat)

1. Öppna **"Starta spelledare"** (eller `http://<server-ip>:8765/spelledare.html`).
2. Högst upp finns nu kortet **VERSION**:
   - **Grön rad** = server + alla anslutna bänkar kör rätt kod. ✅
   - **Röd rad** = något kör gammal kod → den säger vad du ska göra (starta om servern / ladda om bänk).

---

## Verifiera att ALLT kör rätt version

Öppna i en webbläsare: **`http://<server-ip>:8765/diag.html`** (eller VERSION-knappen i spelledar-panelen).

- **Server**: `codeChanged` ska vara nej (grön). Repo-raden ska visa **2047-Science-Center**.
- **Bänkar**: varje ansluten bänk ska stå som **✓ matchar**. Står någon som **GAMMAL** → ladda om den (B1–B2).

## Om något går fel
- `curl .../version` svarar inte → servern kör inte. `systemctl --user restart eco-loco-server`, kolla
  `journalctl --user -u eco-loco-server -f`.
- `git merge --ff-only` vägrar → avvikande historik på NUC:en → kontakta Klara/Josef (skriv inte över).
- Repo-raden visar en privat fork → fel källa. Lägg till 2047-remoten (A1) och kör om A3 mot den.

*Framtida uppdateringar: bara skrivbordsknappen "Uppdatera spelet" på SERVER-NUC:en + ladda om bänkarna.*

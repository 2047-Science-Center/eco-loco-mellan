# Verifiera att Eco Loco faktiskt är uppdaterat (driftchecklista)

*För personalen på 2047. Du behöver inte kunna spelkoden. Följ stegen i ordning.*

---

## Det viktigaste att förstå först

**Spelet bor på EN dator: server-NUC:en.** Alla spelbänkar (klienterna) hämtar hela spelet från den
över nätverket. **Spelbänkarna behöver INTE uppdateras för att få nya spelfunktioner** — bara server-NUC:en.

> ⚠️ **Vanligaste misstaget:** att trycka "Uppdatera spelet" på en spelbänk och tro att hela spelet är
> uppdaterat. Det gör INGET för spelet — bänken laddar ändå serverns version. **Uppdatera server-NUC:en.**

---

## 1. Vilken dator ska uppdateras?

- **Server-NUC:en** = den dator som kör spelservern (den som bänkarna ansluter till, t.ex. `http://172.20.1.10:8765`).
- Osäker på vilken det är? Öppna i en webbläsare: **`http://<server-ip>:8765/version`**. Får du ett svar
  med `repo`, `commit` osv. → det är servern. Får du inget svar → fel IP eller servern kör inte.

## 2. Så här uppdaterar du (på SERVER-NUC:en)

1. Tryck skrivbordsknappen **"Uppdatera spelet"** (eller kör `bash drift/mint/uppdatera.sh`).
2. Läs utskriften i terminalen. Den ska sluta med att servern startats om **utan felmeddelande**.
3. Om det står något om "lokala ändringar" eller "fetch misslyckades" → se **avsnitt 5**.

## 3. Så här laddar du om spelbänkarna

Efter att servern uppdaterats måste bänkarnas skärmar laddas om (annars visar de gammal kod):

- **Enklast:** på varje bänk, stäng spelfönstret (Alt+F4) och öppna igen via skrivbordsikonen
  **"Starta spelare"** / "Starta Eco Loco".
- (Spelbänken behöver alltså INTE "Uppdatera spelet" — bara startas om så den hämtar serverns nya version.)

## 4. Verifiera versioner (viktigast!)

Öppna **versionsdiagnostiken** i en webbläsare: **`http://<server-ip>:8765/diag.html`**

Där ser du direkt:
- **Grön banner** = servern kör installerad kod och alla anslutna bänkar matchar. ✅ Klart.
- **Röd banner** = något stämmer inte. Vanliga meddelanden:
  - *"Servern kör en ÄLDRE commit än den installerade"* → servern hämtade ny kod men startades inte om.
    **Starta om servern** ("Starta om spelet" på server-NUC:en).
  - *"X bänk(ar) kör GAMMAL cachad kod"* → **ladda om den/de skärmarna** (Alt+F4 → starta igen).
- Kontrollera också **Repo-raden**: den ska peka på **`2047-Science-Center/eco-loco-mellan`**.
  Står det ett annat konto (t.ex. en privat fork) → servern hämtar från FEL källa (säg till Klara/Josef).

## 5. Om uppdateringen misslyckas

| Symptom | Trolig orsak | Åtgärd |
|---|---|---|
| "Lokala ändringar — AVBRYT" | Någon fil ändrats direkt på NUC:en | Säg till Klara/Josef (skriv aldrig över själv) |
| "fetch misslyckades" / "Network" | Ingen internet / fel remote | Kolla nätverk; `git remote -v` ska visa 2047 |
| Skärmen svart efter uppdatering | Webbläsaren dödades men startades inte om | Öppna "Starta spelare" igen på bänken |
| `/diag.html` svarar inte | Du är på fel dator, eller servern kör inte | Rätt server-IP? "Starta om spelet" på server-NUC:en |
| Bänk visar gammalt UI | Bänken laddades aldrig om, ELLER servern ej omstartad | Se `/diag.html` — den säger vilket |

## 6. Snabb manuell koll (terminal, om du vill vara säker)

På **server-NUC:en**:
```bash
cd ~/eco-loco-mellan            # eller där repot ligger
git remote -v                   # ska peka på 2047-Science-Center
git log -1 --format='%h %ci %s' # installerad version
systemctl --user status eco-loco-server --no-pager | head  # kör den? sedan när?
curl -s localhost:8765/version  # körande version (jämför commit med git log ovan)
```
Står `codeChanged: true` i `/version` → servern kör gammal kod → **starta om den**.

---

*Teknisk bakgrund + alla verifierade fynd: `design/PRODUKTIONS-INTEGRATION-AUDIT.md`.*
*`/version` + `/diag.html` + VERSION-knappen ingår i driftreleasen (2026-11-30). Före den releasen finns de inte på servern.*

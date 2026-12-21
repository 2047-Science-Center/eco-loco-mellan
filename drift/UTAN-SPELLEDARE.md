# Så fungerar spelet utan spelledare

Gäller Flash, som alltid körs utan spelledare. Mellan och Skola körs alltid med spelledare: då styr pulten start, avslut och omstart.
Det följer versionen och går inte att växla (`spelledare` i `spec/config/variants/`).

| Steg | Flash |
|---|---|
| Lobbyn, ingen rör skärmen | startskärmen efter 2 min |
| STARTA | varje bänk trycker STARTA. Väntskärm direkt: "ALLA FYRA LAG BEHÖVS", X/4 redo |
| Alla har tryckt | film → uppdrag → varje bänk trycker JA, KÖR! (väntar på alla) → nedräkning → år 1 |
| En bänk trycker inte | spelet väntar, ingen blir bot. Rör ingen någon skärm på 2 min: startskärmen |
| Introfilm | 69 s, kan inte hoppas över |
| Nedräkning | 10 s, gemensam |
| Byggtid per år | högst 60 s, 4 år |
| Orörd bänk i spelet | bot efter 45 s byggtid |
| Slutrutan, ingen trycker | startskärmen efter 30 s |
| Alla har gått mitt i | startskärmen efter 90 s med bara botar |

- I Flash räknas ett lag inte som inaktivt när det har byggt för året eller tryckt klart. Alla tryck på skärmen räknas som aktivitet.
- När någon trycker STARTA i Flash står de andra bänkarna kvar där de är tills någon trycker på dem.
- En bot kan när som helst bytas ut: tryck KLICKA FÖR ATT TA ÖVER på bänken.
- Botar bygger när byggtiden är slut eller alla människor är klara.
- SPELA IGEN på slutrutan, efter vinst eller förlust: ingen film och inget uppdrag. Alla bänkar måste trycka (väntskärm), sedan nedräkning och år 1.
- Byte utan täckning: "DU HAR INTE RÅD" på den ena skärmen och t.ex. "OXEN HAR INTE RÅD" på den andra.
- När byggtiden är slut stängs alla popuper på alla skärmar.

Tiderna finns i `spec/config/variants/flash.js` (`inaktivTillBotSek`, `startVantaAlla`, `phases`) och överst i
`server/server.js` (`SLUT_ATERGANG_MS`, `OVERGIVET_MS`, `IDLE_TAKEOVER_MS`).
Test: `node tools/sjalvspel-atergang-test.js`.

# Så fungerar spelet utan spelledare

Gäller när pulten står på UTAN spelledare. Med spelledare styr pulten start, avslut och omstart.

| Steg | Flash | Mellan |
|---|---|---|
| Lobbyn, ingen rör skärmen | startskärmen efter 2 min | samma |
| STARTA | varje bänk trycker STARTA. Väntskärm direkt: "ALLA FYRA LAG BEHÖVS", X/4 redo | första trycket räcker: 15 s nedräkning |
| Alla har tryckt | film → uppdrag → varje bänk trycker JA, KÖR! (väntar på alla) → nedräkning → år 1 | film → uppdrag → övningsår → nedräkning → år 1 |
| En bänk trycker inte | spelet väntar, ingen blir bot. Rör ingen någon skärm på 2 min: startskärmen | räknas som spelare, blir bot efter 90 s i övningsåret |
| Introfilm | 69 s, kan inte hoppas över | samma |
| Nedräkning | 10 s, gemensam | samma |
| Byggtid per år | högst 60 s, 4 år | högst 100 s, 8 år |
| Orörd bänk i spelet | bot efter 45 s byggtid | bot efter 180 s byggtid |
| Slutrutan, ingen trycker | startskärmen efter 30 s | samma |
| Alla har gått mitt i | startskärmen efter 90 s med bara botar | samma |

- I Flash räknas ett lag inte som inaktivt när det har byggt för året eller tryckt klart. Alla tryck på skärmen räknas som aktivitet.
- När någon trycker STARTA i Flash står de andra bänkarna kvar där de är tills någon trycker på dem.
- En bot kan när som helst bytas ut: tryck KLICKA FÖR ATT TA ÖVER på bänken.
- Botar bygger när byggtiden är slut eller alla människor är klara.
- SPELA IGEN på slutrutan, efter vinst eller förlust: ingen film och inget uppdrag. I Flash måste alla bänkar trycka (väntskärm), sedan nedräkning och år 1. I Mellan räcker ett tryck.
- Byte utan täckning: "DU HAR INTE RÅD" på den ena skärmen och t.ex. "OXEN HAR INTE RÅD" på den andra.
- När byggtiden är slut stängs alla popuper på alla skärmar.

Tiderna finns i `spec/config/variants/flash.js` (`inaktivTillBotSek`, `startVantaAlla`, `phases`) och överst i
`server/server.js` (`SLUT_ATERGANG_MS`, `OVERGIVET_MS`, `IDLE_TAKEOVER_MS`).
Test: `node tools/sjalvspel-atergang-test.js`.

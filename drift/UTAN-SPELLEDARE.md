# Så fungerar spelet utan spelledare

Gäller när pulten står på UTAN spelledare. Med spelledare styr pulten start, avslut och omstart.

| Steg | Flash | Mellan |
|---|---|---|
| Lobbyn, ingen rör skärmen | startskärmen efter 2 min | samma |
| STARTA på valfri bänk | 15 s nedräkning, sedan film på alla fyra | samma |
| Introfilm | 69 s, kan inte hoppas över | samma |
| ÄR DU REDO? | varje bänk måste trycka JA, KÖR! Den som tryckt ser "X/4 lag redo" | går vidare själv efter 5 s |
| Orörd bänk före start | bot efter 45–50 s på ÄR DU REDO? | bot efter 90 s i övningsåret |
| Nedräkning | 10 s, gemensam | samma |
| Byggtid per år | högst 60 s, 4 år | högst 100 s, 8 år |
| Orörd bänk i spelet | bot efter 45 s byggtid | bot efter 180 s byggtid |
| Slutrutan, ingen trycker | startskärmen efter 30 s | samma |
| Alla har gått mitt i | startskärmen efter 90 s med bara botar | samma |

- I Flash räknas ett lag inte som inaktivt när det har byggt för året eller tryckt klart. Alla tryck på skärmen räknas som aktivitet.
- En bot kan när som helst bytas ut: tryck KLICKA FÖR ATT TA ÖVER på bänken.
- Botar bygger när byggtiden är slut eller alla människor är klara.
- Förlust: TILLBAKA TILL LOBBYN tar med alla skärmar till lobbyn.
- Vinst: STARTA NYTT SPEL går direkt till år 1 på alla skärmar.

Tiderna finns i `spec/config/variants/flash.js` (`inaktivTillBotSek`, `kravRedoTryck`, `phases`) och överst i
`server/server.js` (`SLUT_ATERGANG_MS`, `OVERGIVET_MS`, `IDLE_TAKEOVER_MS`).
Test: `node tools/sjalvspel-atergang-test.js`.

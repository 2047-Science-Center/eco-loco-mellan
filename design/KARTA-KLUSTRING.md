# Organisk klustring av byggnader (prototyp)

*Vidareutveckling av v5-placeringen (`karta-3-placering.js`). Rör INTE produktionen (src/). Prototyp:
`design/karta-kluster-prototyp.html`. Skriven 2026-11-30.*

> **SLUTLIGA BESLUT (2026-11-30):** styrka **0,70** (medelstark), FAST storlek (`N_TARGET=14` → krymper
> aldrig), per-typ-footprint (`FOOTR`, vindkraft 0,30), aldrig-tappa-fallback + fin-fallback. Verifiering,
> kompromisser och integrationsplan finns i **`KARTA-KLUSTRING-SLUTRAPPORT.md`**.

## Idé
Byggnader av samma typ dras mot varandra så att naturliga **verksamhetsområden** växer fram
(vindkraftsparker, sammanhängande kalhyggen, stadsdelar, odlingslandskap) — utan fasta delområden.
Klustring är en **mjuk preferens**; terräng, kollision och kust är fortfarande **hårda** regler.

## Så funkar den (inkrementellt, stabilt)
`makeClusterPlacer(seg, zon, w, strength)` → `.add(tier)` placerar EN byggnad i taget. Befintliga
flyttas aldrig. För varje ny byggnad poängsätts alla giltiga kandidatpositioner:

```
score = strength · 1.6 · sameAttr        (närhet till SAMMA typ)
      + (1 − strength) · 1.2 · spreadN    (spridning från alla andra)
      + 0.35 · terrN                      (terräng-rymlighet)
```
- **Kandidater:** rutnät av punkter som klarar HÅRT: zon-dt ≥ `w·EDGECORE/2 + SAFE_INT`,
  kust `islandDT ≥ w·EDGE_FRAC`, kust/topp-prober, och **kärnkollision** (≥ `w·CORE·GAP` från alla).
- **`sameAttr`** = `exp(−((d−minDist)²)/(2·(0.9·minDist)²))` mot närmaste samma-typ → toppar strax
  UTANFÖR kollisionsavståndet ⇒ klustret växer kompakt utåt, aldrig ovanpå.
- **Första av sin typ:** ingen attraktion ⇒ styrs av spridning/terräng ⇒ etablerar ett nytt kluster
  på en rymlig plats, gärna ifrån andra typer.
- **Enbart en typ:** alla attraherar varandra ⇒ ett kluster som växer tills **hela zonen** är fylld.
- **Sekundärkluster:** om klustret inte kan växa bra (kandidaterna intill är upptagna/ogiltiga) vinner
  en bra plats längre bort automatiskt ⇒ ett nytt kluster startar.

## Parametrar
| Parameter | Roll | Värde |
|---|---|---|
| `strength` | klustringsstyrka 0–1 | **0,70 = valt standard** (medel; 0 = jämn, 1.0 stark) |
| `N_TARGET` | fast storleksmål | 14 → byggnader krymper aldrig när fler byggs |
| `FOOTR` | per-typ kärn-footprint-radie | vindkraft 0,30 (default `CORE/2` ≈ 0,23) |
| fallback | aldrig-tappa | minst-överlapp-plats om ingen kollisionsfri finns |
| `1.6 / 1.2 / 0.35` | vikter attraktion / spridning / terräng | i `makeClusterPlacer` |
| `0.9·minDist` (σ) | hur "snävt" ett kluster packas | större σ = lösare kluster |
| `minDist = w·CORE·GAP` | kärnavstånd (kollision) | per typ via `CORE` |
| kandidat-`step` | upplösning på sökrutnätet | `0.42·minDist` |

Allt övrigt ärvs oförändrat från v5: terränganpassning/platåer, per-typ-ankare & footprints,
storleksharmoni (`HARMONY`), mjuka överlapp (åkrar/vägar/veg korsar interna kanter), hård kustgräns.

## Kompromisser / observationer
- **Terräng > klustring:** klustring kan aldrig tvinga fram kollision, kustspill eller ogiltig mark —
  i värsta fall hamnar en byggnad i ett sekundärkluster i stället för intill sitt huvudkluster.
- **Determinism:** samma sekvens + samma `strength` ger alltid samma karta (reproducerbart). Den
  inkrementella demon replayas deterministiskt ⇒ "Bygg nästa" flyttar aldrig det redan byggda.
- **Vid låg klustring + hög täthet** blir det jämnt men typerna blandas; vid hög klustring + låg täthet
  blir klumparna tydliga men mer tomrum mellan dem. Medel (0.7) är en bra balans vid 12–16.
- **Storlek:** `w` väljs för antalet som ska visas (som i v5) ⇒ fler byggnader = mindre sprites. I spelet
  (inkrementellt) betyder det att redan byggda kan ritas om något mindre när fler tillkommer, men de
  FLYTTAS inte. (Kan låsas till en målstorlek vid produktionsintegration om så önskas.)

## Verifierat (Python-render, medel-styrka)
Täthet 4/8/12/16/20 per område · byggsekvenser: blandat, smutsig→grön, enbart grön. Vindkraftsparker,
kalhyggen och stadsdelar bildas; enbart-grön fyller hela zonen; inga kärnkollisioner; inget havsspill.

## Kvar (vid ev. produktionsintegration — EJ gjort)
Porta `placeClustered` till `src/` och koppla map.js att placera varje byggnad i sin typs kluster
allteftersom laget bygger (per-(zon,typ)-räknare), samt ev. lås sprite-storleken till en målnivå.

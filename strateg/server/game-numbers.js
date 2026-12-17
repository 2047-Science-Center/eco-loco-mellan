/**
 * game-numbers.js — bygger ett KOMPAKT svenskt "AKTUELLA SPELSIFFROR"-block
 * genom att IMPORTERA de faktiska balansvärdena ur spelets regel-MODUL
 * (spec/engine.js). Detta är sanningen; inga siffror handkopieras.
 *
 * VIKTIGT: Detta importerar bara regel-MODULEN (ren data/logik, ingen DOM,
 * inget nätverk). Coachen pratar fortfarande INTE med spelservern (server.js)
 * eller spelets WebSocket — den är fristående.
 *
 * Allt som behövs exporteras redan av engine.js:
 *   DEFAULT_CONFIG, AREAS, EVENTS, handFor()
 * handFor(areaId) ger kort-tiers (smutsig/standard/grön) med kp/km/gp/gm/oh,
 * så MATERIAL_HAND/PENGAR_HAND/NAMES behöver inte exporteras separat.
 */
// (EVENT_CONFIG togs bort ur engine.js 2026-11-19 när det slumpade händelsesystemet ersattes — importeras ej.)
import { DEFAULT_CONFIG, AREAS, EVENTS, handFor } from '../../spec/engine.js'

const sign = (n) => (n >= 0 ? `+${n}` : `${n}`)

function fmtCost(card) {
  const parts = []
  if (card.kp) parts.push(`${card.kp} pengar`)
  if (card.km) parts.push(`${card.km} material`)
  return parts.length ? parts.join(' + ') : 'gratis'
}
function fmtIncome(card) {
  const parts = []
  if (card.gp) parts.push(`+${card.gp} pengar/runda`)
  if (card.gm) parts.push(`+${card.gm} material/runda`)
  return parts.length ? parts.join(', ') : 'ingen inkomst'
}
function fmtHand(areaId) {
  // En representativ area per sektor räcker — siffrorna är lika inom sektorn.
  return handFor(areaId)
    .map((c) => `  • ${c.tier.toUpperCase()}: kostar ${fmtCost(c)} → ${fmtIncome(c)} → öhälsa ${sign(c.oh)}`)
    .join('\n')
}

function fmtEvent(ev) {
  const eff = []
  if (ev.pengar) eff.push(`${sign(ev.pengar)} pengar`)
  if (ev.material) eff.push(`${sign(ev.material)} material`)
  if (ev.egenValuta) eff.push(`${sign(ev.egenValuta)} egen valuta`)
  if (ev.pengarTillJa) eff.push(`+${ev.pengarTillJa} pengar till ja-röstare`)
  if (ev.oh) eff.push(`öhälsa ${sign(ev.oh)}`)
  const typ = ev.typ === 'rost' ? 'omröstning' : 'slår automatiskt'
  const traffar = ev.traffar ? `träffar ${ev.traffar}` : 'hela ön'
  return `  • ${ev.rubrik} (${typ}, ${traffar}): ${eff.join(', ') || 'ingen direkt effekt'}`
}

/** Returnerar hela sifferblocket som text, genererat ur engine.js. */
export function buildNumbersBlock() {
  const c = DEFAULT_CONFIG

  const materialArea = AREAS.find((a) => a.sektor === 'material')
  const pengarArea = AREAS.find((a) => a.sektor === 'pengar')

  const sektorRader = AREAS.map(
    (a) => `  • ${a.namn} (${a.sektor === 'material' ? 'tjänar MATERIAL' : 'tjänar PENGAR'})`,
  ).join('\n')

  return `════════ AKTUELLA SPELSIFFROR (auto-genererat ur spec/engine.js — ändra reglerna där, starta om servern) ════════

GRUNDREGLER
  • Antal rundor: ${c.rounds} (ca ${c.timerSec} sek/runda; de första ${c.earlyRounds} rundorna ${c.timerSecEarly} sek för inlärning).
  • Start per lag: ${c.startPengar} pengar, ${c.startMaterial} material.
  • Öns hälsa: ${c.ohStart} vid start, skala 0–${c.ohMax}. Röd zon under ${c.redZone} (kris), grön zon över ${c.greenZone}.
  • KRIS: är öns hälsa ${c.krisZon} eller lägre vid ett bokslut utlyses kris (röd varning). Krisen är löst när hälsan är ${c.krisReset} eller mer vid ett bokslut.${c.krisGameOver ? ' En olöst kris efter ett år = alla förlorar.' : ' En olöst kris dödar inte ön — den är en varning.'} Låg hälsa ger också öhälsohändelser (värmebölja, storm) som kostar resurser.
  • KOLLAPS: är öns hälsa 0 vid ett bokslut (årets slut) kollapsar ön och alla förlorar. Mitt i året stannar mätaren på 0 och ön kan fortfarande räddas innan bokslutet.
  • VINNA: efter runda ${c.rounds} måste öns hälsa vara MINST ${c.threshold} → då vinner RIKASTE laget (pengar + material). Under ${c.threshold} → ALLA förlorar.

LAGEN (tjänar bara en valuta, behöver båda → måste byta)
${sektorRader}

HANDEN — 3 val/runda (siffror lika inom sektorn)
MATERIAL-lagen (t.ex. ${materialArea.namn}):
${fmtHand(materialArea.id)}
PENGAR-lagen (t.ex. ${pengarArea.namn}):
${fmtHand(pengarArea.id)}

POLITIK (ett förslag/runda, kräver 3 av 4 JA)
  • Grön satsning: alla ja-röstare betalar ${c.gronCost} i det de själva producerar (pengar eller material) → öns hälsa +${c.gronGain}.
  • Miljöskatt: värsta boven betalar ${c.taxAmount} pengar, delas lika mellan de andra.
  • Förbjud smutsigt: nästa runda kan ingen välja det smutsiga kortet.

HÄNDELSER (företagshändelser när ett lag når en gräns, öhälsohändelser efter bokslut, spelledarhändelser — ingen ren slump; erbjudanden Ö-rådet kan rösta om:)
${EVENTS.map(fmtEvent).join('\n')}`
}

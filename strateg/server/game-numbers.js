/**
 * game-numbers.js — bygger coachens "AKTUELLA SPELREGLER OCH SIFFROR"-block ur spelets egna regler.
 *
 * Läser MELLAN-versionen exakt som spelservern gör (spec/assets.json + server/variant-config.js →
 * new EcoLoco(cfg).cfg), inte motorns grundinställningar. Förslagen kommer ur spec/content/proposals.js
 * och Ö-rådets regler ur spec/config/shared-politics.js, händelserna ur spec/content/*. Inga siffror
 * handkopieras: ändras reglerna räcker det att starta om coachen (2026-12-21).
 *
 * Importerar bara regel-/innehållsmoduler (ren data/logik, ingen DOM, inget nätverk). Coachen pratar
 * fortfarande INTE med spelservern under ett parti — den vet reglerna, inte vad som händer just nu.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { EcoLoco, AREAS, handFor } from '../../spec/engine.js'
import { buildEngineConfig } from '../../server/variant-config.js'
import { PROPOSALS } from '../../spec/content/proposals.js'
import { COMPANY_CRISES } from '../../spec/content/company-crises.js'
import { COMPANY_EVENTS } from '../../spec/content/company-events.js'
import { OHALSA_EVENTS } from '../../spec/content/ohalsa-events.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const VARIANT = 'mellan'

const sign = (n) => (n >= 0 ? `+${n}` : `${n}`)
const lagNamn = (ids) => ids.map((id) => AREAS.find((a) => a.id === id)?.namn || id).join(' och ')

/** Mellans gällande motor-config (grundinställningar + Mellan + delade regler), som spelservern bygger den. */
export function mellanConfig() {
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'spec', 'assets.json'), 'utf8'))
  return new EcoLoco(buildEngineConfig(man.config || {}, VARIANT)).cfg
}

function fmtCost(card) {
  const parts = []
  if (card.kp) parts.push(`${card.kp} pengar`)
  if (card.km) parts.push(`${card.km} material`)
  return parts.length ? parts.join(' + ') : 'gratis'
}
function fmtIncome(card) {
  if (card.gp) return `+${card.gp} pengar varje år`
  if (card.gm) return `+${card.gm} material varje år`
  return 'ingen inkomst'
}

// Ö-rådets förslag i klartext, med beloppen ur Mellans config. Vem som betalar/får styrs av effects i proposals.js.
const MAL = {
  yesVoters: 'de som röstar JA', noVoters: 'de som röstar NEJ', all: 'alla lag',
  worstPolluter: 'det lag som skadat ön mest (boven)', greenest: 'det grönaste laget', richest: 'det rikaste laget',
  twoRichest: 'de två rikaste lagen', twoPoorest: 'de två fattigaste lagen', othersThanFrom: 'de andra tre lagen',
  sectorPengar: 'pengalagen (Räven och Örnen)', sectorMaterial: 'materiallagen (Oxen och Björnen)',
}
const KATEGORI = { future: 'FRAMTID', cooperation: 'SAMARBETE', polluter: 'BOVEN', sector: 'SEKTORKONFLIKT' }
const belopp = (a, c) => (typeof a === 'object' && a?.cfgKey ? c[a.cfgKey] : a)
const valuta = (cur) => (cur === 'huvudravara' ? 'av sin egen råvara (pengalagen pengar, materiallagen material)' : cur)
function mal(t) {
  if (Array.isArray(t)) return lagNamn(t.map((x) => String(x).replace('omrade:', '')))
  return MAL[t] || t
}
function fmtEffekt(e, c) {
  if (e.type === 'ohalsa') return `öns hälsa ${sign(c[e.cfgKey])}`
  if (e.type === 'buildRestriction') return e.scope === 'dirty' ? 'ingen får bygga smutsigt nästa år' : 'ingen får bygga något alls nästa år'
  if (e.type === 'resource') {
    const n = belopp(e.amount, c)
    return e.op === 'add' ? `${mal(e.target)} får ${n} ${valuta(e.currency)}` : `${mal(e.target)} betalar ${n} ${valuta(e.currency)}`
  }
  if (e.type === 'pot') {
    const vad = e.amounts
      ? Object.entries(e.amounts).map(([cur, a]) => `${belopp(a, c)} ${cur}`).join(' + ')
      : `${belopp(e.amount, c)} ${valuta(e.currency)}`
    const flera = ['yesVoters', 'noVoters', 'twoRichest', 'sectorPengar', 'sectorMaterial'].includes(e.from)
    const delas = e.split !== 'whole' && ['othersThanFrom', 'twoPoorest', 'sectorPengar', 'sectorMaterial', 'all'].includes(e.to)
    return `${mal(e.from)} betalar ${vad}${flera ? ' var' : ''}, ${delas ? `som delas lika mellan ${mal(e.to)}` : `som går till ${mal(e.to)}`}`
  }
  return ''
}
function fmtForslag(p, c) {
  const villkor = []
  if (p.conditions?.some((x) => x.yesCountEquals === 3)) villkor.push('gäller bara om EXAKT tre röstar JA — röstar alla fyra JA misslyckas det')
  if (p.eligibility?.ohBelow) villkor.push(`erbjuds bara när öns hälsa är under ${c[p.eligibility.ohBelow.cfgKey]}`)
  const eff = p.effects.map((e) => fmtEffekt(e, c)).filter(Boolean).join('; ')
  return `  • ${p.namn} [${KATEGORI[p.category] || p.category}]: ${eff}${villkor.length ? ` (${villkor.join('; ')})` : ''}.`
}
const fmtBelopp = (r) => Object.entries(r || {}).map(([k, v]) => `${sign(v)} ${k === 'huvudresurs' ? 'egen råvara' : k}`).join(', ')

/** Returnerar hela sifferblocket som text, genererat ur Mellans regler. */
export function buildNumbersBlock() {
  const c = mellanConfig()
  const pol = c.politics || {}
  const tider = c.phases || {}
  const prest = c.prestation || {}
  const kris = { trosk: c.companyCrisisThreshold || {}, ar: c.companyCrisisMinRound || {}, oh: c.crisisOhalsa || {} }
  const liten = COMPANY_CRISES.find((x) => x.grad === 'minor'), stor = COMPANY_CRISES.find((x) => x.grad === 'major')
  const ev = Object.fromEntries(COMPANY_EVENTS.map((x) => [x.id, x]))
  const oev = Object.fromEntries(OHALSA_EVENTS.map((x) => [x.id, x]))

  const lag = AREAS.map((a) => {
    const h = handFor(a.id, c)
    return `  • ${a.namn} — tjänar ${a.sektor === 'material' ? 'MATERIAL' : 'PENGAR'}. Byggen: ${h.map((k) => `${k.namn} (${k.tier === 'gron' ? 'grön' : k.tier})`).join(', ')}.`
  }).join('\n')
  const mat = AREAS.find((a) => a.sektor === 'material'), pen = AREAS.find((a) => a.sektor === 'pengar')
  const hand = (id) => handFor(id, c).map((k) => `    – ${k.tier === 'gron' ? 'GRÖN' : k.tier.toUpperCase()}: kostar ${fmtCost(k)} → ${fmtIncome(k)} → öns hälsa ${sign(k.oh)} direkt`).join('\n')

  return `════════ AKTUELLA SPELREGLER OCH SIFFROR — MELLAN (genererat ur spelets egna regelfiler) ════════

GRUNDREGLER
  • ${c.rounds} år. Varje år: byggtid (ca ${tider.bygga || c.timerSec} s) → bokslut → prisutdelning → Ö-rådet. Byggtiden kan sluta tidigare när alla lag tryckt AVSLUTA ÅR.
  • Start per lag: ${c.startPengar} pengar och ${c.startMaterial} material. Man får bygga ${c.maxBuildsPerYear ? `högst ${c.maxBuildsPerYear}` : 'så många'} byggen per år som man har råd med.
  • Öns hälsa: start ${c.ohStart}, skala 0–${c.ohMax}. Målet är minst ${c.threshold} när sista året är slut.
  • VINST: är öns hälsa minst ${c.threshold} efter sista Ö-rådet blir det RIKASTE laget (pengar + material) öns borgmästare. Under ${c.threshold} förlorar ALLA.
  • KRIS: är öns hälsa ${c.krisZon} eller lägre vid ett bokslut utlyser Centralmakten kris (röd varning och siren). Krisen är över när hälsan är ${c.krisReset} eller mer vid ett bokslut.${c.krisGameOver ? ' En olöst kris = alla förlorar.' : ' Krisen i sig avslutar inte spelet.'}
  • KOLLAPS: är öns hälsa 0 vid ett bokslut kollapsar ön och alla förlorar. Mitt i året kan ön fortfarande räddas.

LAGEN (varje lag tjänar bara EN sorts resurs men behöver båda för att bygga → man måste byta)
${lag}

KORTEN — alltid tre val: smutsig, standard, grön (samma siffror inom sektorn)
  Materiallagen (t.ex. ${mat.namn}):
${hand(mat.id)}
  Pengalagen (t.ex. ${pen.namn}):
${hand(pen.id)}

BYTEN
  • Tryck BYT på skärmen, välj lag, vad du ger och vad du vill ha. Det andra laget får frågan på sin skärm och svarar ja eller nej. Kursen är fri. Datorstyrda lag svarar själva.

Ö-RÅDET (efter prisutdelningen varje år, första gången efter år ${(c.powerFromRound || 2) - 1})
  • Årets ORDFÖRANDE är ett av lagen, i tur och ordning (Oxen, Björnen, Räven, Örnen, …). Ordföranden får ${pol.proposalCount || 4} förslag — ett ur varje kategori: FRAMTID, SAMARBETE, BOVEN, SEKTORKONFLIKT — och väljer ETT att lägga fram (ca ${tider.forslag || 40} s).
  • Sedan röstar alla lag JA eller NEJ (ca ${tider.rostning || 20} s). Ordförandens röst räknas som JA. Den som inte röstar räknas som NEJ. Minst TRE JA krävs för att förslaget ska gå igenom.
  • Lägger ordföranden inte fram något i tid blir det inget beslut det året.
  • KARENS: ett förslag som lagts fram (antaget eller inte) erbjuds inte i nästa råd.
  • SISTA ÅRET: ett sista Ö-råd hålls efter prisutdelningen, utan framtidsförslag — ${PROPOSALS.filter((p) => p.category === 'future').map((p) => p.namn).join(' och ')} erbjuds INTE då, i stället två samarbetsförslag. Först efter det avgörs vinst eller förlust.
  • Räcker inte det man ska betala med tas resten ur den andra resursen; annars betalar laget allt det har.
  Förslagen som kan dyka upp:
${PROPOSALS.map((p) => fmtForslag(p, c)).join('\n')}

HÄNDELSER UNDER BYGGTIDEN (popup som kort fryser tiden — de beror på vad lagen gör, inte på slump)
  • FÖRETAGSKRIS (högst en liten och en stor per lag och spel): när ett lags egna byggen sammanlagt har skadat ön med ${Math.abs(kris.trosk.minor ?? 15)} eller mer (tidigast år ${kris.ar.minor ?? 2}) kommer en liten kris: laget förlorar ${liten?.loss ?? 10} av sin resurs och öns hälsa ${sign(kris.oh.minor ?? liten?.ohalsa ?? -3)}. Vid ${Math.abs(kris.trosk.major ?? 25)} (tidigast år ${kris.ar.major ?? 4}) en stor: −${stor?.loss ?? 20} och öns hälsa ${sign(kris.oh.major ?? stor?.ohalsa ?? -6)}. Kriserna per lag: ${AREAS.map((t) => { const k = COMPANY_CRISES.filter((x) => x.region === t.id); return `${t.namn} liten kris = ${k.find((x) => x.grad === 'minor')?.namn}, stor kris = ${k.find((x) => x.grad === 'major')?.namn}` }).join(' · ')}.
  • UPPROR: blir ett lag mycket rikare än de andra (${ev.uppror?.trigger?.margin ?? 30} eller mer före) protesterar folket och det laget förlorar ${fmtBelopp(ev.uppror?.reward).replace(/-/g, '')}${prest.uppror?.minYear ? ` (tidigast år ${prest.uppror.minYear})` : ''}.
  • BELÖNINGAR för ett lag (högst en per lag och år): Gröna fonden (${prest.gronafonden?.minGron ?? 5} gröna byggen totalt och egna byggen som sammanlagt inte skadat ön, från år ${prest.gronafonden?.minYear ?? 2}): ${fmtBelopp(ev.gronafonden?.reward)}. Expansion (${prest.expansion?.minByggen ?? 3} byggen samma år, från år ${prest.expansion?.minYear ?? 3}): ${fmtBelopp(ev.expansion?.reward)}. Grön omställning (minst ${prest.gronomstallning?.smutsiga ?? 2} smutsiga tidigare och sedan ${prest.gronomstallning?.svit ?? 3} gröna i rad, från år ${prest.gronomstallning?.minYear ?? 3}): ${fmtBelopp(ev.gronomstallning?.reward)}. Framtidsvisionär (${prest.framtidsvisionar?.svit ?? 3} gröna i rad över minst två år och lägst produktion, från år ${prest.framtidsvisionar?.minYear ?? 4}): ${fmtBelopp(ev.framtidsvisionar?.reward)}.
  • GEMENSAM SATSNING: bygger alla lag grönt samma år får alla ${fmtBelopp(ev.gemensamsatsning?.reward)}${prest.gemensamsatsning?.minYear ? ` (från år ${prest.gemensamsatsning.minYear})` : ''}.
  • ÖNS HÄLSA: under ${oev.varmebolja?.trigger?.niva ?? 35} kommer VÄRMEBÖLJA (${fmtBelopp(oev.varmebolja?.reward)} för alla), under ${oev.storm?.trigger?.niva ?? 27} STORM (${fmtBelopp(oev.storm?.reward)} för alla). Mycket låg hälsa kan ge RESURSBRIST (produktionen minskar). Över ${oev.naturenblomstrar?.trigger?.niva ?? 70} kommer FISKEN ÄR TILLBAKA (${fmtBelopp(oev.naturenblomstrar?.reward)} för alla). Förbättras ön med minst +${c.miljolyftNetto ?? 18} på ett år blir det MILJÖLYFT (${fmtBelopp(oev.miljolyft?.reward)} för alla).
  • Spelledaren kan också skicka in egna händelser.

PRISUTDELNING VARJE ÅR (bara heder, ingen bonus)
  • Årets ledande företag, Årets eldsjäl och Årets sabotör. Alltid synligt på skärmen: Börsen (vem är rikast) och Klimatregistret (vem har skadat ön mest).`
}

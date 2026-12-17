// overvaka-vy.js — Eco Loco: ren summering av serverns state → det spelledarens
// övervakningsskärmar visar. INGA beroenden, inga sidoeffekter: tar in state (den
// replika servern skickar i varje meddelande) + lite relästatus (klar/claims) och
// returnerar enkla objekt som overvaka.html ritar. Testas i tools/overvaka-test.js.
//
// Observatören ansluter som ÅSKÅDARE (hello utan lag) → räknas aldrig som spelare
// (server/server.js: hadeManniska). Den rör aldrig spelet; den lyssnar bara.

// Lagordning = samma som kröningen/podiet (skog→aker→tundra→stad).
export const LAG_ORDNING = ['skog', 'aker', 'tundra', 'stad'];

// Öhälsoläge — SAMMA trösklar som engine.ohMode (spec/engine.js). Inlinat här så
// övervakningssidan är fristående och inte drar in hela motorgrafen. Håll i synk.
export function ohLage(oh) {
  if (typeof oh !== 'number') return null;
  if (oh <= 20) return 'superdaligt';
  if (oh <= 40) return 'daligt';
  if (oh <= 60) return 'neutralt';
  if (oh <= 80) return 'bra';
  return 'mycketbra';
}

// Vad pågår i hela spelet (översta statusraden).
export function globalStatus(S) {
  if (!S || typeof S !== 'object') {
    return { aktiv: false, ar: 0, oh: null, ohLage: null, kris: false, over: null, beslut: null };
  }
  return {
    aktiv: true,
    ar: S.round ?? 0,
    oh: typeof S.oh === 'number' ? S.oh : null,
    ohLage: ohLage(S.oh),
    kris: !!S.inCrisis,
    over: S.over ?? null,                 // true när partiet är slut (annars false/undefined)
    beslut: beslutInfo(S.proposal),       // null om inget öppet beslut
  };
}

function beslutInfo(p) {
  if (!p || p.resolved) return null;
  if (p.kind === 'dilemma') return { typ: 'dilemma', id: p.dilemmaId || null };
  if (p.type === 'event') return { typ: 'handelse', id: (p.event && (p.event.id || p.event.namn)) || null };
  return { typ: 'forslag', id: p.type || null, av: p.by || null };
}

// Status för ETT lag. klar = array av lag-id som tryckt KLAR (från klarUpdate);
// claims = { lag: 'human'|'bot'|null } (bärs i serverns meddelanden).
export function lagStatus(S, teamId, opts = {}) {
  const klar = opts.klar || [];
  const claims = opts.claims || {};
  const t = S && Array.isArray(S.teams) ? S.teams.find(x => x.id === teamId) : null;
  if (!t) return null;

  const p = S.proposal;
  let rost = null;
  if (p && !p.resolved && p.votes && Object.prototype.hasOwnProperty.call(p.votes, teamId)) {
    const v = p.votes[teamId];
    rost = p.kind === 'dilemma' ? (v === 'B' ? 'B' : 'A') : (v ? 'JA' : 'NEJ');
  }

  return {
    id: t.id,
    namn: t.namn,
    farg: t.farg,
    sektor: t.sektor || null,
    pengar: t.pengar ?? 0,
    material: t.material ?? 0,
    kapital: (t.pengar ?? 0) + (t.material ?? 0),
    klimatskada: t.impactNeg ?? 0,            // negativ (eller 0) = samlad skada på ön
    klimatBidrag: t.impactPos ?? 0,
    val: t.choice ?? null,                    // senaste kortets tier: 'gron'|'neutral'|'smutsig'|null
    byggenIRunda: Array.isArray(t._roundCards) ? t._roundCards.length : 0,
    rost,                                     // 'JA'|'NEJ'|'A'|'B'|null
    klar: klar.includes(teamId),
    styrande: S.powerTeam === teamId,         // styr öråds-politiken denna runda
    typ: claims[teamId] || null,              // 'human'|'bot'|null (vem sitter vid skärmen)
  };
}

// Alla fyra lag i fast ordning (hoppar över lag som saknas i state).
export function allaLag(S, opts = {}) {
  return LAG_ORDNING.map(id => lagStatus(S, id, opts)).filter(Boolean);
}

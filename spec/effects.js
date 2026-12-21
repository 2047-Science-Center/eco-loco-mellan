// spec/effects.js — EFFEKTSYSTEM för politiska förslag (och senare dilemman).
// Tolkar deklarativa effekter ur content/proposals.js i stället för den tidigare hårdkodade
// if/else-kedjan i engine.js. Mutera­r spel-statusen EXAKT som förut — inga balansvärden ändras,
// beloppen läses ur motorns cfg (tuning förblir i DEFAULT_CONFIG/assets.json).
//
// Resolvern EMITTAR ingenting. Öhälso-effekter läggs på S.gronQueued precis som förr; motorns
// svans (engine._resolveProposal) applicerar gronQueued på öhälsan och emitterar 'ohalsa' +
// 'proposalResolved' oförändrat. Så eventströmmen blir identisk.
//
// Tre separerade begrepp (Josefs struktur):
//   • eligibility  — NÄR ett förslag får presenteras (urval, hanteras EJ här; se proposals.js-metadata).
//   • conditions   — villkor för att effekterna ska genomföras (t.ex. exakt 3 ja).
//   • effects      — hur spel-statusen ändras (listan nedan).
//
// Effekt-typer:
//   resource         { target, currency, amount, op:'add'|'sub', floor? }
//   resource         … shared:true → beloppet delas lika mellan målen (avrundat), t.ex. vid lika förstaplats
//   pot              { from, to, currency|amounts, split:'floor'|'whole', toTiming?:'after' }
//   ohalsa           { cfgKey | value, when:'immediate', perYes? }   perYes → × antal JA-röster
//   currency: 'huvudravara' (bara resource) → varje lag betalar/får i det det självt producerar (sektor: pengar eller material)
// Villkor (conditions): yesCountEquals · minYes · allYes (alla lag JA) · ohBelow
//   buildRestriction { scope:'dirty'|'all'|'dirtySector', sector?, duration:'thisRound' }
//   buildDiscount    { currency, amount, duration:'thisRound' }
//
// Selektorer (återanvänder motorns egna metoder → ingen dubblering av urvalslogik):
//   all · yesVoters · noVoters · richest · worstPolluter · greenest · twoRichest · twoPoorest
//   · richestShared · worstPolluterShared (alla som delar förstaplatsen; förorenare kräver impactNeg < 0)
//   · sectorPengar · sectorMaterial · omrade:<id> · othersThanFrom (bara som pot-mål) · array av ovanstående

function amount(engine, a) {
  if (typeof a === 'number') return a;
  if (a && a.cfgKey !== undefined) return engine.cfg[a.cfgKey];
  if (a && a.value !== undefined) return a.value;
  return 0;
}

export function resolveSelector(engine, sel, ctx) {
  if (Array.isArray(sel)) return sel.flatMap(s => resolveSelector(engine, s, ctx));
  const teams = engine.getState().teams;
  switch (sel) {
    case 'all':            return teams;
    case 'yesVoters':      return teams.filter(t => ctx.votes[t.id]);
    case 'noVoters':       return teams.filter(t => !ctx.votes[t.id]);
    case 'richest':        return [engine.richest()];
    case 'worstPolluter':  return [engine.worstPolluter()];
    case 'greenest':       { const g = engine._greenest(); return g ? [g] : []; }
    case 'twoRichest':     return engine.leaderboards().bors.slice(0, 2).map(r => engine.team(r.id));
    case 'twoPoorest':     return engine.leaderboards().bors.slice(-2).map(r => engine.team(r.id));
    case 'sectorPengar':   return teams.filter(t => t.sektor === 'pengar');
    case 'sectorMaterial': return teams.filter(t => t.sektor === 'material');
    // DELADE varianter (2026-12-07): ALLA lag som står lika på förstaplatsen → ingen gynnas/missgynnas
    // av lagordningen. Används med resource{shared:true} så kostnaden delas mellan dem. De gamla
    // 'richest'/'worstPolluter' (politik, Markkonflikten, slutdel) är OFÖRÄNDRADE.
    case 'richestShared': {          // högst totalt kapital (pengar + material)
      const v = t => t.pengar + t.material, max = Math.max(...teams.map(v));
      return teams.filter(t => v(t) === max);
    }
    case 'worstPolluterShared': {    // mest ackumulerad miljöskada (impactNeg); ingen har förorenat → ingen
      const min = Math.min(...teams.map(t => t.impactNeg));
      return min < 0 ? teams.filter(t => t.impactNeg === min) : [];
    }
    default:
      if (typeof sel === 'string' && sel.startsWith('omrade:')) {
        const t = engine.team(sel.slice('omrade:'.length));
        return t ? [t] : [];
      }
      return [];
  }
}

// ── BETALNING I Ö-RÅDET (Mellan + Skola, beslut Klara 2026-12-16) ── gäller bara när ctx.betalningar finns, vilket
// motorn sätter för politiska förslag när cfg.politics.fyllBetalning är på. Dilemman, erbjudanden och Flash berörs inte.
// Angiven resurs först, resten 1:1 ur den andra, annars allt laget har. Aldrig under 0.
function betala(t, begart, ctx) {
  const betalt = {}, fattas = {};
  for (const cur of ['pengar', 'material']) {
    const b = begart[cur] || 0;
    betalt[cur] = Math.min(b, t[cur]); fattas[cur] = b - betalt[cur];
  }
  // Räknas av varsin gång: saknas båda finns inget kvar av någon, så ordningen spelar ingen roll.
  betalt.material += Math.min(fattas.pengar, t.material - betalt.material);
  betalt.pengar += Math.min(fattas.material, t.pengar - betalt.pengar);
  t.pengar -= betalt.pengar; t.material -= betalt.material;
  ctx.betalningar.push({ teamId: t.id, begart: { pengar: begart.pengar || 0, material: begart.material || 0 }, betalt });
  return betalt;
}

// Delar ut hela potten i hela tal. Resten går en i taget till de fattigaste mottagarna (kapitalet före betalningen,
// lagordningen vid lika). Delas båda resurserna fortsätter turordningen där den slutade.
function delaUt(toTeams, pott, kapitalFore) {
  if (!toTeams.length) return;
  const tur = [...toTeams].sort((a, b) => kapitalFore[a.id] - kapitalFore[b.id]);
  let nasta = 0;
  for (const cur of ['pengar', 'material']) {
    const del = Math.floor(pott[cur] / tur.length);
    tur.forEach(t => { t[cur] += del; });
    for (let rest = pott[cur] - del * tur.length; rest > 0; rest--) tur[nasta++ % tur.length][cur]++;
  }
}

// Omfördelning med fyllbetalning. Mottagarna bestäms alltid FÖRE betalningen, så att kortet stämmer med utfallet.
//   currency (en resurs)  → hela det inbetalda värdet delas ut i den resursen, även det som täckts med den andra.
//   amounts (Solidaritet) → pengadelen som pengar och materialdelen som material; överskott av den ena fyller den andra.
function fyllPot(engine, eff, ctx) {
  const teams = engine.getState().teams;
  const kapitalFore = Object.fromEntries(teams.map(t => [t.id, t.pengar + t.material]));
  const fromTeams = resolveSelector(engine, eff.from, ctx);
  const toTeams = eff.to === 'othersThanFrom' ? teams.filter(t => !fromTeams.includes(t)) : resolveSelector(engine, eff.to, ctx);
  const begart = eff.amounts
    ? Object.fromEntries(Object.entries(eff.amounts).map(([cur, a]) => [cur, amount(engine, a)]))
    : { [eff.currency]: amount(engine, eff.amount) };
  const pott = { pengar: 0, material: 0 };
  for (const t of fromTeams) {
    const b = betala(t, begart, ctx);
    if (!eff.amounts) { pott[eff.currency] += b.pengar + b.material; continue; }
    const overP = Math.max(0, b.pengar - begart.pengar), overM = Math.max(0, b.material - begart.material);
    pott.pengar += b.pengar - overP + overM;
    pott.material += b.material - overM + overP;
  }
  delaUt(toTeams, pott, kapitalFore);
}

function applyResource(engine, eff, ctx) {
  const targets = resolveSelector(engine, eff.target, ctx);
  // shared: beloppet DELAS mellan målen (lika läge) i stället för att varje mål tar hela beloppet.
  const amt = eff.shared && targets.length ? Math.round(amount(engine, eff.amount) / targets.length) : amount(engine, eff.amount);
  for (const t of targets) {
    const cur = eff.currency === 'huvudravara' ? t.sektor : eff.currency;
    if (eff.op === 'sub' && ctx.betalningar) betala(t, { [cur]: amt }, ctx);
    else if (eff.op === 'sub') t[cur] = eff.floor !== undefined ? Math.max(eff.floor, t[cur] - amt) : t[cur] - amt;
    else t[cur] += amt;
  }
}

function applyPot(engine, eff, ctx) {
  const currencies = eff.amounts ? Object.keys(eff.amounts) : [eff.currency];
  const fromTeams = resolveSelector(engine, eff.from, ctx);
  // Mål resolveras FÖRE insamlingen som standard (speglar koden som beräknade selektorer vid
  // grenens början). gronstod är undantaget: greenaste bestäms EFTER att ja-rösterna betalat.
  let toTeams = eff.to === 'othersThanFrom'
    ? engine.getState().teams.filter(t => !fromTeams.includes(t))
    : (eff.toTiming === 'after' ? null : resolveSelector(engine, eff.to, ctx));
  const pot = {};
  for (const cur of currencies) {
    pot[cur] = 0;
    for (const t of fromTeams) {
      const pay = Math.min(amount(engine, eff.amounts ? eff.amounts[cur] : eff.amount), t[cur]);
      t[cur] -= pay; pot[cur] += pay;
    }
  }
  if (!toTeams) toTeams = resolveSelector(engine, eff.to, ctx);
  for (const cur of currencies) {
    if (eff.split === 'whole') toTeams.forEach(t => { t[cur] += pot[cur]; });
    else { const share = toTeams.length ? Math.floor(pot[cur] / toTeams.length) : 0; toTeams.forEach(t => { t[cur] += share; }); }
  }
}

function applyEffect(engine, eff, ctx) {
  const S = engine.getState();
  switch (eff.type) {
    case 'resource': applyResource(engine, eff, ctx); break;
    case 'pot':      (ctx.betalningar ? fyllPot : applyPot)(engine, eff, ctx); break;
    case 'ohalsa':   S.gronQueued += (eff.cfgKey !== undefined ? engine.cfg[eff.cfgKey] : (eff.value || 0)) * (eff.perYes ? (ctx.yesCount || 0) : 1); break;   // cfgKey (politik) ELLER literal value (dilemman); perYes → × antal JA (erbjudande 'fond'); svansen applicerar
    case 'buildDiscount': S.buildDiscountThisRound = amount(engine, eff.amount); break;
    case 'buildRestriction':
      if (eff.scope === 'dirty') S.banDirtyThisRound = true;
      else if (eff.scope === 'all') S.banAllThisRound = true;
      else if (eff.scope === 'dirtySector') {
        const by = engine.team(ctx.by);
        S.banDirtySektorThisRound = eff.sector === 'otherThanProposer'
          ? (by && by.sektor === 'pengar' ? 'material' : 'pengar')
          : eff.sector;
      }
      break;
  }
}

export function conditionsMet(engine, def, ctx) {
  for (const c of (def.conditions || [])) {
    if (c.yesCountEquals !== undefined && ctx.yesCount !== c.yesCountEquals) return false;
    if (c.minYes !== undefined && (ctx.yesCount || 0) < c.minYes) return false;
    if (c.allYes && (ctx.yesCount || 0) < engine.getState().teams.length) return false;   // enhällighet (erbjudande 'avtal')
    if (c.ohBelow !== undefined && engine.getState().oh >= c.ohBelow) return false;
  }
  return true;
}

// Verkställ ett förslags effekter. Muterar bara S (+ S.gronQueued); emitterar inget.
// ctx = { votes, yesCount, by, betalningar? }. betalningar (tom lista) slår på fyllbetalningen och fylls med vad varje lag betalat.
export function applyProposalEffects(engine, def, ctx) {
  if (!def || !conditionsMet(engine, def, ctx)) return;
  for (const eff of (def.effects || [])) applyEffect(engine, eff, ctx);
}

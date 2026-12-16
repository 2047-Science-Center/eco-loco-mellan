// tools/golden-flash-dilemman-test.js — GOLDEN för Flashs dilemman: SPELAR varje beslut i Flash-poolen (16 st) med varje utfall
// från samma startläge och fångar effekterna, samt ett seedat Flash-parti som drar och avgör beslut år för år. Kompletterar
// golden-test.js (Mellan) som aldrig öppnar Flash-besluten. Godkänd 2026-12-16.
//   node tools/golden-flash-dilemman-test.js           → jämför mot tools/golden/flash-dilemman-baseline.json (exit 1 vid avvikelse)
//   node tools/golden-flash-dilemman-test.js --write   → skriv ny baseline (dokumentera VARFÖR den ändrats i commit/beslutslogg)
import { EcoLoco } from '../spec/engine.js';
import { VARIANTS } from '../spec/config/variants/index.js';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIL = join(HERE, 'golden', 'flash-dilemman-baseline.json');
const IDS = ['aker', 'skog', 'tundra', 'stad'];
// seedad PRNG (mulberry32) — determinism för det spelade partiet
function patchRandom(seed) { let a = seed >>> 0; const orig = Math.random; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; return () => { Math.random = orig; }; }
const snap = e => { const S = e.getState(); return { oh: S.oh, pengar: IDS.map(i => e.team(i).pengar), material: IDS.map(i => e.team(i).material) }; };
const flash = seed => { const e = new EcoLoco({ ...VARIANTS.flash, seed, autoEventAtStart: false }); e.start(); return e; };
function lage(e, oh = 40) {   // fast startläge: ett känt men ojämnt läge (rikast/förorenare entydiga) + giltig öhälsa för villkoren
  const S = e.getState(); S.proposal = null; S.oh = oh;
  IDS.forEach((id, i) => { const t = e.team(id); t.pengar = [24, 18, 20, 30][i]; t.material = [26, 22, 18, 14][i]; t.impactNeg = [-3, -9, 0, -5][i]; });
}

const res = { dilemman: {}, rost: {}, parti: [] };
const probe = flash(1); const pool = probe._decisionPool();
for (const p of pool) {
  if (p._kind === 'dilemma') {
    res.dilemman[p.id] = {};
    for (const alt of ['A', 'B']) {
      const e = flash(1); lage(e);
      const r = e.openOradDecision({ id: p.id, kind: 'dilemma' });
      if (!r.ok) { res.dilemman[p.id][alt] = { ejOppnad: r.reason || true }; continue; }
      IDS.forEach(t => e.vote(t, alt));
      res.dilemman[p.id][alt] = { utfall: e.getState().proposal.outcome, ...snap(e) };
    }
  } else {
    res.rost[p.id] = {};
    for (const [namn, ja] of [['alla_ja', IDS], ['ingen_ja', []], ['tva_ja', ['aker', 'skog']]]) {
      const e = flash(1); lage(e);
      const r = e.openOradDecision({ id: p.id, kind: 'event' });
      if (!r.ok) { res.rost[p.id][namn] = { ejOppnad: r.reason || true }; continue; }
      IDS.forEach(t => e.vote(t, ja.includes(t)));
      if (!e.getState().proposal.resolved) e.resolveOpenDecision();
      res.rost[p.id][namn] = snap(e);
    }
  }
}
// Spelat Flash-parti: seedat; alla bygger standard och röstar A/ja; fångar vilka beslut som dras och hur partiet slutar.
for (const seed of [11, 23, 42]) {
  const undo = patchRandom(seed);
  try {
    const e = new EcoLoco({ ...VARIANTS.flash, seed, autoEventAtStart: false }); e.start();
    const rad = [];
    for (let ar = 1; ar <= 8 && !e.getState().over; ar++) {
      const dc = e.getState().decisionChoices?.[0] || null;
      let utf = null;
      if (dc) { const r = e.openOradDecision(dc); if (r.ok) { IDS.forEach(t => e.vote(t, dc.kind === 'dilemma' ? (ar % 2 ? 'A' : 'B') : ar % 2 === 1)); if (!e.getState().proposal.resolved) e.resolveOpenDecision(); utf = e.getState().proposal.outcome ?? 'beslut'; } }
      rad.push({ ar: e.getState().round, beslut: dc ? dc.id : null, utfall: utf, ...snap(e) });
      for (const id of IDS) e.selectCard(id, 'standard');
      e.endRound();
    }
    res.parti.push({ seed, rader: rad, slut: { over: !!e.getState().over, oh: e.getState().oh, ar: e.getState().round } });
  } finally { undo(); }
}

const ut = JSON.stringify(res, null, 1);
if (process.argv.includes('--write')) {
  mkdirSync(dirname(FIL), { recursive: true }); writeFileSync(FIL, ut + '\n');
  console.log(`baseline skriven: ${FIL} (${Object.keys(res.dilemman).length} A/B-dilemman, ${Object.keys(res.rost).length} JA/NEJ, ${res.parti.length} partier)`); process.exit(0);
}
if (!existsSync(FIL)) { console.error(`✗ baseline saknas (${FIL}) — kör med --write`); process.exit(1); }
const bas = readFileSync(FIL, 'utf8').trim();
if (bas === ut) { console.log(`[golden-flash-dilemman] OK — ${Object.keys(res.dilemman).length} A/B-dilemman × 2 utfall, ${Object.keys(res.rost).length} JA/NEJ × 3 scenarier, ${res.parti.length} spelade partier = baseline`); process.exit(0); }
const a = JSON.parse(bas); const diffs = [];
(function jmf(x, y, path) { if (JSON.stringify(x) === JSON.stringify(y)) return; if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) jmf(x[k], y[k], path + '/' + k); } else diffs.push(`${path}: ${JSON.stringify(x)} → ${JSON.stringify(y)}`); })(a, res, '');
console.error(`✗ golden-flash-dilemman avviker (${diffs.length} skillnader):\n  ` + diffs.slice(0, 25).join('\n  ')); process.exit(1);

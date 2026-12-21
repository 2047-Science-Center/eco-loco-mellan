// tools/golden-variant-test.js — VARIANTSPECIFIKA golden-baselines (Flash, Mellan, Skola). Steg 5, 2026-12-16.
// golden-test.js kör motorns STANDARDconfig; det här testet kör varje versions EGEN config (spec/config/variants/*.js) med
// seedad slump och botar (spec/mock-opponents.js), fångar hela händelseströmmen + slutläget och jämför mot
// tools/golden/variant-<id>-baseline.json. Fångar alltså de beslutade balansreglerna (standard −2, kriser, prestationstak m.m.).
//
//   node tools/golden-variant-test.js           → jämför alla tre mot sina baselines (exit 1 vid avvikelse)
//   node tools/golden-variant-test.js --write   → skriv om baselines (granska diffen innan du committar!)

import { EcoLoco, handFor } from '../spec/engine.js';
import { VARIANTS } from '../spec/config/variants/index.js';
import { mockOpponentsAct } from '../spec/mock-opponents.js';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'golden');
const WRITE = process.argv.includes('--write');

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function spela(id) {
  const rng = mulberry32(12345), orig = Math.random; Math.random = rng;
  try {
    const e = new EcoLoco({ seed: 5, ...VARIANTS[id] });
    const events = []; const emit = e._emit.bind(e);
    e._emit = (n, p) => { if (n !== 'start') events.push([n, p]); return emit(n, p); };   // 'start' bär hela configen (reglerna fångas i `regler` nedan)
    e.start();
    const drain = () => { for (let g = 0; e.getState().activeCompanyEvent && g < 60; g++) e.companyEventResolved(); };
    for (let i = 0; i < 400 && !e.getState().over; i++) { mockOpponentsAct(e, []); drain(); e.endRound(); drain(); }
    const S = e.getState();
    const handelser = events.filter(([n]) => n === 'companyEvent').map(([, p]) => `${p.id}@${p.teamId || '-'}`);
    return {
      variant: id,
      // balansregler som ska synas i baselinen (config-ändringar upptäcks direkt)
      regler: { byggnadsPaverkan: Object.fromEntries(handFor('aker', e.cfg).map(c => [c.tier, c.oh])), crisisOhalsa: e.cfg.crisisOhalsa ?? null, miljolyftNetto: e.cfg.miljolyftNetto, prestation: e.cfg.prestation ? Object.keys(e.cfg.prestation).sort() : null, rounds: e.cfg.rounds },
      slut: { oh: S.oh, round: S.round, over: S.over, teams: S.teams.map(t => ({ id: t.id, pengar: t.pengar, material: t.material, built: t.built, gron: t.gronBuilt, impactNeg: t.impactNeg })) },
      handelser,
      antalHandelser: events.length,
      events,
    };
  } finally { Math.random = orig; }
}

mkdirSync(DIR, { recursive: true });
let fails = 0;
for (const id of ['flash', 'mellan', 'skola']) {
  const nu = JSON.parse(JSON.stringify(spela(id)));
  const nu2 = JSON.parse(JSON.stringify(spela(id)));
  if (JSON.stringify(nu) !== JSON.stringify(nu2)) { console.error(`  ✗ ${id}: partiet är inte deterministiskt (två körningar skiljer sig)`); fails++; continue; }
  const fil = join(DIR, `variant-${id}-baseline.json`);
  if (WRITE || !existsSync(fil)) { writeFileSync(fil, JSON.stringify(nu, null, 1)); console.log(`[golden-variant] ${id}: baseline skriven (${nu.antalHandelser} events, slut-öhälsa ${nu.slut.oh}, ${nu.handelser.length} företagshändelser)`); continue; }
  const bas = JSON.parse(readFileSync(fil, 'utf8'));
  if (JSON.stringify(bas) === JSON.stringify(nu)) { console.log(`  ✓ ${id}: identisk mot baseline (${nu.antalHandelser} events, slut-öhälsa ${nu.slut.oh})`); continue; }
  fails++;
  const i = bas.events.findIndex((x, k) => JSON.stringify(x) !== JSON.stringify(nu.events[k]));
  console.error(`  ✗ ${id}: AVVIKELSE mot baseline. regler ${JSON.stringify(bas.regler) === JSON.stringify(nu.regler) ? 'lika' : 'ANDRA'}, slut ${JSON.stringify(bas.slut) === JSON.stringify(nu.slut) ? 'lika' : 'ANDRA'}, första avvikande event #${i}`);
  if (i >= 0) { console.error('    baseline:', JSON.stringify(bas.events[i]).slice(0, 200)); console.error('    nu      :', JSON.stringify(nu.events[i]).slice(0, 200)); }
}
console.log(fails ? `\n[golden-variant] ${fails} AVVIKELSE(R)` : '\n[golden-variant] ALLA TRE VARIANTERNA OK');
process.exit(fails ? 1 : 0);

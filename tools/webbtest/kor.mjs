#!/usr/bin/env node
// Webbläsarregression för Maktspelet — se tools/webbtest/README.md.
//   node tools/webbtest/kor.mjs                 → "snabb" (≈ 10 min)
//   node tools/webbtest/kor.mjs full            → alla varianter × med/utan spelledare (≈ 1,5–2 h)
//   node tools/webbtest/kor.mjs karta drift     → valda sviter
//   node tools/webbtest/kor.mjs "spelomgang mellan med normal 3"   → en enskild omgång (citattecken!)
// Startar egen testserver (PORT, default 8799) från detta repo och headless Chrome (debug-port 9222) om de
// inte redan kör. ECO_BASE=http://… kör mot en befintlig server i stället. Utdata: $TMPDIR/eco-webbtest/<tid>/.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const closeAllGamePages = async () => { process.env.ECO_BASE ||= BASE0(); process.env.ECO_CDP ||= `http://127.0.0.1:${process.env.ECO_CDP_PORT || '9222'}`; return (await import('./lib/cdp.mjs')).closeAllGamePages(); };
const BASE0 = () => process.env.ECO_BASE || `http://localhost:${process.env.ECO_PORT || '8799'}`;
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
const PORT = process.env.ECO_PORT || '8799', CDP_PORT = process.env.ECO_CDP_PORT || '9222';
const BASE = process.env.ECO_BASE || `http://localhost:${PORT}`, CDP = `http://127.0.0.1:${CDP_PORT}`;
const OUT = join(tmpdir(), 'eco-webbtest', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
mkdirSync(OUT, { recursive: true });

const PAKET = {
  snabb: ['enhet', 'statisk', 'drift', 'karta', 'flash-coach', 'spelomgang flash utan normal'],
  full: ['enhet', 'statisk', 'drift', 'karta', 'flash-coach',
    'spelomgang flash utan normal', 'spelomgang flash med normal',
    'spelomgang mellan utan normal 99 40', 'spelomgang mellan med normal 99 40',
    'spelomgang skola utan normal 99 50', 'spelomgang skola med tillrunda1 99 50'],
};
const args = process.argv.slice(2);
const sviter = (args.length ? args : ['snabb']).flatMap(a => PAKET[a] || [a]);

const up = async (url, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url)).ok) return true; } catch {} await new Promise(r => setTimeout(r, 300)); } return false; };
const barn = [];
async function startaServer() {
  if (process.env.ECO_BASE) { console.log(`server: använder ${BASE}`); return; }
  if (await up(BASE + '/version', 500)) { console.log(`server: kör redan på ${BASE} (${(await (await fetch(BASE + '/version')).json()).diskCommit})`); return; }
  const p = spawn(process.execPath, ['server/server.js'], { cwd: ROOT, env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
  barn.push(p); if (!(await up(BASE + '/version'))) throw new Error('testservern startade inte');
  console.log(`server: startad på ${BASE} (commit ${(await (await fetch(BASE + '/version')).json()).diskCommit})`);
}
function chromeBin() {
  if (process.env.CHROME) return process.env.CHROME;
  const kand = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
  return kand.find(existsSync);
}
async function startaChrome() {
  if (await up(CDP + '/json/version', 500)) { console.log(`chrome: kör redan (${CDP})`); return; }
  const bin = chromeBin(); if (!bin) throw new Error('hittar ingen Chrome/Chromium — sätt CHROME=/sökväg');
  const prof = mkdtempSync(join(tmpdir(), 'eco-webbtest-chrome-'));
  const p = spawn(bin, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  barn.push(p); if (!(await up(CDP + '/json/version'))) throw new Error('Chrome startade inte');
  console.log(`chrome: headless startad (${bin.split('/').pop()})`);
}
function enhet() {   // befintliga Node-tester i tools/*-test.js
  const tester = readdirSync(join(ROOT, 'tools')).filter(n => n.endsWith('-test.js')); let fel = 0;
  for (const t of tester) { const r = spawnSync(process.execPath, [join('tools', t)], { cwd: ROOT, encoding: 'utf8', timeout: 300000 }); const ok = r.status === 0; if (!ok) fel++; console.log(`  ${ok ? '✓' : '✗'} ${t}`); if (!ok) console.log((r.stdout + r.stderr).split('\n').slice(-8).map(l => '      ' + l).join('\n')); }
  console.log(fel ? `✗ ENHET ${fel}/${tester.length} röda` : `✓ ENHET ${tester.length}/${tester.length} gröna`); return fel ? 1 : 0;
}
const kor = (fil, argv) => new Promise(res => {
  const p = spawn(process.execPath, [join(HERE, 'sviter', fil + '.mjs'), ...argv], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ECO_BASE: BASE, ECO_CDP: CDP, ECO_OUT: OUT, ECO_ROOT: ROOT } });
  p.on('exit', c => res(c ?? 1));
});

const resultat = [];
try {
  if (sviter.some(s => s !== 'enhet' && s !== 'statisk')) { await startaServer(); await startaChrome(); }
  for (const s of sviter) {
    const [namn, ...argv] = s.split(/\s+/); const t0 = Date.now();
    console.log(`\n━━ ${s} ━━`);
    const kod = namn === 'enhet' ? enhet() : existsSync(join(HERE, 'sviter', namn + '.mjs')) ? await kor(namn, argv) : (console.log(`  okänd svit "${namn}"`), 1);
    resultat.push({ s, ok: kod === 0, min: ((Date.now() - t0) / 60000).toFixed(1) });
    const kvar = await closeAllGamePages(); if (kvar) console.log(`  (städade ${kvar} kvarlämnade fönster)`);
  }
} catch (e) { console.error('AVBRUTET:', e.message); resultat.push({ s: 'uppstart', ok: false, min: '0' }); }
finally { for (const p of barn) try { p.kill(); } catch {} }
console.log('\n━━ SAMMANFATTNING ━━');
for (const r of resultat) console.log(`  ${r.ok ? '✓' : '✗'} ${r.s.padEnd(42)} ${r.min} min`);
console.log(`  utdata (skärmdumpar/JSON): ${OUT}`);
process.exit(resultat.every(r => r.ok) ? 0 : 1);

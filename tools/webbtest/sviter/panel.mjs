// PANEL: spelledarpanelen (spelledare.html) laddar utan fel, flikarna SPELLEDARE / SKOLA / RIGG går att byta,
// VERSION-kortet finns, och varje kommando panelen kan skicka (net.gmcmd({ cmd: '…' })) har en hanterare i
// server/server.js. Panelen hålls öppen medan en spelare startar Flash och spelar år 1 → fångar fel som bara
// uppstår när panelen tar emot riktiga spelhändelser. Skärmdump per flik. ≈ 2 min.
import { openTab, openWithScript, BASE, OUT as OUTENV, delay, gmcmd, serverState } from '../lib/cdp.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const ROOT = process.env.ECO_ROOT || join(new URL('.', import.meta.url).pathname, '..', '..', '..');
const DIR = OUTENV || tmpdir() + '/eco-webbtest'; mkdirSync(DIR, { recursive: true });
const fel = []; const check = (ok, txt) => { console.log(`  ${ok ? '✓' : '✗'} ${txt}`); if (!ok) fel.push(txt); };

// 1) statiskt: panelens kommandon ↔ serverns case-grenar
const html = readFileSync(join(ROOT, 'spelledare.html'), 'utf8'), srv = readFileSync(join(ROOT, 'server/server.js'), 'utf8');
const cmds = [...new Set([...html.matchAll(/cmd:\s*'([A-Za-z_]+)'/g)].map(m => m[1]))];
const saknas = cmds.filter(c => !srv.includes(`case '${c}'`));
check(!saknas.length, `${cmds.length} panelkommandon har serverhanterare${saknas.length ? ' — SAKNAS: ' + saknas.join(', ') : ''}`);

// 2) i webbläsaren
await gmcmd('tilllobby'); await delay(800); await gmcmd('variant', { val: 'flash' }); await gmcmd('spelledare', { on: false }); await delay(400);
const G = await openTab(`${BASE}/spelledare.html`, 'G-panel', { w: 1280, h: 900 }); await delay(3500);
const flikar = await G.ev(`JSON.stringify([...document.querySelectorAll('.tabs button')].map(b => b.dataset.go))`);
check(flikar === JSON.stringify(['spelledare', 'skola', 'rigg']), `flikar: ${flikar}`);
for (const f of ['skola', 'rigg', 'spelledare']) {
  const r = await G.ev(`(() => { const b = document.querySelector('.tabs button[data-go="${f}"]'); b.click();
    return JSON.stringify({ sel: b.classList.contains('sel'), synligaKnappar: [...document.querySelectorAll('button')].filter(x => x.offsetParent !== null).length }); })()`);
  await delay(600); await G.shot(`${DIR}/panel-${f}.png`);
  const o = JSON.parse(r); check(o.sel && o.synligaKnappar > 0, `flik ${f.toUpperCase()}: vald, ${o.synligaKnappar} synliga knappar`);
}
check(await G.ev(`!!document.getElementById('versioncard')`), 'VERSION-kortet finns i panelen');
// 3) panelen under riktigt spel (Flash år 1)
const AP = readFileSync(new URL('../lib/autospelare.js', import.meta.url), 'utf8');
const A = await openWithScript(`${BASE}/spel.html?online=1&lag=aker`, 'A-aker', `window.__APCFG=${JSON.stringify({ player: true, buildsPerRound: 1 })};\n${AP}`);
await delay(5000); await A.ev(`document.getElementById('btn-start')?.click()`);
let r2 = false; for (let i = 0; i < 60 && !r2; i++) { await delay(2500); if (await A.ev(`!!document.getElementById('ov-trailer')?.classList.contains('open')`)) await gmcmd('trailerSkip'); r2 = (await serverState())?.state?.round >= 2; }
check(r2, 'spelet nådde år 2 med panelen öppen');
const status = await G.ev(`document.body.innerText.match(/(VARIANT|FAS|ÅR)[^\\n]{0,40}/g)?.slice(0, 6).join(' · ') || ''`);
console.log(`  panelens statusrad: ${status}`);
await G.shot(`${DIR}/panel-under-spel.png`);
for (const t of [G, A]) { const e = t.realErrors(); check(!e.runtime.length && !e.consoleErr.length && !e.http.length && !e.timeouts.length, `${t.label}: inga JS-/console-/HTTP-fel (${e.runtime.length}/${e.consoleErr.length}/${e.http.length})${e.runtime[0] ? ' — ' + e.runtime[0] : ''}`); }
await gmcmd('tilllobby'); await G.close(); await A.close();
console.log(fel.length ? '✗ PANEL FEL' : '✓ PANEL OK'); process.exit(fel.length ? 1 : 0);

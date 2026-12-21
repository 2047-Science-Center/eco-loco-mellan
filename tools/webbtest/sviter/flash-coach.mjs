// FLASH-COACH: Flash har inget övningsår — i stället kort intro (kontrollrum → Centralmaktens meddelande) och
// kontextuella coachrutor ovanpå riktiga år 1: "Bygg en byggnad" → (eget bygge) "Du tjänar +N / år" →
// "Men öns hälsa −X" → (~10 s) "Byt". Spelaren A (Åker) väntar 25 s innan AVSLUTA ÅR, som en människa.
// Kräver: alla fyra rutor i ordning, intro visat, år 2 nås, inga JS-/HTTP-fel. Skärmdump per ny ruta. ~2 min.
import { openTab, BASE, OUT as OUTENV, delay, gm, benign } from '../lib/cdp.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const OUT = (OUTENV || (await import('node:os')).tmpdir() + '/eco-webbtest') + '/'; mkdirSync(OUT, { recursive: true });
const AP = readFileSync(new URL('../lib/autospelare.js', import.meta.url), 'utf8');
const REC = `(function(){ if (window.__REC_ON) return; window.__REC_ON = true; const R = window.__REC = []; const t0 = Date.now(); let last = '';
  setInterval(() => { try {
    const $ = id => document.getElementById(id);
    const tb = $('tutbox'), intro = $('ov-intro');
    const coach = tb && tb.style.display !== 'none' && tb.style.display !== '' ? ($('tut-txt').innerText || '').replace(/\\s+/g, ' ').trim() : '';
    const it = intro && intro.classList.contains('open') ? (intro.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 90) : '';
    const hl = document.querySelectorAll('.coach-hl').length;
    const key = 'C:' + coach + '|I:' + it + '|R:' + (($('roundnum') || {}).textContent || '') + '|E:' + ((window.__AP && window.__AP.seen && window.__AP.seen['avsluta-ar']) ? 1 : 0);
    if (key !== last) { last = key; R.push({ t: ((Date.now() - t0) / 1000).toFixed(1), coach, intro: it, markerade: hl, runda: ($('roundnum') || {}).textContent || '' }); }
  } catch (e) { R.push({ fel: e.message }); } }, 150); })();`;

await gm({ type: 'gmcmd', cmd: 'tilllobby' }); await delay(1000);
await gm({ type: 'gmcmd', cmd: 'variant', val: 'flash' });
await gm({ type: 'gmcmd', cmd: 'spelledare', on: false }); await delay(400);
const A = await openTab(null, 'A-aker');
await A.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `window.__APCFG=${JSON.stringify({ player: true, buildsPerRound: 1, endAfterMs: 25000 })};\n${AP}\n${REC}` });
await A.cmd('Page.navigate', { url: `${BASE}/spel.html?online=1&lag=aker` });
await delay(5000);
await A.ev(`document.getElementById('btn-start')?.click()`);
let shots = 0, seenKeys = new Set(), r2 = false; const t0 = Date.now();
while (Date.now() - t0 < 6 * 60000) {
  await delay(700);
  if (await A.ev(`!!document.getElementById('ov-trailer')?.classList.contains('open')`)) { await delay(3000); await gm({ type: 'gmcmd', cmd: 'trailerSkip' }); }
  const rec = JSON.parse(await A.ev('JSON.stringify(window.__REC||[])') || '[]');
  for (const r of rec) { const k = r.coach || r.intro; if (k && !seenKeys.has(k)) { seenKeys.add(k); await A.shot(`${OUT}flash-coach-${String(++shots).padStart(2, '0')}.png`); } }
  const rn = await A.ev(`document.getElementById('roundnum')?.textContent||''`);
  if (rn === '2') { r2 = true; break; }
}
const rec = JSON.parse(await A.ev('JSON.stringify(window.__REC||[])') || '[]');
const coachTexts = [...new Set(rec.map(r => r.coach).filter(Boolean))];
const introTexts = [...new Set(rec.map(r => r.intro).filter(Boolean))];
console.log('INTRO-rutor:'); introTexts.forEach(x => console.log('  ·', x));
console.log('COACH-rutor (i ordning):'); rec.filter(r => r.coach).forEach(r => console.log(`  ${r.t}s  år ${r.runda}  "${r.coach}"  (markerade element: ${r.markerade})`));
const want = [/Bygg en byggnad/i, /Du tjänar/i, /öns hälsa/i, /byt/i];
const missing = want.filter(re => !coachTexts.some(t => re.test(t)));
console.log(missing.length ? `✗ SAKNAS: ${missing.join(', ')}` : '✓ alla fyra coachrutor visades i år 1');
console.log(`nådde år 2: ${r2} · runtime-fel ${A.errors.length} · console.error ${A.consoleErr.length} · HTTP-fel ${A.net.filter(x => !benign(x)).length}`);
[...new Set(A.errors)].slice(0, 5).forEach(e => console.log('  RUNTIME', e));
writeFileSync(`${OUT}flash-coach.json`, JSON.stringify({ rec, coachTexts, introTexts, missing: missing.map(String), r2, errors: A.errors, net: A.net }, null, 1));
const order = want.map(re => rec.findIndex(r => r.coach && re.test(r.coach)));
const iOrdning = order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1]));
const http = A.net.filter(x => !benign(x));
const ok = !missing.length && iOrdning && introTexts.length > 0 && r2 && !A.errors.length && !http.length;
console.log(`intro visat: ${introTexts.length > 0} · rutorna i rätt ordning: ${iOrdning}`);
console.log(ok ? '✓ FLASH-COACH OK' : '✗ FLASH-COACH FEL');
await A.close(); process.exit(ok ? 0 : 1);

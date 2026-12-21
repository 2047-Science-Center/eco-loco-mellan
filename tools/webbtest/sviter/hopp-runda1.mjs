// Flash: spelledarens "Direkt till år 1" från attract, lobbyn och MITT I introt → skärmarna visar år 1, ingen svart täckning kvar (Klara 2026-12-21).
import { openTab, BASE, delay, gmcmd, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const ver = async () => (await fetch(BASE + '/version')).json();
const T = [];
const tackt = t => t.ev(`(()=>{const o=document.getElementById('ov-intro');return o.classList.contains('open')&&getComputedStyle(o).opacity!=='0'})()`);
async function fall(namn, forbered) {
  await gmcmd('tilllobby'); await delay(800);
  await gmcmd('variant', { val: 'flash' }); await delay(300);
  await forbered();
  await gmcmd('tillrunda1'); await delay(5000);
  const v = await ver();
  ok(v.started && v.runningVariant === 'flash', `${namn}: servern kör Flash år 1`);
  for (const t of T) ok(!(await tackt(t)) && /ÅR 1/.test(await t.ev('document.body.innerText')), `${namn}: ${t.label} visar år 1, ingen svart täckning`);
  if (OUT) await T[0].shot(`${OUT}/hopp-${namn}.png`);
}
try {
  for (const l of ['aker', 'skog']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
  await delay(2500);
  await fall('från attract', async () => { await gmcmd('tillattract'); await delay(3000); });
  await fall('från lobbyn', async () => { await delay(1000); });
  await fall('mitt i introt', async () => { await gmcmd('startspel'); await delay(5000); });
  for (const t of T) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime.join()}`); }
} finally { await gmcmd('tilllobby').catch(() => {}); for (const t of T) await t.close().catch(() => {}); }
process.exit(fel ? 1 : 0);

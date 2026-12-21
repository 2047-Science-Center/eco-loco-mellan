// De åtta nya besluten i Flash: varje ruta öppnas på alla fyra skärmar med bild, går att rösta på och ger resultat.
import { spawn } from 'node:child_process';
const PORT = +(process.env.ECO_PORT || 8850) + 2; process.env.ECO_BASE = `http://localhost:${PORT}`;
const srv = spawn('node', ['tools/webbtest/lib/server-flash8.mjs'], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: 'ignore' });
const { openTab, BASE, delay, gmcmd, serverState, OUT } = await import('../lib/cdp.mjs'); await delay(1500);
const ANTAL = process.env.BARA ? 1 : 8; let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const st = async () => (await serverState()).state, T = [], sedda = new Set();
try {
  await gmcmd('variant', { val: 'flash' });
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l)); await delay(3000); await gmcmd('tillrunda1');
  const slut = Date.now() + 840000; let ar = 0, avgjort = 1;
  while (Date.now() < slut && sedda.size < ANTAL) {
    const s = await st(); if (s?.over) break;
    if (s && s.round !== ar && avgjort === s.round && !s.orad) { ar = s.round; await delay(4000); await T[0].ev(`document.querySelector('#cards .card[data-tier="${s.oh > 30 ? 'smutsig' : 'gron'}"] .kop')?.click()`); await delay(800); for (const t of T) await t.ev(`document.getElementById('btn-end').click()`); }
    if (s?.proposal?.resolved && !s.orad) avgjort = s.round;   // rådet klart → året börjar
    const p = s?.proposal, id = p && !p.resolved ? (p.dilemmaId || p.event?.id) : null;
    if (id) {
      const ny = !sedda.has(id); sedda.add(id); const t0 = Date.now(); let uppe = false;
      while (!uppe && Date.now() - t0 < 45000) { uppe = (await Promise.all(T.map(t => t.ev(`!!document.querySelector('#ov-dilemma.open .dchoice')`)))).every(Boolean); if (!uppe) await delay(500); }
      if (ny) console.log(`    ${id}: rutan uppe efter ${((Date.now() - t0) / 1000).toFixed(1)} s · öppet: ${await T[0].ev(`[...document.querySelectorAll('.overlay.open')].map(x=>x.id).join()`)}`); await delay(3500);
      const r = await Promise.all(T.map(t => t.ev(`(()=>{const o=document.querySelector('#ov-dilemma.open, #ov-vote.open'); if(!o) return 'ingen ruta'; const im=o.querySelector('img'); return (im&&im.naturalWidth>0&&im.offsetParent?'bild ok':'BILD SAKNAS')+' · '+o.innerText.replace(/\\s+/g,' ').slice(0,60)})()`)));
      if (ny) ok(r.every(x => x.startsWith('bild ok')), `${id}: ${r[0]}`); if (OUT && ny) await T[0].shot(`${OUT}/${id}.png`);
      for (const [i, t] of T.entries()) await t.ev(`(()=>{const d=document.querySelectorAll('#ov-dilemma.open .dchoice'); if(d.length) { d[${i % 4 === 3 ? 1 : 0}].click(); return } document.getElementById('btn-ja').click()})()`);
      let klar = false; for (let i = 0; i < 80 && !klar; i++) { const q = (await st())?.proposal; klar = !q || q.resolved; await delay(250); } if (ny || !klar) ok(klar, `${id}: avgjort`);
    }
    await delay(300);
  }
  ok(sedda.size === ANTAL, `${sedda.size} av ${ANTAL} beslut sedda`);
  const s = await st(); ok(!s.dilemmaKatalog.some(d => sedda.has(d.id)) && !s.rostKatalog.some(d => sedda.has(d.id)), 'spelledarens listor är oförändrade');
  for (const t of T) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime[0] || ''}`); }
} finally { for (const t of T) await t.close().catch(() => {}); srv.kill(); }
process.exit(fel ? 1 : 0);

// Alla åtta paneldilemman i Mellan och Skola: ligger rutan och resultatet ovanpå ön (kontrollrummet aldrig tänt)?
import { spawn } from 'node:child_process';
const V = process.argv[2], PORT = 8854; process.env.ECO_BASE = `http://localhost:${PORT}`;
const srv = spawn('node', ['tools/webbtest/lib/server-ovanpa.mjs'], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: 'ignore' });
const { openTab, BASE, delay, gmcmd, OUT } = await import('../lib/cdp.mjs'); const { GM_PANEL } = await import('../../../spec/config/gm-panel.js'); await delay(1500);
const T = []; let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const snap = async t => JSON.parse(await t.ev(`JSON.stringify({rum:document.getElementById('room-bg').classList.contains('on'),op:+getComputedStyle(document.getElementById('room-bg')).opacity,opp:[...document.querySelectorAll('.overlay.open')].map(x=>x.id)})`));
try {
  await gmcmd('variant', { val: V }); await gmcmd('gm', { on: true });
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
  await delay(3000); await gmcmd('tillrunda1'); await delay(9000);
  for (const { id, kind } of GM_PANEL) {
    let ruta = 0, res = 0, rum = 0, rostat = false; const t0 = Date.now(); await gmcmd('gmDecision', { id, kind });
    while (Date.now() - t0 < 24000) {
      const S = await Promise.all(T.map(snap));
      if (S.every(s => s.opp.includes('ov-dilemma'))) ruta = 1;
      if (S.some(s => s.opp.includes('ov-result'))) res = 1;
      if (S.some(s => s.rum || s.op > 0.02)) rum = 1;
      if (ruta && !rostat && Date.now() - t0 > 8500) {
        if (OUT && id === 'overgiven_industri') await T[0].shot(`${OUT}/ruta-${V}.png`);
        rostat = true; for (const t of T) await t.ev(`document.querySelector('#ov-dilemma.open .dchoice')?.click()`);
      }
      await delay(250);
    }
    ok(ruta && !rum && (res || kind === 'event'), `${V} ${id}: ruta ${ruta ? 'visad på alla fyra' : 'SAKNAS'} · resultat ${kind === 'event' ? 'i samma ruta' : res ? 'visat' : 'SAKNAS'} · kontrollrum ${rum ? 'TÄNT' : 'aldrig tänt'}`);
  }
} finally { srv.kill(); for (const t of T) await t.close().catch(() => {}); }
process.exit(fel ? 1 : 0);

// "Ön står inför kollaps" visas bara partiets första kris, även på en skärm som laddats om. Glöden tänds båda gångerna.
import { spawn } from 'node:child_process';
const PORT = +(process.env.ECO_PORT || 8850) + 3; process.env.ECO_BASE = `http://localhost:${PORT}`;
const srv = spawn('node', ['tools/webbtest/lib/server-kris.mjs'], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: 'ignore' });
const { openTab, BASE, delay, gmcmd, serverState } = await import('../lib/cdp.mjs'); await delay(1500);
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const st = async () => { for (;;) { const r = await serverState().catch(() => null); if (r?.state) return r.state; } }, T = [];
const sett = { 1: [0, 0], 2: [0, 0], 3: [0, 0] }, glod = {};
try {
  await gmcmd('variant', { val: 'mellan' });
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
  await delay(3000); await gmcmd('tillrunda1'); await delay(8000);
  const kolla = async ar => {
    for (const i of [0, 1]) if (await T[i].ev(`document.getElementById('ov-event').classList.contains('open') && /kollaps/i.test(document.getElementById('event-rubrik').textContent)`)) sett[ar][i] = 1;
    glod[ar] ||= await T[0].ev(`document.getElementById('krisglow').classList.contains('on')`);
  };
  for (let ar = 1; ar <= 3; ar++) {
    if (ar === 3) { await T[1].ev('location.reload()').catch(() => {}); await delay(5000); }
    glod[ar] = false; for (const t of T) await t.ev(`document.getElementById('btn-end').click()`);
    const t0 = Date.now(); let s;
    do { await kolla(ar); s = await st(); if (s.round === ar) await gmcmd('award_next'); await delay(300); } while (Date.now() - t0 < 110000 && !(s.round > ar && !s.orad && Date.now() - t0 > 60000));
    await kolla(ar); console.log(`    bokslut ${ar}: nu år ${s.round}, hälsa ${s.oh}, kriser ${s.krisAntal || 0}, ruta ${sett[ar]}, glöd ${glod[ar]}`);
  }
  ok(sett[1][0] && sett[1][1], 'första krisen: rutan visas'); ok((await st()).krisAntal === 2, 'två kriser i partiet');
  ok(!sett[3][0], 'andra krisen: ingen ruta'); ok(!sett[3][1], 'andra krisen: ingen ruta på skärmen som laddats om'); ok(glod[3], 'andra krisen: glöden tänds');
  for (const t of T) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime[0] || ''}`); }
} finally { for (const t of T) await t.close().catch(() => {}); srv.kill(); }
process.exit(fel ? 1 : 0);

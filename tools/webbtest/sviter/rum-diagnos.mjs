// Tänds det mörka kontrollrummet när SPELLEDAREN startar ett dilemma/erbjudande mitt under bygget? (Mellan)
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const T = [];
const snap = async t => JSON.parse(await t.ev(`JSON.stringify({rum:document.getElementById('room-bg').classList.contains('on'),gm:document.getElementById('ov-dilemma').classList.contains('gm'),opp:[...document.querySelectorAll('.overlay.open')].map(x=>x.id)})`).catch(() => '{"rum":false,"opp":["(laddar)"]}'));
async function folj(namn, ms, ladda) {
  const sist = {}, rum = {}, sedd = {}; let rostat = false, laddat = false; const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const nu = Date.now() - t0;
    for (const i of [0, 3]) { const s = await snap(T[i]), j = JSON.stringify(s); if (j !== sist[i]) { console.log(`    ${namn} ${T[i].label} ${(nu / 1000).toFixed(1)}s ${j}`); sist[i] = j; } if (s.rum && !rum[i]) { rum[i] = true; if (OUT) await T[i].shot(`${OUT}/rum-${namn}-${T[i].label}.png`); } if (s.opp.includes('ov-dilemma') || s.opp.includes('ov-vote')) sedd[i] = true; }
    if (ladda && !laddat && nu > 6000) { laddat = true; await T[3].ev('location.reload()').catch(() => {}); }
    if (!rostat && nu > 13000) { rostat = true; for (const t of T) await t.ev(`(document.querySelector('#ov-dilemma.open .dchoice')||document.querySelector('#ov-vote.open #btn-ja'))?.click()`).catch(() => {}); }
    await delay(200);
  }
  ok(sedd[0] && sedd[3], `${namn}: rutan syntes`);
  ok(!rum[0], `${namn}: kontrollrummet aldrig tänt`);
  ok(!rum[3], `${namn}: kontrollrummet aldrig tänt${ladda ? ' på bänken som laddades om' : ' (bänk 4)'}`);
}
try {
  await gmcmd('tilllobby'); await gmcmd('variant', { val: 'mellan' }); await gmcmd('gm', { on: true }); await delay(500);
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l)); await delay(3000); await gmcmd('tillrunda1'); await delay(9000);
  const st = (await serverState()).state, d = st.dilemmaKatalog.map(x => x.id), r = st.rostKatalog.map(x => x.id);
  await gmcmd('gmDecision', { id: d[0], kind: 'dilemma' }); await folj(d[0], 38000);
  await gmcmd('gmDecision', { id: d[1], kind: 'dilemma' }); await folj(d[1] + '-omladdad', 38000, true);
  await gmcmd('gmDecision', { id: r[0], kind: 'event' }); await folj(r[0] + '-omladdad', 38000, true);
} finally { await gmcmd('gm', { on: false }).catch(() => {}); for (const t of T) await t.close().catch(() => {}); }
process.exit(fel ? 1 : 0);

// Bilder på spelledarpanelen i båda lägena. Panelen matas med samma händelser som servern skickar, i ett riktigt pågående parti.
import { openTab, BASE, delay, gmcmd } from '../lib/cdp.mjs';
const U = process.env.CM_UT; const T = [];
const v = async (P, id, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await P.ev(`document.querySelector('#nu-rad').dataset.moment`) === id) return true; await delay(150); } console.log('  ✗ nådde inte', id); return false; };
try {
  for (const pa of [false, true]) { const n = pa ? 'pa' : 'av';
    await gmcmd('tilllobby'); await delay(800); await gmcmd('variant', { val: 'mellan' }); await gmcmd('spelledare', { on: true }); await gmcmd('rostAuto', { on: pa });
    const A = await openTab(`${BASE}/spel.html?online=1&lag=aker`, 'A'), P = await openTab(`${BASE}/spelledare.html`, 'P', { w: 1280, h: 720 }); T.push(A, P); await delay(3000);
    await gmcmd('tillrunda1'); await delay(4000);
    await gmcmd('dilemma', { id: 'markkonflikt' }); if (await v(P, 'dilemma')) { await delay(400); await P.shot(`${U}${n}-dilemma.png`); }
    await v(P, 'bygge', 90000); await A.ev(`document.getElementById('btn-end').click()`);
    if (await v(P, 'radet_samlas', 150000)) { await delay(500); await P.shot(`${U}${n}-radet.png`); }
    await gmcmd('award_next'); await delay(900); await P.shot(`${U}${n}-pris.png`); console.log(n, await P.ev(`document.querySelector('#nu-rad').innerText`));
    await A.close(); await P.close();
  }
} finally { for (const t of T) await t.close().catch(() => {}); }
process.exit(0);

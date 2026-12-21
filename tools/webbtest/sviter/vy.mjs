import { openTab, BASE, delay, gmcmd } from '../lib/cdp.mjs';
const U = (process.env.ECO_OUT || '/tmp') + '/', T = []; // skärmdumpar hamnar i ECO_OUT
try {
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
  const P = await openTab(`${BASE}/spelledare.html`, 'pult'); T.push(P); await delay(3000);
  await gmcmd('variant', { val: 'mellan' }); await delay(500); await gmcmd('tillrunda1'); await delay(6000);
  await P.shot(U + 'panel-nu-mellan.png');
  await gmcmd('tilllobby'); await delay(1500); await gmcmd('variant', { val: 'flash' }); await delay(3500);
  await P.shot(U + 'panel-nu-flash.png');
  await P.ev(`document.getElementById('obemannat-btn').click();document.getElementById('obemannat-btn').click()`); await delay(2500);
  await P.shot(U + 'panel-nu-last.png');
  console.log('JS-fel', JSON.stringify(P.realErrors().runtime));
} finally { for (const t of T) await t.close().catch(() => {}); }
process.exit(0);

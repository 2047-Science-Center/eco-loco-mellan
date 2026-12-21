import { openTab, BASE, delay } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const P = await openTab(`${BASE}/spelledare.html`, 'pult', { w: 1920, h: 1080 });
try {
  await P.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await P.ev(`localStorage.setItem('eco-pult-last','1');location.reload()`); await delay(2500);
  const last = () => P.ev(`!!document.getElementById('pult-las')`), T = (type, pts) => P.cmd('Input.dispatchTouchEvent', { type, touchPoints: pts });
  ok(await last(), 'låst');
  await T('touchStart', [{ x: 40, y: 40 }]); await delay(4300); ok(await last(), 'finger 4,3 s: låst'); await T('touchEnd', []); await delay(1500); ok(await last(), 'släppt för tidigt: låst');
  await T('touchStart', [{ x: 40, y: 40 }]); for (let i = 0; i < 10; i++) { await delay(520); await T('touchMove', [{ x: 40 + i % 3, y: 42 }]); } ok(!(await last()), 'finger 5 s med små darrningar: upplåst'); await T('touchEnd', []);
  await delay(500); ok(await P.ev(`getComputedStyle([...document.body.children].find(x=>x.querySelector&&x.querySelector('#kx-yes'))).display`) === 'none', 'rutan "Avsluta programmet?" öppnas inte');
} finally { await P.close(); }
process.exit(fel ? 1 : 0);

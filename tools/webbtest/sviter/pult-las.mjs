// Obemannad Flash: knappen → Flash vald + låst pult (startskärm bara om inget parti pågår, Klara 2026-12-21); hörnet 5 s låser upp. Riktiga pekhändelser.
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const T = []; const ver = async () => (await fetch(BASE + '/version')).json();
const mus = (t, type, x, y) => t.cmd('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
const klick = async (t, sel) => { const r = JSON.parse(await t.ev(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`)); await mus(t, 'mousePressed', ...r); await mus(t, 'mouseReleased', ...r); await delay(350); };
const last = t => t.ev(`!!document.getElementById('pult-las')`);
const hall = async (t, x, y, ms) => { await mus(t, 'mousePressed', x, y); await delay(ms); const l = await last(t); await mus(t, 'mouseReleased', x, y); await delay(300); return l; };
try {
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
  const P = await openTab(`${BASE}/spelledare.html`, 'pult', { w: 1280, h: 720 }); T.push(P); await delay(2500);
  await gmcmd('variant', { val: 'mellan' }); await delay(500);
  ok(await P.ev(`document.getElementById('obemannat-btn').hidden`), 'knappen syns inte när Mellan är vald');
  await gmcmd('tillrunda1'); await delay(4000);
  await klick(P, '[data-variant=flash]');
  ok(!(await P.ev(`document.getElementById('obemannat-btn').hidden`)), 'knappen syns när Flash är vald');
  const spill = await P.ev(`(()=>{const k=document.getElementById('k-start');return k.scrollHeight-k.clientHeight})()`); ok(spill <= 0, `kortet Starta rymmer knappen (spill ${spill})`);
  if (OUT) await P.shot(`${OUT}/pult-knapp.png`);
  await klick(P, '#obemannat-btn'); ok(!(await last(P)) && (await ver()).started, 'ett tryck: inget händer, pågående parti rullar');
  await klick(P, '#obemannat-btn'); await delay(1500);
  const v = await ver(); ok(await last(P), 'två tryck: pulten är låst');
  ok(v.selectedVariant === 'flash' && v.started && v.runningVariant === 'mellan', `låset avbryter inte partiet: vald ${v.selectedVariant}, kör ${v.runningVariant}, startat ${v.started}`);
  await gmcmd('tilllobby'); await delay(1500);
  const at = await Promise.all(T.slice(0, 4).map(t => t.ev(`[...document.querySelectorAll('.overlay.open,.open')].map(x=>x.id).join()`))); console.log('    bänkarna visar:', at.join(' | '));
  if (OUT) { await P.shot(`${OUT}/pult-last.png`); await T[0].shot(`${OUT}/bank.png`); }
  const fore = JSON.stringify((await ver()).selectedVariant);
  for (const [x, y] of [[200, 300], [640, 360], [60, 250], [1200, 30], [900, 600]]) { await mus(P, 'mousePressed', x, y); await mus(P, 'mouseReleased', x, y); }
  for (const key of ['Tab', 'Enter', ' ', 'Escape']) { await P.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key }); await P.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key }); }
  ok(await last(P) && JSON.stringify((await ver()).selectedVariant) === fore && !(await ver()).started, 'tryck och tangenter på låst skärm gör ingenting');
  ok(await hall(P, 30, 30, 4400), 'hörnet i 4,4 s: fortfarande låst');
  ok(!(await P.ev(`[...document.querySelectorAll('button')].some(b=>b.id==='kx-yes'&&b.closest('div[style*="flex"]')&&getComputedStyle(b.parentElement.parentElement).display!=='none')`)), 'rutan "Avsluta programmet?" kommer inte fram på låst skärm');
  ok(await hall(P, 640, 360, 5600), 'mitten i 5,6 s: fortfarande låst');
  await mus(P, 'mousePressed', 30, 30); await delay(1500); await mus(P, 'mouseMoved', 400, 400); await delay(4500); ok(await last(P), 'glider fingret ur hörnet: fortfarande låst'); await mus(P, 'mouseReleased', 400, 400);
  await P.ev('location.reload()'); await delay(2500); ok(await last(P), 'omladdad sida: fortfarande låst');
  await gmcmd('variant', { val: 'mellan' }); await delay(4500); ok((await ver()).selectedVariant === 'flash', 'Mellan vald (som efter omstart av servern): låset väljer Flash igen');
  // besökare startar Flash medan pulten är låst
  await gmcmd('tillrunda1'); await delay(4500); const s1 = await ver(); ok(s1.started && s1.runningVariant === 'flash', 'ett parti Flash går medan pulten är låst');
  ok(!(await hall(P, 30, 30, 5300)), 'hörnet i 5 s: låset släpper'); const s2 = await ver();
  ok(s2.started && s2.runningVariant === 'flash', 'partiet rullar vidare efter upplåsning');
  await delay(500); if (OUT) await P.shot(`${OUT}/pult-upplast.png`);
  await klick(P, '[data-go=rigg]'); ok(await P.ev(`document.querySelector('[data-view=rigg]').classList.contains('sel')`), 'pulten går att använda igen');
  await P.ev('location.reload()'); await delay(2000); ok(!(await last(P)), 'omladdad efter upplåsning: inte låst');
  // BARA EN PULT (Klara 2026-12-21): en ny pult-flik stänger av den gamla, så en glömd låst flik inte kan välja Flash igen
  await gmcmd('tilllobby'); await delay(1000);
  await klick(P, '[data-variant=flash]'); await klick(P, '#obemannat-btn'); await klick(P, '#obemannat-btn'); await delay(800);
  ok(await last(P), 'gamla pulten låst igen');
  const P2 = await openTab(`${BASE}/spelledare.html`, 'pult2', { w: 1280, h: 720 }); T.push(P2); await delay(2500);
  ok(await P.ev(`!!document.getElementById('pult-ensam')`), 'ny pult öppnad: den gamla visar "öppen i ett annat fönster"');
  ok(await last(P2), 'nya pulten är låst (låset är sparat i webbläsaren)');
  ok(!(await hall(P2, 30, 30, 5300)), 'nya pulten låses upp med hörnet');
  await klick(P2, '[data-variant=mellan]'); await delay(4500);
  ok((await ver()).selectedVariant === 'mellan', 'Mellan står kvar: den gamla låsta fliken väljer inte Flash igen');
  for (const t of T) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime.join()}`); }
} finally { for (const t of T) await t.close().catch(() => {}); }
process.exit(fel ? 1 : 0);

// SISTA CHANSEN: ön på 0 mitt i året → rutan efter händelsen, raden resten av året, oförändrad regel vid årets slut. Egen testserver (ECO_PORT+1).
import { spawn } from 'node:child_process';
const PORT = +(process.env.ECO_PORT || 8850) + 1; process.env.ECO_BASE = `http://localhost:${PORT}`;
const srv = spawn('node', ['tools/webbtest/lib/server-noll.mjs'], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: ['ignore', 'pipe', 'ignore'] }); let logg = ''; srv.stdout.on('data', d => logg += d);
const rod = () => (logg.match(/on_pa_noll","ljus":"rod/g) || []).length, av = () => (logg.match(/on_pa_noll","ljus":"av/g) || []).length;
const { openTab, BASE, delay, gmcmd, serverState, OUT } = await import('../lib/cdp.mjs'); await delay(1500);
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const vanta = async (f, s) => { for (let i = 0; i < s * 10; i++) { if (await f()) return true; await delay(100); } return false; };
const st = async () => (await serverState()).state, T = [];
const klass = (t, id, k) => t.ev(`document.getElementById('${id}').classList.contains('${k}')`);
const alla = async (id, k) => (await Promise.all(T.map(t => klass(t, id, k)))).every(Boolean), ingen = async (id, k) => !(await Promise.all(T.map(t => klass(t, id, k)))).some(Boolean);
const tryck = id => Promise.all(T.map(t => t.ev(`document.getElementById('${id}').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`)));
const tid = () => T[0].ev(`document.getElementById('timertxt').textContent`);
const ny = async v => { await gmcmd('tilllobby'); await delay(2500); await gmcmd('variant', { val: v }); await delay(400); await gmcmd('tillrunda1'); await vanta(async () => (await st())?.round === 1, 8); };
const tillRuta = async () => { await delay(4000); await gmcmd('gmEvent', { id: 'test' }); await vanta(() => alla('ov-event', 'open'), 8); const krock = !(await ingen('ov-noll', 'open')); await delay(3600); await tryck('ov-event'); return !krock && await vanta(() => alla('ov-noll', 'open'), 5) && await ingen('ov-event', 'open'); };
try {
  for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l)); await delay(4000);
  await ny('mellan'); await delay(3000); ok(await ingen('ohsista', 'on') && await ingen('ov-noll', 'open'), 'öhälsa 2: varken ruta eller rad');
  ok(await tillRuta(), 'händelsen först, sedan rutan på alla fyra'); ok((await st()).oh === 0, 'ön är på 0');
  const a = await tid(); await delay(2000); ok(await tid() === a, `klockan står still (${a})`); if (OUT) await T[0].shot(`${OUT}/ruta.png`);
  await tryck('ov-noll'); await delay(200); await delay(1500); await tryck('ov-noll');
  ok(await vanta(() => ingen('ov-noll', 'open'), 3), 'rutan stängs när alla tryckt'); ok(await alla('ohsista', 'on'), 'raden syns på alla'); if (OUT) await T[0].shot(`${OUT}/rad.png`);
  const b = await tid(); await delay(3000); ok(await tid() !== b, 'klockan går igen'); ok(await ingen('ov-noll', 'open'), 'rutan kommer inte igen samma år');
  await T[1].ev('location.reload()'); await delay(4000); ok(await klass(T[1], 'ohsista', 'on') && !await klass(T[1], 'ov-noll', 'open'), 'omladdad skärm: raden kvar');
  await T[0].ev(`document.querySelector('#cards .card[data-tier="gron"] .kop').click()`); await delay(800); ok(await alla('ohsista', 'on'), 'raden kvar efter grönt bygge');
  for (const t of T) await t.ev(`document.getElementById('btn-end').click()`);
  ok(await vanta(async () => { const s = await st(); return s.oh > 0 && !s.over; }, 20), `grönt bygge: ön lever på ${(await st()).oh}`); ok(await vanta(() => ingen('ohsista', 'on'), 8), 'raden är borta');
  await ny('mellan'); ok(await tillRuta(), 'nytt parti: rutan kommer igen'); await gmcmd('tilllobby'); await delay(2000); ok(await ingen('ov-noll', 'open') && await ingen('ohsista', 'on'), 'till lobbyn: allt borta');
  await ny('mellan'); await tillRuta(); await gmcmd('gmEvent', { id: 'gm_braskord' }); ok(await vanta(async () => await ingen('ov-noll', 'open') && await alla('ov-event', 'open'), 8), 'spelledaren kör en händelse: den tar över'); await delay(3600); await tryck('ov-event'); await delay(1500); ok(await ingen('ov-event', 'open') && await ingen('ov-noll', 'open'), 'sedan fortsätter spelet');
  const c = await tid(); await delay(2500); ok(await tid() !== c, 'klockan går');
  for (const t of T) await t.ev(`document.getElementById('btn-end').click()`);
  ok(await vanta(async () => (await st()).over, 20), 'inget grönt: ön går under vid årets slut'); ok(await vanta(() => ingen('ohsista', 'on'), 5), 'raden är borta');
  await ny('flash'); ok(await vanta(() => alla('ov-noll', 'open'), 15), 'Flash: rutan kommer'); const t0 = Date.now(); ok(await vanta(() => ingen('ov-noll', 'open'), 20), `ingen trycker: stängs själv (${Math.round((Date.now() - t0) / 1000)} s)`); ok(await alla('ohsista', 'on'), 'Flash: raden syns');
  ok(rod() === 4 && av() === 4, `riggen: röd puls ${rod()} ggr, släckt ${av()} ggr`);
  for (const t of T) { const e = t.realErrors(); ok(!e.runtime.length, `${t.label}: inga JS-fel ${e.runtime[0] || ''}`); }
} finally { for (const t of T) await t.close().catch(() => {}); srv.kill(); }
process.exit(fel ? 1 : 0);

// Mellan med spelledare: pengasläpp är tänt under bygget, släckt under prisutdelning + öråd. Mäter även örådets tider (40 s välja, 20 s rösta).
import { openTab, BASE, delay, gmcmd, serverState, OUT } from '../lib/cdp.mjs';
let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
await gmcmd('tilllobby'); await gmcmd('variant', { val: 'mellan' }); await gmcmd('spelledare', { on: true }); await delay(500);
const tabs = []; for (const l of ['aker', 'skog', 'tundra', 'stad']) tabs.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
const G = await openTab(`${BASE}/spelledare.html`, 'panel', { w: 1280, h: 900 }); await delay(4000);
const av = () => G.ev(`document.getElementById('pengbtn').disabled`), fas = () => G.ev(`document.getElementById('st-fas').textContent`);
const vanta = async (f, s) => { for (let i = 0; i < s * 4; i++) { if (await f()) return true; await delay(250); } return false; };
ok(await av(), 'lobbyn: släckt');
await gmcmd('tillrunda1'); ok(await vanta(async () => !await av(), 10), `bygget år 1: tänt (${await fas()})`);
const peng = async () => (await serverState()).state.teams.map(t => t.pengar + t.material).join();
await delay(1500); await (async () => { for (const t of tabs) await t.ev(`document.getElementById('btn-end').click()`); })();
ok(await vanta(async () => /ÖRÅD/.test(await fas()), 40), `fas: ${await fas()}`); ok(await av(), 'prisutdelning: släckt');
if (OUT) await G.shot(`${OUT}/pengaslapp-pris.png`);
const f0 = await peng(); await gmcmd('pengaslapp'); await delay(600); ok(await peng() === f0, 'servern nekar pengasläpp under prisutdelningen');
for (let i = 0; i < 12 && !(await serverState()).state.orad; i++) { await gmcmd('award_next'); await delay(1500); ok(await av(), `släckt efter steg ${i + 1}`); }
ok((await serverState()).state.orad, 'örådet startade');
const t0 = Date.now(); await vanta(async () => { if (!await av()) return true; return !(await serverState()).state.orad; }, 90);
const s = (Date.now() - t0) / 1000; ok(s > 44 && s < 58, `öråd utan förslag: ${s.toFixed(0)} s (7,6 s intro + 40 s att välja)`);
ok(await vanta(async () => !await av(), 12), `år 2: tänt igen (${await fas()})`);
const e = G.realErrors(); ok(!e.runtime.length, 'panelen: inga JS-fel');
await gmcmd('tilllobby'); for (const t of [...tabs, G]) await t.close(); process.exit(fel ? 1 : 0);

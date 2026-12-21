// Spelledarens ruta: mörkret är 80 % (ruta + resultat), och en skärm som laddas om mitt i Sponsrat/ett dilemma
// får samma ruta ovanpå ön (inte kontrollrummets omröstning). Flash ska ha kvar sitt eget mörker.
import { spawn } from 'node:child_process';
const PORT = 8854; process.env.ECO_BASE = `http://localhost:${PORT}`;
const srv = spawn('node', ['tools/webbtest/lib/server-ovanpa.mjs'], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: 'ignore' });
const { openTab, BASE, delay, gmcmd, OUT } = await import('../lib/cdp.mjs'); await delay(1500);
const T = []; let fel = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fel++; };
const snap = async t => JSON.parse(await t.ev(`JSON.stringify({rum:document.getElementById('room-bg').classList.contains('on'),
  opp:[...document.querySelectorAll('.overlay.open')].map(x=>x.id),
  bg:getComputedStyle(document.getElementById('ov-dilemma')).backgroundColor, fore:getComputedStyle(document.getElementById('ov-dilemma'),'::before').display,
  res:getComputedStyle(document.getElementById('ov-result')).backgroundColor, resgm:document.getElementById('ov-result').classList.contains('gm'),
  rubrik:document.getElementById('dz-q').textContent, kort:document.querySelectorAll('#ov-dilemma .dchoice').length, val:document.getElementById('dz-choices').innerText, img:document.getElementById('dz-img').src})`));
const vanta = async (t, f, ms = 20000) => { const t0 = Date.now(); let s; while (Date.now() - t0 < ms) { s = await snap(t).catch(() => null); if (s && f(s)) return s; await delay(250); } return s; };
try {
  for (const V of [process.argv[2]]) {
    await gmcmd('variant', { val: V }); await gmcmd('gm', { on: true });
    if (!T.length) for (const l of ['aker', 'skog', 'tundra', 'stad']) T.push(await openTab(`${BASE}/spel.html?online=1&lag=${l}`, l));
    await delay(3000); await gmcmd('tillrunda1'); await delay(9000);
    for (const [id, kind] of [['sponsrat', 'event'], ['overgiven_industri', 'dilemma']]) {
      await gmcmd('gmDecision', { id, kind });
      const fore = await vanta(T[0], s => s.opp.includes('ov-dilemma'));
      ok(fore?.bg === 'rgba(8, 7, 5, 0.8)' && fore.fore === 'none', `${V} ${id}: mörkret bakom rutan ${fore?.bg}, extra lager ${fore?.fore}`);
      await T[0].ev('location.reload()'); await delay(4500);
      const s = await snap(T[0]);
      ok(s.opp.includes('ov-dilemma') && !s.opp.includes('ov-vote') && !s.rum && s.kort === 2 && s.rubrik === fore.rubrik && s.val === fore.val && s.img === fore.img, `${V} ${id}: omladdad skärm · öppet ${s.opp.join()||'inget'} · kontrollrum ${s.rum ? 'TÄNT' : 'släckt'} · samma text, siffror och bild: ${s.val === fore.val && s.img === fore.img} (${s.val.replace(/\s+/g, ' ')})`);
      if (OUT) await T[0].shot(`${OUT}/omladdad-${V}-${id}.png`);
      for (const t of T) await t.ev(`document.querySelector('#ov-dilemma.open .dchoice')?.click()`);
      if (kind === 'dilemma') { const r = await vanta(T[1], x => x.opp.includes('ov-result')); ok(r?.resgm && r.res === 'rgba(8, 7, 5, 0.8)', `${V} ${id}: resultatrutan ${r?.res}`); if (OUT) { await delay(1200); await T[1].shot(`${OUT}/resultat-${V}.png`); } }
      await delay(14000);
      const slut = await snap(T[0]); ok(!slut.opp.includes('ov-dilemma') && !slut.rum, `${V} ${id}: den omladdade skärmen är tillbaka på ön (öppet: ${slut.opp.join() || 'inget'})`);
    }

  }
  // Flash: utan .gm ska det gamla mörkret vara kvar
  const f = JSON.parse(await T[0].ev(`(()=>{const d=document.getElementById('ov-dilemma');d.classList.remove('gm');const c=getComputedStyle(d,'::before');return JSON.stringify({d:c.display,b:c.backgroundColor})})()`));
  ok(f.d !== 'none' && f.b === 'rgba(6, 5, 3, 0.86)', `Flash/Ö-råd oförändrat mörker ${f.b}`);
} finally { srv.kill(); for (const t of T) await t.close().catch(() => {}); }
process.exit(fel ? 1 : 0);

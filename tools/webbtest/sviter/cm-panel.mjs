// Reglaget + manusraden i spelledarpulten: ryms allt, byte mitt i spelet, minns valet efter omladdning och serveromstart.
import { spawn } from 'node:child_process';
import { openTab, delay } from '../lib/cdp.mjs';
const UT = process.env.CM_UT || '/tmp/', PORT = 8851, B = `http://localhost:${PORT}`; let fel = 0, srv;
const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
const start = async () => { srv = spawn('node', ['server/server.js'], { env: { ...process.env, PORT, RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: 'ignore' }); for (let i = 0; i < 40; i++) { try { if ((await fetch(B + '/version')).ok) return; } catch {} await delay(250); } };
const gm = (...a) => new Promise(r => { const w = new WebSocket(`ws://localhost:${PORT}`); w.onopen = () => { for (const m of a) w.send(JSON.stringify({ type: 'gmcmd', ...m })); setTimeout(() => { w.close(); r(); }, 300); }; });
const T = [];
const L = `(()=>{const q=s=>document.querySelector(s),b=q('#cm-btn'),n=q('#nu-rad');const fl=[...document.querySelectorAll('header button,#cm-btn,#nu-rad,#nu-sag,#nu-txt')].filter(e=>e.offsetParent&&(e.scrollWidth>e.clientWidth+1&&e.clientWidth&&getComputedStyle(e).display!=='inline'||e.scrollHeight>e.clientHeight+2&&e.id)).map(e=>e.id||e.className);
 const br=b.parentElement.getBoundingClientRect(),utan=[...b.parentElement.children].filter(e=>e.offsetParent&&(e.getBoundingClientRect().right>br.right+1||e.getBoundingClientRect().left<br.left-1)).map(e=>e.id||e.textContent);
 return {btn:b.offsetParent?b.textContent:'dold',mom:n.dataset.moment,tagg:q('#nu-tagg').textContent,sag:q('#nu-sag').hidden?'':q('#nu-sag').textContent,gor:q('#nu-txt').hidden?'':q('#nu-txt').textContent,spill:[...fl,...utan],sid:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight}})()`;
const tryck = async p => { const r = await p.ev(`(()=>{const r=document.getElementById('cm-btn').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`); for (const type of ['mousePressed', 'mouseReleased']) await p.cmd('Input.dispatchMouseEvent', { type, ...r, button: 'left', clickCount: 1 }); await delay(600); };
try {
  await start(); await gm({ cmd: 'rostAuto', on: null }, { cmd: 'variant', val: 'mellan' }, { cmd: 'spelledare', on: true });
  const sp = await openTab(`${B}/spel.html?online=1&lag=aker`, 'aker'); T.push(sp);
  const P = await openTab(`${B}/spelledare.html`, 'P', { w: 1280, h: 720 }), Q = await openTab(`${B}/spelledare.html`, 'Q'); T.push(P, Q); await delay(3000);
  let l = await P.ev(L); ok(l.btn === 'CENTRALMAKTEN: AV' && l.mom === 'lobby', `lobby, Mellan: ${l.btn} · ${l.mom}`);
  await tryck(P); ok((await P.ev(L)).btn.endsWith('PÅ') && (await Q.ev(L)).btn.endsWith('PÅ'), 'tryck i lobbyn → PÅ, även i den andra pulten');
  await P.cmd('Page.reload'); await delay(3000); ok((await P.ev(L)).btn.endsWith('PÅ'), 'kvar efter omladdning');
  srv.kill('SIGKILL'); await delay(800); await start(); await delay(6000); ok((await P.ev(L)).btn.endsWith('PÅ'), 'kvar efter serveromstart');
  await gm({ cmd: 'variant', val: 'flash' }); await delay(1000); ok((await P.ev(L)).btn === 'dold', 'Flash: knappen är dold');
  await gm({ cmd: 'variant', val: 'mellan' }); await delay(500); await gm({ cmd: 'tillrunda1' }); await delay(4000);
  l = await P.ev(L); ok(l.btn.endsWith('PÅ') && !l.sag, `år 1, PÅ: ${l.mom} "${l.gor}"`); await P.shot(UT + 'cm-pa.png');
  await tryck(P); l = await P.ev(L); ok(l.btn.endsWith('AV'), `byte mitt i spelet → AV: ${l.mom} "${l.sag}" "${l.gor}"`);
  await delay(20000);
  for (const id of ['markkonflikt']) { await gm({ cmd: 'dilemma', id }); await delay(6000); }
  l = await P.ev(L); const l2 = await Q.ev(L); ok(l.mom === 'dilemma' && l.tagg === 'SÄG', `dilemma, AV: ${l.mom} "${l.sag}" "${l.gor}"`); ok(l2.mom === l.mom && l2.sag === l.sag, 'båda pultarna visar samma sak'); await P.shot(UT + 'cm-av-dilemma.png');
  // alla texter som spelledaren kan få, i båda upplösningarna
  for (const [p, n] of [[P, '1280×720'], [Q, '1920×1080']]) {
    const r = await p.ev(`(async()=>{const {MANUS}=await import('/spec/content/spelledarmanus.js'),{DILEMMAS}=await import('/spec/content/dilemmas.js'),{GM_EVENTS}=await import('/spec/content/gm-events.js');const ut=[];const q=s=>document.querySelector(s);const li=x=>Array.isArray(x)?x:x?[x]:[''];
      const f=(t,d)=>t.replace(/\\{(\\w+)\\}/g,(_,k)=>d[k]??'Den övergivna industrin');
      for(const [id,m] of Object.entries(MANUS))for(const k of ['alltid','av','pa'])if(m[k])for(const d of /\\{text\\}/.test(m[k].sag||'')?[...DILEMMAS,...GM_EVENTS]:[{}])for(const s of li(m[k].sag))for(const g of li(m[k].gor)){
        const S=f(s,d),G=f(g,d);q('#nu-rad').classList.toggle('sag',!!S);q('#nu-rad').classList.toggle('lang',S.length>85);q('#nu-sag').hidden=!S;q('#nu-sag').textContent=S&&'”'+S+'”';q('#nu-txt').hidden=!G;q('#nu-txt').textContent=G;q('#nu-tagg').textContent=S?'SÄG':'NU';
        for(const e of [q('#nu-sag'),q('#nu-txt')])if(!e.hidden&&e.scrollHeight>e.clientHeight+2)ut.push(id+'/'+k+' '+e.id+' '+(d.id||'')+' '+e.textContent.length);}
      return [...new Set(ut)]})()`, true);
    ok(Array.isArray(r) && !r.length, `${n}: alla texter ryms ${JSON.stringify(r).slice(0, 600)}`);
    await delay(1200); const m = await p.ev(L); ok(!m.spill.length && !m.sid, `${n}: inget spill ${JSON.stringify(m.spill)} ${m.sid}`);
  }
  await gm({ cmd: 'pause', on: true }); await delay(500); ok(/pausat/.test((await P.ev(L)).gor), 'paus visas i raden'); 
  for (const t of T) { const e = t.realErrors().runtime; ok(!e.length, `${t.label}: inga JS-fel ${e.slice(0, 2)}`); }
} catch (e) { fel++; console.log('✗ AVBRÖTS', e.stack); } finally { for (const t of T) await t.close().catch(() => {}); srv?.kill('SIGKILL'); }
console.log(fel ? `✗ ${fel} fel` : '✓ cm-panel grön'); process.exit(fel ? 1 : 0);

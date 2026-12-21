// Hel Mellan-omgång (spelomgang) med reglaget PÅ eller AV, medan en extra pult loggar moment + replik.  cm-omgang <pa|av>
import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
import { openTab, BASE, delay, gmcmd, serverState } from '../lib/cdp.mjs';
const PA = process.argv[2] === 'pa', rader = [], gjort = new Set();
await gmcmd('tilllobby'); await delay(800); await gmcmd('variant', { val: 'mellan' }); await gmcmd('spelledare', { on: true }); await gmcmd('rostAuto', { on: PA });
const W = await openTab(`${BASE}/spelledare.html`, 'vakt', { w: 1280, h: 720 }); let klar = null;
const b = spawn(process.execPath, [new URL('./spelomgang.mjs', import.meta.url).pathname, 'mellan', 'med', 'normal', '99', '45'], { stdio: 'inherit', env: process.env }); b.on('exit', c => klar = c ?? 1);
let forra = '', ar = 0, arT = 0;
while (klar === null) {
  const r = await W.ev(`(()=>{const q=s=>document.querySelector(s);return {m:q('#nu-rad').dataset.moment,sag:q('#nu-sag').hidden?'':q('#nu-sag').textContent,gor:q('#nu-txt').textContent,b:q('#cm-btn').textContent,sp:['#nu-sag','#nu-txt'].some(s=>q(s).scrollHeight>q(s).clientHeight+2)}})()`);
  const s = await serverState(); const y = s?.state?.round || 0; if (y !== ar) { ar = y; arT = Date.now(); }
  if (r?.m !== undefined) { const k = r.m + r.sag + r.gor + r.b; if (k !== forra) { forra = k; rader.push({ t: new Date().toISOString().slice(11, 19), ar, ...r }); } }
  const sedd = id => rader.some(x => x.m === id && x.egen);
  if (r?.m === 'bygge' && ar >= 2 && !sedd('dilemma')) { await gmcmd('dilemma', { id: 'markkonflikt' }); gjort.add('dilemma'); }
  else if (r?.m === 'bygge' && ar >= 3 && !gjort.has('h')) { await gmcmd('gmEvent', { id: process.env.CM_EV }); gjort.add('h'); }
  if (rader.length && gjort.has('dilemma') && rader.at(-1).m === 'dilemma') rader.at(-1).egen = true;
  await delay(400);
}
const e = W.realErrors().runtime; writeFileSync(`${process.env.CM_UT}cm-${PA ? 'pa' : 'av'}.json`, JSON.stringify(rader, null, 0).replace(/\},/g, '},\n'));
const pratar = rader.filter(x => x.sag), spill = rader.filter(x => x.sp), knapp = rader.filter(x => !x.b.endsWith(PA ? 'PÅ' : 'AV'));
console.log(`moment: ${[...new Set(rader.map(x => x.m))].join(', ')}\nrepliker ${pratar.length} · spill ${spill.length} · fel knappläge ${knapp.length} · JS-fel ${e.length} · spelomgång ${klar}`);
await W.close(); process.exit(klar || e.length || spill.length || knapp.length || (PA ? pratar.length : !pratar.length) ? 1 : 0);

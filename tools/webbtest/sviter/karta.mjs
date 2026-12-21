// KARTA: placeringsalgoritmen i riktig webbläsare på riktiga kartbilden (samma parametrar som src/map.js).
// Per zon placeras 40 byggnader två gånger oberoende → kräver: alla placeras (0 null), identiskt resultat båda gångerna,
// inga exakt sammanfallande positioner. Rapporterar varifrån överlapp börjar (informativt — överlapp vid extrem
// täthet är ingen spelregel och inget fel) och segmenteringstid (laddtid på NUC ≈ 2–4× Mac).
// OBS: om wMin/wMax/CLUSTER_STRENGTH ändras i src/map.js — ändra samma värden här.
import { openTab, BASE, delay } from '../lib/cdp.mjs';
const CLUSTER = 0.70, N_BYGG = 40;
const tab = await openTab(BASE + '/diag.html', 'karta'); await delay(1500);
const r = await tab.ev(`(async () => {
  const P = await import('/src/placering.js'); const M = await import('/src/map.js');
  const img = new Image(); img.src = '/' + M.MAP_IMAGE; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight, c = document.createElement('canvas'); c.width=W; c.height=H;
  const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
  const t0 = performance.now(); const seg = P.segment(cx.getImageData(0,0,W,H).data, W, H); const tSeg = performance.now()-t0;
  const wMin = Math.round(0.055*W), wMax = Math.round(0.130*W);
  const mk = () => { const pl={}; for (const a of ['aker','skog','tundra','stad']) { const w=P.sizeForZone(seg,a,P.N_TARGET,wMin,wMax,101+P.N_TARGET*7+a.charCodeAt(0)); pl[a]=P.makeClusterPlacer(seg,a,w,${CLUSTER}); } return pl; };
  const seq = n => Array.from({length:n}, (_,i) => ['smutsig','standard','gron','standard','smutsig'][i%5]);
  const A = mk(), B = mk(); const out = { bild: M.MAP_IMAGE, W, H, segMs: Math.round(tSeg), N_TARGET: P.N_TARGET, zoner: {} };
  for (const a of ['aker','skog','tundra','stad']) {
    const s = seq(${N_BYGG}); let nulls=0, overflow=0, diff=0, tAdd=0, firstOverflow=null; const pts=[];
    for (let i=0;i<s.length;i++) { const t2=performance.now(); const pa=A[a].add(s[i]); tAdd+=performance.now()-t2; const pb=B[a].add(s[i]);
      if (!pa) { nulls++; continue; } if (pa.overflow) { overflow++; if (firstOverflow===null) firstOverflow=i+1; }
      if (!pb || Math.abs(pa.x-pb.x)>1e-9 || Math.abs(pa.y-pb.y)>1e-9) diff++; pts.push([pa.x,pa.y]); }
    let dup=0; for (let i=0;i<pts.length;i++) for (let j=i+1;j<pts.length;j++) if (Math.hypot(pts[i][0]-pts[j][0], pts[i][1]-pts[j][1])<1) dup++;
    out.zoner[a] = { bredd: Math.round(A[a].w), placerade: pts.length, null: nulls, overlappFranNr: firstOverflow, avviker: diff, sammanfaller: dup, msPerBygge: +(tAdd/s.length).toFixed(1) };
  }
  return JSON.stringify(out);
})()`, true);
let fel = [];
if (typeof r !== 'string') fel.push('utvärdering misslyckades: ' + JSON.stringify(r));
else {
  const o = JSON.parse(r);
  console.log(`  karta ${o.bild} ${o.W}×${o.H} · segmentering ${o.segMs} ms (NUC ≈ ${Math.round(o.segMs * 2 / 1000 * 10) / 10}–${Math.round(o.segMs * 4 / 1000 * 10) / 10} s) · N_TARGET ${o.N_TARGET} (visuell dimensionering, ingen spelregel)`);
  for (const [z, d] of Object.entries(o.zoner)) {
    console.log(`  ${z.padEnd(6)} bredd ${d.bredd}px · ${d.placerade}/${N_BYGG} placerade · överlapp från nr ${d.overlappFranNr ?? '–'} · ${d.msPerBygge} ms/bygge`);
    if (d.null) fel.push(`${z}: ${d.null} byggnader fick ingen plats`);
    if (d.avviker) fel.push(`${z}: ${d.avviker} positioner skiljer mellan två körningar (ej deterministiskt)`);
    if (d.sammanfaller) fel.push(`${z}: ${d.sammanfaller} par på exakt samma punkt`);
  }
}
const e = tab.realErrors(); if (e.runtime.length) fel.push('runtime-fel: ' + e.runtime[0]); if (e.http.length) fel.push('HTTP-fel: ' + e.http[0]);
fel.forEach(f => console.log('  ✗', f));
console.log(fel.length ? '✗ KARTA FEL' : '✓ KARTA OK'); await tab.close(); process.exit(fel.length ? 1 : 0);

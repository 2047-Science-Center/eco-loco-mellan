// pult-ensam.js — bara EN pult åt gången i samma webbläsare (Klara 2026-12-21).
// Pulten öppnas av sig själv vid start, av skrivbordsknappen och efter uppdateringar → det blev lätt flera flikar.
// En glömd flik i bakgrunden kunde fortsätta styra spelet (t.ex. ett gammalt lås som väljer Flash var 3:e s).
// Nu: när en pult öppnas säger den till de andra flikarna, och de stänger sig. Går fliken inte att stänga
// (Firefox stänger bara fönster som ett skript har öppnat) kopplas den bort från servern och visar en ruta i stället.
// Gäller flikar i SAMMA webbläsare på samma dator; en pult på en annan dator påverkas inte.
let stangd = false;
export const arStangd = () => stangd;

export function kopplaEnsam(net) {
  if (typeof BroadcastChannel === 'undefined') return;
  const kanal = new BroadcastChannel('eco-loco-pult');
  const jag = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  kanal.onmessage = e => { if (e.data?.typ === 'ny' && e.data.id !== jag) stang(net, kanal); };
  kanal.postMessage({ typ: 'ny', id: jag });
}

function stang(net, kanal) {
  if (stangd) return;
  stangd = true;
  kanal.close();
  net.connect = () => new Promise(() => {});          // ingen återanslutning
  try { net.ws?.close(); } catch { /* redan stängd */ }
  try { window.close(); } catch { /* Firefox: får inte stänga en flik som användaren öppnat */ }
  const ruta = document.createElement('div');
  ruta.id = 'pult-ensam';
  ruta.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#080705;display:flex;flex-direction:column;align-items:center;'
    + 'justify-content:center;gap:3vh;text-align:center;font-family:"Oxanium","Avenir Next",system-ui,sans-serif';
  ruta.innerHTML = '<div style="font-size:6vh;font-weight:800;color:#C9A94F">Pulten är öppen i ett annat fönster</div>'
    + '<div style="font-size:3vh;color:#F2ECDD">Det här fönstret är avstängt och kan stängas.</div>';
  [...document.body.children].forEach(el => { el.inert = true; });
  document.getElementById('pult-las')?.remove();
  document.body.appendChild(ruta);
}

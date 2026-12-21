// pult-las.js — lås på spelledarskärmen när Flash står öppet utan personal (Klara 2026-12-17).
// Knappen "Öppna obemannat" i pulten väljer Flash, visar startskärmen på alla bänkar och lägger en mörk ruta över pulten:
// "Problem? Prata med våra inspiratörer." Håll ett finger i ÖVRE VÄNSTRA HÖRNET i 5 sekunder → låset släpper och pulten är
// tillbaka. Spelet påverkas inte av att man låser upp. Inget på låsskärmen avslöjar hörnet.
// Låset sparas i webbläsaren → det ligger kvar om sidan laddas om eller datorn startas om.
import { arStangd } from './pult-ensam.js';

const NYCKEL = 'eco-pult-last', HALL_MS = 5000, HORN = 110;

let ruta = null, vakt = null, net = null;
const sparat = () => { try { return localStorage.getItem(NYCKEL) === '1'; } catch { return false; } };
const spara = pa => { try { pa ? localStorage.setItem(NYCKEL, '1') : localStorage.removeItem(NYCKEL); } catch { /* privat läge → låset gäller tills sidan laddas om */ } };

export const arLast = () => !!ruta;

// Välj Flash, släpp ev. manuell riggstyrning och visa startskärmen på alla bänkar. Själva spelet startar först när besökarna trycker.
// Startskärmen skickas BARA när inget parti är igång: att låsa pulten mitt i ett parti ska aldrig starta om det (Klara 2026-12-21).
// Pågår ett parti blir Flash vald till nästa och låset slås på — partiet spelas klart som vanligt.
function oppnaFlash() {
  net.rigcmd('ecoloco/rigg/gm/auto', '1');
  net.gmcmd({ cmd: 'variant', val: 'flash' });
  if (net.phase === 'lobby') net.gmcmd({ cmd: 'tillattract' });
}
export function oppnaObemannat() { oppnaFlash(); spara(true); helskarm(); visa(); }

// Servern startar alltid om med Mellan vald. Är pulten låst ska det ändå vara Flash som möter nästa grupp.
// Bara i lobbyn och bara om versionen är fel, så ett pågående parti rörs aldrig.
export function kopplaLas(n) {
  net = n;
  setInterval(() => { if (ruta && !arStangd() && net.connected && net.phase === 'lobby' && net.variant && net.variant.selected !== 'flash') { net.variant.selected = 'flash'; oppnaFlash(); } }, 3000);
}

// Helskärm döljer webbläsarens flikar och adressfält. Går bara direkt efter ett tryck; redan helskärm (F11) lämnas orört.
function helskarm() {
  if (document.fullscreenElement || innerHeight >= screen.height) return;
  document.documentElement.requestFullscreen?.().catch(() => { /* stöds inte → låset fungerar ändå */ });
}

const stoppa = e => { e.preventDefault(); e.stopImmediatePropagation(); };
const TANGENTER = ['keydown', 'keyup', 'keypress'];

function visa() {
  if (ruta) return;
  document.activeElement?.blur?.();
  ruta = document.createElement('div');
  ruta.id = 'pult-las';
  ruta.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#080705;display:flex;flex-direction:column;align-items:center;justify-content:center;'
    + 'gap:3vh;text-align:center;touch-action:none;user-select:none;-webkit-user-select:none;cursor:default;font-family:"Oxanium","Avenir Next",system-ui,sans-serif';
  ruta.innerHTML = '<div style="font-size:9vh;font-weight:800;letter-spacing:.04em;color:#C9A94F;line-height:1">PROBLEM?</div>'
    + '<div style="font-size:4.6vh;font-weight:700;color:#F2ECDD;line-height:1.25">Prata med våra inspiratörer</div>';

  let hall = null;
  const slapp = () => { clearTimeout(hall); hall = null; };
  const iHornet = e => e.clientX <= HORN && e.clientY <= HORN;
  ruta.addEventListener('pointerdown', e => { e.preventDefault(); slapp(); if (e.isPrimary && iHornet(e)) hall = setTimeout(lasUpp, HALL_MS); });
  ruta.addEventListener('pointermove', e => { if (hall && e.isPrimary && !iHornet(e)) slapp(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => ruta.addEventListener(t, slapp));
  ruta.addEventListener('click', helskarm);                 // någon har lämnat helskärmen → nästa tryck tar tillbaka den
  ruta.addEventListener('contextmenu', e => e.preventDefault());
  ruta._slapp = slapp;

  [...document.body.children].forEach(el => { if (!el.inert) { el.inert = true; el._last = true; } });   // inget under rutan går att nå
  document.body.appendChild(ruta);
  // Sist i sidan = alltid överst, även över kiosk-exit.js dolda hörn ("Avsluta programmet?") som läggs till senare.
  vakt = new MutationObserver(() => { if (ruta && document.body.lastElementChild !== ruta) { [...document.body.children].forEach(el => { if (el !== ruta && !el.inert) { el.inert = true; el._last = true; } }); document.body.appendChild(ruta); } });
  vakt.observe(document.body, { childList: true });
  TANGENTER.forEach(t => addEventListener(t, stoppa, true));
}

function lasUpp() {
  spara(false); vakt?.disconnect(); vakt = null;
  TANGENTER.forEach(t => removeEventListener(t, stoppa, true));
  ruta?._slapp(); ruta?.remove(); ruta = null;
  [...document.body.children].forEach(el => { if (el._last) { el.inert = false; delete el._last; } });
}

if (sparat()) visa();   // direkt när sidan laddas — före anslutningen till servern

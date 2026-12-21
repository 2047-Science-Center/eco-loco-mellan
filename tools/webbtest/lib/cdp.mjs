// Liten CDP-hjälpare (Chrome DevTools Protocol) för webbläsartesterna — inga beroenden utöver Node 22+.
// Flera flikar mot samma testserver; varje flik fångar runtime-fel, console.error och HTTP-fel (≥400/nätverk).
// Miljö: ECO_BASE (testservern, default http://localhost:8799) · ECO_CDP (Chrome debug-port, default http://127.0.0.1:9222)
export const CDP = process.env.ECO_CDP || 'http://127.0.0.1:9222';
export const BASE = process.env.ECO_BASE || 'http://localhost:8799';
export const WS = BASE.replace(/^http/, 'ws');
export const OUT = process.env.ECO_OUT || '';            // katalog för skärmdumpar/JSON (sätts av kor.mjs)
export const delay = ms => new Promise(r => setTimeout(r, ms));
const CMD_TIMEOUT = +(process.env.ECO_CMD_TIMEOUT || 20000);
// Stäng alla sidor som pekar på testservern (städning efter en svit, även om den kraschade).
export async function closeAllGamePages() {
  const host = new URL(BASE).host; let n = 0;
  try { for (const t of await (await fetch(CDP + '/json/list')).json()) if (t.type === 'page' && t.url.includes(host)) { await fetch(CDP + '/json/close/' + t.id); n++; } } catch {}
  return n;
}

// Varje klient öppnas i ett EGET fönster (Target.createTarget newWindow) så att alla är synliga
// (document.visibilityState === 'visible'), precis som bänkarnas helskärmsfönster. Flikar i samma fönster
// blir dolda → Chrome stryper timers/animationer och deras händelsekö släpar (ger falska avvikelser).
let _browser = null;
async function browserCmd(method, params = {}) {
  if (!_browser) {
    const v = await (await fetch(CDP + '/json/version')).json();
    const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
    const pend = new Map(); let id = 0;
    ws.addEventListener('message', e => { const o = JSON.parse(e.data); if (pend.has(o.id)) { pend.get(o.id)(o.result ?? o); pend.delete(o.id); } });
    _browser = { ws, send: (m, p) => new Promise(r => { const my = ++id; pend.set(my, r); ws.send(JSON.stringify({ id: my, method: m, params: p })); }) };
  }
  return _browser.send(method, params);
}
export function closeBrowserConn() { try { _browser?.ws.close(); } catch {} _browser = null; }

// Ett nyskapat fönster svarar ibland inte på första anropet (Runtime.enable timeout) → stäng och försök igen.
export async function openTab(url, label, opts = {}) {
  for (let f = 1; f <= 3; f++) {
    const tab = await openTabOnce(url, label, opts);
    if (!tab.timeouts.length) return tab;
    console.log(`  (fönstret ${label} svarade inte — nytt försök ${f}/3)`); await tab.close(); await delay(1500);
  }
  throw new Error(`kunde inte öppna fönstret ${label}`);
}
async function openTabOnce(url, label, { w = 1920, h = 1080 } = {}) {
  const { targetId } = await browserCmd('Target.createTarget', { url: 'about:blank', newWindow: true, width: w, height: h });
  let t = null; for (let i = 0; i < 20 && !t; i++) { t = (await (await fetch(CDP + '/json/list')).json()).find(x => x.id === targetId); if (!t) await delay(100); }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pend = new Map();
  const tab = { label, id: t.id, errors: [], consoleErr: [], net: [], ws };
  ws.addEventListener('message', e => {
    let o; try { o = JSON.parse(e.data); } catch { return; }
    if (o.id && pend.has(o.id)) { pend.get(o.id)(o.result ?? o); pend.delete(o.id); return; }
    if (o.method === 'Runtime.exceptionThrown') {
      const d = o.params.exceptionDetails || {};
      tab.errors.push(((d.exception && d.exception.description) || d.text || 'exception').split('\n').slice(0, 2).join(' | '));
    }
    if (o.method === 'Runtime.consoleAPICalled' && o.params.type === 'error')
      tab.consoleErr.push(o.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 200));
    if (o.method === 'Network.responseReceived') { const r = o.params.response; if (r.status >= 400) tab.net.push(`${r.status} ${r.url}`); }
    if (o.method === 'Network.loadingFailed' && !o.params.canceled) tab.net.push(`FAIL ${o.params.errorText} ${o.params.type || ''}`);
  });
  // Varje anrop har en tidsgräns: en hängd sida får aldrig låsa hela testkörningen (då blir fönster kvar
  // som fortsätter spela och lägger beslag på lagen i nästa omgång). Timeouts räknas och rapporteras.
  tab.timeouts = []; tab.dead = false;
  ws.addEventListener('close', () => { tab.dead = true; for (const r of pend.values()) r({ __timeout: 'ws stängd' }); pend.clear(); });
  tab.cmd = (method, params = {}, ms = CMD_TIMEOUT) => new Promise(res => {
    if (tab.dead) return res({ __timeout: 'ws stängd' });
    const my = ++id; const timer = setTimeout(() => { if (pend.has(my)) { pend.delete(my); tab.timeouts.push(`${method} ${new Date().toISOString().slice(11, 19)}`); res({ __timeout: method }); } }, ms);
    pend.set(my, v => { clearTimeout(timer); res(v); }); ws.send(JSON.stringify({ id: my, method, params }));
  });
  tab.ev = async (expr, awaitPromise = false) => {
    const r = await tab.cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (r && r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
    return r && r.result ? r.result.value : undefined;
  };
  tab.shot = async file => { const d = await tab.cmd('Page.captureScreenshot', { format: 'png' }); if (d && d.data) { const { writeFileSync } = await import('node:fs'); writeFileSync(file, Buffer.from(d.data, 'base64')); } };
  tab.close = async () => { try { await fetch(CDP + '/json/close/' + t.id); } catch {} };
  tab.realErrors = () => ({ runtime: tab.errors, consoleErr: tab.consoleErr, http: tab.net.filter(x => !benign(x)), timeouts: tab.timeouts });
  await tab.cmd('Runtime.enable', {}, 8000); if (tab.timeouts.length) return tab;
  await tab.cmd('Network.enable'); await tab.cmd('Page.enable');
  await tab.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  if (url) await tab.cmd('Page.navigate', { url });
  return tab;
}

// Öppna en spelflik där ett skript (t.ex. autospelaren) injiceras före sidans egen kod — överlever omladdning.
export async function openWithScript(url, label, source) {
  const t = await openTab(null, label);
  await t.cmd('Page.addScriptToEvaluateOnNewDocument', { source });
  await t.cmd('Page.navigate', { url });
  return t;
}

// Skicka ett WS-meddelande till servern (spelledar-kommandon) som en separat kortlivad "panel".
export async function gm(msg) {
  const ws = new WebSocket(WS);
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  ws.send(JSON.stringify({ type: 'hello' }));
  await delay(150);
  ws.send(JSON.stringify(msg));
  await delay(250); ws.close();
}
export const gmcmd = (cmd, extra = {}) => gm({ type: 'gmcmd', cmd, ...extra });

// Serverns fulla state (som en åskådarklient ser det efter hello).
export async function serverState() {
  const ws = new WebSocket(WS); await new Promise(r => ws.addEventListener('open', r));
  const st = await new Promise(res => {
    ws.addEventListener('message', e => { try { const o = JSON.parse(e.data); if (o.state !== undefined) res(o); } catch {} });
    ws.send(JSON.stringify({ type: 'hello' })); setTimeout(() => res(null), 3000);
  });
  ws.close(); return st;
}
export async function version() { return (await fetch(BASE + '/version')).json(); }
// Ofarligt brus: favicon saknas, avbrutna laddningar vid navigering/omladdning.
export const benign = s => /favicon|net::ERR_ABORTED|ERR_CACHE_MISS/.test(s);

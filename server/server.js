// server/server.js — Eco Loco (Mellan): server-auktoritativ multiplayer.
// EN process äger sanningen: spec/engine.js körs HÄR (oförändrad). Klienterna
// (webbläsare på Mac/iPad/NUC) ansluter över WebSocket, skickar actions och
// renderar events. Lag som ingen människa tar styrs av mock-opponents (botar).
// Processen serverar även spelets filer, så klienter behöver bara en URL.
//
//   npm install        (en gång — hämtar ws)
//   npm run server     (eller: node server/server.js)
//   → öppna http://<serverns-ip>:8765/spel.html?online=1 på varje enhet
//
// Offline/LAN-först: inga externa beroenden i drift utöver den vendrade ws-modulen.

import http from 'node:http';
import { readFileSync, existsSync, statSync, createReadStream, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { EcoLoco, AREAS, timerSecFor, EVENTS } from '../spec/engine.js';
import { mockOpponentsAct, mockOpponentsVote } from '../spec/mock-opponents.js';
import { botPickProposal } from '../spec/bot-policy.js';
import { attachMqtt, setPublisher as setBenchPublisher, clearBenchResults } from '../src/mqtt.js';
import { attachRigg } from '../src/rigg.js';
import { newSession } from './persist.js';
import * as stat from './statistik.js';   // partistatistik → data/statistik/partier.csv (en rad per avslutat parti, kraschar aldrig spelet)
import { lasSokvag, publikFil } from './publika-filer.js';
import { buildSlutdel } from '../spec/slutdel.js';
import { kroningData, kroningSteg, kroningLangd } from '../spec/kroning.js';
import { buildEngineConfig, isValidVariant, VARIANT_IDS, phaseTimers, medSpelledare } from './variant-config.js';
import { DILEMMAS, dilemmaById } from '../spec/content/dilemmas.js';
import { GM_EVENTS } from '../spec/content/gm-events.js';
import { execFile, spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';

const PORT = parseInt(process.env.PORT) || 8765;
// Förstärkningsriggen: publicera semantiska cues (ecoloco/rigg/*) till riggens broker.
// Hjärnan (hjarna-stubb.py → Blocks) översätter till ljus/ljud. Default = lokal broker.
const RIGG_BROKER = process.env.RIGG_BROKER || 'localhost';
const RIGG_PORT   = process.env.RIGG_PORT   || '1883';
let riggWarned = false;
// Spelets cues når ALLTID riggen, även med spelledare (Klara 2026-12-16). Förr tystades händelser, dilemman, kris och
// startceremonin när spelledaren var på. Spelledaren kan fortfarande ta över riggen i pulten (RIGG → master).
const riggSend = (t, m) => {
  console.log(`[rigg→] ${t} ${m}`);
  execFile('mosquitto_pub', ['-h', RIGG_BROKER, '-p', RIGG_PORT, '-t', t, '-m', String(m)], (err) => {
    if (err && !riggWarned) {
      riggWarned = true;
      console.warn(`[rigg] VARNING: mosquitto_pub misslyckades (${err.code || err.message}). Rigg-cues når inte brokern ${RIGG_BROKER}:${RIGG_PORT} — kolla att mosquitto-clients finns och att RIGG_BROKER stämmer.`);
    }
  });
};
const riggPublish = riggSend;

const R_ = 'ecoloco/rigg/';
// Händelsernas ljud + ljus: tabellen "handelser" i spec/assets.json (se rigghandelse nedan). Spelet sänder
// BETYDELSE (ecoloco/rigg/handelse = {id, ljus, lag}); hjärnan/Blocks översätter till ljus. Rött/blandare
// är reserverat för öhälsokrisen (ecoloco/rigg/kris) — områdeskriser går i orange på lagets sida.
function rigghandelse(p) {
  const h = manifest.handelser?.[p.id] || { ljud: 'happening', ljus: 'hela' };
  const lag = (p.teams?.length ? p.teams.map(r => r.teamId) : [p.teamId]).filter(Boolean);
  // områdeskriser bär ingen teamId om effekten är tom → regionen står i id:t (aker_/skog_/tundra_/stad_)
  const region = TEAMS.find(t => String(p.id).startsWith(t + '_'));
  // 1) HAPPENING FÖRST (Klara 2026-12-16): ljud + wave (svepet runt hela riggen) i 3 s, precis som spelledarpanelens HAPPENING-knapp, innan rutan öppnas.
  // 2) När rutan öppnas: händelsens eget ljus; en kort paus senare händelsens eget ljud.
  riggEvTimers.forEach(clearTimeout); riggEvTimers = [];
  riggPublish(R_ + 'ljud', 'happening.mp3');
  riggPublish(R_ + 'wave', '1');   // samma som spelledarpanelens HAPPENING-knapp: ljudet + wave (svepet runt hela riggen) i 3 s
  const spec = JSON.stringify({ id: p.id, ljus: h.ljus, lag: region ? [region] : lag });
  riggEvTimers.push(setTimeout(() => { riggPublish(R_ + 'wave', '0'); riggPublish(R_ + 'handelse', spec); }, RIGG_CUE_S * 1000));
  riggEvTimers.push(setTimeout(() => riggPublish(R_ + 'ljud', h.ljud + '.mp3'), RIGG_CUE_S * 1000 + RIGG_PAUS_MS));   // alla händelseljud centralt
}
let riggEvTimers = [];
const RIGG_PAUS_MS = 200;   // liten paus mellan rutans öppnande och händelsens eget ljud
// Bänkarnas kontrollbord: src/mqtt.js (attachMqtt) bygger topics/innehåll per bänk
// (ecoloco/<benchId>/money|resources|winner|looser). Här kopplar vi den mot SAMMA broker,
// RETAINED (-r) så en bänk som startar om / ansluter sent direkt får senaste värdet.
const benchSend = (t, m) => {
  execFile('mosquitto_pub', ['-h', RIGG_BROKER, '-p', RIGG_PORT, '-r', '-t', t, '-m', String(m)], () => {});
};
setBenchPublisher(benchSend);
const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'spec', 'assets.json')));
const basename = s => String(s).split('/').pop();   // 'assets/audio/rigg/x.mp3' → 'x.mp3' (rigg-ljud-id)

// ─── Versionsdiagnostik (2026-11-27): installerad (disk) vs körande (boot) kod + per klient ───
function gitInfo() {
  try {
    const g = c => execSync(c, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return { commit: g('git rev-parse --short HEAD'), branch: g('git rev-parse --abbrev-ref HEAD'),
             remote: g('git remote get-url origin').replace(/\.git$/, '').replace(/\/\/[^/@]*@/, '//') };   // ev. inloggning i adressen får inte visas på /version
  } catch { return { commit: 'okänd', branch: '?', remote: '?' }; }
}
// sha av klientbunten (det klienten FAKTISKT laddar) → ändras när någon klientfil ändras.
function clientHash() {
  const h = createHash('sha256');
  const add = rel => { const full = join(ROOT, rel); if (!existsSync(full)) return;
    if (statSync(full).isDirectory()) { for (const n of readdirSync(full).sort()) add(rel + '/' + n); }
    else if (/\.(js|html|css)$/.test(rel)) h.update(rel).update(readFileSync(full)); };
  for (const f of ['spel.html', 'spelledare.html', 'src', 'spec/content', 'spec/config', 'spec/engine.js', 'spec/effects.js', 'spec/systems']) add(f);
  return h.digest('hex').slice(0, 12);
}
const BOOT = { ...gitInfo(), clientHash: clientHash(), started: new Date().toISOString() };
function versionInfo() {
  const disk = gitInfo(), dh = clientHash();
  const clients = [...wss.clients].map(ws => ({
    lag: ws._lag ?? null, build: ws._build ?? null, online: ws._online ?? true,
    seen: ws._seen ?? null, match: (ws._build ?? null) === dh,
  }));
  return {
    repo: BOOT.remote, branch: BOOT.branch, node: process.version,
    bootCommit: BOOT.commit, diskCommit: disk.commit, codeChanged: BOOT.commit !== disk.commit,
    bootClientHash: BOOT.clientHash, diskClientHash: dh, clientHashChanged: BOOT.clientHash !== dh,
    serverStarted: BOOT.started, selectedVariant, runningVariant, started, phase,
    variantMode: (() => { try { return buildEngineConfig(manifest.config || {}, selectedVariant).mode; } catch { return '?'; } })(),
    clients,
  };
}

// ——— Statiska filer (så iPad/NUC bara behöver en URL) ———
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.css': 'text/css',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.woff2': 'font/woff2' };
const httpServer = http.createServer((req, res) => {
  let p = lasSokvag(req.url);
  if (p === null) { res.writeHead(400); res.end('400'); return; }   // trasig adress (t.ex. "/%") får inte fälla servern
  if (p === '/time') {   // serverklockan: trailer-skärmarna (assets/trailer-film/skarm.html) synkar mot den
    // CORS (T3, 2026-12-14): filmen kan spelas från bänkens egen disk (http://127.0.0.1:8767) och frågar ändå efter klockan här
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ now_ms: Date.now() })); return;
  }
  if (p === '/forladda.json') {   // FÖRLADDNING (2026-12-01): bilder skärmarna hämtar i bakgrunden (ui.js) → visas direkt sedan
    const lista = [];
    const ta = (dir, re) => { try { for (const n of readdirSync(join(ROOT, dir)).sort()) if (re.test(n)) lista.push(`${dir}/${n}`); } catch {} };
    ta('assets', /^(event_.+\.png|kris\.png|kontrollrum_.+\.jpg|vagg_.+\.jpg)$/);
    ta('assets/dilemma', /\.png$/); ta('assets/makt', /\.png$/); ta('assets/slut', /\.png$/); ta('assets/intro', /\.png$/);
    // INTROFILMENS KLIPP (2026-12-09, Klara): sist i listan (bilderna först). Har innehållsavtryck i namnet →
    // serveras 'immutable' och sparas permanent i bänkens webbläsare → filmen spelas sedan utan nedladdning.
    // Tills filmen spelas från bänkens egen disk (T3).
    ta('assets/trailer-film/assets/video/skott', /-[0-9a-f]{10}\.(mp4|webm)$/);
    // SLUTFILMERNA (2026-12-17): samma sak, så filmen före kröningen inte laddas ner när den ska spelas.
    for (const id of ['k1', 'k2', 'k1f', 'k2f']) ta(`assets/slutfilm/${id}/assets/video`, /-[0-9a-f]{10}\.(mp4|webm)$/);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(lista)); return;
  }
  if (p === '/version') {   // versionsdiagnostik (server + anslutna klienter) — GM-panel/diag.html pollar denna
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(versionInfo(), null, 1)); return;
  }
  if (p === '/admin/reload') {   // internt: uppdaterings-skriptet ber anslutna skärmar ladda om sig (mjukt, ingen watchdog). Endast localhost.
    const ip = req.socket.remoteAddress || '';
    if (ip !== '127.0.0.1' && ip !== '::1' && !ip.startsWith('::ffff:127.')) { res.writeHead(403); res.end('endast lokalt'); return; }
    broadcast({ type: 'reloadClients' });
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); res.end('reload skickat'); return;
  }
  if (p === '/admin/stang-pulten' && req.method === 'POST') {   // pultens dolda hörn (kiosk-exit.js): Firefox kan inte stänga sig självt
    // → servern stänger webbläsaren åt den (Klara 2026-12-21). BARA från den här datorn (pulten öppnas mot LAN-adressen,
    // inte localhost), så en bänk eller observatörsskärm kan aldrig stänga något. Servern och pulten kör som samma användare.
    const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const egna = new Set(['127.0.0.1', '::1', ...Object.values(networkInterfaces()).flat().filter(Boolean).map(a => a.address)]);
    if (!egna.has(ip)) { res.writeHead(403); res.end('endast på spelledardatorn'); return; }
    console.log('[pult] dolda hörnet: stänger webbläsaren på spelledardatorn');
    const env = { ...process.env, DISPLAY: process.env.DISPLAY || ':0' };
    execFile('wmctrl', ['-c', 'Mozilla Firefox'], { env }, () => {});
    setTimeout(() => execFile('pkill', ['-x', 'firefox'], () => {}), 4000);   // svarade inte på stäng-begäran → avsluta
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); res.end('stänger'); return;
  }
  if (p === '/') p = '/spel.html';
  const file = publikFil(ROOT, p);   // BARA filer på tillåtelselistan (server/publika-filer.js)
  if (!file) { res.writeHead(404); res.end('404'); return; }
  if (p === '/spel.html' || p === '/src/ui.js') {   // injicera build-stämpeln i HTML OCH huvudmodulen → klientens diagnostik följer FAKTISKT laddad JS (ny HTML + gammal cachad JS avslöjas)
    const body = readFileSync(file, 'utf8').replace('__ECOBUILD__', clientHash());
    res.writeHead(200, { 'Content-Type': MIME[extname(file)], 'Cache-Control': 'no-store, no-cache, must-revalidate' });
    res.end(body); return;
  }
  const type = MIME[extname(file)] || 'application/octet-stream';
  const size = statSync(file).size;
  // Introfilmens klipp (44 MB) har innehållsavtryck i filnamnet (…-8c5d28ff1c.mp4) → ett nytt klipp får alltid
  // nytt namn. De får därför sparas PERMANENT i bänkarnas webbläsare: annars laddas hela filmen ner på nytt
  // vid varje visning, vilket över wifi inte hinner innan filmen ska spelas (filmen syntes inte på alla bänkar).
  const immutable = /^\/assets\/(trailer-film|slutfilm\/k[12]f?)\/assets\/video\/.+-[0-9a-f]{10}\.(mp4|webm)$/.test(p);
  const IMM = 'public, max-age=31536000, immutable';
  // Range-stöd (206 Partial Content) → introfilm/bakgrundsvideo spelar på Safari/iPad,
  // som skickar byte-range-förfrågningar och annars vägrar spela <video>.
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || end >= size) { start = 0; end = size - 1; }
    res.writeHead(206, { 'Content-Type': type, 'Cache-Control': immutable ? IMM : 'no-cache', 'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  // BILDER (2026-12-01): sparas i bänkens webbläsare men kontrolleras vid varje användning (no-cache + ETag) →
  // oförändrad bild = litet "304 oförändrad" i stället för hela filen över wifin; ändrad bild hämtas direkt.
  // Tillsammans med förladdningen i ui.js visas händelsebilderna utan väntan.
  if (!immutable && /\.(png|jpe?g|webp|svg|gif)$/i.test(file)) {
    const etag = `"${size.toString(36)}-${Math.floor(statSync(file).mtimeMs).toString(36)}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); res.end(); return; }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag, 'Accept-Ranges': 'bytes', 'Content-Length': size });
    createReadStream(file).pipe(res); return;
  }
  // no-store på kod/html/övrigt: webbläsaren (även kiosk/pekskärm) cachar ALDRIG html/js/css → en vanlig
  // reload hämtar alltid färsk kod. (Video går via 206-grenen ovan med no-cache så den får cachas.)
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': immutable ? IMM : 'no-store, no-cache, must-revalidate', 'Accept-Ranges': 'bytes', 'Content-Length': size });
  createReadStream(file).pipe(res);
});

// ——— Spelvärd ———
const TEAMS = ['aker', 'skog', 'tundra', 'stad'];
const NAMN = Object.fromEntries(AREAS.map(a => [a.id, a.namn]));
const FARG = Object.fromEntries(AREAS.map(a => [a.id, a.farg]));   // lag-id → lagfärg (för podie-marker)
let engine = null, rigg = null;
let started = false;
// Persistens + slutdel (fas 4-grund + spelledarstegad slutdel). Allt fire-and-forget / fas-gardat.
let session = null;            // persist-session (newEngine → ny session, ny JSONL + summary)
let version = 'A';             // slutdel-version (default 'A' = PODIUM + Newfoundland)
let slutdel = null;            // { steps, i, answers:{questionId:{lag:option}} } — null utanför slutdelen
let lastGameEnd = null;        // motorns senaste gameEnd-payload (för summary efter slutdelen)
let kron = null, kronTimers = [];   // KRÖNINGEN: { data, start } medan den visas + riggens steg-timers
let finaleSent = false;        // KRÖNING: final-cuen (win/lose) skickas EN gång, efter prisutdelningen
// GM-flaggan bor i SERVERN (drift), inte i motorn (regler): den styr DRIFT-flödet — om händelser
// triggas via spelledarens ja/nej (GM PÅ) eller slumpas automatiskt med chansPerRunda (GM AV),
// och om award-ceremonin stegas för hand eller av 10 s-klockan. Motorn får bara veta av/på via setGm().
let gmMode = false;
// RÖST-TOGGEL (Klara 2026-12-17): reglaget gatar örådsrösten + prisceremonins röster. I Mellan/Skola är de
// AV som default, men spelledarpanelen kan slå PÅ dem ("centralmeddelanden") via gmcmd {cmd:'rostAuto', on:bool}.
// Kröning/kris kör ALLTID oavsett detta. null = följ variantens default (Flash på, Mellan/Skola av);
// true/false = spelledaren har tvingat ett läge. Överlever nytt parti + omstart (sparas i lägesfilen).
// Själva panelknappen byggs i en annan session; här ligger logiken + reglaget.
let rostAutoOverride = null;
// RÖSTREGLAGET (rostAutoOverride) SPARAS i data/spelledare-lage.json (git-ignorerad, maskinspecifik) och överlever omstart.
// Spelledarläget i övrigt följer versionen och sparas inte (foljVersion nedan) — filen bär bara reglaget.
const LAGE_FIL = join(fileURLToPath(import.meta.url), '..', '..', 'data', 'spelledare-lage.json');
function sparaLage() {
  try { mkdirSync(join(LAGE_FIL, '..'), { recursive: true }); writeFileSync(LAGE_FIL, JSON.stringify({ rostAutoOverride })); }
  catch (e) { console.warn('[spel] kunde inte spara röstreglaget:', e.message); }
}
try {
  const l = JSON.parse(readFileSync(LAGE_FIL, 'utf8'));
  if (l.rostAutoOverride === true || l.rostAutoOverride === false) rostAutoOverride = l.rostAutoOverride;   // null = följ variant
  console.log(`[spel] återställt röstreglage från förra körningen: centralröster ${rostAutoOverride === null ? 'default' : (rostAutoOverride ? 'PÅ' : 'AV')}`);
} catch { /* ingen sparad fil → följ variantens default */ }
// SPELLEDARLÄGET FÖLJER VERSIONEN (Klara 2026-12-16): Mellan/Skola = med, Flash = utan. Ingen knapp att glömma eller råka
// trycka på. Räknas om vid versionsval, nytt parti och omstart till lobbyn.
function foljVersion() { gmMode = medSpelledare(aktivVariant()); engine?.setGm(gmMode); rigg?.setGm(gmMode); }
// Versionen som gäller just nu: pågående partiets, annars den som är vald för nästa.
function aktivVariant() { return started ? runningVariant : selectedVariant; }

const claims ={ aker: null, skog: null, tundra: null, stad: null };  // teamId → ws | 'bot' | null
let klar = new Set();          // mänskliga lag som tryckt AVSLUTA
let timerLeft = 0, timerInt = null;
let utrop = false;        // UTROP (Klara 2026-12-21): spelledaren talar som Centralmakten → pausat + Centralmakten-signal i riggen + meddelanderuta på bänkarna
let paused = false;       // MANUELL paus (spelledare/knapp) → frys spelmotorn. Riggen/ambiencen rörs ej.
let autoPaused = false;   // AUTO-paus: ett spelledarstyrt dilemma pågår under byggfasen → frys timer + blockera
let nollT = null, nollRunda = 0;   // SISTA CHANSEN: rutan "Ön är på 0" visas nu / året den senast visades
let eventDismissed = new Set();   // lag som klickat bort NUVARANDE händelse-popup (resume när alla levande människor gjort det, annars 15 s-taket)
                          // bygge/handel. Skild från manuell paus: när dilemmat avgörs återupptas spelet BARA
                          // om spelledaren inte också pausat manuellt.
let tutBeats = {};             // tutorial-barriären: beat → Set av lag som är klara
let awardsVantar = new Set();  // mänskliga lag som inte klickat klart prisutdelningen än
let awardsFailsafe = null;     // timeout som startar timern även om någon klient tappas
let lastAwards = null;         // senaste rundans prisvinnare (motorns 'award'-event)
let cer = null;                // prisutdelning som SERVERN dirigerar (båda lägen): { steps:[{typ,w}], i }
let cerTimer = null;           // selfplay: auto-stegarens timer (server-dirigerad lockstep skärm+rigg)
const CEREMONY_STEP_MS = 5000; // selfplay: tid per pris (skärm + rigg kliver i exakt denna takt)
let resolvingNow = false;
const PROPOSAL_COOLDOWN_MS = 2500;   // kort paus efter att ett förslag avgjorts innan nästa får läggas (hinner visa resultatet)
// ÖRÅD-politik: efter prisutdelningen varje år får ordföranden (powerTeam, roterar) en stund att
// lägga ETT av fyra förslag. Läggs ett → röstning → konsekvenser → nästa år. Inget i tid → meddelande → nästa år.
let politics = null;                 // rådets serverläge, se startPolitics. null = ingen politikfas
let politicsTimer = null, botOrdforandeTimer = null;
// DILEMMA-Ö-råd (Slice 4): när versionens decisionSystem='dilemma' (Flash) körs ett auto-draget
// dilemma i stället för politik. { stage:'vote'|'done', left } eller null.
let dilemma = null;
let dilemmaTimer = null, botDilemmaTimer = null, yearT = null;
const DILEMMA_YEAR_MS = 5800;   // ÅR-banderoll i kontrollrummet (src/ui.js politicsDone ≈ 4,6 s + utglidning + tonad övergång)
let crisisTimer = null;        // företagshändelse: kort visnings-/frystimer (EVENT_PAUSE_MS) → resume
let eventCooldownTimer = null; // cooldown av NORMALT spel mellan köade händelser (EVENT_COOLDOWN_MS) → lös nästa
let crisisDueRound = 0;        // ÅRSGATADE lokala kriser: senaste runda vi redan köat väntande kriser för (en gång/runda)
// Händelse-pacing (presentation, beslut Klara 2026-11-19): en företagshändelse fryser spelet bara en KORT
// stund (skärmen oklickbar), sen rullar spelet vidare — INTE hela kön på en gång. Ligger flera händelser i
// kö får de en COOLDOWN av normalt spel emellan så popups inte staplas. Rör inga regler/effekter/trösklar.
const EVENT_PAUSE_MS = 15000;    // händelse-popupen ligger kvar (och spelet fryst) UPP TILL 15 s — ett klick (eventDismiss) löser den tidigare (Klara 2026-11-23)
const HANDELSE_STOPP_S = 3;        // så här nära årets slut nollställs händelsekön; det som inte visats kan utlösas igen senare (Klara 2026-12-17)
const EVENT_COOLDOWN_MS = 4000;  // normalt (ofryst) spel mellan två köade händelser
const PROPOSE_SECS = 30, VOTE_SECS = 30;
const POLITICS_OUTRO_MS = 5400;   // tills resultat-popupen (src/ui.js: 0,9 s + 4,2 s) har spelats; politicsDone → ÅR-banderoll (DILEMMA_YEAR_MS)
const POLITICS_INTRO_MS = 7600;   // längd på klientens 'X HAR ORDET'-intro (src/ui.js showOrdforande ≈ 7,6 s: släckning, tändning, emblem, banderoll)
const BOT_POWER_WAIT_S = 60;         // en bot med makten väntar så här många sek IN I rundan innan den lägger sitt förslag (människor hinner ringa & påverka)
const RIGG_CUE_S = 3;               // spelledarens beslut under bygget: riggens händelseljud (happening.mp3, 3,0 s) spelas FÖRST, sedan rutan (Klara 2026-12-09)
const EVENT_DELAY_S = 30;            // årets slumphändelse dyker upp så här många sek IN I året (inte i örådet)
let proposalCooldownUntil = 0;
// Inaktiva skärmar → bot: idleMs räknar AKTIV speltid (medan rundtimern tickar) sedan laget senast
// gjorde något. Prisutdelning/paus räknas INTE (vakten står still då), och klockan persistar över
// rundor → en övergiven skärm blir bot "till nästa runda", men en som bara funderar en stund gör det
// inte (tröskeln är längre än en hel runda). Varje handling nollställer den. Kan återtas med ett tryck.
const IDLE_TAKEOVER_MS = 180000;   // ~1,5 runda (120 s) aktiv inaktivitet → bot
const IDLE_TICK_MS = 5000;
// UTAN SPELLEDARE (2026-12-15): stationen måste ta sig tillbaka till startskärmen själv.
const SLUT_ATERGANG_MS = (parseFloat(process.env.SLUT_ATERGANG_SEK) || 34) * 1000;   // slutrutan står kvar 30 s efter att knappen tänts (4 s) om ingen trycker (Klara 2026-12-15)
const OVERGIVET_MS = (parseFloat(process.env.OVERGIVET_SEK) || 90) * 1000;            // så länge får ett parti gå på bara botar
let slutMs = 0, overgivetMs = 0, forspelMs = 0;
let hadeManniska = false;   // någon människa har varit med i den här omgången (rena åskådarpartier räknas aldrig som övergivna)
const idleMs = {};              // teamId → ackumulerad aktiv speltid utan handling
function touchLag(id) { if (id) idleMs[id] = 0; }
// KOPPLING 2 — intro-trailer: trailerPlaying = kör just nu (gardar både command- och auto-vägen
// mot dubbelstart). trailerPlayedAuto = auto-vägen har fyrat denna lobby-cykel (nollas vid startGame).
let trailerPlaying = false, trailerPlayedAuto = false, trailerTimers = [];
let offerSeq = 0;
const offers = new Map();      // offerId → { from, to, give, giveCur, get, getCur }

// ─────────────────────────────────────────────────────────────────────────────
// RUMS-FLÖDE — server-ägd fas + 15 s start-fönster (additivt ovanpå det befintliga
// klient-drivna flödet attract→lobby→STARTA→trailer→tutorial→runda 1).
//   phase = var GRUPPEN är → skickas i VARJE send() (top-level) + i hello-ack, så en
//   sent ansluten klient kan hoppa in på rätt ställe (se src/ui.js joinPhase).
//   startWindow = självspelets 15 s join-fönster FÖRE det befintliga trailer-steget.
//   En start FRÅN SPELLEDARPULTEN (startGame direkt) hoppar över fönstret.
// ─────────────────────────────────────────────────────────────────────────────
let phase = 'lobby';                 // 'lobby' | 'intro' | 'tutorial' | 'spel' | 'slutdel'
// Spelversion (Slice 1 + 6B): spelledaren väljer Flash/Mellan/Skola för NÄSTA parti. MELLAN är förvald
// standardversion vid serverstart (Slice 6B: legacy/Standard borttaget — alla tre är jämbördiga).
// Appliceras i newEngine() → gäller nästa beginGame(), aldrig ett pågående parti. runningVariant = vad
// det pågående/senaste partiet faktiskt byggdes med.
let selectedVariant = 'mellan';
let runningVariant = null;
foljVersion();
const START_WINDOW_SEC = 15;
let startWindowInt = null, startWindowLeft = null;

// ——— Gate 3 + 4: server-ägd tutorial-barriär + GEMENSAM nedräkning före runda 1 ———
// Problemet förr: varje skärm körde tutorialen i egen takt och FÖRSTA bänk som klickade klart
// startade runda 1 åt alla (ingen gemensam grind → osynk, någon fick countdown, någon inte).
// Nu: varje skärm säger 'tutReady' när den är klar. Servern väntar in ALLA levande människor
// (eller spelledarens TVINGA START, eller en lång failsafe mot en död bänk), kör EN nedräkning
// åt alla, och startar sedan runda 1 EN gång. Ingen skärm startar spelet själv längre.
let tutReady = new Set();            // lag som rapporterat "tutorial klar / redo" (Gate 3)
// Introts centralljud (ecoloco/rigg/intro): '1' när första skärmen börjar introt, 'ovning' när sista är klar ('0' vid avbrott),
// 'vanta' när någon är redo och väntar på de andra. Systemceremoni (riggSend, ej gatad).
let introSkarmar = new Set(), introSpelat = false;
// Centralmaktens repliker i introt (skärmarna äger tidslinjen → de ber om varje replik). Vitlista + "sagd"-spärr
// så repliken går EN gång till riggen fast flera bänkar ber om den; spärren nollas när introt rensas/nytt parti.
const INTRO_ROSTER = new Set(['intro_meddelande', 'uppdrag_mellan', 'uppdrag_flash', 'roller_intro', 'roller_strateg', 'roller_operator', 'roller_forhandlare', 'roller_slut']);
let introRosterSagda = new Set();
function introRensa() { if (introSkarmar.size) riggSend('ecoloco/rigg/intro', '0'); introSkarmar = new Set(); introSpelat = false; introRosterSagda = new Set(); }

// ——— Centralmaktens röster EFTER spelstart (kröning, pris, öråd, kris) ———
// Servern äger dessa händelser (kröningens filmklocka, prisstegningen, örådet) → den skickar repliken
// EN gång per tillfälle till riggens centralhögtalare, så en omladdad skärm eller flera bänkar aldrig
// kan ge dubbletter. Går på intro-kanalen (rost:<id>, ovanpå ev. bädd) via riggSend — ej gatad av riggSilent.
//   ETT reglage (rostAuto) gatar prisceremonins röster (led/eld/sab: intro → lagnamn → kommentar) OCH
//   örådsrösten ("hur har det gått i år"). Kröningen och krisvarningen kör ALLTID, oavsett reglage
//   (Klara 2026-12-17: intro + kröning + kris alltid; öråd + prisuppläsning tysta som default i Mellan/Skola).
//   rostAuto: öråd/prisröster PÅ i Flash, AV i Mellan/Skola (spelledaren slår på dem vid behov).
//   Nyckeln är TILLFÄLLET (pris:1:led, orad:3 …), inte bara id:t, så en replik som ska höras igen ett
//   senare år inte tystas av dubblettspärren.
// Introrösterna går en EGEN väg (case 'introRost', skärmdrivet) och spelas alltid — inte via detta reglage.
const ROST_SLUT = new Set([
  'ar_gatt_mellan', 'ar_gatt_flash', 'orad_samlas',
  'namn_oxen', 'namn_bjornen', 'namn_raven', 'namn_ornen',
  'sab_intro', 'sab_ingen', 'eld_intro', 'led_intro',
  'sab_komm_1', 'sab_komm_2', 'sab_komm_3', 'sab_komm_4', 'sab_komm_5',
  'eld_komm_1', 'eld_komm_2', 'eld_komm_3', 'eld_komm_4', 'eld_komm_5',
  'led_komm_1', 'led_komm_2', 'led_komm_3', 'led_komm_4', 'led_komm_5',
  'kroning_oxen', 'kroning_bjornen', 'kroning_raven', 'kroning_ornen', 'kroning_ingen', 'kris',
]);
const ROST_LAGKEY = { aker: 'oxen', skog: 'bjornen', tundra: 'raven', stad: 'ornen' };   // lag-id → djurnyckel i ljudfilerna
let rostAuto = false;          // live-flaggan: ska öråd + prisceremonins röster spelas automatiskt? (kröning/kris kör alltid)
const rostAutoDefault = v => v === 'flash';                         // variantens default när ingen override satts
const rostAutoFor = v => v === 'flash' ? true : (rostAutoOverride !== null ? rostAutoOverride : rostAutoDefault(v));   // Flash körs obemannat → ALLTID på; reglaget gäller bara Mellan/Skola (Klara 2026-12-17)
let rostSagda = new Set();     // tillfällen som redan spelats detta parti (nollas vid nytt parti/lobby)
let rostTimers = [];           // schemalagda delrepliker (pris-sekvens, kröningssteg) — rensas vid paus/omstart/lobby
function centralRost(id, tillfalle, alltid = false) {
  if (!alltid && !rostAuto) return;                 // öråd + prisröster gatas av reglaget; kröning/kris (alltid=true) kör ändå
  if (!ROST_SLUT.has(id)) return;                   // bara vitlistade slutnycklar
  if (rostSagda.has(tillfalle)) return;             // en gång per tillfälle
  rostSagda.add(tillfalle);
  riggSend('ecoloco/rigg/intro', 'rost:' + id);     // centralhögtalaren, ovanpå ev. bädd (hjärnan stoppar INTE musiken)
}
// "Örådet samlas. Hur har det gått i år?" — gatas av reglaget. Måste skickas EFTER award-scenen: hjärnan tystar
// pågående röst vid varje scenbyte, så när den skickades före hördes den aldrig (Klara 2026-12-17). En halv sekunds
// marginal, för varje riggmeddelande är ett eget mosquitto_pub och två samtidiga kan komma fram i fel ordning.
// NYCKELN är ceremonins löpnummer, inte året: motorn har redan räknat upp året när ceremonin körs (roundStart
// emitteras i endRound), så år 3:s ceremoni fick nyckeln "4" — och sista årets ceremoni (också år 4, inget nytt år)
// spärrades som dubblett → tyst öråds- och prisröst sista året (Klara 2026-12-21, bugglista punkt 3).
let cerNr = 0;
function rostOradSamlas(vanta = 500) {
  const tillfalle = 'orad:' + (cer?.nr ?? 'r' + engine.getState().round);
  rostTimers.push(setTimeout(() => centralRost('orad_samlas', tillfalle), vanta));
}
// Replikens längd i ms, uppskattad ur filstorleken (rösterna är CBR 128 kbit/s; ID3-taggen ger några tiotal ms marginal).
// Sökvägen tas ur spec/assets.json (samma fil som hjärnan spelar). Saknas filen → 2 s.
const ROST_ANDNING_MS = 350;
let _rostFiler = null; const _rostLangd = new Map();
function rostLangdMs(id) {
  if (_rostLangd.has(id)) return _rostLangd.get(id);
  let ms = 2000;
  try {
    _rostFiler ||= JSON.parse(readFileSync(join(ROOT, 'spec', 'assets.json'))).audio || {};
    const f = _rostFiler[id] || (_rostFiler.sfx || {})[id];
    if (typeof f === 'string') ms = Math.round(statSync(join(ROOT, f)).size * 8 / 128);
  } catch {}
  _rostLangd.set(id, ms);
  return ms;
}
function rostTystna() { rostTimers.forEach(clearTimeout); rostTimers = []; }   // avbryt schemalagda delrepliker
// Priset talas som en sekvens: "Årets X" → lagets namn → en slumpad kommentar, med paus emellan så de inte
// överlappar. Hjärnan stoppar ändå en pågående röst när nästa börjar → aldrig dubbelt vid snabb stegning.
function rostPris(typ, w, i) {
  const S = engine.getState(), bas = `pris:${cer?.nr ?? 'r' + S.round + (S.over ? 'slut' : '')}:${i}:${typ}`;   // löpnumret → priserna läses upp VARJE år, även sista (se rostOradSamlas)
  if (typ === 'sab' && !(w && w.teamId)) {                                  // ingen bov i år ("Ön andas ut") → EN ensam replik, inget namn/komm som pratar över (Klara 2026-12-21)
    centralRost('sab_ingen', `${bas}:ingen`);                               // "I år finns ingen sabotör att utse. Ön andas ut." (4,15 s; sista steget får hela ceremonyStepMs)
    return;
  }
  centralRost(`${typ}_intro`, `${bas}:intro`);                               // "Årets ledande företag/eldsjäl/sabotör"
  // Nästa replik börjar först när den förra är slut (längden ur ljudfilen) + en kort andning. Förr fasta 1,8 s:
  // "Årets ledande företag" är 2,1 s → lagnamnet klippte den (Klara 2026-12-21).
  const harLag = !!(w && w.teamId), namnId = harLag ? `namn_${ROST_LAGKEY[w.teamId] || w.teamId}` : null;
  const tNamn = rostLangdMs(`${typ}_intro`) + ROST_ANDNING_MS;
  if (harLag) rostTimers.push(setTimeout(() => centralRost(namnId, `${bas}:namn`), tNamn));
  const k = 1 + Math.floor(Math.random() * 5);                              // kommentarerna passar alla företag → fritt slumpval
  const tKomm = harLag ? tNamn + rostLangdMs(namnId) + ROST_ANDNING_MS : tNamn;
  rostTimers.push(setTimeout(() => centralRost(`${typ}_komm_${k}`, `${bas}:komm`), tKomm));
}

let tutReadyFailsafe = null;         // lång failsafe: en död/seg bänk ska aldrig låsa rummet
const TUT_READY_FAILSAFE_MS = 60000; // 60 s från första "redo" → tvinga gemensam countdown
let startCountdownInt = null, startCountdownLeft = null;   // Gate 4: gemensam 10→0 (synkad på alla skärmar)
const START_COUNTDOWN_SEC = 10;

const humanIds = () => TEAMS.filter(id => claims[id] && claims[id] !== 'bot');
const liveHumanIds = () => humanIds().filter(id => claims[id].readyState === 1);

// State bär även serverns driftflagga gmMode så spelledarpanelen kan spegla dem auktoritativt.
// claims (lag → 'human'|'bot'|null) rider med i VARJE meddelande så spelledarpanelens stations-lista
// alltid är färsk (ett lag som tappar sin skärm blir 'bot' → syns direkt på pulten).
function claimKinds() { return Object.fromEntries(TEAMS.map(id => [id, claims[id] === 'bot' ? 'bot' : claims[id] ? 'human' : null])); }
// Dilemma-katalog (id + namn) → spelledarpanelen kan erbjuda AKTIVERA DILEMMA under byggfasen (Slice 5).
// GM-katalog (spelledarpult, Mellan/Skola): ENDAST bank-gemensamma dilemman. Flash-only-dilemman
// (flashOnly, 2026-11-19) hålls ute så Mellan/Skola-pulten är oförändrad.
// GRANSKNING (Klara 2026-12-07): nya dilemman/erbjudanden med `granskning: true` är DOLDA i aktivt spel
// tills de godkänts. Lokalt test: starta servern med ECO_GRANSKNING=1 (läggs till i Flash-poolen + syns i
// spelledarpanelen) eller ECO_GRANSKNING=only (Flash-poolen = BARA granskningsposterna). Sätts aldrig i drift.
const GRANSKNING_TEST = process.env.ECO_GRANSKNING ? (process.env.ECO_GRANSKNING === 'only' ? 'only' : true) : false;
if (GRANSKNING_TEST) console.log(`⚠ GRANSKNINGSLÄGE (${GRANSKNING_TEST}): dolda dilemman/erbjudanden är PÅ — endast för lokalt test`);
const synlig = x => !x.granskning || GRANSKNING_TEST;
const LEGACY_DILEMMA_KATALOG = DILEMMAS.filter(d => !d.flashOnly && synlig(d)).map(d => ({ id: d.id, namn: d.namn }));
const GM_KATALOG = GM_EVENTS.map(e => ({ id: e.id, namn: e.namn }));                              // 4 direkta GM-händelser
const LEGACY_ROST_KATALOG = EVENTS.filter(e => e.typ === 'rost' && synlig(e)).map(e => ({ id: e.id, namn: e.rubrik })); // ja/nej-omröstningar (sponsrat m.fl.)
// SPELLEDARPANELENS KATALOGER (Klara 2026-12-16): har varianten cfg.gmPanel (spec/config/gm-panel.js) byggs BÅDA katalogerna ur den listan
// (exakt åtta, i listans ordning) — annars (Flash) gäller de gamla filtren ovan. Beräknas per meddelande: följer vald/pågående variant.
function panelKataloger(cfg) {
  const p = cfg && cfg.gmPanel;
  if (!p) return { dilemma: LEGACY_DILEMMA_KATALOG, rost: LEGACY_ROST_KATALOG };
  const namn = (kind, id) => kind === 'event' ? EVENTS.find(e => e.id === id)?.rubrik : dilemmaById(id)?.namn;
  const lista = kind => p.filter(x => x.kind === kind && namn(kind, x.id)).map(x => ({ id: x.id, namn: namn(kind, x.id) }));
  return { dilemma: lista('dilemma'), rost: lista('event') };
}
// Motor-config + granskningsflaggan (bara när servern startats i testläge).
const engineCfg = () => ({ ...buildEngineConfig(manifest.config || {}, selectedVariant), ...(GRANSKNING_TEST ? { granskningTest: GRANSKNING_TEST } : {}) });
// DOLD omröstning (erbjudande med dold:true): skicka bara ATT ett lag röstat (null), inte VAD, tills
// beslutet avgjorts → ingen klient kan se rösterna i förväg. Resultatet avslöjas samtidigt för alla.
function maskeraRoster(S) {
  const p = S?.proposal;   // S kan vara null (motor skapad men parti ej startat)
  if (!p || p.resolved || !p.event?.dold) return S;
  return { ...S, proposal: { ...p, votes: Object.fromEntries(Object.keys(p.votes).map(k => [k, null])) } };
}
// variant: valet för nästa parti (selected) + vad pågående parti faktiskt kör (running) + alternativen.
// Följer med i VARJE meddelande så spelledarpanelen alltid kan visa aktuell version (Slice 1).
// mode = valda variantens onboarding-läge (flash=selfplay/mellan=tutorial) → klienten vet redan i lobbyn
// om STARTA ska köra tutorial eller starta direkt (innan motorn/config finns).
function variantInfo() { return { selected: selectedVariant, running: runningVariant, options: VARIANT_IDS, mode: buildEngineConfig(manifest.config || {}, selectedVariant).mode }; }
// Lobby-config: även utan igångsatt parti ska varje send() bära en GILTIG config (vald variants),
// annars blir reader.cfg = undefined i klienten och init-koden (E().cfg.rounds) kastar → döda knappar.
function lobbyCfg() { return engineCfg(); }
function send(ws, obj) { if (ws && ws !== 'bot' && ws.readyState === 1) ws.send(JSON.stringify({ ...obj, phase, claims: claimKinds(), variant: variantInfo(), config: engine ? engine.cfg : lobbyCfg(), state: engine ? { ...maskeraRoster(engine.getState()), gmMode, rostAuto, rostAutoOverride, started, orad: !!(politics || (dilemma && !dilemma.buildPhase)), dilemmaKatalog: panelKataloger(engine.cfg).dilemma, gmKatalog: GM_KATALOG, rostKatalog: panelKataloger(engine.cfg).rost } : null })); }
function broadcast(obj) { for (const ws of wss.clients) send(ws, obj); }
// ÖVERVAKNING: spegla ett RIKTAT meddelande (t.ex. en bytesförfrågan) till observatörsskärmar som
// tittar på just det laget (ws._observe === lag). Rör inte den vanliga spelartrafiken (additivt).
function tillObservatorer(lag, obj) { if (!lag) return; for (const ws of wss.clients) if (ws.readyState === 1 && ws._observe === lag) send(ws, obj); }
function lobbyMsg() {
  return { type: 'lobby', started, spelledare: gmMode, rostAuto: rostAutoFor(selectedVariant), rostAutoOverride,   // rostAuto = så panelen kan spegla röst-reglaget redan i lobbyn (variantens default, eller spelledarens override) · rostAutoOverride = null/true/false så panelen vet om det är tvingat · spelledare på → klienterna gömmer STARTA · gm → pultens reglage
    claims: claimKinds() };
}

// ─────────────────────────────────────────────────────────────────────────────
// KOPPLING 2 — intro-trailer (v2, 2026-11-25). Filmen är ett HTML-paket (assets/trailer-film/, HyperFrames)
// som skärmarna spelar TYST och synkat mot serverns klocka (skarm.html?start_at=<epoch-ms>, klockan på /time).
// Masterljudet spelas centralt av hjärnan på ecoloco/rigg/trailer = "1" (assets/audio/rigg/trailer.mp3).
// Ljus-cuesen läses ur filmens EGEN cue-fil (assets/trailer-film/rigg-cues.json, genererad ur filmens
// tidslinje) — en källa, ingen hårdkodad lista. Längden ur assets/trailer-film/film.json.
// Bara topics/format som firmwaren (rigg_arduino.ino) och hjärnan hanterar släpps igenom (se trailerCmdOk).
// ─────────────────────────────────────────────────────────────────────────────
const TRAILER_DIR = join(ROOT, 'assets', 'trailer-film');
const TRAILER_LEDTID_MS = parseInt(process.env.TRAILER_LEDTID_MS) || 1500;   // start_at = nu + ledtid (skärmarna hinner ladda)
const TR = 'ecoloco/rigg/out/';
function trailerCmdOk(topic, payload) {
  if (topic === 'ecoloco/rigg/trailer') return payload === '1' || payload === '0';   // hjärnan: exakt "1"/"0", aldrig JSON
  if (/^ecoloco\/rigg\/out\/led\/[1-4]$/.test(topic)) return typeof payload === 'object' && payload !== null;
  if (topic === TR + 'fx') return typeof payload === 'object' && ['none', 'wave', 'countdown', 'chase'].includes(payload?.fx);
  if (/^ecoloco\/rigg\/out\/spot\/[1-4]$/.test(topic) || topic === TR + 'blandare') return payload === '0' || payload === '1';
  return false;
}
function lasTrailer() {
  try {
    const film = JSON.parse(readFileSync(join(TRAILER_DIR, 'film.json')));
    const fil = JSON.parse(readFileSync(join(TRAILER_DIR, 'rigg-cues.json')));
    let bort = 0;
    const cues = (fil.cues || []).map(c => ({ t: Math.max(0, Number(c.t) || 0), id: c.id, label: c.vad || c.id,
      cmds: (c.cmds || []).filter(m => trailerCmdOk(m.topic, m.payload) || (bort++, false)) }))
      .sort((a, b) => a.t - b.t);
    if (bort) console.warn(`[trailer] ${bort} kommandon i rigg-cues.json avvisade (topic/format som firmwaren inte hanterar)`);
    return { dur: Number(film.duration_s) || 30, cues, saker: (fil.saker_slackning?.cmds || []).filter(m => trailerCmdOk(m.topic, m.payload)) };
  } catch (e) {
    console.warn(`[trailer] kunde inte läsa assets/trailer-film/{film,rigg-cues}.json (${e.message}) — trailern spelas utan ljus-cues`);
    return { dur: 30, cues: [], saker: [] };
  }
}
const TRAILER = lasTrailer();
const TRAILER_DUR = TRAILER.dur;   // filmens längd (s) → skärmens och flödets failsafes
// Säker släckning (skip/avbrott/slut): blandaren av, pilar av, fx av, alla sidor svarta.
const TRAILER_SLACK = [
  { topic: TR + 'blandare', payload: '0' }, { topic: TR + 'fx', payload: { fx: 'none', speed: 50 } },
  ...[1, 2, 3, 4].map(n => ({ topic: TR + 'spot/' + n, payload: '0' })),
  ...[1, 2, 3, 4].map(n => ({ topic: TR + 'led/' + n, payload: { h: 0, s: 0, v: 0 } })),
];

function fireTrailerCue(cmds) {
  for (const c of cmds) {
    const payload = (c.payload && typeof c.payload === 'object') ? JSON.stringify(c.payload) : String(c.payload);
    riggSend(c.topic, payload);   // lågnivå, ungated — trailern är en systemceremoni (som paus)
  }
}
function clearTrailerTimers() { for (const t of trailerTimers) clearTimeout(t); trailerTimers = []; }
function stopTrailer() {
  const korde = trailerPlaying;
  clearTrailerTimers();
  trailerPlaying = false;
  riggSend('ecoloco/rigg/trailer', '0');   // stoppa ev. centralt trailer-ljud (hjärnan)
  if (korde) fireTrailerCue(TRAILER_SLACK);  // avbruten mitt i: säker blackout (c17 kan ha satt blandaren på)
}
// playTrailer: broadcasta 'trailer' (med start_at) till skärmarna, starta ljudet och ljus-cuesen på start_at,
// och vid filmens slut broadcasta 'trailerDone'. Fas-gardat (en flagga) + rör aldrig motorn.
function playTrailer() {
  if (trailerPlaying) return;              // kör aldrig två trailrar samtidigt
  trailerPlaying = true;
  phase = 'intro';                         // trailern/introt rullar → late-join hoppar in i introt
  trailerPlayedAuto = true;                // auto-vägen fyrar bara en gång per lobby-cykel
  const src = manifest.onboarding?.trailer || '';
  const startAt = Date.now() + TRAILER_LEDTID_MS;
  console.log(`[trailer] start om ${TRAILER_LEDTID_MS} ms — ${TRAILER.cues.length} ljus-cues ur rigg-cues.json, ${TRAILER_DUR} s`);
  broadcast({ type: 'event', event: 'trailer', payload: { src, dur: TRAILER_DUR, start_at: startAt } });
  clearTrailerTimers();                    // rensa ev. gamla timers UTAN att röra ljud-topicen (ingen 0→1-race)
  const vid = t => Math.max(0, startAt + Math.round(t * 1000) - Date.now());
  // Masterljudet: c00 i cue-filen skickar ecoloco/rigg/trailer = "1" vid t = 0 (= start_at), som skärmarna.
  trailerTimers = TRAILER.cues.map(cue => setTimeout(() => {
    fireTrailerCue(cue.cmds);
    console.log(`[trailer] cue ${cue.id} ${cue.t.toFixed(2)}s · ${cue.label}`);
  }, vid(cue.t)));
  trailerTimers.push(setTimeout(() => {
    trailerPlaying = false;
    riggSend('ecoloco/rigg/trailer', '0');   // trailern slut → nollställ ljud-topicen (nästa "1" startar om rent)
    broadcast({ type: 'event', event: 'trailerDone' });
    console.log('[trailer] klar');
  }, vid(TRAILER_DUR + 0.3)));
}
// AUTO: alla fyra lag MÄNNISKO-claimade i lobbyn, spelet ej startat, trailern ej körd → en gång.
// Konservativ: kräver fyra LEVANDE människo-anslutningar. Command-vägen ({cmd:'trailer'}) är huvudväg.
function maybeAutoTrailer() {
  if (started || trailerPlaying || trailerPlayedAuto) return;
  const allaManniskor = TEAMS.every(id => claims[id] && claims[id] !== 'bot' && claims[id].readyState === 1);
  if (allaManniskor) playTrailer();
}

// ——— 15 s start-fönster (självspel) ———
// Första STARTA-trycket från en SPELARE öppnar ett join-fönster: fasen står kvar i 'lobby',
// servern broadcastar en synlig nedräkning, och fler kan claima sina lag. Vid 0 → 'startGo' →
// klienterna kör det BEFINTLIGA flödet (trailer → tutorial → runda 1). Avbryts vid omstart.
// Variant med startVantaAlla (Flash): varje bänk måste trycka STARTA. Filmen startar först när alla anslutna bänkar har
// tryckt — ingen blir bot under väntan. Rör ingen någon skärm på START_OVERGIVEN_SEK har gruppen gått → startskärmen.
const START_OVERGIVEN_SEK = parseFloat(process.env.START_OVERGIVEN_SEK) || 120;
let startRedo = null;   // Set med lag som tryckt STARTA, eller null = vanligt 15 s-fönster
function openStartWindow(byLag) {
  if (gmMode) { console.log(`[spel] STARTA från ${byLag || 'bänk utan lag'} ignorerad — MED spelledare (spelledaren startar)`); broadcast(lobbyMsg()); return; }
  if (startWindowInt) {                                         // redan öppet: räkna in laget (eller ignorera dubbeltryck)
    if (startRedo && byLag && !startRedo.has(byLag)) { startRedo.add(byLag); startWindowLeft = startWindowTotal; startWindowSteg(0); }
    return;
  }
  if (phase !== 'lobby' && !started) return;                    // film/uppdrag rullar redan
  if (started && engine && !engine.getState().over) return;     // pågår redan
  if (started) resetToLobby('spelare');                         // avslutat parti ligger kvar → städa bort det först, annars nekar skärmarna startGo
  const vantaAlla = !!lobbyCfg().startVantaAlla;
  startRedo = vantaAlla ? new Set(byLag ? [byLag] : []) : null;
  startWindowLeft = startWindowTotal = vantaAlla ? START_OVERGIVEN_SEK : START_WINDOW_SEC;
  console.log(`[spel] start-fönster (${vantaAlla ? 'väntar på alla lag' : startWindowTotal + ' s'}) öppnat av ${byLag || 'bänk utan lag'}`);
  startWindowInt = setInterval(() => startWindowSteg(1), 1000);
  startWindowSteg(0);
}
let startWindowTotal = START_WINDOW_SEC;
function startWindowSteg(sek) {
  startWindowLeft -= sek;
  const humans = liveHumanIds();
  const allaRedo = !!startRedo && humans.length > 0 && humans.every(id => startRedo.has(id));
  if (startWindowLeft > 0 && !allaRedo) {
    broadcast({ type: 'startWindow', left: startWindowLeft, total: startWindowTotal, ...(startRedo ? { klara: humans.filter(id => startRedo.has(id)), humans: humans.length } : {}) });
    return;
  }
  if (startRedo && !allaRedo) { console.log('[spel] alla lag tryckte aldrig STARTA och ingen rör skärmarna → attract'); tillAttract('auto'); return; }
  clearInterval(startWindowInt); startWindowInt = null; startWindowLeft = null;
  startRedo = null;
  console.log(`[spel] start-fönster klart${allaRedo ? ' (alla lag redo)' : ''} → startGo (kör det riktiga flödet)`);
  broadcast(lobbyMsg());
  broadcast({ type: 'startGo' });
}
function cancelStartWindow(silent) {
  if (startWindowInt) { clearInterval(startWindowInt); startWindowInt = null; }
  startWindowLeft = null; startRedo = null;
  if (!silent) broadcast({ type: 'startWindowCancel' });
}

// ——— Gate 3: tutorial-barriär — när släpps den gemensamma nedräkningen? ———
// En skärm säger 'tutReady' när dess tutorial är klar. När alla LEVANDE människor är redo (eller
// spelledaren tvingar, eller failsafen löser ut) → kör den gemensamma nedräkningen.
function maybeStartCountdown() {
  if (started || startCountdownInt) return;
  const humans = liveHumanIds();
  if (humans.length === 0) return;
  if (humans.every(id => tutReady.has(id))) startSharedCountdown();
}
// ——— Gate 4: EN nedräkning åt alla, sedan starta runda 1 EN gång ———
function startSharedCountdown() {
  if ((started && !engine?.getState().over) || startCountdownInt) return;
  clearTimeout(tutReadyFailsafe); tutReadyFailsafe = null;
  startCountdownLeft = START_COUNTDOWN_SEC;
  console.log('[spel] GEMENSAM nedräkning → runda 1 (server-ägd grind)');
  riggSend('ecoloco/rigg/ceremoni', 'countdown');   // SYSTEMCEREMONI (ungated, som trailer/paus): riser + LED-chase spelar i BÅDA lägena
  broadcast({ type: 'startCountdown', left: startCountdownLeft, total: START_COUNTDOWN_SEC });
  startCountdownInt = setInterval(() => {
    startCountdownLeft--;
    if (startCountdownLeft > 0) {
      broadcast({ type: 'startCountdown', left: startCountdownLeft, total: START_COUNTDOWN_SEC });
    } else {
      clearInterval(startCountdownInt); startCountdownInt = null; startCountdownLeft = null;
      riggSend('ecoloco/rigg/ceremoni', 'climax');  // SYSTEMCEREMONI (ungated): vitt climax → rundans look (hjärnan)
      beginGame();
    }
  }, 1000);
}
function cancelStartCountdown(silent) {
  if (startCountdownInt) { clearInterval(startCountdownInt); startCountdownInt = null; }
  startCountdownLeft = null;
  if (!silent) broadcast({ type: 'startCountdownCancel' });
}

// Starta själva partiet (EN gång). Rums-flödet når hit via den gemensamma nedräkningen; replay/direkt-
// start (playAgain, lokalt) når hit via 'startGame'-meddelandet. gmMode följer versionen (newEngine) —
// de ägs av spelledarpanelens läges-toggle (annars nollades "MED spelledare" vid varje start).
function beginGame() {
  if (started && engine && !engine.getState().over) return;
  cancelStartWindow(true);
  cancelStartCountdown(true);
  clearTimeout(tutReadyFailsafe); tutReadyFailsafe = null;
  introSkarmar = new Set(); introSpelat = false; introRosterSagda = new Set();
  stoppaKroning();
  stopTrailer(); trailerPlayedAuto = false;
  for (const id of TEAMS) if (!claims[id] || claims[id] === 'bot' || claims[id].readyState !== 1) claims[id] = claims[id] && claims[id] !== 'bot' && claims[id].readyState === 1 ? claims[id] : 'bot';
  started = true;
  phase = 'spel';                              // motorn körs → late-join tar över en bot via claim
  tutBeats = {}; tutReady = new Set();
  igenRedo = null;
  TEAMS.forEach(touchLag);                     // nytt parti → inaktivitetsklockan från noll
  newEngine();
  stat.startaParti({ variant: runningVariant || 'standard', manniskor: humanIds().length });
  broadcast(lobbyMsg());
  engine.start();
}

// ——— Spelledarens OMSTART → alla till lobbyn (när som helst) ———
// Stoppar allt (fönster/trailer/timer), nollställer started + motorn, sätter phase='lobby' och
// broadcastar 'tilllobby' så varje klient river ner det den håller på med (overlays, solo-tutorial,
// trailer) och visar lobbyn. Motorn = null → samma tillstånd som vid serverstart innan första partiet.
// orsak: 'spelledare' | 'spelare' (STARTA på ett avslutat parti) | 'auto' (ingen kvar) → skärmarna väljer text efter den.
function resetToLobby(orsak = 'spelledare') {
  stat.avbrytParti();   // ett parti som inte spelades klart loggas inte (avslutade är redan skrivna vid gameEnd)
  cancelStartWindow(true);
  cancelStartCountdown(true);
  tutReady = new Set();
  clearTimeout(tutReadyFailsafe); tutReadyFailsafe = null;
  introRensa();
  stoppaKroning();
  riggSend('ecoloco/rigg/intro', '0'); rostSagda = new Set();   // tysta ev. kvarvarande Centralmakt-röst + nollställ tillfällen vid återgång till lobbyn
  stopTrailer();
  broadcast({ type: 'event', event: 'trailerDone' });   // stäng ev. trailer-overlay på skärmarna
  stopTimer();
  gmCueAv(); clearTimeout(cerTimer);
  slutdel = null; cer = null; lastAwards = null; resolvingNow = false;
  clearTimeout(politicsTimer); clearTimeout(botOrdforandeTimer); politics = null; clearTimeout(dilemmaTimer); clearTimeout(botDilemmaTimer); clearTimeout(yearT); dilemma = null;   // ÖRÅD-politik avbryts vid omstart
  started = false; paused = false; utrop = false; autoPaused = false; clearTimeout(crisisTimer); crisisTimer = null; stangNoll(); nollRunda = 0; riggEvTimers.forEach(clearTimeout); riggEvTimers = []; clearTimeout(eventCooldownTimer); eventCooldownTimer = null; crisisDueRound = 0;
  klar = new Set(); tutBeats = {}; awardsVantar = new Set(); trailerPlayedAuto = false;
  for (const id of TEAMS) if (claims[id] === 'bot') claims[id] = null;   // släpp botarna, behåll människornas platser
  // En bänk vars lag en bot tagit över är fortfarande ansluten och tror att den har laget → ge tillbaka det.
  // (Annars räknas den inte som människa nästa omgång: Mellans nedräkning startade aldrig efter övningsåret.)
  atertaLag();
  igenRedo = null; igenMs = 0; slutMs = 0; overgivetMs = 0; hadeManniska = false;
  engine = null; rigg = null; session = null;
  phase = 'lobby';
  foljVersion();                                      // lobbyn visar versionen som är vald för nästa parti
  riggSend('ecoloco/rigg/scen', 'attract');   // tillbaka till viloläge → attract-MUSIK på centralhögtalaren igen (ungated)
  console.log(`[spel] OMSTART → lobbyn (allt nollställt, orsak: ${orsak})`);
  broadcast({ type: 'event', event: 'tilllobby', payload: { orsak } });
  broadcast(lobbyMsg());
}

function atertaLag() { for (const ws of wss.clients) if (ws.readyState === 1 && ws._lag && (!claims[ws._lag] || claims[ws._lag] === 'bot')) { claims[ws._lag] = ws; touchLag(ws._lag); } }

// SPELA IGEN på slutrutan (självspel). Flash (startVantaAlla): alla bänkar måste trycka → gemensam nedräkning → år 1,
// utan film och uppdrag (Klara 2026-12-16). Övriga varianter: direkt till år 1.
let igenRedo = null, igenMs = 0;
// Har någon tryckt SPELA IGEN måste alla bänkar med spelare trycka inom 30 s (räknat från FÖRSTA trycket), annars → attract (Klara 2026-12-21).
const IGEN_VANTA_MS = (parseFloat(process.env.IGEN_VANTA_SEK) || 30) * 1000;
function spelaIgen(ws) {
  if (gmMode || phase === 'slutdel' || startCountdownInt || !engine?.getState().over) return;
  if (!engine.cfg.startVantaAlla || !ws._lag) { beginGame(); return; }
  if (!igenRedo) { igenRedo = new Set(); igenMs = 0; atertaLag(); broadcast(lobbyMsg()); console.log(`[spel] SPELA IGEN från ${ws._lag} — väntar på alla lag`); }
  igenRedo.add(ws._lag);
  igenSteg();
}
function igenSteg() {
  const humans = liveHumanIds(), klara = humans.filter(id => igenRedo.has(id));
  broadcast({ type: 'igenVantar', klara, humans: humans.length });
  if (klara.length && klara.length === humans.length) { igenRedo = null; startSharedCountdown(); }
}

// Hela vägen till ATTRACT-skärmen (ny grupp): spelledarens knapp, eller självspelets automatiska återgång.
function tillAttract(orsak) {
  resetToLobby(orsak);                                // nollställ allt (motor/timers/started) → lobby-läge
  broadcast({ type: 'event', event: 'tillattract' }); // skärmarna lägger attract-skärmen överst + spelar filmen
  riggSend('ecoloco/rigg/scen', 'attract');           // riggen till viloläge (ungated → även i spelledarläge)
}

// SJÄLVSPELETS ÅTERGÅNG: utan spelledare finns ingen som trycker TILL LOBBYN. Två fall → attract:
//  1) partiet är slut och slutrutan har stått framme i SLUT_ATERGANG_MS,
//  2) gruppen gick mitt i (intro, övningsår eller parti) och bara botar har spelat i OVERGIVET_MS.
// Gör ingenting så länge en spelledare är på.
function sjalvspelTick(ms) {
  if (gmMode || phase === 'lobby' || phase === 'slutdel') { slutMs = 0; overgivetMs = 0; return; }
  if (engine?.getState().over) {
    overgivetMs = 0;
    if (startCountdownInt) return;                       // alla har tryckt SPELA IGEN → nedräkningen rullar
    if (igenRedo) {                                      // någon har tryckt: vänta på de andra så länge någon rör en skärm
      igenMs += ms; igenSteg();
      if (igenRedo && igenMs >= IGEN_VANTA_MS) { console.log('[spel] självspel: alla tryckte aldrig SPELA IGEN → attract'); tillAttract('auto'); }
      return;
    }
    slutMs += ms;
    const ceremoni = kron ? kroningLangd(kron.data, kron.filmPaus || 0) * 1000 : finaleSent ? 0 : 180000;   // 180 s = skyddsnät om finalen aldrig kom
    if (slutMs >= ceremoni + SLUT_ATERGANG_MS) { console.log('[spel] självspel: ingen tryckte på slutrutan → attract'); tillAttract('auto'); }
    return;
  }
  slutMs = 0;
  // Flash: JA, KÖR! väntar in alla bänkar utan tidsgräns. Rör ingen någon skärm har gruppen gått → attract. (+40 s = uppdragstexten)
  if (!started && phase === 'tutorial' && !startCountdownInt && lobbyCfg().startVantaAlla) {
    forspelMs += ms;
    if (forspelMs >= (START_OVERGIVEN_SEK + 40) * 1000) { console.log('[spel] självspel: alla lag tryckte aldrig JA, KÖR! → attract'); tillAttract('auto'); return; }
  } else forspelMs = 0;
  if (liveHumanIds().length) { hadeManniska = true; overgivetMs = 0; return; }
  if (!hadeManniska) return;
  overgivetMs += ms;
  if (overgivetMs >= OVERGIVET_MS) { console.log('[spel] självspel: alla har gått → attract'); tillAttract('auto'); }
}
setInterval(() => sjalvspelTick(1000), 1000);

function newEngine() {
  runningVariant = selectedVariant;   // lås partiets version NU → senare variantbyte rör inte detta parti
  rostAuto = rostAutoFor(runningVariant);    // automatiska Centralmakt-röster: Flash på / Mellan-Skola av som default, men spelledarens override vinner
  engine = new EcoLoco(engineCfg());
  foljVersion();                      // med/utan spelledare följer partiets version (+ speglas in i motorn)
  engine.cfg.autoEventAtStart = false;   // händelsen körs INTE vid årsstart (i örådet) → servern kör den ~30 s in i året
  lastAwards = null; cer = null; slutdel = null; lastGameEnd = null; finaleSent = false; autoPaused = false; stangNoll(); nollRunda = 0; clearTimeout(crisisTimer); crisisTimer = null; riggEvTimers.forEach(clearTimeout); riggEvTimers = []; clearTimeout(eventCooldownTimer); eventCooldownTimer = null; crisisDueRound = 0;
  rostSagda = new Set(); rostTystna();   // nytt parti → nollställ röst-tillfällen och avbryt ev. schemalagda delrepliker
  clearTimeout(politicsTimer); clearTimeout(botOrdforandeTimer); politics = null;
  clearTimeout(dilemmaTimer); clearTimeout(botDilemmaTimer); clearTimeout(yearT); dilemma = null;
  // Persistens: ny session (sessionId = tidsstämpel) med metadata-startrad. Fire-and-forget, data/ gitignorerad.
  session = newSession(ROOT, { config: engine.cfg, gmMode, version, claims });
  attachMqtt(engine);  // MQTT-sömmen: console-mock tills broker kopplas (byt publish i src/mqtt.js)
  gmCueAv();
  rigg = attachRigg(engine, { publish: beslutPublish, gm: gmMode, isPaused: () => paused });  // förstärkningsriggen: semantiska cues (paus fryser award-takten)
  const relay = ev => payload => broadcast({ type: 'event', event: ev, payload });
  for (const ev of ['start', 'build', 'trade', 'proposalOpened', 'proposalResolved', 'dilemmaOpened', 'dilemmaResolved', 'income', 'ohalsa', 'event', 'companyEvent', 'crisis', 'roundReplay', 'roundEnd', 'gameEnd'])
    engine.on(ev, relay(ev));
  // KRIS → riggen via EN semantisk cue. Dirigenten (hjarna-stubb.py) översätter: blandare + röd puls + 15s-timer.
  // 15s-timern och LED-looken ligger i DIRIGENTEN, inte här.
  engine.on('crisis', p => { riggPublish('ecoloco/rigg/kris', p.on ? '1' : '0'); if (p.on) centralRost('kris', 'kris:' + engine.getState().round, true); });   // öhälsokris → Centralmakten varnar ALLTID (en gång per runda, ej gatad av reglaget)
  // Företagshändelser (kriser + prestationer): pausa byggfasen ~10 s, visa händelsen, sedan resolve
  // (motorns kö processar nästa om fler ligger och väntar).
  // Företagshändelse (kris/prestation/öhälsohändelse): FRYS spelet kort (EVENT_PAUSE_MS), visa rutan, sen
  // RESUME. Ligger fler i motorns kö LÖSES de inte direkt — en COOLDOWN av normalt spel (EVENT_COOLDOWN_MS)
  // får passera innan nästa köade händelse löses och visas. Effekten tillämpas i motorn vid emit (oförändrat).
  engine.on('companyEvent', p => {
    // Företagshändelser hör BYGGFASEN till. Om en (köad) händelse emittas UTANFÖR byggfasen — byggtimern
    // stoppad (prisutdelning/Ö-råd) eller mitt i resolve — ska belöningen ändå gälla (motorn har redan
    // applicerat den i _processNextCompanyEvent) men INGEN popup/paus visas, annars "läcker" t.ex. Grön
    // omställning / Framtidsvisionär in i Ö-rådet. Dränera ev. kö tyst (rekursivt via denna vakt).
    if (!timerInt || resolvingNow) {
      if (engine.getState().activeCompanyEvent) engine.companyEventResolved();
      return;
    }
    stangNoll();   // spelledaren körde en händelse medan "Ön är på 0" visades → händelsen tar över
    autoPaused = true;
    eventDismissed = new Set();   // ny händelse → nollställ vilka skärmar som klickat bort den
    broadcastPause();   // auto=true → klienten fryser/blockerar men visar INGEN paus-overlay (bara händelserutan)
    rigghandelse(p);   // ljud + ljus
    clearTimeout(crisisTimer);
    crisisTimer = setTimeout(afterEventShow, RIGG_CUE_S * 1000 + EVENT_PAUSE_MS);   // riggens händelsesekvens (3 s) går FÖRE rutan — som spelledarens beslut (Klara 2026-12-16)
  });
  // Persistens-tap: SAMMA eventström som relä-broadcastas → en JSONL-rad per motorhändelse (payloads oförändrade).
  for (const ev of ['start', 'build', 'trade', 'proposalOpened', 'proposalResolved', 'dilemmaOpened', 'dilemmaResolved', 'income', 'ohalsa', 'event', 'companyEvent', 'crisis', 'roundReplay', 'roundEnd', 'award', 'gameEnd'])
    engine.on(ev, p => session?.logEvent(ev, p));
  // Härledda tal för summaryn: öhälsa per runda, händelser som slog, och summary vid gameEnd.
  engine.on('roundEnd', p => session?.noteOhRound(p.round, engine.getState().oh));
  engine.on('event', p => session?.noteEvent(engine.getState().round, p));
  engine.on('gameEnd', p => { lastGameEnd = p; session?.writeSummary(engine.getState(), p);
    stat.avslutaParti({ manniskorKvar: humanIds().length, utfall: p?.won ? 'vinst' : 'forlust', ar: engine.getState().round }); });
  // Award-ceremonin dirigeras av SERVERN i BÅDA lägen (awardCeremony → awardStep×N → awardDone) så
  // skärm + rigg kliver i EXAKT takt — fixar mqtt-lagget där LED-listen låg före skärmen. Ingen klient
  // och ingen rigg self-pacar längre. GM: spelledaren stegar via award_next. Selfplay: server-timer
  // (startAutoCeremony). 'award' broadcastas INTE rått längre; ceremonin bär vinnarna.
  engine.on('award', p => { lastAwards = p; });
  // ÖRÅD-politik: ordföranden lade → gå till röstning; förslag avgjort → visa resultat ~2,5 s, sedan nästa år.
  engine.on('proposalOpened', p => { if (p.type !== 'event') politicsToVote(p); });
  engine.on('proposalSettled', p => oradUppgorelse(p));   // FÖRE proposalResolved. Relä-broadcastas ALDRIG (privat per lag)
  engine.on('proposalResolved', p => {
    if (politics && p.type !== 'event') { politics.stage = 'done'; politics.resultat = p; clearTimeout(politicsTimer); politicsTimer = politikVanta(POLITICS_OUTRO_MS, endPolitics); }   // resultat-popup (~4 s) + ÅR-banderoll (~5 s) hinner spelas innan byggtimern startar
    else if (dilemma) { dilemma.stage = 'done'; clearTimeout(dilemmaTimer); setTimeout(dilemma.buildPhase ? endBuildDilemma : endDilemma, dilemma.buildPhase ? 5000 : 2500); }   // rost avgjord: GM byggfas → återuppta EFTER skärmens resultat (5 s, Klara 2026-12-09) · Flash Ö-råd → året
  });
  // Dilemma avgjort → visa resultatet, sedan: Ö-råd (Flash) → året · byggfas (GM) → återuppta.
  // Flash Ö-råd: håll resultatet längre så barn hinner läsa VILKET alternativ som genomfördes
  // (7 s vid beslut, 4,5 s vid oavgjort) — matchar klientens popup-tid. GM-byggfas (Mellan/Skola) oförändrad 2,5 s.
  engine.on('dilemmaResolved', p => {
    if (!dilemma) return;
    dilemma.stage = 'done'; clearTimeout(dilemmaTimer);
    // Byggfasen (spelledarens dilemma) håller lika länge som skärmens resultat-popup → byggtiden står still
    // tills resultatet visats klart (Klara 2026-12-09: förr 2,5 s → klockan gick ~4,5 s under resultatet).
    const hold = p && p.outcome ? 7000 : 4500;
    setTimeout(dilemma.buildPhase ? endBuildDilemma : endDilemma, hold);
  });
  engine.on('roundEnd', () => {
    if (!lastAwards) return;
    const steps = buildCeremonySteps(lastAwards);
    if (!steps.length) { cer = null; return; }   // ingen förändring → HOPPA prisutdelningen helt (ingen scen, inga cues)
    cer = { steps, i: -1, nr: ++cerNr };   // nr = ceremonins löpnummer → röstnyckel (se rostOradSamlas)
    if (gmMode) {
      rigg.beginAwards();                                               // riggen går till award-scenen, väntar
      rostOradSamlas();
      broadcast({ type: 'event', event: 'awardCeremony', payload: { total: cer.steps.length } });
    } else {
      startAutoCeremony();   // selfplay: stegaren öppnar scenen + broadcastar awardCeremony på sitt FÖRSTA tick
    }                        // (deferrad → en synkron roundReplay hinner nolla cer innan något syns)
  });
  engine.on('roundStart', p => {
    resolvingNow = false; klar = new Set();
    broadcast({ type: 'event', event: 'roundStart', payload: p });
    if (p.round > 1) pauseForAwards(); else startTimer();   // runda 2+: timern väntar tills prisutdelningen klickats igenom
    // (maybeBotProposal triggas numera av rundtimern, BOT_POWER_WAIT_S in i rundan — inte här)
  });
  // OMSPEL (kris olöst): rundan raderas och spelas om. Ingen prisceremoni (rundan är ogjord) → starta
  // rundtimern direkt, i stället för pauseForAwards. 'roundReplay' broadcastas redan via relay-loopen ovan.
  // OBS GM-läge: en award-ceremoni för den FELADE rundan kan ha hunnit broadcastas; cer nollas här, men
  // samspelet skärm↔rigg vid omspel i GM-läge bör verifieras i rummet.
  engine.on('roundReplay', p => {
    resolvingNow = false; klar = new Set(); cer = null; clearTimeout(cerTimer);   // avbryt ev. påbörjad auto-ceremoni (rundan är ogjord)
    startTimer();   // maybeBotProposal triggas av timern (BOT_POWER_WAIT_S in i rundan)
  });
  engine.on('gameEnd', () => {
    stopTimer();
    // Kröningen: pågår ingen prisceremoni (t.ex. efter sista örådet) startar den nu; annars via fireFinale.
    if (engine.cfg.kroning && !cer) { clearTimeout(yearT); yearT = setTimeout(startKroning, 1500); }
    else if (!engine.cfg.kroning && !cer) avslutaUtanKroning();   // Skola: domen föll efter sista örådet, inte under prisutdelningen
  });
  // Sista året: ingen ny runda — prisutdelningen följs av ett sista öråd (utan pris → örådet direkt).
  engine.on('finalOrad', p => {
    resolvingNow = false; klar = new Set(); stopTimer();
    broadcast({ type: 'event', event: 'finalOrad', payload: p });
    if (!cer || !cer.steps.length) startOrad();
  });
  // VINST/FÖRLUST-FINALEN (ecoloco/rigg/final) skickas inte längre direkt här, utan som KRÖNING EFTER
  // prisutdelningen (fireFinale i advanceCeremony) — vinnarsidan tänds en sista gång, 2 s, sedan final.
  engine.on('proposalOpened', () => { checkBotVotes(); });
  engine.on('proposalResolved', () => { proposalCooldownUntil = Date.now() + PROPOSAL_COOLDOWN_MS; });   // kö-paus innan nästa förslag
}

// Fas-timers (Slice 6A): variant → ur cfg.phases; legacy → nuvarande konstanter. Inga hårdkodade
// tider åsidosätter en variants config.
function phaseT() { return phaseTimers(engine.cfg, { propose: PROPOSE_SECS, vote: VOTE_SECS }); }
function proposeSec() { return phaseT().propose; }
function voteSec() { return phaseT().vote; }          // rösta om ordförandens förslag
function dilemmaSec() { return phaseT().dilemma; }   // dilemman + spelledarens beslut mitt i året
function ceremonyStepMs(steps) {
  const tot = phaseT().prisutdelning;
  return tot != null && steps > 0 ? Math.max(1500, Math.round(tot * 1000 / steps)) : CEREMONY_STEP_MS;
}
function roundFull() {
  const b = phaseT().bygga;                 // variant: byggfasens längd ur config
  let full = b != null ? b : timerSecFor(engine.cfg, engine.getState().round);   // legacy: timerSecFor (oförändrat)
  // Flash: år 1 får extra byggtid för coachningen (config firstYearBonusSec). Bara år 1 → år 2+ oförändrat.
  const bonus = engine?.cfg?.firstYearBonusSec || 0;
  if (bonus && engine.getState().round === 1) full += bonus;
  return full;
}

function startTimer() {
  if (engine?.getState()?.finalOrad) return;     // sista örådet: inget nytt byggår
  stopTimer();
  const full = roundFull();
  timerLeft = full;
  let countdownFired = false;                 // 10 s-nedräkningen fyras en gång per runda
  // FÖRDRÖJDA ÖHÄLSOHÄNDELSER: avfyra nästa VÄNTANDE händelse var N:e AKTIVA byggsekund (motorns
  // ohalsaDelaySeconds, default 30). "Aktiv tid" = timerLeft minskar bara när vi INTE är pausade/auto-
  // pausade (raden nedan returnerar då) → manuell paus, dilemma-paus OCH händelse-popupens egen 10 s-paus
  // räknas alla bort automatiskt. Köade/väntande händelser som inte hinner visas bär vi över till nästa år
  // (de ligger kvar i motorns S.pendingOhalsa). Timern körs bara under byggfasen → inga händelser i andra faser.
  const delaySec = (engine?.cfg?.ohalsaDelaySeconds) || 30;
  let ohalsaNextMark = delaySec;              // aktiv-tids-märke (sekunder förflutna) för nästa väntande händelse
  broadcast({ type: 'timer', left: timerLeft, full });
  // (körs sist i startTimer, när klockan går: annars fryses spelet inte och rutorna radas upp på skärmarna)
  // ÅRSGATADE LOKALA KRISER: vid BÖRJAN av byggfasen (efter Ö-råd), köa kriser vars villkor (ackumulerad
  // skada + årskrav) redan är uppfyllda men som väntat på sitt tillåtna spelår. En gång/runda (startTimer
  // kallas även vid återupptagning efter paus/dilemma → guard mot upprepning; motorn är ändå idempotent).
  // Köade kriser presenteras via companyEvent-kön (10 s-paus), aldrig under bokslut/Ö-råd.
  timerInt = setInterval(() => {
    if (paused || autoPaused) return;   // manuell ELLER dilemma-auto-paus → frys nedräkningen (ambiencen loopar vidare).
    if (visaNoll()) return;
    timerLeft--;
    broadcast({ type: 'timer', left: timerLeft, full });
    // aktiv byggtid som förflutit = full − timerLeft. Vid varje N-sekundersmärke: visa nästa väntande
    // öhälsohändelse (om någon finns och ingen annan händelse visas just nu). Motorn applicerar effekten då.
    const elapsedActive = full - timerLeft;
    if (timerLeft <= HANDELSE_STOPP_S) engine.handelseStopp(true);   // året tar slut: nollställ kön
    else if (engine?.cfg?.ohalsaDelayed && elapsedActive >= ohalsaNextMark
        && !engine.getState().activeCompanyEvent && engine.getState().pendingOhalsa?.length) {
      const r = engine.fireNextPendingOhalsa();   // emit 'companyEvent' → companyEvent-handlern sätter autoPaused + 10 s
      if (r.ok) ohalsaNextMark += delaySec;       // nästa väntande efter ytterligare N aktiva sekunder
    }
    // Händelser kommer bara ur foretag/ohalsa (automatiskt via motorn) + gm (manuellt) — det gamla
    // fullt slumpade systemet är borttaget 2026-11-19.
    // 10 s kvar → NEDRÄKNING i riggen (ljus + ljud), samma cue som spelledarens NEDRÄKNING-knapp.
    // SYSTEMCEREMONI (ungated via riggSend) så den spelar i BÅDA lägena — även "med spelledare".
    if (timerLeft <= 10 && timerLeft > 0 && !countdownFired) { countdownFired = true; riggSend('ecoloco/rigg/countdown', 1); }
    if (timerLeft <= 0) { riggSend('ecoloco/rigg/countdown', 0); stopTimer(); forceResolve(); }
  }, 1000);
  // Nytt byggår: händelser får utlösas igen, och kriser vars villkor är uppfyllda köas (motorns kö: en i taget, med normalt spel emellan).
  const nyttAr = engine && engine.getState()?.round !== crisisDueRound;
  engine?.handelseStopp(false);
  if (nyttAr) { crisisDueRound = engine.getState().round; engine.fireDueCrises?.(); }
  if (nagonMansklighetKlar()) maybeResolve();   // KLAR-tryck som gjordes i glappet efter Ö-rådet (före byggtimern) räknas nu. Bara om någon tryckt: utan skärmar skulle en omspelad runda annars lösas om och om igen i samma anrop
}
function stopTimer() {
  for (const id of [...offers.keys()]) stangOffer(id, 'tiden är slut', 'tid');
  clearInterval(timerInt); timerInt = null;
  clearTimeout(awardsFailsafe); awardsFailsafe = null; awardsVantar = new Set();
}

// Paus: fryser BARA spelmotorn (nedräkning + bokslut). Soundscape/ambience loopar vidare.
// Utlöses av skärmknapp (WS), GM-kommando eller fysisk knapp/Blocks (ecoloco/spel/pause).
// Skickar ecoloco/rigg/paus (1/0) som SYSTEMSIGNAL (riggSend, ej gatad) → riggen visar paus-
// wave även i spelledarläge, tills paus släpps. Gäller i både auto- och spelledarläge.
// Sänd pausstatus till klienterna. `paused` = MANUELL spelledarpaus (klienten visar "Spelet är pausat"-
// overlayen). `auto` = händelse-/dilemma-paus (byggtimern fryses + bygge/handel blockeras, MEN ingen
// paus-overlay — händelse-/dilemmarutan är det som ska synas). Klienten skiljer på de två via dessa fält.
function broadcastPause() {
  broadcast({ type: 'paused', paused, auto: autoPaused, left: timerLeft, utrop: paused && utrop });
}

// Varför bygge/handel är blockerat vid auto-paus — RÄTT text beroende på orsak. En företagshändelse
// (kris ELLER prestation som EXPANSION) visas i popup-kön → "en händelse visas"; annars ett Ö-råds-/
// dilemmabeslut → "ett beslut pågår". (Tidigare visades alltid "dilemma pågår", även för händelser.)
function autoPauseReason() { return nollT || engine?.getState()?.activeCompanyEvent ? 'en händelse visas' : 'ett beslut pågår'; }

// Händelsens korta frystid är slut → RESUME spelet (skärmen klickbar, timern tickar igen). Ligger fler
// händelser i motorns kö: LÖS dem INTE direkt — vänta EVENT_COOLDOWN_MS av normalt spel, lös sedan den
// nuvarande (vilket får motorn att emit:a nästa → ny kort visning). Är kön tom: lös direkt (nollar aktiv).
// activeCompanyEvent står kvar under cooldownen → nya byggen köar bakom i stället för att fyra direkt.
function afterEventShow() {
  if (!engine) return;
  autoPaused = false;
  broadcast({ type: 'event', event: 'eventClosed' });   // alla skärmar stänger händelse-popupen samtidigt
  broadcastPause();   // auto=false; manuell paus (paused=true) består om spelledaren pausat
  clearTimeout(eventCooldownTimer);
  if (engine.getState().companyEventQueue.length > 0) {
    eventCooldownTimer = setTimeout(() => { if (engine) engine.companyEventResolved(); }, EVENT_COOLDOWN_MS);
  } else {
    engine.companyEventResolved();   // inget mer i kön → lös nuvarande (nollar activeCompanyEvent)
  }
}

// SISTA CHANSEN (Klara 2026-12-16): står ön på 0 under byggtiden får alla skärmar rutan "Ön är på 0", en gång per år.
// Regeln är oförändrad (motorn avgör vid bokslutet), men spelarna får veta den. Kollas i byggtimern → kommer alltid EFTER
// händelse-, dilemma- och politikrutor. Klockan står still tills alla tryckt bort rutan, högst EVENT_PAUSE_MS.
function visaNoll() {
  const S = engine?.getState();
  if (!S || S.oh > 0 || S.over || nollRunda === S.round || S.activeCompanyEvent) return false;
  nollRunda = S.round; autoPaused = true; eventDismissed = new Set();
  broadcastPause();
  broadcast({ type: 'event', event: 'sistaChansen', payload: {} });
  riggPublish(R_ + 'handelse', JSON.stringify({ id: 'on_pa_noll', ljus: 'rod', lag: [] }));   // riggen pulserar rött medan rutan visas
  nollT = setTimeout(stangNoll, EVENT_PAUSE_MS);
  return true;
}
function stangNoll() {
  if (!nollT) return;
  clearTimeout(nollT); nollT = null; autoPaused = false;
  riggPublish(R_ + 'handelse', JSON.stringify({ id: 'on_pa_noll', ljus: 'av', lag: [] }));
  broadcast({ type: 'event', event: 'eventClosed' });
  broadcastPause();
}

function setPaused(on) {
  on = !!on;
  if (on === paused || !started) return;
  paused = on;
  if (!paused) utrop = false;   // fortsätt (pausknapp, arkadknapp, Blocks) avslutar också ett utrop
  if (paused) rostTystna();   // frys schemalagda delrepliker (pris/kröning) under paus → ingen röst mitt i en frys
  broadcastPause();
  riggSend('ecoloco/rigg/paus', paused ? (utrop ? 'utrop' : 1) : 0);   // 'utrop' = paus + Centralmaktens signal + guldljus, musiken tystnar
  console.log(`[spel] paus = ${paused}`);
  if (!paused && politics?.stage === 'vote') checkBotVotes();   // en skärm kan ha tappats under pausen
  if (!paused && nagonMansklighetKlar() && engine?._decisionSystem === 'politics') maybeResolve();   // alla hann trycka AVSLUTA ÅR före eller under pausen
}

// UTROP: spelledaren vill säga något till alla. Pausar som pausknappen (inga handlingar, inga röster) men riggen spelar
// Centralmaktens signal och bänkarna visar "Meddelande från Centralmakten". Står spelet redan pausat blir pausen ett utrop.
function setUtrop(on) {
  on = !!on;
  if (!started || engine?.getState().over) return;
  if (on) {
    if (utrop && paused) return;
    utrop = true;
    if (paused) { riggSend('ecoloco/rigg/paus', 'utrop'); broadcastPause(); }
    else setPaused(true);
    console.log('[spel] UTROP: spelledaren talar');
  } else if (utrop) setPaused(false);
}

// Prisutdelning: visa full rundtid men låt den stå stilla tills alla levande människor
// klickat igenom award-korten (eller failsafen slår till — tappad klient ska inte frysa spelet).
// Prisutdelningens pris-ordning = samma som skärmen visar: 🏆 ledande → 🌱 eldsjäl → 💀 sabotör.
// led/eld hoppas över om de saknas; sab-kortet visas alltid (null = "Ön andas ut").
function buildCeremonySteps(aw) {
  const steps = [];
  if (aw.led) steps.push({ typ: 'led', w: aw.led });
  if (aw.eld) steps.push({ typ: 'eld', w: aw.eld });
  // Sabotör-platsen visas ALLTID när ceremonin ändå körs: en riktig bov, annars "ingen bov — ön andas ut"
  // (skärmens renderAwardCard visar meddelandet när w saknas; riggen tänder inget för ett tomt pris).
  if (aw.sab) steps.push({ typ: 'sab', w: aw.sab });
  else if (steps.length) steps.push({ typ: 'sab', w: null });
  return steps;
}

function pauseForAwards() {
  stopTimer();
  const full = roundFull();
  timerLeft = full;
  if (!cer || !cer.steps.length) {                 // ingen prisutdelning denna runda (ingen vinnare) → hoppa INTE över örådet
    broadcast({ type: 'timer', left: timerLeft, full, paused: true });
    return startOrad();                             // kör örådet direkt (det startar sedan årets timer via endPolitics/endDilemma)
  }
  broadcast({ type: 'timer', left: timerLeft, full, paused: true });
  // Rundtimern står stilla tills ceremonin når awardDone. GM: spelledarens award_next startar den.
  // Selfplay: serverns auto-stegare (startAutoCeremony → advanceCeremony) startar den. Ingen klient-gating.
}

// Stega prisutdelningen ETT pris (skärm-broadcast + rigg i exakt takt). Returnerar true när ceremonin
// är slut. Delas av GM (award_next, ett klick per pris) och selfplay (auto-stegaren nedan).
function advanceCeremony() {
  if (!cer) return true;
  rostTystna();                                                        // nästa pris → avbryt förra prisets ev. kvarvarande delrepliker (snabb GM-stegning)
  cer.i++;
  if (cer.i < cer.steps.length) {
    const s = cer.steps[cer.i];
    rigg?.showAward(s.typ, s.w);                                        // riggen tänder priset
    broadcast({ type: 'event', event: 'awardStep', payload: { typ: s.typ, w: s.w, i: cer.i, total: cer.steps.length } });
    rostPris(s.typ, s.w, cer.i);                                        // Centralmakten talar priset (intro → namn → slumpad kommentar)
    return false;
  }
  const over = engine.getState().over;
  rigg?.endAwards(over);
  broadcast({ type: 'event', event: 'awardDone', payload: { over } });
  cer = null;
  if (!over) { clearBenchResults(); startOrad(); }                     // prisceremonin klar → ÖRÅD (politik ELLER dilemma enl. version), sedan startar året
  else fireFinale();                                                   // KRÖNING: efter prisutdelningen → tänd vinnaren + final
  return true;
}

// KRÖNING (efter SISTA prisutdelningen, när sista steget klickats). Riggen är redan mörk (scen 'slut'
// från endAwards). Finale-cuen bär utfall + vinnarlag → HJÄRNAN kör sekvensen: mörker → kort paus →
// ljus + fanfar (vinnarsidan tänds för VINST, dystert rött för FÖRLUST). Final är SYSTEMCEREMONI (ungated).
// KRÖNINGSCEREMONIN: skärmarna får datan (tidslinjen ligger i spec/kroning.js) och riggen får samma steg
// på samma klocka (ecoloco/rigg/kroning). Systemceremoni (riggSend, ej gatad). Körs en gång per parti.
function stoppaKroning() { kronTimers.forEach(clearTimeout); kronTimers = []; kron = null; rostTystna(); stoppaSlutfilm(); }
// SLUTFILMEN (2026-12-17) spelas FÖRST, sedan kröningen. K1/K2 = Mellan förlust/vinst, K1F/K2F = Flash förlust/vinst.
// Samma mönster som introfilmen: HTML-paket i assets/slutfilm/<id>/ spelas tyst och synkat (skarm.html?start_at=),
// ljudet centralt av hjärnan (ecoloco/rigg/slutfilm = "<id>" → assets/audio/rigg/slutfilm-<id>.mp3), ljus-cues ur
// paketets rigg-cues.json. Saknas paketet för versionen (t.ex. Skola) går spelet direkt till kröningen.
const SLUTFILM_ID = { mellan: ['k1', 'k2'], flash: ['k1f', 'k2f'] };
function lasSlutfilm(id) {
  const dir = join(ROOT, 'assets', 'slutfilm', id);
  if (!existsSync(join(dir, 'skarm.html'))) return null;
  try {
    const film = JSON.parse(readFileSync(join(dir, 'film.json')));
    const fil = JSON.parse(readFileSync(join(dir, 'rigg-cues.json')));
    let bort = 0;
    const cues = (fil.cues || []).map(c => ({ t: Math.max(0, Number(c.t) || 0), id: c.id, label: c.vad || c.id,
      cmds: (c.cmds || []).filter(m => trailerCmdOk(m.topic, m.payload) || (bort++, false)) })).sort((a, b) => a.t - b.t);
    if (bort) console.warn(`[slutfilm] ${id}: ${bort} kommandon i rigg-cues.json avvisade`);
    return { id, src: `assets/slutfilm/${id}/skarm.html`, dur: Number(film.duration_s) || 30, cues };
  } catch (e) { console.warn(`[slutfilm] ${id}: kunde inte läsas (${e.message}) — kröningen kommer direkt`); return null; }
}
const SLUTFILM = Object.fromEntries(['k1', 'k2', 'k1f', 'k2f'].map(id => [id, lasSlutfilm(id)]));
let slutfilm = null;   // { id, src, dur, start_at, timers } medan slutfilmen spelas
function stoppaSlutfilm() {
  if (!slutfilm) return;
  slutfilm.timers.forEach(clearTimeout); slutfilm = null;
  riggSend('ecoloco/rigg/slutfilm', '0');
  fireTrailerCue(TRAILER_SLACK);
  broadcast({ type: 'event', event: 'slutfilmDone' });
}
function slutfilmPayload() { return { src: slutfilm.src, dur: slutfilm.dur, start_at: slutfilm.start_at }; }
// Spelar EN slutfilm: tyst HTML-paket synkat på skärmarna + ljudet centralt (hjärnan) + ljus-cues.
// startAt = wall clock då filmen börjar. Körs både fristående (via korKroning) och som paus mitt i kröningen.
function spelaSlutfilm(f, id, startAt) {
  const vid = t => Math.max(0, startAt + Math.round(t * 1000) - Date.now());
  slutfilm = { ...f, start_at: startAt, timers: [] };
  console.log(`[slutfilm] ${id} (${runningVariant}, ${lastGameEnd?.won ? 'vinst' : 'förlust'}) om ${Math.round(startAt - Date.now())} ms — ${f.dur} s, ${f.cues.length} ljus-cues`);
  riggSend('ecoloco/rigg/scen', 'slut');                 // släck ambiens + sidor innan filmen
  broadcast({ type: 'event', event: 'slutfilm', payload: slutfilmPayload() });
  slutfilm.timers.push(setTimeout(() => riggSend('ecoloco/rigg/slutfilm', id), vid(0)));
  for (const cue of f.cues) slutfilm.timers.push(setTimeout(() => fireTrailerCue(cue.cmds), vid(cue.t)));
  slutfilm.timers.push(setTimeout(() => {
    slutfilm = null;
    riggSend('ecoloco/rigg/slutfilm', '0');
    broadcast({ type: 'event', event: 'slutfilmDone' });
    console.log(`[slutfilm] ${id} klar → borgmästardelen`);
  }, vid(f.dur + 0.3)));
}
function startKroning() {
  if (kron || finaleSent || slutfilm || !lastGameEnd || !engine) return;
  const id = (SLUTFILM_ID[runningVariant] || [])[lastGameEnd.won ? 1 : 0];
  korKroning(id && SLUTFILM[id] ? id : null);            // filmId = null (Skola/saknat paket) → ceremonin rakt igenom
}
// KRÖNINGEN med slutfilmen INLAGD mitt i (Klara 2026-12-17): ö-domen (mätaren räknas upp → överlevde/föll)
// → SLUTFILM → tillbaka till kontrollrummet, borgmästaren. En enda tidslinje: kroningSteg(data, filmPaus)
// skjuter borgmästardelen filmPaus sekunder framåt och lägger in ett 'film'-steg som triggar filmen.
// Utan filmId → filmPaus = 0 och allt spelas som förr (Skolas separata avslut rörs inte).
function korKroning(filmId = null) {
  if (kron || finaleSent || !lastGameEnd || !engine) return;
  finaleSent = true;
  slutMs = 0;                                            // slutrutans återgångsklocka räknas från kröningen, inte från filmen
  stopTimer();
  const data = kroningData(engine.getState(), lastGameEnd);
  const f = filmId && SLUTFILM[filmId];
  const filmPaus = f ? (TRAILER_LEDTID_MS / 1000 + f.dur + 1) : 0;   // borgmästardelen väntar in filmens längd + liten buffert (justerbar)
  const steg = kroningSteg(data, filmPaus);
  kron = { data, start: Date.now(), filmPaus };
  riggSend('ecoloco/rigg/scen', 'slut');                 // släck ambiens + sidor innan ceremonin
  // Centralmaktens kröningsröster på SAMMA klocka (serverdrivet → en gång, aldrig från bänkarna):
  //   meddelande = "X år har gått" · krona = "Centralmakten utser <lag>" · ingen = ingen borgmästare.
  const argatt = runningVariant === 'flash' ? 'ar_gatt_flash' : 'ar_gatt_mellan';
  kronTimers = [];
  for (const x of steg) {
    const nar = 300 + x.t * 1000;
    if (x.steg === 'film') {                             // ö-domen klar → spela slutfilmen (borgmästardelen är redan framskjuten)
      kronTimers.push(setTimeout(() => spelaSlutfilm(f, filmId, Date.now() + TRAILER_LEDTID_MS), nar));
      continue;
    }
    kronTimers.push(setTimeout(() => riggSend('ecoloco/rigg/kroning', JSON.stringify({ steg: x.steg, lag: x.lag ?? null, vunnet: data.vunnet })), nar));
    let rid = null;
    if (x.steg === 'meddelande') rid = argatt;
    else if (x.steg === 'krona') { const lg = Array.isArray(x.lag) ? x.lag[0] : x.lag; rid = 'kroning_' + (ROST_LAGKEY[lg] || lg); }
    else if (x.steg === 'ingen') rid = 'kroning_ingen';
    if (rid) rostTimers.push(setTimeout(() => centralRost(rid, 'kroning:' + x.steg, true), nar));   // kröningsrösterna ALLTID (outro, ej gatade av reglaget)
  }
  broadcast({ type: 'event', event: 'kroning', payload: { data, forbi: 0, filmPaus } });
}
// Sista årets öråd är klart (förslag/dilemma avgjort eller inget att besluta) → motorn fäller domen.
function avslutaSistaOradet(vantan = 1200) {
  clearTimeout(yearT);
  yearT = setTimeout(() => { if (engine?.getState()?.finalOrad) engine.avslutaSistaOradet(); }, vantan);
}
// SKOLA (inget kroning): sista örådet är klart och ingen prisutdelning pågår → samma avslut som efter en sista prisutdelning
// (advanceCeremony): riggen mörk, skärmarna visar slutskärmen på awardDone{over}, sedan riggens slutsignal.
function avslutaUtanKroning() {
  if (finaleSent) return;
  stopTimer();
  rigg?.endAwards(true);
  broadcast({ type: 'event', event: 'awardDone', payload: { over: true } });
  fireFinale();
}
function fireFinale() {
  if (engine?.cfg?.kroning) { startKroning(); return; }
  if (finaleSent || !lastGameEnd) return;
  finaleSent = true;
  const ge = lastGameEnd;
  const win = ge.won && !!ge.winner;
  riggSend('ecoloco/rigg/final', JSON.stringify({ result: win ? 'win' : 'lose', lag: win ? ge.winner.teamId : null }));
}

// SELFPLAY: servern stegar ceremonin på en fast klocka så skärm + rigg kliver i takt. Första ticket
// öppnar scenen (beginAwards + awardCeremony); följande tick stegar ett pris var CEREMONY_STEP_MS.
// Paus fryser takten. Avbryts av clearTimeout(cerTimer) + cer=null (omstart/omspel).
const SKYLT_FAILSAFE_MS = 12000;   // selfplay: längsta väntan på att någon skärm visat ÖRÅD-skylten (bokslutet kan ta en stund)
// Finns någon ansluten spelskärm (bänk med lag, även bot-spelad, eller observatör)? Pulten räknas inte.
function obsSkarmar() { let n = 0; wss?.clients?.forEach(c => { if (c.readyState === 1 && (c._lag || c._observe)) n++; }); return n > 0; }
// PULTEN BORTA (Klara 2026-12-22): med spelledare väntar prisutdelningen på NÄSTA PRIS. Är ingen pult ansluten
// (stängd med hörnet, krasch, tappat nät) stegar ceremonin själv: första steget efter PULT_BORTA_MS, sedan i
// självspelets takt. Partiet byter INTE läge. Öppnas pulten igen landar den på aktuellt pris och tar över direkt.
const PULT_BORTA_MS = (parseFloat(process.env.PULT_BORTA_SEK) || 60) * 1000;
let pultBortaMs = 0, pultNastaMs = 0;
function pultAnsluten() { for (const ws of wss.clients) if (ws.readyState === 1 && ws._pult) return true; return false; }
function pultVakt(ms) {
  if (!gmMode || !started || !cer || paused || pultAnsluten()) { pultBortaMs = 0; pultNastaMs = 0; return; }
  pultBortaMs += ms;
  if (pultBortaMs < PULT_BORTA_MS || pultBortaMs < pultNastaMs) return;
  if (!pultNastaMs) console.log(`[spel] ingen spelledarpult ansluten på ${PULT_BORTA_MS / 1000} s — prisutdelningen stegar själv`);
  const klart = advanceCeremony();
  pultNastaMs = klart ? 0 : pultBortaMs + ceremonyStepMs(cer ? cer.steps.length : 1);
}
setInterval(() => pultVakt(1000), 1000);

function startAutoCeremony() {
  clearTimeout(cerTimer);
  const total = cer ? cer.steps.length : 0;
  cerTimer = setTimeout(function open() {
    if (!cer) return;
    rigg?.beginAwards();
    broadcast({ type: 'event', event: 'awardCeremony', payload: { total } });
    // ÖRÅD-skylten kommer på skärmen först när bokslutet spelats klart där (skärmens kö), och det tar olika lång tid.
    // Därför väntar servern in skärmens signal (introRost 'orad_samlas', se skyltVisas) innan rösten "Örådet samlas.
    // Hur har det gått i år?" skickas, och första priset kommer först när rösten hunnit tala klart (Klara 2026-12-21:
    // rösten kom före skylten och skylten byttes mot priserna innan rösten var klar). Failsafe om ingen skärm svarar.
    const ingenSkarm = !obsSkarmar();   // inga skärmar alls (bara botar utan bänk) → gå vidare direkt
    cer.skylt = () => {
      if (!cer || !cer.skylt) return;
      cer.skylt = null; clearTimeout(cerTimer);
      rostOradSamlas(300);
      cerTimer = setTimeout(step, 300 + rostLangdMs('orad_samlas') + 1200);   // rösten klar + ~1 s andrum → första priset
    };
    cerTimer = setTimeout(() => cer?.skylt?.(), ingenSkarm ? 300 : SKYLT_FAILSAFE_MS);
  }, 300);
  function step() {
    if (!cer) return;
    if (paused) { cerTimer = setTimeout(step, 400); return; }          // paus → vänta in fortsätt
    if (!advanceCeremony()) cerTimer = setTimeout(step, ceremonyStepMs(cer.steps.length));
  }
}
// ÅTERANSLUTNING / OMLADDAD SIDA MITT I PRISUTDELNINGEN: landa klienten på exakt det pris rummet
// visar NU — i stället för att missa ceremonin eller (som förr) spela om den från början. Speglar
// slutdel-återsändningen i hello-hanteraren. cer.i = -1 → ÖRÅD-skylten; i >= 0 → det aktuella priset.
// Den löpande auto-stegaren (selfplay) resp. spelledarens award_next (GM) fortsätter som vanligt för alla.
function resumeAwards(ws) {
  if (!started || !cer) return;
  if (cer.i < 0) {
    send(ws, { type: 'event', event: 'awardCeremony', payload: { total: cer.steps.length } });
  } else if (cer.i < cer.steps.length) {
    const s = cer.steps[cer.i];
    send(ws, { type: 'event', event: 'awardStep', payload: { typ: s.typ, w: s.w, i: cer.i, total: cer.steps.length } });
  }
}
function awardsKlar(lag) {
  if (!awardsVantar.has(lag)) return;
  awardsVantar.delete(lag);
  if (awardsVantar.size === 0 && !timerInt && started && !engine.getState().over) startTimer();   // (no-op i sista örådet)
}

// Röstlogik: botar röstar när alla (levande) människor röstat; döda/mänskliga eftersläntrare tvingas vid timeout.
function checkBotVotes() {
  if (!started || !engine) return;   // efter omstart-till-lobby finns ingen motor
  const p = engine.getState().proposal;
  if (!p || p.resolved) return;
  if (politics && paused) return;            // rådet står still under paus (setPaused kör igen när pausen släpps)
  const waiting = liveHumanIds().filter(id => p.votes[id] === undefined);
  if (waiting.length === 0) mockOpponentsVote(engine, humanIds());
}
function forceOpenVotes() {
  const p = engine.getState().proposal;
  if (!p || p.resolved) return;
  const uteblivna = humanIds().filter(id => p.votes[id] === undefined);
  if (politics) uteblivna.forEach(id => { politics.kalla[id] = 'tid'; });   // loggen: NEJ för att tiden gick ut (sätts före rösten, den sista avgör direkt)
  uteblivna.forEach(id => engine.vote(id, false));
  mockOpponentsVote(engine, humanIds());
}

// Stäng en ev. pågående företagshändelse-popup innan rundan löses → den ska aldrig ligga kvar
// in i prisutdelning/Ö-råd. Belöningen är redan applicerad; vi nollar paus/timer, säger åt skärmarna
// att stänga rutan. Resten av kön nollställs (handelseStopp).
function cancelCompanyEventPopup() {
  stangNoll();
  clearTimeout(crisisTimer); crisisTimer = null;
  clearTimeout(eventCooldownTimer); eventCooldownTimer = null;
  engine?.handelseStopp(true);
  if (engine?.getState()?.activeCompanyEvent) {   // även i pausen mellan två händelser, annars står den kvar som "aktiv" och låser kön resten av partiet
    if (autoPaused) { autoPaused = false; broadcast({ type: 'event', event: 'eventClosed' }); }
    try { engine.companyEventResolved(); } catch {}
  }
}
function forceResolve() {
  if (paused || resolvingNow || !started || engine.getState().over || engine.getState().finalOrad) return;
  resolvingNow = true;
  cancelCompanyEventPopup();   // byggfasen slut → ingen händelse-popup får följa med in i Ö-rådet
  forceOpenVotes();
  broadcast({ type: 'resolveStart' });
  mockOpponentsAct(engine, humanIds());
  engine.endRound();
}
// UTANFÖR BYGGTIDEN (2026-12-16): prisutdelning, Ö-råd/dilemma och tiden mellan år har ingen byggtimer. Där får varken KLAR-tryck
// eller anslutningsbyten utlösa ett årsslut — annars körs engine.endRound() mitt i ett pågående Ö-råd och ett helt spelår hoppas över
// (Flash: dilemma; Mellan/Skola: politik). Samma namn/syfte som hjälpfunktionen på politik/orad (bea276b) — denna version täcker BÅDA
// beslutssystemen; vid integration väljs den här (den innehåller politik-villkoret oförändrat).
function utanforByggtiden() {
  if (!engine) return false;
  const sys = engine._decisionSystem;
  if (sys === 'dilemma') return !!((dilemma && !dilemma.buildPhase) || cer || !timerInt);
  if (sys === 'politics') return !timerInt;
  return false;
}
// Har någon MÄNSKLIG spelare tryckt KLAR? (botar sätts också i klar-mängden; utan människor är every() sant och skulle avsluta året direkt.)
function nagonMansklighetKlar() { return liveHumanIds().some(id => klar.has(id)); }
function maybeResolve() {
  if (paused || resolvingNow || !started || !engine) return;
  if (utanforByggtiden()) return;                          // prisutdelning/Ö-råd/mellan år: inget årsslut
  if (dilemma) return;                                     // spelledarens dilemma pågår/visar resultat → endBuildDilemma kör maybeResolve när det är klart
  const p = engine.getState().proposal;
  if (p && !p.resolved) return;                            // röstning pågår
  if (liveHumanIds().every(id => klar.has(id))) { stopTimer(); forceResolve(); }
}

// Lägg maktbotens (eller en fri-runda-bots) förslag NU. Triggas av rundtimern BOT_POWER_WAIT_S in i
// rundan (se startTimer) — inte vid rundstart — så en bot med makten väntar ~1 min och människorna
// hinner ringa och påverka innan boten bestämmer.
function maybeBotProposal() {
  return;                                                       // POLITIK avstängd tills vidare → botar lägger inga förslag (ingen politik förrän efter prisceremonin, byggs senare)
  const S = engine.getState();
  if (!S || S.round < 2) return;                                // runda 1 = inga bot-förslag
  if (S.over || (S.proposal && !S.proposal.resolved) || resolvingNow || Date.now() < proposalCooldownUntil) return;   // bara ett oavgjort i taget + kö-paus
  // MAKT-ROTATION: har rundan ett maktlag är det BARA det laget som får lägga förslag.
  const power = S.powerTeam;
  let by;
  if (power) {
    if (claims[power] !== 'bot') return;                        // maktlaget är en människa → de bestämmer själva
    if ((S.proposedBy || []).includes(power)) return;           // maktlaget (bot) har redan lagt sitt
    by = power;                                                 // en bot med makten lägger ett förslag (så rundan har en politisk fråga)
  } else {
    const bots = TEAMS.filter(id => claims[id] === 'bot' && !(S.proposedBy || []).includes(id));
    if (!bots.length) return;
    by = bots[Math.floor(Math.random() * bots.length)];
  }
  // Bot väljer ur de FAKTISKT tillåtna förslagen (motorn är enda källan) — inga hårdkodade id:n.
  const type = botPickProposal(engine.allowedProposals(), S.oh);
  if (type) engine.openProposal(type, by);
}

// ═══════════ ÖRÅD-politik (server-auktoritativ fas efter prisutdelningen) ═══════════
// Motorn står på det NYA året (roundStart har redan fyrat under ceremonin), så powerTeam +
// S.proposalChoices (fyra förslag) är satta. Ordföranden får proposeSec() att lägga ETT förslag;
// läggs ett → VOTE_SECS röstning → konsekvenser → året startar.
// Ö-råds-dispatcher: versionens beslutssystem avgör. Inga versions-specialfall utanför detta val.
function startOrad() {
  if (engine && engine._decisionSystem === 'dilemma') startDilemma();
  else startPolitics();
}

// ── ÖRÅD-BESLUT (Flash): auto-presentera rundans beslut → röstning → verkställ → året ──
// Beslutet kan vara ett A/B-dilemma (dilemmas.js) ELLER en individuell 'rost'-händelse (events.js).
// Motorn presenterar med rätt mekanik via openOradDecision; serverns röst-/timer-flöde delas.
function startDilemma() {
  const S = engine?.getState();
  if (!S || S.over) { startTimer(); return; }
  const choice = (S.decisionChoices || [])[0];       // { id, kind:'dilemma'|'event' }
  if (!choice) { if (S.finalOrad) avslutaSistaOradet(); else startTimer(); return; }   // inget beslut i år → gå direkt vidare
  dilemma = { stage: 'vote', left: dilemmaSec(), kind: choice.kind };
  const res = engine.openOradDecision(choice);       // dilemma → 'dilemmaOpened' (A/B) · event → 'proposalOpened' type:event (ja/nej)
  if (!res || !res.ok) { dilemma = null; if (S.finalOrad) avslutaSistaOradet(); else startTimer(); return; }
  // Botar röstar efter en kort delay (skärmarna hinner visa dilemmat); människor röstar via UI (A/B).
  clearTimeout(botDilemmaTimer);
  botDilemmaTimer = setTimeout(() => { if (dilemma) { checkBotVotes(); broadcast({ type: 'voteUpdate' }); } }, 8000);
  tickDilemma();
}
function tickDilemma() {
  clearTimeout(dilemmaTimer);
  dilemmaTimer = setTimeout(() => {
    if (!dilemma) return;
    if (paused) { tickDilemma(); return; }           // paus fryser nedräkningen
    dilemma.left--;
    broadcast({ type: 'politicsTimer', stage: 'vote', left: dilemma.left });   // återanvänder vote-timern i UI
    if (dilemma.left <= 0) { forceDilemmaVotes(); return; }
    tickDilemma();
  }, 1000);
}
function forceDilemmaVotes() {                        // röst-tiden ute → tvinga kvarvarande + botar
  const p = engine.getState().proposal;
  if (!p || p.resolved) return;
  const strict = !!engine.cfg.dilemmaStrict;          // Flash: uteblivna röster räknas INTE (ingen default-A)
  if (p.kind === 'dilemma') {
    // Flash-strict: fyll INTE i uteblivna (de räknas inte). Legacy (Mellan/Skola GM): utebliven → A.
    if (!strict) humanIds().forEach(id => { if (p.votes[id] === undefined) engine.vote(id, 'A'); });
  } else {
    humanIds().forEach(id => { if (p.votes[id] === undefined) engine.vote(id, false); });   // 'rost' (sponsrat): utebliven → NEJ (oförändrat)
  }
  mockOpponentsVote(engine, humanIds());              // botar röstar (botar = företag som röstar, ej "uteblivna")
  if (strict) engine.resolveOpenDecision();           // strict kan vara olöst (ej alla 4 röstade) → avgör med faktiska röster
}
function endDilemma() {                               // dilemmat avgjort → året börjar (återanvänder politicsDone-flödet)
  if (!dilemma) return;
  clearTimeout(dilemmaTimer); clearTimeout(botDilemmaTimer); clearTimeout(yearT); dilemma = null;
  const sista = !!engine?.getState()?.finalOrad;
  broadcast({ type: 'event', event: 'politicsDone', payload: { slut: sista } });   // klienten stänger Ö-råd + stegar årssiffran
  if (sista) return avslutaSistaOradet();           // sista året → direkt till kröningen
  // Skärmarna visar "ÅR N"-banderollen i kontrollrummet (~5 s) före ö-vyn → byggtimern startar efter den (Klara 2026-11-23).
  if (engine && !engine.getState().over) { clearTimeout(yearT); yearT = setTimeout(() => { if (engine && !engine.getState().over) startTimer(); }, DILEMMA_YEAR_MS); }
}

// ── SPELLEDARSTYRT BESLUT under byggfasen (Slice 5 + GM-banken) ──
// GM aktiverar ett A/B-dilemma ELLER en ja/nej-omröstning (sponsrat) MITT i bygg-/bytesfasen. Auto-paus
// (frys timer + blockera bygge/handel), omröstning (delat flöde), verkställ, återuppta — men INTE om
// spelledaren också pausat manuellt (paus-distinktion). Använder motorns gmOpenDecision → en-gång/spel-
// gating (gmDecisionsUsed). choice = { id, kind:'dilemma'|'event' }.
// RIGGENS START när spelledaren öppnar ett beslut — samma som övriga händelser (Klara 2026-12-17):
// 1) happening-ljudet + wave (svepet runt riggen) i RIGG_CUE_S, 2) när rutan öppnas: wave av + beslutets guldpuls, 3) strax efter: ev. eget ljud (Sponsrat).
// rigg.js sänder pulsen/ljudet direkt när motorn öppnar beslutet → de hålls här tills svepet är klart, i samma ordning.
let gmCueKo = null, gmCueTimers = [];
const GM_LJUD_PAUS_MS = 200;
function beslutPublish(t, m) { if (gmCueKo && (t === R_ + 'handelse' || t === R_ + 'ljud')) gmCueKo.push([t, m]); else riggPublish(t, m); }
function gmCueStart() {
  riggPublish(R_ + 'ljud', 'happening.mp3');
  riggPublish(R_ + 'wave', '1');
  gmCueTimers = [setTimeout(() => {
    const ko = gmCueKo || []; gmCueKo = null;
    riggPublish(R_ + 'wave', '0');
    ko.filter(([t]) => t !== R_ + 'ljud').forEach(([t, m]) => riggPublish(t, m));
    const ljud = ko.filter(([t]) => t === R_ + 'ljud');
    if (ljud.length) gmCueTimers.push(setTimeout(() => ljud.forEach(([t, m]) => riggPublish(t, m)), GM_LJUD_PAUS_MS));
  }, RIGG_CUE_S * 1000)];
}
function gmCueAv() {                                  // omstart/nytt parti mitt i svepet → släck det och glöm det som väntar
  gmCueTimers.forEach(clearTimeout); gmCueTimers = [];
  if (gmCueKo) { gmCueKo = null; riggPublish(R_ + 'wave', '0'); }
}
function startGmDecision(choice) {
  if (!engine || nollT || phase !== 'spel' || resolvingNow || engine.getState().over || engine.getState().finalOrad) return false;
  // FASVALIDERING (2026-12-16): ett spelledardilemma får bara starta i byggfasen — inte under pågående Ö-råd (politik/dilemma),
  // prisutdelning eller mellan år (ingen byggtimer). Avvisas HÄR, före motorn → dilemmat förbrukas inte och inget tillstånd ändras.
  if (!started || politics || dilemma || cer || !timerInt) { console.warn(`[spel] beslut '${choice?.id}' avvisat: fel spelfas (${politics ? 'Ö-råd' : dilemma ? 'dilemma pågår' : cer ? 'prisutdelning' : !timerInt ? 'ingen byggfas' : 'ej startat'})`); return false; }
  const cur = engine.getState().proposal;
  if (cur && !cur.resolved) return false;            // ett beslut i taget
  gmCueAv(); gmCueKo = [];                           // håll beslutets ljus/ljud tills svepet är klart (gmCueStart)
  const res = engine.gmOpenDecision(choice);         // dilemma → 'dilemmaOpened' (A/B) · event → 'proposalOpened' (ja/nej)
  if (!res || !res.ok) { gmCueKo = null; return false; }
  // +RIGG_CUE_S: skärmarna visar beslutet först när riggens händelseljud spelat klart (ui.js) → röst-tiden förlängs lika mycket.
  dilemma = { stage: 'vote', left: dilemmaSec() + RIGG_CUE_S, kind: res.kind || choice.kind || 'dilemma', buildPhase: true };
  autoPaused = true;                                 // frys byggtimern + blockera bygge/handel
  broadcastPause();                                  // auto=true → dilemmarutan syns, ingen paus-overlay
  gmCueStart();                                      // samma start som övriga händelser: händelseljud + svep i 3 s, sedan ruta + ljus
  clearTimeout(botDilemmaTimer);
  botDilemmaTimer = setTimeout(() => { if (dilemma) { checkBotVotes(); broadcast({ type: 'voteUpdate' }); } }, 8000);
  tickDilemma();                                     // röst-nedräkning (VOTE_SECS) → forceDilemmaVotes vid 0
  return true;
}
function endBuildDilemma() {                          // dilemmat avgjort → återuppta byggfasen
  clearTimeout(dilemmaTimer); clearTimeout(botDilemmaTimer); clearTimeout(yearT); dilemma = null;
  autoPaused = false;
  // Återuppta BARA om spelledaren inte också pausat manuellt — annars stannar spelet pausat.
  broadcastPause();
  // Byggtimern (timerInt) tickar vidare av sig själv när autoPaused släppts (den stoppades aldrig).
  if (nagonMansklighetKlar()) maybeResolve();   // KLAR-tryck som gjordes under dilemmat (och väntade) får nu avsluta året
}

// `politics` = rådets hela serverläge (null = inget politiskt råd). Skickas aldrig som helhet till någon skärm.
//   stage     'propose' → 'vote' → 'done' (avgjort), eller 'propose' → 'timeout' (inget förslag)
//   markerat  ordförandens markerade kort (bara logg + ordförandens egen omladdning)
//   kalla     lag → 'manniska' | 'tid' (saknas = bot) · uppgorelse = motorns proposalSettled (PRIVAT per lag)
function startPolitics() {
  const S = engine?.getState();
  if (!S || S.over) { startTimer(); return; }
  const power = S.powerTeam || TEAMS[0];
  const sista = !!S.finalOrad, nr = sista ? S.round : S.round - 1;   // rådet efter år N = råd N
  politics = { stage: 'propose', left: proposeSec(), power, nr, sista, intro: true, markerat: null, kalla: {}, resultat: null, uppgorelse: null, utanForslag: null };
  session?.logEvent('oradStart', { nr, sista, ordforande: power, ordforandeTyp: claims[power] === 'bot' ? 'bot' : 'manniska',
    erbjudna: engine.allowedProposals(), karens: [...(S.proposalKarens || [])], oh: S.oh, varningar: S._proposalWarnings || [] });
  broadcast({ type: 'event', event: 'politicsStart', payload: { power, stage: 'propose', left: proposeSec() } });
  if (claims[power] === 'bot') { clearTimeout(botOrdforandeTimer); botOrdforandeTimer = politikVanta(12000, () => botOrdforandeLay(power)); }
  // Skärmarna spelar "X HAR ORDET"-intron (~5 s) innan förslagsväljaren öppnas → nedräkningen (PROPOSE_SECS) startar FÖRST
  // efter introt, så ordföranden får hela tiden. (Klara 2026-11-23). politicsTimer rensas av endPolitics/reset som vanligt.
  clearTimeout(politicsTimer);
  politicsTimer = politikVanta(POLITICS_INTRO_MS, () => { politics.intro = false; tickPolitics(); });
}
// Väntan inom ETT råd: står still under paus och dör med rådet (omstart/nytt parti byter ut `politics`) → kan aldrig
// träffa ett senare råd. Returnerar ett id som clearTimeout tar.
function politikVanta(ms, fn) {
  const mitt = politics; let kvar = ms, forra = Date.now();
  const id = setInterval(() => {
    const nu = Date.now(), gick = nu - forra; forra = nu;
    if (politics !== mitt) { clearInterval(id); return; }
    if (paused || (kvar -= gick) > 0) return;
    clearInterval(id); fn();
  }, 100);
  return id;
}
function tickPolitics() {
  clearTimeout(politicsTimer);
  const mitt = politics;
  politicsTimer = setTimeout(() => {
    if (!politics || politics !== mitt) return;
    if (paused) { tickPolitics(); return; }                 // paus fryser nedräkningen
    politics.left--;
    broadcast({ type: 'politicsTimer', stage: politics.stage, left: politics.left });
    if (politics.left <= 0) {
      if (politics.stage === 'propose') oradUtanForslag('tid');   // tiden ute utan förslag → meddelande till alla → nästa år
      else forceOpenVotes();                                 // röst-tiden ute → tvinga → proposalResolved → endPolitics
      return;
    }
    tickPolitics();
  }, 1000);
}
function politicsToVote(p) {                                  // ordföranden lade ett förslag (proposalOpened)
  if (!politics || politics.stage !== 'propose') return;
  clearTimeout(botOrdforandeTimer);
  session?.logEvent('forslagFramlagt', { nr: politics.nr, lag: p.by, forslag: p.type, avBot: claims[p.by] === 'bot', sek: proposeSec() - politics.left });
  politics.stage = 'vote'; politics.intro = false; politics.left = voteSec();
  broadcast({ type: 'politicsTimer', stage: 'vote', left: voteSec() });
  tickPolitics();                                             // röst-tiden räknas från nu (en full första sekund)
}
// INGET FÖRSLAG I TID (Klara 2026-12-16): ingen omröstning, effekt eller karens. Alla skärmar får samma meddelande.
// Sätter stage direkt → ett klick som kommer i samma ögonblick nekas.
const UTAN_FORSLAG = { rubrik: 'INGET FÖRSLAG ANTOGS', text: 'Ordföranden lade inte fram något förslag i tid. Ö-rådet avslutas utan beslut.' };
function oradUtanForslag(orsak) {
  if (!politics || politics.stage !== 'propose') return;
  clearTimeout(politicsTimer); clearTimeout(botOrdforandeTimer);
  politics.stage = 'timeout'; politics.intro = false; politics.left = 0;
  politics.utanForslag = { ...UTAN_FORSLAG, power: politics.power };
  session?.logEvent('oradUtanForslag', { nr: politics.nr, orsak, ordforande: politics.power, markerat: politics.markerat });
  broadcast({ type: 'event', event: 'oradUtanForslag', payload: politics.utanForslag });
  politicsTimer = politikVanta(POLITICS_OUTRO_MS, endPolitics);
}
function endPolitics() {                                      // inget förslag / förslag avgjort → året börjar
  if (!politics) return;
  clearTimeout(politicsTimer); clearTimeout(botOrdforandeTimer); politics = null;
  const sista = !!engine?.getState()?.finalOrad;
  broadcast({ type: 'event', event: 'politicsDone', payload: { slut: sista } });
  if (sista) return avslutaSistaOradet();           // sista året → direkt till kröningen (Skola: till slutskärmen)
  // Skärmarna visar "ÅR N"-banderollen i kontrollrummet (~5 s) → byggtimern startar efter den (som i Flash/dilemma).
  clearTimeout(yearT);
  if (engine && !engine.getState().over) yearT = setTimeout(() => { if (engine && !engine.getState().over) startTimer(); }, DILEMMA_YEAR_MS);
}
function botOrdforandeLay(power) {                            // bot-ordförande lägger (eller avstår) så självspel har politik
  if (!politics || politics.stage !== 'propose' || claims[power] !== 'bot') return;
  const S = engine.getState();
  const type = botPickProposal(engine.allowedProposals(), S.oh);   // ur de faktiskt tillåtna — inga hårdkodade id:n
  if (!type) { oradUtanForslag('bot'); return; }                   // inget att lägga → samma meddelande som när tiden går ut
  const before = engine.getState().proposal;
  engine.openProposal(type, power);
  if (engine.getState().proposal === before) { oradUtanForslag('bot'); return; }   // nekades → inget förslag
  engine.vote(power, true);
  broadcast({ type: 'voteUpdate' });
  checkBotVotes();
}
// Varför en handling i rådet inte gäller just nu (null = den gäller). Servern är ensam domare: rätt fas, ingen paus,
// och skärmen måste fortfarande äga laget (en bot kan ha tagit över).
function oradHinder(ws, lag, stage) {
  if (!engine || !lag || claims[lag] !== ws) return 'lag';
  if (!politics || politics.stage !== stage || resolvingNow) return 'fas';
  if (paused) return 'paus';
  if (stage === 'propose' && lag !== politics.power) return 'ordforande';
  return null;
}
function nekaOrad(ws, vad, orsak, lag) {                      // svar BARA till skärmen som tryckte + en rad i loggen
  send(ws, { type: 'event', event: 'oradNekad', payload: { vad, orsak } });
  session?.logEvent('oradNekad', { nr: politics?.nr ?? null, lag: lag ?? null, vad, orsak });
}
// UPPGÖRELSEN är privat: varje lag får bara sin EGEN rad, på sin egen anslutning. Får aldrig läggas i motorns state,
// broadcastas eller skickas till åskådare/spelledarpult.
function sendBetalning(lag) {
  const u = politics?.uppgorelse, t = u?.teams.find(x => x.teamId === lag), ws = claims[lag];
  if (!t || !ws || ws === 'bot') return;
  const sum = r => r.pengar + r.material;
  if (!sum(t.begart) && !sum(t.fatt)) return;                 // laget varken betalade eller fick något
  // saknades: vilken angiven resurs som inte räckte ('allt' = laget betalade allt det hade) → notisens text
  const saknades = sum(t.betalt) < sum(t.begart) ? 'allt' : t.betalt.pengar < t.begart.pengar ? 'pengar' : t.betalt.material < t.begart.material ? 'material' : null;
  send(ws, { type: 'event', event: 'oradBetalning', payload: { type: u.type, begart: t.begart, betalt: t.betalt, fatt: t.fatt, saknades } });
}
function oradUppgorelse(u) {
  if (!politics) return;
  politics.uppgorelse = u;
  const S = engine.getState(), votes = S.proposal?.votes || {};
  session?.logEvent('oradAvgjort', { nr: politics.nr, forslag: u.type, utfall: u.passed ? 'antaget' : u.misslyckat ? 'misslyckat' : 'foll', ja: u.yesCount,
    roster: Object.fromEntries(TEAMS.map(id => [id, { ja: !!votes[id], kalla: politics.kalla[id] || 'bot' }])),
    lag: u.teams, ohDelta: u.ohDelta, oh: S.oh, karensNasta: politics.sista ? [] : [...(S.usedProposals || [])] });
  TEAMS.forEach(sendBetalning);
}
// OMLADDAD / ÅTERANSLUTEN SKÄRM MITT I RÅDET: skickar var rådet är NU. Läser bara — startar inga timers och rör inte motorn.
// Det privata (markerat kort, egen betalning) går bara till laget det gäller.
function resumeOrad(ws) {
  if (!started || !politics || !engine) return;
  const p = politics, lag = ws._lag && claims[ws._lag] === ws ? ws._lag : null, pv = engine.getState().proposal;
  send(ws, { type: 'event', event: 'oradLage', payload: { stage: p.stage, intro: p.intro, left: p.left, power: p.power, nr: p.nr, sista: p.sista,
    rostat: !!(lag && (p.stage === 'vote' || p.stage === 'done') && pv?.votes[lag] !== undefined),
    markerat: lag === p.power && p.stage === 'propose' ? p.markerat : null, resultat: p.resultat, utanForslag: p.utanForslag } });
  if (lag) sendBetalning(lag);
}

// Bot-svar på byteserbjudande (samma logik som mock-läget i ui.js)
// Byten gäller bara under byggtiden. När den är slut stängs alla öppna förfrågningar på båda skärmarna.
// Varje utgång har en `kod` → skärmen säger alltid VARFÖR bytet inte blev av och stänger bytesrutan:
// nej · rad (utanRad) · upptagen · svar (inget svar) · kontakt · tid · avbruten · fel
// En händelse, ett beslut eller en paus AVBRYTER INTE ett byte: rutan läggs ovanpå, och svarstiden står stilla så länge (Klara 2026-12-16).
const OFFER_MS = 30000;
function stangOffer(id, why, kod = 'fel') {
  const o = offers.get(id); if (!o) return;
  offers.delete(id); clearInterval(o.timer);
  send(o.fromWs, { type: 'tradeResult', reqId: o.reqId, res: { ok: false, why, kod } });
  send(o.toWs, { type: 'tradeStang', offerId: id, from: o.from, kod });
  tillObservatorer(o.to, { type: 'tradeStang', offerId: id, from: o.from, kod });   // ÖVERVAKNING: stäng den speglade bytesrutan
}
function stangOffers(vilka, why, kod) { for (const [id, o] of [...offers]) if (vilka(o)) stangOffer(id, why, kod); }
function botAccepts(bot, get, getCur, give) {
  if (bot[getCur] < get + 6) return { ok: false, utanRad: bot.id, why: `${bot.namn} har inte ${get} att avvara` };
  if (give < get * 0.8) return { ok: false, why: `${bot.namn} tyckte bytet var för snålt` };
  return { ok: true };
}

// ——— Slutdelen: live podie-fördelning ———
// Räkna ihop svaren för en fråga: counts {option:antal} + tokens [{team, farg, option}]
// (ett svar per lag/skärm, sista vinner tills frågan stegas vidare). Markerna färgas efter lagfärg.
function slutdelDistribution(questionId) {
  const ans = (slutdel && slutdel.answers[questionId]) || {};
  const counts = {}, tokens = [];
  for (const [lag, option] of Object.entries(ans)) {
    counts[option] = (counts[option] || 0) + 1;
    tokens.push({ team: lag, farg: FARG[lag] || '#8A8F96', option });
  }
  return { questionId, counts, tokens };
}
// Skicka slutdelens AKTUELLA steg till EN klient (sent ansluten) så den hamnar på rätt ställe.
function sendSlutdelStep(ws) {
  const step = slutdel?.steps[slutdel.i];
  if (!step) return;
  send(ws, { type: 'event', event: 'slutdelStart', payload: { total: slutdel.steps.length, version } });
  if (step.kind === 'question') {
    send(ws, { type: 'event', event: 'slutdelQuestion', payload: { id: step.id, fraga: step.fraga, options: step.options, bild: step.bild } });
    send(ws, { type: 'event', event: 'slutdelDist', payload: slutdelDistribution(step.id) });
  } else {
    send(ws, { type: 'event', event: 'slutdelReveal', payload: { kort: step } });
  }
}

// ——— WebSocket ———
const wss = new WebSocketServer({ server: httpServer });

// Hjärtslag: rensa spökanslutningar (somnad iPad, hårt stängt fönster) så att
// "alla klara → avsluta tidigt" aldrig blockeras av en död klient som räknas som människa.
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._alive === false) { ws.terminate(); continue; }   // → 'close' → laget blir bot + maybeResolve
    ws._alive = false;
    ws.ping();
  }
}, 10000);

// Idle-vakt: en öppen men inaktiv skärm tas över av en bot, så spelet aldrig fastnar på en som
// "somnat". idleMs räknar BARA upp medan rundtimern tickar (inte lobby/tutorial/prisutdelning/paus) →
// den ackumulerade tiden är ren aktiv speltid, persistar över rundor, och nollställs av varje handling.
setInterval(() => {
  if (!started || !engine || !timerInt || paused || autoPaused || resolvingNow || engine.getState().over) return;
  let togNagon = false;
  const grans = !gmMode && engine.cfg.inaktivTillBotSek ? engine.cfg.inaktivTillBotSek * 1000 : IDLE_TAKEOVER_MS;   // varianten kan ha en kortare gräns i självspel
  const byggtKlart = id => { const max = engine.cfg.maxBuildsPerYear; return max != null && (engine.getState().teams.find(t => t.id === id)?._builtThisYear || 0) >= max; };
  for (const id of TEAMS) {
    const ws = claims[id];
    if (!ws || ws === 'bot' || ws.readyState !== 1) continue;      // bara levande människor
    if (grans < IDLE_TAKEOVER_MS && (klar.has(id) || byggtKlart(id))) { idleMs[id] = 0; continue; }   // kort gräns (Flash): laget har gjort sitt för året och väntar på de andra
    idleMs[id] = (idleMs[id] || 0) + IDLE_TICK_MS;
    if (idleMs[id] < grans) continue;                   // ännu inte nog aktiv inaktivitet
    idleMs[id] = 0;
    stangOffers(o => o.from === id || o.to === id, 'inget svar', 'svar');
    claims[id] = 'bot';                                            // → bot sköter laget (bygger vid bokslut, driver rundan)
    stat.lagBlevBot();
    try { send(ws, { type: 'botTakeover', lag: id }); } catch {}   // tala om för just den skärmen → erbjud "ta tillbaka"
    broadcast({ type: 'notis', text: `🤖 ${NAMN[id]} var inaktiv — en bot tog över` });
    broadcast(lobbyMsg());                                         // pulten + skärmarna speglar bot-läget
    togNagon = true;
  }
  // Togs sista människan över, ELLER är hela bordet redan botar? → rundan ska inte vänta ut timern.
  // (Utan detta stod rena bot-rundor och tickade hela vägen, eftersom bara en människas "klar" annars
  // triggar maybeResolve.) Noll levande människor → lös rundan nu; botarna bygger i forceResolve.
  if (togNagon || liveHumanIds().length === 0) maybeResolve();
}, IDLE_TICK_MS);

wss.on('connection', ws => {
  ws._alive = true;
  ws.on('pong', () => { ws._alive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    // Skärmens "lever du?" (net.js, var 3:e s) → litet svar direkt. FÖRE touchLag: räknas INTE som spelaktivitet
    // (annars tog idle-vakten aldrig över en övergiven skärm). Skickas utan state (send() bär hela spelläget).
    if (m.type === 'ping') { ws._alive = true; try { ws.send('{"type":"pong"}'); } catch {} return; }
    const lag = ws._lag;
    if (lag && claims[lag] === ws) touchLag(lag);   // laget gjorde något → nollställ dess idle-klocka
    switch (m.type) {

      case 'hello': {
        ws._build = m.build ?? null; ws._online = true; ws._seen = new Date().toISOString();   // versionsdiagnostik: klientens laddade kod-hash
        ws._observe = (typeof m.observe === 'string' && TEAMS.includes(m.observe)) ? m.observe : null;   // ÖVERVAKNING: skärmen speglar detta lag (åskådare, claimar aldrig)
        if (m.lag && TEAMS.includes(m.lag) && (!claims[m.lag] || claims[m.lag] === 'bot' || claims[m.lag].readyState !== 1)) {
          const varBot = claims[m.lag] === 'bot';
          claims[m.lag] = ws; ws._lag = m.lag;
          touchLag(m.lag);   // färsk aktivitet → idle-vakten tar inte tillbaka laget direkt
          if (varBot && started && !engine.getState().over) broadcast({ type: 'notis', text: `🧑 En spelare tog över ${NAMN[m.lag]}` });
        }
        // ÅTERANSLUTNING EFTER WIFI-AVBROTT (2026-12-01): bänken kommer tillbaka innan servern märkt att den
        // gamla anslutningen dött (hjärtslaget går var 10:e s) → laget ägs "fortfarande" av den döda → nekas.
        // Pinga den gamla NU; svarar den inte på 3 s kopplas den ned (→ laget blir ledigt/bot) och bänkens
        // claim-försök (net.js försöker igen) tar tillbaka laget. Lever den gamla rörs den inte (inget pingpong).
        if (m.lag && TEAMS.includes(m.lag) && ws._lag !== m.lag) {
          const gammal = claims[m.lag];
          if (gammal && gammal !== 'bot' && gammal !== ws && gammal.readyState === 1 && !gammal._provas) {
            gammal._provas = true; gammal._alive = false;
            try { gammal.ping(); } catch {}
            setTimeout(() => { gammal._provas = false; if (gammal._alive === false && claims[m.lag] === gammal) { console.log(`[spel] ${m.lag}: gammal anslutning svarar inte — kopplas ned så bänken kan ta tillbaka laget`); gammal.terminate(); } }, 3000);
          }
        }
        send(ws, { type: 'hello-ack', lag: ws._lag ?? null, started, config: engine?.cfg ?? new EcoLoco(manifest.config || {}).cfg });
        broadcast(lobbyMsg());
        // Sent ansluten mitt i slutdelen → skicka DET steg som visas nu, så skärmen hamnar rätt.
        if (phase === 'slutdel' && slutdel && slutdel.i >= 0 && slutdel.i < slutdel.steps.length) sendSlutdelStep(ws);
        // Sent ansluten / omladdad sida mitt i prisutdelningen → landa på det pris rummet visar nu.
        if (started && cer) resumeAwards(ws);
        resumeOrad(ws);   // mitt i örådet → rådets läge nu (ingen timer startas om)
        // Skolas slutskärm (inget kroning): omladdad skärm får slutet igen.
        if (finaleSent && !kron && phase === 'spel' && lastGameEnd) { send(ws, { type: 'event', event: 'gameEnd', payload: lastGameEnd }); send(ws, { type: 'event', event: 'awardDone', payload: { over: true } }); }
        // Sent ansluten under/efter kröningen → samma ceremoni (efter några sekunder direkt till slutrutan).
        if (slutfilm && phase !== 'slutdel') send(ws, { type: 'event', event: 'slutfilm', payload: slutfilmPayload() });   // mitt i slutfilmen → samma ställe i filmen
        if (kron && phase !== 'slutdel') send(ws, { type: 'event', event: 'kroning', payload: { data: kron.data, forbi: (Date.now() - kron.start) / 1000 } });
        // (trailern triggas nu av STARTA-knappen/fönstret, inte av anslutning — se playTrailer + klientens startEfterTrailer)
        break;
      }
      case 'claim': {
        // Ledig plats, bot, eller död anslutning får tas över — även mitt i pågående spel.
        const free = TEAMS.includes(m.lag) && (!claims[m.lag] || claims[m.lag] === 'bot' || claims[m.lag].readyState !== 1);
        if (free) {
          if (lag && claims[lag] === ws) claims[lag] = started ? 'bot' : null;
          claims[m.lag] = ws; ws._lag = m.lag;
          touchLag(m.lag);   // färsk aktivitet → idle-vakten tar inte tillbaka laget direkt
          if (started && !engine.getState().over) broadcast({ type: 'notis', text: `🧑 En spelare tog över ${NAMN[m.lag]}` });
        }
        send(ws, { type: 'claimAck', lag: ws._lag ?? null });
        broadcast(lobbyMsg());
        if (free) resumeOrad(ws);   // tog (tillbaka) laget mitt i örådet
        // (trailern triggas nu av STARTA-knappen, inte av anslutning)
        break;
      }
      case 'tutBeat': {
        // Tutorial-barriär: ren relä — klienterna äger tutorialen, servern säger bara vilka som är klara med ett beat.
        if (!lag || started) break;
        (tutBeats[m.beat] ||= new Set()).add(lag);
        broadcast({ type: 'tutUpdate', beat: m.beat, klara: [...tutBeats[m.beat]], humans: liveHumanIds().length });
        break;
      }
      case 'startGame': {
        // DIREKT-start: replay (playAgain) och lokalt/dev. RUMS-FLÖDET går numera via tutReady →
        // gemensam nedräkning → beginGame (ingen skärm startar partiet själv längre).
        console.log(`[spel] startGame (direkt) från ${lag || 'bänk utan lag'}${started && engine && !engine.getState().over ? ' — ignorerad (pågår)' : ''}`);
        if (started && engine && !engine.getState().over) break;
        beginGame();
        break;
      }
      case 'tutIntro': {
        if (!lag || started) break;
        if (m.on) {
          introSkarmar.add(lag);
          if (!introSpelat) { introSpelat = true; riggSend('ecoloco/rigg/intro', '1'); }
        } else if (introSkarmar.delete(lag) && !introSkarmar.size) riggSend('ecoloco/rigg/intro', 'ovning');   // introt klart på alla skärmar → lugn bädd + ljus under övningen
        break;
      }
      case 'introRost': {
        // Under spelet: skärmen visar ÖRÅD-skylten (selfplay-ceremonin väntar på det, se startAutoCeremony).
        if (m.id === 'orad_samlas' && started) { cer?.skylt?.(); break; }
        // Centralmakten-replik i introt. Bara en skärm som kör introt får be om den, bara ett vitlistat id,
        // bara före spelstart, och EN gång per replik (flera bänkar ber → servern skickar ändå bara en gång).
        if (!lag || started || !introSkarmar.has(lag) || !INTRO_ROSTER.has(m.id) || introRosterSagda.has(m.id)) break;
        introRosterSagda.add(m.id);
        riggSend('ecoloco/rigg/intro', `rost:${m.id}`);
        break;
      }
      case 'tutReady': {
        // Gate 3: den här skärmens tutorial är klar. Nedräkningen startar FÖRST när ALLA levande
        // människor är redo — ingen blank tids-tvång (den startade spelet i förtid medan långsamma
        // lag fortfarande körde tutorialen). Övergivna skärmar faller ur via hjärtslaget (→ bot), och
        // idle-skärmars tutorial auto-slutförs av beat-failsafes → de rapporterar också 'redo' till slut.
        if (!lag || started) break;
        if (!tutReady.has(lag)) {
          tutReady.add(lag);
          broadcast({ type: 'tutReadyUpdate', klara: [...tutReady], humans: liveHumanIds().length });
          maybeStartCountdown();
        }
        if (!startCountdownInt && !started && !introSkarmar.size) riggSend('ecoloco/rigg/intro', 'vanta');   // låg bädd medan man väntar på de andra
        break;
      }
      case 'tutIdle': {
        // Obemannad skärm i tutorialen (ingen beröring på 90 s, rapporterat av skärmen) → gör laget till
        // bot så gruppens nedräkning inte blockeras. Kan återtas (claim) precis som ett bot-övertagande.
        if (started || !lag || claims[lag] !== ws) break;   // bara i förspelet, bara eget levande lag
        claims[lag] = 'bot';
        try { send(ws, { type: 'botTakeover', lag }); } catch {}
        broadcast({ type: 'notis', text: `🤖 ${NAMN[lag]} var obemannad — en bot tar över` });
        broadcast(lobbyMsg());
        maybeStartCountdown();   // kvarvarande redo-lag kan nu starta
        break;
      }
      case 'selectCard': {
        if (!engine || !lag || resolvingNow) break;   // ingen motor (lobby/omstart) → ignorera vilsen klient i stället för att krascha
        if (paused) { send(ws, { type: 'actionResult', reqId: m.reqId, res: { ok: false, reason: 'spelet är pausat' } }); break; }   // spelledarens paus/utrop → ingen kan bygga
        if (autoPaused) { send(ws, { type: 'actionResult', reqId: m.reqId, res: { ok: false, reason: autoPauseReason() } }); break; }   // auto-paus (händelse/beslut) → bygge fryst
        const res = engine.selectCard(lag, m.tier);
        send(ws, { type: 'actionResult', reqId: m.reqId, res });
        break;
      }
      case 'klar': {
        if (paused || cer || politics || (dilemma && !dilemma.buildPhase) || resolvingNow) break;   // KLAR nekas under paus/utrop, under prisutdelning, Ö-råd och bokslut — men sparas i glappet efter Ö-rådet (före byggtimern); räknas när startTimer() kör maybeResolve()
        if (lag && !klar.has(lag)) {
          klar.add(lag);
          broadcast({ type: 'klarUpdate', klar: [...klar], senast: lag, humans: liveHumanIds().length });
          maybeResolve();   // alla mänskliga lag klara → bokslutet körs direkt, timern väntas inte ut
        }
        break;
      }
      case 'awardsKlara': {
        if (lag) awardsKlar(lag);   // klickat igenom prisutdelningen → timern startar när alla är klara
        break;
      }
      case 'eventDismiss': {   // en skärm klickade bort SIN händelse-popup (de andra ser den kvar). Resume FÖRST
        if (!lag || !autoPaused || !(nollT || engine?.getState()?.activeCompanyEvent)) break;   // när ALLA levande människo-skärmar klickat (annars 15 s-taket).
        eventDismissed.add(lag);
        const humans = liveHumanIds();
        if (humans.length && humans.every(id => eventDismissed.has(id))) { if (nollT) stangNoll(); else { clearTimeout(crisisTimer); afterEventShow(); } }
        break;
      }
      case 'openProposal': {
        // Bara ordföranden, bara under förslagstiden. Andra trycket på samma knapp och klick efter tiden nekas här.
        const hinder = oradHinder(ws, lag, 'propose');
        if (hinder) { nekaOrad(ws, 'forslag', hinder, lag); break; }
        const before = engine.getState().proposal;
        politics.kalla[lag] = 'manniska';
        engine.openProposal(m.ptype, lag);
        if (engine.getState().proposal === before) { nekaOrad(ws, 'forslag', 'ogiltigt', lag); break; }   // motorn nekade (ej erbjudet)
        engine.vote(lag, true);
        broadcast({ type: 'voteUpdate' });
        checkBotVotes();
        break;
      }
      case 'markeraForslag': {   // ordföranden markerar ett kort: bara till loggen (och egen omladdning), aldrig till de andra
        if (oradHinder(ws, lag, 'propose') || !engine.allowedProposals().includes(m.ptype) || politics.markerat === m.ptype) break;
        politics.markerat = m.ptype;
        session?.logEvent('forslagMarkerat', { nr: politics.nr, lag, forslag: m.ptype, sek: proposeSec() - politics.left });
        break;
      }
      case 'vote': {
        if (!engine || !lag) break;
        const pv = engine.getState().proposal;
        const isDil = pv && pv.kind === 'dilemma';
        if (pv ? !isDil && pv.type !== 'event' : politics) {   // politiskt förslag: en röst per lag, under rösttiden. Dilemman/erbjudanden oförändrade.
          const hinder = oradHinder(ws, lag, 'vote') || (pv?.votes[lag] !== undefined ? 'rostat' : typeof m.yes !== 'boolean' ? 'ogiltigt' : null);
          if (hinder) { nekaOrad(ws, 'rost', hinder, lag); break; }
          politics.kalla[lag] = 'manniska';
        }
        engine.vote(lag, isDil ? (m.choice === 'B' ? 'B' : 'A') : !!m.yes);   // dilemma: A/B · politik/event: ja/nej
        broadcast({ type: 'voteUpdate' });
        checkBotVotes();
        if (!isDil && (!engine.getState().proposal || engine.getState().proposal.resolved)) maybeResolve();
        break;
      }
      case 'tradeOffer': {
        const nej = (kod, why, extra = {}) => send(ws, { type: 'tradeResult', reqId: m.reqId, res: { ok: false, kod, why, ...extra } });
        if (!engine || !lag || !TEAMS.includes(m.to)) { nej('fel', 'bytet gick inte'); break; }
        if (!timerInt) { nej('tid', 'tiden är slut'); break; }
        if (paused) { nej('paus', 'spelet är pausat'); break; }
        stangOffers(o => o.fromWs === ws, 'ersatt av ny förfrågan', 'avbruten');   // ett lag har bara en förfrågan ute i taget
        const target = claims[m.to];
        const t = engine.team(lag);
        if (t[m.giveCur] < m.give) { nej('rad', 'du saknar täckning', { utanRad: lag }); break; }
        if (target === 'bot') {
          const bot = engine.team(m.to);
          const svar = botAccepts(bot, m.get, m.getCur, m.give);
          const res = svar.ok ? engine.transfer(lag, m.to, m.give, m.giveCur, m.get, m.getCur) : svar;
          send(ws, { type: 'tradeResult', reqId: m.reqId, res: res.ok ? { ok: true } : { ok: false, utanRad: res.utanRad, kod: res.utanRad ? 'rad' : svar.ok ? 'fel' : 'nej', why: res.why || res.reason } });
        } else if ([...offers.values()].some(o => o.to === m.to)) {
          nej('upptagen', 'laget svarar redan på en annan förfrågan');   // annars skriver den nya över den gamla på deras skärm
        } else if (target && target.readyState === 1) {
          const id = ++offerSeq;
          let kvar = OFFER_MS;
          offers.set(id, { from: lag, to: m.to, give: m.give, giveCur: m.giveCur, get: m.get, getCur: m.getCur, reqId: m.reqId, fromWs: ws, toWs: target, timer: setInterval(() => { if (!paused && !autoPaused && (kvar -= 500) <= 0) stangOffer(id, 'inget svar', 'svar'); }, 500) });
          send(target, { type: 'tradeIncoming', offerId: id, from: lag, give: m.give, giveCur: m.giveCur, get: m.get, getCur: m.getCur });
          tillObservatorer(m.to, { type: 'tradeIncoming', offerId: id, from: lag, give: m.give, giveCur: m.giveCur, get: m.get, getCur: m.getCur });   // ÖVERVAKNING: spegla förfrågan till den som tittar på mottagarlaget
        } else {
          nej('kontakt', 'laget är inte anslutet');
        }
        break;
      }
      case 'tradeAnswer': {
        const o = offers.get(m.offerId);
        if (!o || !engine) { if (m.accept && timerInt) send(ws, { type: 'tradeInfo', kod: 'forsent' }); break; }   // hann gå ut/avbrytas precis innan trycket
        if (paused && m.accept) break;   // paus/utrop: ett JA väntar tills spelet fortsätter (förfrågan ligger kvar, dess tid står still)
        offers.delete(m.offerId); clearInterval(o.timer);
        tillObservatorer(o.to, { type: 'tradeStang', offerId: m.offerId, from: o.from, kod: 'kontakt' });   // ÖVERVAKNING: laget har svarat → stäng den speglade bytesrutan tyst
        if (!m.accept) { send(o.fromWs, { type: 'tradeResult', reqId: o.reqId, res: { ok: false, kod: 'nej', why: 'tackade nej' } }); break; }
        // Vem saknar täckning? Båda skärmarna får veta det ("DU HAR INTE RÅD" / "OXEN HAR INTE RÅD").
        const utanRad = engine.team(o.to)[o.getCur] < o.get ? o.to : engine.team(o.from)[o.giveCur] < o.give ? o.from : null;
        const res = utanRad ? { ok: false, reason: 'saknar täckning' } : engine.transfer(o.from, o.to, o.give, o.giveCur, o.get, o.getCur);
        send(o.fromWs, { type: 'tradeResult', reqId: o.reqId, res: res.ok ? { ok: true } : { ok: false, utanRad, kod: utanRad ? 'rad' : 'fel', why: res.reason } });
        if (utanRad) send(ws, { type: 'tradeUtanRad', lag: utanRad });
        else send(ws, { type: 'tradeInfo', kod: res.ok ? 'bytt' : 'fel', from: o.from, give: o.get, giveCur: o.getCur, get: o.give, getCur: o.giveCur });   // sett från den som sa ja
        break;
      }
      case 'tradeKomponerar': {   // ÖVERVAKNING: avsändaren komponerar ett byte → spegla till observatörer av AVSÄNDARLAGET
        if (lag) tillObservatorer(lag, { type: 'tradeKomponerar', from: lag, open: !!m.open, wait: !!m.wait, to: m.to, give: m.give, giveCur: m.giveCur, get: m.get, getCur: m.getCur });
        break;
      }
      case 'tradeCancel': {   // AVBRYT medan man väntar → förfrågan försvinner hos det andra laget (annars kan de godkänna den ändå)
        stangOffers(o => o.fromWs === ws, 'avbruten', 'avbruten');
        break;
      }

      // ——— SLUTDEL: skärm-svar på podiefråga ———
      // Ett svar per lag/skärm per fråga (sista vinner tills GM stegar vidare). Live-fördelning till ALLA.
      case 'podiumAnswer': {
        if (!slutdel) break;
        const step = slutdel.steps[slutdel.i];
        if (!step || step.kind !== 'question' || step.id !== m.questionId) break;   // bara den fråga som visas nu
        const voter = lag || ws._lag;
        if (!voter || !Array.isArray(step.options) || !step.options.includes(m.option)) break;
        (slutdel.answers[m.questionId] ||= {})[voter] = m.option;
        session?.logEvent('podiumAnswer', { questionId: m.questionId, team: voter, option: m.option });
        broadcast({ type: 'event', event: 'slutdelDist', payload: slutdelDistribution(m.questionId) });
        break;
      }
      // Startceremonin: skärmen ber riggen köra riser/LED-chase/vitt ljus (hjärnan mappar).
      case 'rigCue': { if (m.phase) riggPublish('ecoloco/rigg/ceremoni', String(m.phase)); break; }
      // ——— SLUTDEL/GM: sekundär kontrollkanal över WS (webb-spelledarpanel + headless-test) ———
      // MQTT-kanalen ecoloco/spel/gm är oförändrad; detta är ett ADDITIV alternativ med samma payload.
      case 'pause': { setPaused(m.on !== undefined ? m.on : !paused); break; }   // skärmknapp → pausa/fortsätt
      // RUMS-FLÖDE: spelaren trycker STARTA i självspel → öppna 15 s join-fönster (fasen kvar i 'lobby').
      // Spelledarpulten startar via 'startGame' direkt → rör aldrig detta.
      case 'startWindow': { openStartWindow(lag); break; }
      case 'spelaIgen': { spelaIgen(ws); break; }
      case 'rord': { forspelMs = 0; if (startRedo) startWindowLeft = startWindowTotal; break; }   // någon är kvar vid stationen → fortsätt vänta på alla lag
      // RUMS-FLÖDE: klienten säger att den gått in i solo-tutorialen → phase='tutorial' (bara i lobby, före start).
      case 'phaseTutorial': { if (!started && phase !== 'spel') phase = 'tutorial'; break; }
      case 'gmcmd': { if (m.cmd === 'pultHej' || m.cmd === 'award_next') ws._pult = true;   // spelledarpulten (se pultVakt)
        try { handleGmCmd(m); } catch (e) { console.warn(`[gm] fel vid WS-kommando: ${e.message}`); } break; }
      // Spelledarpanel → riggen (grupp B): publicera en rigg-topic direkt. Bara ecoloco/rigg/* släpps igenom.
      case 'rigcmd': { if (typeof m.topic === 'string' && m.topic.startsWith('ecoloco/rigg/')) riggSend(m.topic, (m.payload && typeof m.payload === 'object') ? JSON.stringify(m.payload) : (m.payload ?? '')); break; }
    }
  });
  ws.on('close', () => {
    const lag = ws._lag;
    stangOffers(o => o.fromWs === ws || o.toWs === ws, 'tappade kontakten', 'kontakt');
    if (lag && claims[lag] === ws) {
      claims[lag] = started ? 'bot' : null;   // mitt i spel → boten tar över; i lobby → platsen släpps
      if (started && !engine.getState().over) stat.lagBlevBot();
      if (started && !engine.getState().over) broadcast({ type: 'notis', text: `🤖 ${NAMN[lag]} tappade kontakten — styrs nu av datorn` });
      broadcast(lobbyMsg());
      if (started) { klar.delete(lag); awardsKlar(lag); checkBotVotes(); maybeResolve(); }
      else { tutReady.delete(lag); maybeStartCountdown(); }   // tappad skärm i förspelet → de kvarvarande redo-lagen kan starta
    }
  });
});

// ——— Retur-kanal: spelledarpanel → server (ecoloco/spel/gm, ICKE-retained) ———
// Samma mosquitto_sub-spawn-mönster som tools/hjarna-stubb.py — ingen ny npm-dep.
// Payload = {cmd:...}. ENDAST spelledar-initierade kommandon; allt är fas-gardat & idempotent.
function handleGmCmd(m) {
  if (!m || typeof m.cmd !== 'string') return;
  switch (m.cmd) {
    case 'variant': {    // {val:'flash'|'mellan'|'skola'|null} → välj version för NÄSTA parti.
      const v = m.val == null ? null : String(m.val);          // null = legacy/standard
      if (!isValidVariant(v)) { console.warn(`[variant] ogiltig variant: ${v} (giltiga: ${VARIANT_IDS.join(', ')})`); break; }
      selectedVariant = v;                                     // appliceras vid nästa newEngine() → pågående parti orört
      foljVersion();                                           // Mellan/Skola = med spelledare, Flash = utan
      console.log(`[variant] nästa parti: ${v || 'legacy (standard)'}${started ? ` (pågående parti kör ${runningVariant || 'legacy'} vidare)` : ''}`);
      broadcast(lobbyMsg());                                   // spegla valet till spelledarpanelen
      break;
    }
    case 'rostAuto': {   // {on:bool} → spelledarpanelens "CENTRALMEDDELANDEN PÅ/AV" (gatar öråd + prisrösterna;
      // kröning/kris kör alltid). Flash kör dem automatiskt; i Mellan/Skola slår spelledaren på
      // dem här. Verkar direkt på pågående parti OCH sätter default för nästa (överlever omstart).
      // {on:null} → släpp tillbaka till variantens default. Ingen rostTystna behövs: porten i centralRost
      // stoppar redan kvarvarande prisdelrepliker, och att rensa timerkön skulle avbryta alltid-på-rösterna.
      rostAutoOverride = (m.on === null) ? null : !!m.on;
      rostAuto = rostAutoFor(runningVariant || selectedVariant);
      console.log(`[spel] centralmeddelanden (prisröster) = ${rostAutoOverride === null ? 'default (' + (rostAuto ? 'på' : 'av') + ')' : (rostAutoOverride ? 'PÅ' : 'AV')}`);
      sparaLage();
      broadcast(lobbyMsg());                           // spegla reglaget till panelen
      break;
    }
    case 'pause':        // {on?:bool} eller toggla — frys bara spelmotorn (paus-knapp / arkadknapp / Blocks)
      setPaused(m.on !== undefined ? !!m.on : !paused);
      break;
    case 'utrop':        // {on?:bool} — spelledarens UTROP (pausa + Centralmaktens signal + meddelanderuta)
      setUtrop(m.on !== undefined ? !!m.on : !utrop);
      break;
    case 'trailer':      // KOPPLING 2 (huvudväg): spela intro-trailern (video på skärmar + ljussekvens från servern)
      playTrailer();
      break;
    case 'trailerSkip':  // hoppa över trailern (tap på skärmen) → stoppa ljussekvensen + säg "klart" till alla skärmar
      stopTrailer();
      broadcast({ type: 'event', event: 'trailerDone' });
      break;
    case 'skipintro':    // SPELLEDARE: skippa introt/trailern → gå vidare (tutorial/spel) för ALLA. Bara i intro-fasen.
      if (phase !== 'intro') break;
      stopTrailer();
      broadcast({ type: 'event', event: 'trailerDone' });   // klienterna kör korEfterTrailer → tutorial/spel
      console.log('[spel] SKIPPA INTRO → vidare för alla');
      break;
    case 'tilllobby':    // SPELLEDARE: omstart → alla till lobbyn (när som helst)
      resetToLobby();
      break;
    case 'reloadScreens':   // SPELLEDARE: hård omladdning av ALLA spelskärmar (t.ex. efter variant-byte) → de
      resetToLobby();       // återansluter färskt och hamnar rätt på den nya versionen. Först tillbaka till lobbyn.
      broadcast({ type: 'reloadClients' });
      break;
    case 'tillattract':  // SPELLEDARE: ta alla hela vägen till ATTRACT-skärmen (ny grupp redo att komma in)
      tillAttract('spelledare');
      break;
    case 'forcestart':   // SPELLEDARE: TVINGA START — kör den gemensamma nedräkningen även om alla inte tryckt redo
      if (!started && !startCountdownInt) { console.log('[spel] spelledaren TVINGADE start'); startSharedCountdown(); }
      break;
    case 'startspel':    // SPELLEDARE: STARTA SPELET — kör hela det normala flödet (trailer → tutorial →
      // gemensam nedräkning → runda 1) på alla skärmar. Samma signal som när join-fönstret löper ut.
      if (!started && phase === 'lobby') { console.log('[spel] spelledaren STARTADE spelet (fullt flöde)'); broadcast({ type: 'startGo' }); }
      break;
    case 'tillrunda1':   // SPELLEDARE: HOPPA DIREKT TILL RUNDA 1 — skippar trailer OCH tutorial, startar partiet nu.
      // beginGame() avbryter trailer/nedräkning/join-fönster, fyller tomma lag med botar och startar motorn.
      // Klienter i tutorial/intro hoppar in via 'start'-eventet (convergeToGame / trailerDone).
      if (started && engine && !engine.getState().over) { console.log('[spel] tillrunda1 ignorerad — parti pågår'); break; }
      broadcast({ type: 'event', event: 'trailerDone' });   // stäng ev. trailer-overlay på skärmarna
      console.log('[spel] spelledaren HOPPADE direkt till runda 1');
      beginGame();
      break;
    case 'pengaslapp':   // +10 pengar & +10 material till alla lag — bara under en pågående runda
      if (!started || !engine || engine.getState().over || resolvingNow || !timerInt) break;   // inte under prisutdelning/öråd (byggtimern står)
      engine.pengaslapp();
      break;
    case 'dilemma':      // {id} → bakåtkompat: aktivera ett A/B-dilemma i byggfasen
      if (startGmDecision({ id: m.id, kind: 'dilemma' })) console.log(`[spel] spelledaren aktiverade dilemma '${m.id}' (byggfas-paus)`);
      else console.warn(`[spel] dilemma '${m.id}' kunde inte aktiveras (fas/beslut pågår/redan använt?)`);
      break;
    case 'gmEvent': {    // {id} → DIREKT GM-händelse (gm-events.js). Verkställs utan omröstning via companyEvent-kön.
      if (!gmMode || !started || !engine || engine.getState().over) break;
      const res = engine.fireGmEvent(m.id);
      if (res.ok) console.log(`[spel] spelledaren körde GM-händelse '${m.id}'`);
      else console.warn(`[spel] GM-händelse '${m.id}' avvisad: ${res.reason}`);
      break;
    }
    case 'gmDecision':   // {id, kind:'dilemma'|'event'} → aktivera ett BEFINTLIGT dilemma/omröstning i byggfasen
      if (!gmMode) break;
      if (startGmDecision({ id: m.id, kind: m.kind })) console.log(`[spel] spelledaren aktiverade beslut '${m.id}' (${m.kind})`);
      else console.warn(`[spel] beslut '${m.id}' kunde inte aktiveras (fas/pågår/redan använt?)`);
      break;
    case 'gmRandomDecision': {   // slumpa fram ett ej-använt dilemma/omröstning — BARA på GM:s aktiva handling
      if (!gmMode) break;
      const pick = engine.gmPickRandomDecision();
      if (pick && startGmDecision(pick)) console.log(`[spel] spelledaren slumpade beslut '${pick.id}' (${pick.kind})`);
      else console.warn('[spel] slumpat beslut kunde inte aktiveras (fas/pågår/alla använda?)');
      break;
    }
    // (Det gamla fullt slumpade händelse-flödet 'event'/'valjEvent'/'slumpaEvent' togs bort 2026-11-19.
    //  Spelledaren styr nu händelser via DIREKTA GM-HÄNDELSER (gmEvent) + DILEMMAN/OMRÖSTNINGAR (gmDecision).)
    case 'pultHej':      // pulten säger till när den ansluter (markeras i 'gmcmd'-fallet) → pultVakt vet att en spelledare finns
      break;
    case 'award_next': {   // GM: stega prisutdelningen ett pris — skärm + rigg i exakt takt (delad med selfplay)
      if (!gmMode || !cer) break;
      advanceCeremony();
      break;
    }

    // ——— SLUTDEL: spelledarstegad slutdel (podium + reveal). Fas-gardat + idempotent, som award_next. ———
    case 'slutdel_start': {   // guard: partiet måste vara SLUT. Bygg ordnad steglista [q1..q6, nf1..nf3] (version A).
      if (!engine || engine.getState().over !== true) break;
      stoppaKroning();
      slutdel = { steps: buildSlutdel(version), i: -1, answers: {} };
      phase = 'slutdel';
      rigg?.beginSlutdel?.();
      broadcast({ type: 'event', event: 'slutdelStart', payload: { total: slutdel.steps.length, version } });
      break;
    }
    case 'slutdel_next': {   // stega ETT steg. Fråge-steg → fråga+knappar. Reveal-steg → kort (+ ev. ljud-cue).
      if (!slutdel) break;
      const leaving = slutdel.steps[slutdel.i];
      if (leaving && leaving.kind === 'question') {   // lås föregående frågas svar → faller in i summaryn
        const d = slutdelDistribution(leaving.id);
        session?.notePodium(leaving.id, leaving.fraga, d.counts, d.tokens.length);
      }
      slutdel.i++;
      if (slutdel.i >= slutdel.steps.length) {         // efter sista steget → klart, uppdatera summaryn
        rigg?.endSlutdel?.(engine.getState().over);
        broadcast({ type: 'event', event: 'slutdelDone', payload: {} });
        session?.writeSummary(engine.getState(), lastGameEnd);
        slutdel = null;
        break;
      }
      const step = slutdel.steps[slutdel.i];
      if (step.kind === 'question') {
        broadcast({ type: 'event', event: 'slutdelQuestion', payload: { id: step.id, fraga: step.fraga, options: step.options, bild: step.bild } });
      } else {
        if (step.ljud) rigg?.slutdelReveal?.(step);   // ev. ljud-cue på centralhögtalaren via src/rigg.js
        broadcast({ type: 'event', event: 'slutdelReveal', payload: { kort: step } });
      }
      break;
    }
  }
}

function attachGmChannel() {
  let proc;
  try {
    proc = spawn('mosquitto_sub', ['-h', RIGG_BROKER, '-p', RIGG_PORT, '-v', '-t', 'ecoloco/spel/gm', '-t', 'ecoloco/spel/pause']);
  } catch (e) {
    console.warn(`[gm] kunde inte starta mosquitto_sub (${e.code || e.message}) — spelledarpanelen når inte servern`);
    return;
  }
  proc.on('error', e => console.warn(`[gm] mosquitto_sub-fel (${e.code || e.message}) — spelledarpanelen når inte servern`));
  let buf = '';
  proc.stdout.on('data', chunk => {
    buf += chunk.toString();
    let ix;
    while ((ix = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, ix); buf = buf.slice(ix + 1);
      const sp = line.indexOf(' ');            // mosquitto_sub -v ger "topic payload"
      if (sp < 0) continue;
      const topic = line.slice(0, sp), payload = line.slice(sp + 1).trim();
      if (topic === 'ecoloco/spel/pause') {    // fysisk knapp / Blocks: 1=pausa, 0=fortsätt, annat=toggla
        setPaused(payload === '1' ? true : payload === '0' ? false : !paused);
        continue;
      }
      let m; try { m = JSON.parse(payload); } catch { continue; }
      try { handleGmCmd(m); } catch (e) { console.warn(`[gm] fel vid kommando: ${e.message}`); }
    }
  });
}
attachGmChannel();

httpServer.listen(PORT, async () => {
  const os = await import('node:os');
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log(`Eco Loco-server igång på port ${PORT}. Öppna på varje enhet:`);
  for (const ip of ips.length ? ips : ['localhost']) console.log(`  http://${ip}:${PORT}/spel.html?online=1`);
});

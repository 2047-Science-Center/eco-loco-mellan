// net.js — Eco Loco (Mellan): klientens nätverkslager mot server/server.js.
// Servern äger motorn; klienten håller en REPLIKA av tillståndet (varje server-
// meddelande bär hela state) och en lokal EcoLoco-instans används enbart som
// läsare (team/leaderboards/contribution är rena funktioner av state).
// Återanslutning: 'hello' igen → hello-ack med fullt state → vyn ritar om allt.

import { EcoLoco } from '../spec/engine.js';

export class ServerNet {
  constructor() {
    this._h = {};
    this.me = null;
    this.reader = null;          // EcoLoco-instans vars S skrivs över av serverns state
    this._reqId = 0;
    this._tradeReq = new Set(); this._pending = new Map();   // reqId → resolve
    this.connected = false;
    this.phase = 'lobby';        // RUMS-FLÖDE: serverns senaste fas (bärs i varje meddelande)
    this.claims = {};            // lag → 'human'|'bot'|null (bärs i varje meddelande; spelledarpultens stations-lista)
    this.variant = null;         // { selected, running, options } — spelversion (Slice 1), bärs i varje meddelande
  }
  on(ev, cb) { (this._h[ev] ||= []).push(cb); return this; }
  _emit(ev, p) { (this._h[ev] || []).forEach(cb => cb(p)); }
  _send(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }

  connect(wishLag = null, observe = this._observe) {
    this._observe = observe || null;   // ÖVERVAKNING: minns speglat lag så det följer med vid återanslutning
    return new Promise(resolve => {
      const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
      const ws = this.ws = new WebSocket(url);
      // SNABB UPPTÄCKT AV DÖD ANSLUTNING (2026-12-01): på wifin dör anslutningen ofta tyst (inget 'close' på
      // 15–30 s). Skärmen skickar "ping" var 3:e s; har INGENTING kommit från servern på 8 s räknas anslutningen
      // som död → återanslut direkt. tappad() är idempotent per socket (det riktiga 'close' kan komma långt senare).
      let sist = Date.now();
      const tappad = () => {
        if (ws._tappad) return; ws._tappad = true; clearInterval(vakt);
        if (this.ws !== ws) return;                       // en nyare anslutning har redan tagit över
        this.connected = false;
        for (const id of this._tradeReq) { this._pending.get(id)?.({ ok: false, kod: 'egenkontakt', why: 'ingen kontakt' }); this._pending.delete(id); }   // väntande byte → säg till direkt
        this._tradeReq.clear();
        this._emit('disconnected', {});
        setTimeout(() => this.connect(this.me).then(r => this._emit('reconnected', r)), 1500);
      };
      const vakt = setInterval(() => {
        if (this.ws !== ws || ws._tappad) { clearInterval(vakt); return; }
        if (ws.readyState !== 1) return;
        if (Date.now() - sist > 8000) { try { ws.close(); } catch {} tappad(); return; }
        try { ws.send('{"type":"ping"}'); } catch {}
      }, 3000);
      ws.addEventListener('open', () => { this.connected = true; sist = Date.now();
        // versionsdiagnostik: stämpeln ur den FAKTISKT laddade JS-koden (window.__ECO_BUILD, serverinjicerad i ui.js) → fångar gammal cachad JS. Meta i spel.html är fallback.
        const build = (typeof window !== 'undefined' && window.__ECO_BUILD && window.__ECO_BUILD !== '__ECOBUILD__' && window.__ECO_BUILD)
          || (typeof document !== 'undefined' && document.querySelector('meta[name=eco-build]')?.content) || null;
        this._send({ type: 'hello', lag: wishLag, build, observe: this._observe || undefined }); });
      ws.addEventListener('message', e => {
        if (this.ws !== ws) return;                       // gammal (övergiven) anslutning som vaknat → ignorera
        sist = Date.now();
        const m = JSON.parse(e.data);
        if (m.type === 'pong') return;
        if (typeof m.phase === 'string') this.phase = m.phase;   // RUMS-FLÖDE: fasen bärs i varje send()
        if (m.claims) this.claims = m.claims;                    // lag-status (human/bot/tom) bärs i varje send()
        if (m.variant) this.variant = m.variant;                 // spelversion (vald/pågående) bärs i varje send()
        if (m.config && this.reader) this.reader.cfg = m.config;  // PARTIETS config bärs i varje send() → replikan speglar alltid rätt variant (år, bygggräns, trösklar). Fixar att ett nytt parti annars visade lobbyns standard (8 år/obegränsat) tills man laddade om.
        // state följer med varje meddelande (null när ingen motor finns = lobby/omstart) → spegla rakt av.
        if (this.reader && 'state' in m) this.reader.S = m.state;
        else if (m.state && this.reader) this.reader.S = m.state;
        switch (m.type) {
          case 'hello-ack':
            this.me = m.lag;
            // Fick inte tillbaka laget (servern trodde att den gamla, döda anslutningen ägde det) → GE INTE UPP:
            // försök igen var 2,5 s i upp till 60 s. Servern kopplar ned den döda inom ~3 s → claim lyckas.
            clearInterval(this._claimRetry);
            if (wishLag && !m.lag) {
              const t0 = Date.now();
              this._claimRetry = setInterval(() => {
                if (this.me || Date.now() - t0 > 60000) { clearInterval(this._claimRetry); return; }
                if (this.connected) this.claim(wishLag);
              }, 2500);
            }
            this.reader = new EcoLoco({});
            this.reader.cfg = m.config;
            this.reader.S = m.state;
            resolve({ lag: m.lag, started: m.started, state: m.state, phase: m.phase || 'lobby' });
            break;
          case 'claimAck': this.me = m.lag; this._emit('claimAck', m); break;
          case 'event': this._emit(m.event, m.payload); break;
          case 'actionResult': case 'tradeResult':
            this._pending.get(m.reqId)?.(m.res); this._pending.delete(m.reqId); break;
          default: this._emit(m.type, m); // lobby, timer, resolveStart, voteUpdate, klarUpdate, tradeIncoming
        }
      });
      ws.addEventListener('close', tappad);
    });
  }

  _request(obj, timeoutMs = 8000) {
    return new Promise(res => {
      const reqId = ++this._reqId;
      this._pending.set(reqId, res);
      this._send({ ...obj, reqId });
      setTimeout(() => { if (this._pending.has(reqId)) { this._pending.delete(reqId); res({ ok: false, why: 'inget svar — motparten kanske funderar ännu' }); } }, timeoutMs);
    });
  }

  claim(lag) { this._send({ type: 'claim', lag }); }
  startGame(opts = {}) { this._send({ type: 'startGame', ...opts }); }   // opts.spelledare → med/utan spelledare
  // ——— RUMS-FLÖDE ———
  startWindow() { this._send({ type: 'startWindow' }); }                 // spelar-STARTA (självspel) → öppna 15 s join-fönster
  spelaIgen() { this._send({ type: 'spelaIgen' }); }                  // slutrutan: samma grupp igen (Flash väntar in alla bänkar)
  rord() { this._send({ type: 'rord' }); }   // någon rör skärmen → nollställer lagets inaktivitetsklocka på servern
  enterTutorial() { this._send({ type: 'phaseTutorial' }); }            // klient → server: nått solo-tutorialen
  tutReady() { this._send({ type: 'tutReady' }); }                      // Gate 3: den här skärmens tutorial är klar (servern väntar in alla)
  tutIdle() { this._send({ type: 'tutIdle' }); }                        // obemannad skärm i tutorialen (90 s utan beröring) → servern gör laget till bot
  tillLobby() { this._send({ type: 'gmcmd', cmd: 'tilllobby' }); }      // SPELLEDARE: omstart → alla till lobbyn
  skipIntro() { this._send({ type: 'gmcmd', cmd: 'skipintro' }); }      // SPELLEDARE: skippa introt/trailern
  pause() { this._send({ type: 'pause' }); }                             // paus: frys bara spelmotorn
  selectCard(tier) { return this._request({ type: 'selectCard', tier }); }
  trade(to, give, giveCur, get, getCur) {
    if (this.ws?.readyState !== 1) return Promise.resolve({ ok: false, kod: 'egenkontakt', why: 'ingen kontakt' });
    const p = this._request({ type: 'tradeOffer', to, give, giveCur, get, getCur }, 300000);   // servern stänger själv efter 30 s (svarstiden fryser under händelser/paus); detta är bara säkerhetsnätet
    const id = this._reqId; this._tradeReq.add(id);
    return p.then(r => { this._tradeReq.delete(id); return r; });
  }
  tradeCancel() { this._send({ type: 'tradeCancel' }); }                 // AVBRYT medan man väntar på svar
  tradeKomponerar(p) { this._send({ type: 'tradeKomponerar', ...p }); }   // ÖVERVAKNING: vad avsändaren håller på att komponera (öppen/val/väntar/stängd) → speglas till observatörer
  tradeAnswer(offerId, accept) { this._send({ type: 'tradeAnswer', offerId, accept }); }
  openProposal(ptype) { this._send({ type: 'openProposal', ptype }); }
  markeraForslag(ptype) { this._send({ type: 'markeraForslag', ptype }); }   // ÖRÅD: ordföranden markerade ett kort (bara serverns logg)
  vote(v) { this._send(typeof v === 'string' ? { type: 'vote', choice: v } : { type: 'vote', yes: v }); }   // ja/nej (bool) ELLER dilemma A/B (sträng)
  klar() { this._send({ type: 'klar' }); }
  awardsKlara() { this._send({ type: 'awardsKlara' }); }
  eventDismiss() { this._send({ type: 'eventDismiss' }); }   // valfri skärm klickar bort händelse-popupen → servern löser den

  intro(on) { this._send({ type: 'tutIntro', on: !!on }); }              // introt startar/slutar på den här skärmen → centralljud
  introRost(id) { this._send({ type: 'introRost', id }); }                // Centralmakten-replik i introt → centralhögtalaren (servern spelar den en gång)
  tutBeat(beat) { this._send({ type: 'tutBeat', beat }); }
  podiumAnswer(questionId, option) { this._send({ type: 'podiumAnswer', questionId, option }); }   // slutdelen
  rigCue(phase) { this._send({ type: 'rigCue', phase }); }   // startceremonin → rigg (hjärnan)
  // ——— Spelledarpanel ———
  gmcmd(cmd) { this._send({ type: 'gmcmd', ...cmd }); }                         // grupp A → handleGmCmd
  rigcmd(topic, payload) { this._send({ type: 'rigcmd', topic, payload }); }    // grupp B → riggSend (riggen)
  playTrailer() { this._send({ type: 'gmcmd', cmd: 'trailer' }); }              // STARTA → spela intro-trailern på alla skärmar
  skipTrailer() { this._send({ type: 'gmcmd', cmd: 'trailerSkip' }); }          // tap på trailern → hoppa över (alla skärmar)
}

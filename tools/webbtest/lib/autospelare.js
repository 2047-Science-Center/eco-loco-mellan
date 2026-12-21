// Autospelare — injiceras i varje spelflik (överlever omladdning via Page.addScriptToEvaluateOnNewDocument).
// Spelar som en människa: klickar sig igenom onboarding, tutorial/coach, bygger, byter, röstar, AVSLUTA ÅR.
// Konfig via window.__APCFG: { player, pace, buildsPerRound, prefer:[smutsig|standard|gron…], trade, endAfterMs }.
// Status läses via window.__AP: { seen:{milstolpe:tid}, log:[…], builds, tutTexts:[…] }.
(function () {
  if (window.__AP_INSTALLED) return; window.__AP_INSTALLED = true;
  const cfg = window.__APCFG || {};
  const AP = window.__AP = { seen: {}, log: [], builds: 0, roundBuilt: {}, traded: false, endedRound: {}, tutTexts: [] };
  const $ = id => document.getElementById(id);
  const isOpen = id => { const e = $(id); return !!(e && e.classList.contains('open')); };
  const vis = e => !!(e && e.offsetParent !== null && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
  const mark = k => { if (!AP.seen[k]) { AP.seen[k] = Date.now(); AP.log.push(k); } };
  const click = e => { if (e) { e.click(); return true; } return false; };
  const firstBtn = sel => [...document.querySelectorAll(sel)].find(b => vis(b) && !b.disabled);
  let lastAct = 0;
  function tick() {
    try {
      const now = Date.now(); if (now - lastAct < (cfg.pace || 550)) return;
      if (cfg.player && !isOpen('ov-trailer')) document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));   // en människa RÖR skärmen (annars tar boten över övningen efter 90 s)
      const round = ($('roundnum') && $('roundnum').textContent) || '';
      // — onboarding —
      if (isOpen('ov-attract')) { mark('attract'); if (cfg.player) { click($('btn-attract')); lastAct = now; } return; }
      if (isOpen('ov-trailer')) { mark('trailer'); return; }                         // filmen kan inte hoppas över av spelare
      if (isOpen('ov-intro')) { mark('intro'); if (now - AP.seen.intro > 2600) { $('ov-intro').click(); lastAct = now; } return; }
      if (isOpen('ov-mission')) { mark('mission'); $('ov-mission').click(); lastAct = now; return; }
      if (isOpen('ov-roll')) { mark('roll'); $('ov-roll').click(); lastAct = now; return; }
      if (isOpen('ov-bot')) { mark('bot-overlay'); click($('btn-bot-tillbaka')); lastAct = now; return; }
      if (isOpen('ov-ready')) { mark('ready'); click($('btn-ready')) || $('ov-ready').click(); lastAct = now; return; }
      if (isOpen('ov-countdown')) { mark('countdown'); return; }
      if (document.querySelector('#ov-kroning .on, #kr-rum.on')) mark('kroning');
      if (isOpen('ov-slut') || ($('kr-kort') && $('kr-kort').classList.contains('on'))) { mark('slut'); return; }
      if (isOpen('ov-start') || isOpen('ov-slutdel') || isOpen('ov-narrativ')) { if (isOpen('ov-slutdel')) mark('slutdel'); return; }
      if (isOpen('ov-award')) { mark('award'); return; }
      if (isOpen('ov-event')) { mark('event'); if (now - AP.seen.event > 3500) { $('ov-event').click(); lastAct = now; } return; }
      if (isOpen('ov-power')) { mark('power'); return; }
      if (isOpen('ov-result')) { mark('result'); return; }
      if (isOpen('ov-year')) { mark('year'); return; }
      if (!cfg.player) return;
      // — beslut —
      if (isOpen('ov-choose')) { mark('choose'); click(firstBtn('#ov-choose .votebtns button')) || click($('btn-choose-inget')); lastAct = now; return; }
      if (isOpen('ov-vote')) { mark('vote'); click(firstBtn('#vote-btns button')) || click($('btn-ja')); lastAct = now; return; }
      if (isOpen('ov-dilemma')) { mark('dilemma'); const b = firstBtn('#dz-choices button, #dz-choices [role=button], #dz-choices .dz-opt'); if (b) click(b); lastAct = now; return; }
      if (isOpen('ov-tradein')) { mark('tradein'); click($('btn-tradein-ja')); lastAct = now; return; }
      if (isOpen('ov-traderes')) { mark('traderes'); return; }
      // — tutorial —
      const tt = $('tut-txt'), tutVis = tt && vis($('tutbox') || tt) && tt.textContent.trim();
      if (tutVis) {
        const t = tt.textContent.trim(); if (AP.tutTexts[AP.tutTexts.length - 1] !== t.slice(0, 60)) { AP.tutTexts.push(t.slice(0, 60)); AP.tutSen = now; } else if (now - AP.tutSen > 9000) { AP.tutBuilt = false; AP.tutSen = now; }
        mark('tutorial');
        if (/kort|Bygg/i.test(t) && !AP.tutBuilt) { const c = [...document.querySelectorAll('#cards .card')].find(c => !c.classList.contains('poor')); if (c) { c.click(); setTimeout(() => { const k = document.querySelector('#cards .card.expanded .kop'); if (k) { k.click(); AP.tutBuilt = true; } }, 250); } lastAct = now; return; }
        if (/saknar|byt/i.test(t) && !isOpen('ov-trade')) { click($('btn-trade')); lastAct = now; return; }
        if (isOpen('ov-trade')) { click($('btn-trade-go')); lastAct = now; return; }
        if (/byggnad/i.test(t)) { const g = document.querySelector('#map g[data-building]'); if (g) g.dispatchEvent(new MouseEvent('click', { bubbles: true })); lastAct = now; return; }
        if (/AVSLUTA/i.test(t)) { click($('btn-end')); lastAct = now; return; }
        const n = $('tut-next'); if (vis(n)) { n.click(); lastAct = now; return; }
        return;
      }
      if (isOpen('ov-trade')) { click($('btn-trade-go')); AP.traded = true; lastAct = now; return; }
      // — byggfas —
      if (round === '0') return;   // övningen har inte börjat visa sina steg än: bygg/avsluta inte i förväg
      const end = $('btn-end');
      if (end && vis(end) && !end.disabled && round) {
        mark('byggfas');
        const want = cfg.buildsPerRound || 1; const done = AP.roundBuilt[round] || 0;
        if (done < want) {
          const cards = [...document.querySelectorAll('#cards .card')].filter(c => !c.classList.contains('poor') && !c.classList.contains('banned') && !c.classList.contains('byggstopp'));
          const pref = cfg.prefer || ['smutsig', 'standard', 'gron'];
          const c = pref.map(p => cards.find(x => x.classList.contains(p))).find(Boolean);
          if (c) { const before = document.querySelectorAll('#map g[data-building]').length; c.click();
            setTimeout(() => { const k = document.querySelector('#cards .card.expanded .kop'); if (k) { k.click(); AP.builds++; } }, 250);
            AP.roundBuilt[round] = done + 1; lastAct = now; return; }
          AP.roundBuilt[round] = want;   // inget råd → gå vidare
        }
        if (cfg.trade && !AP.traded && +round >= 2) { AP.traded = true; click($('btn-trade')); lastAct = now; return; }
        AP.roundSeen = AP.roundSeen || {}; if (!AP.roundSeen[round]) AP.roundSeen[round] = now;
        if (cfg.endAfterMs && now - AP.roundSeen[round] < cfg.endAfterMs) return;   // "funderar" innan AVSLUTA ÅR
        if (!AP.endedRound[round]) { AP.endedRound[round] = true; click(end); mark('avsluta-ar'); lastAct = now; return; }
      }
    } catch (e) { AP.log.push('AP-fel: ' + e.message); }
  }
  setInterval(tick, 200);
})();

// tools/testhjalp-orad.mjs — laddas in i TESTservern med `node --import` (se orad-server-test.js). Används aldrig i drift.
//  • FART=20 → timers och Date.now går 20 gånger fortare, så att 40 s förslagstid testas på 2 s utan ändrade konstanter.
//  • IPC: { satt: { saldon, val, oh, round, typ } } ställer in motorns läge · { las: true } → motorns state tillbaka.
import { EcoLoco } from '../spec/engine.js';

const FART = parseFloat(process.env.FART) || 1, t0 = Date.now(), nu = Date.now.bind(Date), sT = setTimeout, sI = setInterval;
Date.now = () => Math.round(t0 + (nu() - t0) * FART);
globalThis.setTimeout = (fn, ms = 0, ...a) => sT(fn, ms / FART, ...a);
globalThis.setInterval = (fn, ms = 0, ...a) => sI(fn, ms / FART, ...a);

let motor = null;
const start = EcoLoco.prototype.start;
EcoLoco.prototype.start = function () { motor = this; return start.call(this); };
process.on('message', m => {
  const S = motor?.getState();
  if (m.satt && S) {
    const { saldon, val, oh, round, typ } = m.satt;
    if (saldon) S.teams.forEach((t, i) => { [t.pengar, t.material] = saldon[i]; });
    if (val) S.proposalChoices = val;
    if (oh !== undefined) S.oh = oh;
    if (round) S.round = round;
    if (typ && S.proposal) S.proposal.type = typ;
  }
  process.send({ id: m.id, S: S ? structuredClone(S) : null });
});

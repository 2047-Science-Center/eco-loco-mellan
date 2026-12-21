// Testserver: lång byggtid och öns hälsa 40 så att alla åtta går att starta under samma år.
import { VARIANTS } from '../../../spec/config/variants/index.js';
for (const v of ['mellan', 'skola']) { VARIANTS[v].phases = { ...VARIANTS[v].phases, bygga: 900 }; VARIANTS[v].timerSec = 900; }
const { EcoLoco } = await import('../../../spec/engine.js'); const org = EcoLoco.prototype.gmOpenDecision;
EcoLoco.prototype.gmOpenDecision = function (c) { this.S.oh = 40; return org.call(this, c); };
await import('../../../server/server.js');

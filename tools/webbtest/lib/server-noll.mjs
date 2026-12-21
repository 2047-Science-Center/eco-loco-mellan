// Testserver: Mellan börjar på öhälsa 2 och Flash på 0. gmEvent 'test' = en riktig områdeshändelse (−4) genom motorns vanliga kö.
import { VARIANTS } from '../../../spec/config/variants/index.js';
import { EcoLoco } from '../../../spec/engine.js';
VARIANTS.mellan.ohStart = 2; VARIANTS.flash.ohStart = 0;
const org = EcoLoco.prototype.fireGmEvent;
EcoLoco.prototype.fireGmEvent = function (id) {
  if (id !== 'test') return org.call(this, id);
  this._queueCompanyEvent({ id: 'aker_minor', namn: 'TORKA', text: 'Test', warn: true, teamId: 'aker', dPengar: -1, dMaterial: 0, ohalsa: -4 }); return { ok: true };
};
await import('../../../server/server.js');

// Testserver: öns hälsa sätts till 15, 50, 15 vid boksluten år 1–3 → kris, avvärjd, kris igen.
import { EcoLoco } from '../../../spec/engine.js';
const org = EcoLoco.prototype._krisGrind, H = { 1: 15, 2: 50, 3: 15 };
EcoLoco.prototype._krisGrind = function () { if (H[this.S.round]) this.S.oh = H[this.S.round]; return org.call(this); };
await import('../../../server/server.js');

// Testserver: Flash med BARA de åtta nya besluten i poolen, 18 år så att alla hinner dras. Ingen testflagga → samma spärrar som i drift.
import { VARIANTS } from '../../../spec/config/variants/index.js';
const f = VARIANTS.flash; f.dilemma = { ...f.dilemma, pool: f.dilemma.pool.slice(8).filter(x => !process.env.BARA || JSON.stringify(x).includes(process.env.BARA)) }; f.rounds = 18; f.ohStart = 44; f.phases = { ...f.phases, bygga: 25, prisutdelning: 4 };
await import('../../../server/server.js');

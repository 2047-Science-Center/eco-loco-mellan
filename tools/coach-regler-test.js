// tools/coach-regler-test.js — coachens regelblock följer Mellans verkliga regler (Klara 2026-12-21).
// Blocket ska byggas ur samma config som spelservern kör, ta med alla förslag i Ö-rådets bank, karens och
// sista rådet, och varje lags lilla och stora kris. Ingen AI anropas.
//   node tools/coach-regler-test.js
import { readFileSync } from 'node:fs';
import { buildNumbersBlock, mellanConfig } from '../strateg/server/game-numbers.js';
import { PROPOSALS } from '../spec/content/proposals.js';
import { COMPANY_CRISES } from '../spec/content/company-crises.js';
import { DELADE_ORADSTIDER_MELLAN_SKOLA } from '../spec/config/shared-politics.js';

let fel = 0;
const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
const t = buildNumbersBlock(), c = mellanConfig();

ok(t.includes(`${c.rounds} år`) && t.includes(`ca ${c.phases.bygga} s`), `Mellans år och byggtid (${c.rounds} år, ${c.phases.bygga} s), inte grundinställningarna`);
ok(t.includes(`minst ${c.threshold}`), `målet ${c.threshold}`);
const saknas = PROPOSALS.filter(p => !t.includes(p.namn)).map(p => p.namn);
ok(!saknas.length, `alla ${PROPOSALS.length} förslag i Ö-rådets bank finns med${saknas.length ? ` (saknas: ${saknas.join(', ')})` : ''}`);
ok(t.includes(`${c.politics.proposalCount} förslag`) && /ORDFÖRANDE/.test(t) && /TRE JA/.test(t), 'ordförande, antal förslag och tre JA');
ok(t.includes(`ca ${DELADE_ORADSTIDER_MELLAN_SKOLA.forslag} s`) && t.includes(`ca ${DELADE_ORADSTIDER_MELLAN_SKOLA.rostning} s`), 'Ö-rådets tider');
ok(/KARENS/.test(t) && /SISTA ÅRET/.test(t) && /Naturreservat erbjuds INTE/.test(t), 'karens och sista rådet utan framtidsförslag');
ok(/EXAKT tre röstar JA/.test(t), 'förslag som kräver exakt tre JA är märkta');
const kriser = COMPANY_CRISES.filter(k => !t.includes(`${k.grad === 'minor' ? 'liten' : 'stor'} kris = ${k.namn}`)).map(k => k.namn);
ok(!kriser.length, `varje lags lilla och stora kris namnges${kriser.length ? ` (saknas: ${kriser.join(', ')})` : ''}`);
ok(/(\d+) pengar var, som delas lika mellan materiallagen/.test(t), 'sektorskatterna: var och ett lag betalar, potten delas');
ok(!/runda/i.test(t), 'säger "år", inte "runda"');
const n = readFileSync(new URL('../strateg/server/system-prompt.sv.txt', import.meta.url), 'utf8');
ok(!/VÄNSTER|HÖGER|telefon/i.test(n), 'den skrivna delen nämner inte gamla stationen (vänster/höger/telefon)');
ok(/AKTUELLA SPELREGLER OCH SIFFROR/.test(n) && t.includes('AKTUELLA SPELREGLER OCH SIFFROR'), 'texten pekar på blocket med rätt namn');

console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna'); process.exit(fel ? 1 : 0);

// tools/statistik-test.js — partiloggningen (server/statistik.js): skriver EN CSV-rad per avslutat parti,
// räknar lag→bot, märker variant, och kraschar aldrig. Skriver till en temp-fil via ECO_STATISTIK_FIL.
//   node tools/statistik-test.js
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'ecostat-'));
process.env.ECO_STATISTIK_FIL = join(tmp, 'partier.csv');
const stat = await import('../server/statistik.js');

let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };
const rader = () => existsSync(process.env.ECO_STATISTIK_FIL) ? readFileSync(process.env.ECO_STATISTIK_FIL, 'utf8').trim().split('\n') : [];

// 1) Ett helt Flash-parti: 4 människor, 1 lämnade → bot, vinst år 1
stat.startaParti({ variant: 'flash', manniskor: 4 });
stat.lagBlevBot();
await new Promise(r => setTimeout(r, 1100));   // ~1 s speltid
stat.avslutaParti({ manniskorKvar: 3, utfall: 'vinst', ar: 1 });

let r = rader();
ok(r[0] === 'sep=;', 'första raden är Excel-hinten sep=;');
ok(r[1] === 'datum;starttid;variant;langd_s;langd_mmss;lag_start_manniska;lag_slut_manniska;lag_blev_bot;utfall;ar', 'header-raden stämmer');
ok(r.length === 3, 'exakt en datarad efter ett parti');
const f = r[2].split(';');
ok(f[2] === 'flash', 'variant loggas (flash)');
ok(Number(f[3]) >= 1, `längd i sekunder räknas (${f[3]} s)`);
ok(f[5] === '4' && f[6] === '3' && f[7] === '1', 'lag: 4 start, 3 kvar, 1 blev bot');
ok(f[8] === 'vinst' && f[9] === '1', 'utfall=vinst, år=1');

// 2) Mellan-parti, ingen lämnade, förlust → märks med variant, byggs på samma fil
stat.startaParti({ variant: 'mellan', manniskor: 2 });
stat.avslutaParti({ manniskorKvar: 2, utfall: 'forlust', ar: 8 });
r = rader();
ok(r.length === 4, 'andra partiet lägger till en rad (header skrivs inte om)');
ok(r[3].split(';')[2] === 'mellan', 'andra raden märkt variant=mellan');

// 2b) Sammanfattningen: BARA Flash (mellan-partiet ska inte räknas med)
const samRader = () => existsSync(stat._internt.sammanfattning) ? readFileSync(stat._internt.sammanfattning, 'utf8').trim().split('\n') : [];
let s = samRader();
ok(s[0] === 'sep=;' && s[1].startsWith('variant;antal_partier;'), 'sammanfattning har Excel-hint + header');
const sObj = Object.fromEntries(s.slice(2).map(l => [l.split(';')[0], l.split(';')]));
ok(!!sObj.flash && !sObj.mellan && !sObj.TOTALT, 'bara flash-raden finns (ingen mellan/TOTALT-blandning)');
ok(sObj.flash[1] === '1', 'flash: antal_partier = 1 (mellan-partiet räknas inte)');
ok(Number(sObj.flash[2]) >= 1, `flash: total tid i sekunder summeras (${sObj.flash[2]} s)`);
ok(sObj.flash[9] === '1' && sObj.flash[10] === '0', 'flash: 1 vinst, 0 förluster');
ok(sObj.flash[8] === '1', 'flash: lag_blev_bot_totalt = 1');

// 3) avslutaParti utan pågående parti → ingen extra rad, ingen krasch
stat.avslutaParti({ utfall: 'vinst' });
ok(rader().length === 4, 'avslut utan pågående parti skriver inget');

// 4) avbrytParti → partiet loggas inte
stat.startaParti({ variant: 'flash', manniskor: 1 });
stat.avbrytParti();
stat.avslutaParti({ utfall: 'vinst' });
ok(rader().length === 4, 'avbrutet parti (omstart till lobby) loggas inte');

console.log(fails ? `\nFAIL: ${fails}` : '\nALLA KONTROLLER GRÖNA — partiloggning skriver korrekt CSV');
process.exit(fails ? 1 : 0);

// tools/statistik-mejl-test.js — dagligt statistikmejl (drift/mint/statistik-mejl.py) mot en låtsas-SMTP-server
// på datorn själv. Inget riktigt mejl skickas. Kontrollerar: bara speldagar mejlas, rätt bilaga, aldrig
// två gånger, oinställt mejl skickar inget men sparar dagsfilen, missad dag tas igen, lösenordet syns aldrig.
//   node tools/statistik-mejl-test.js
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKRIPT = join(ROOT, 'drift/mint/statistik-mejl.py');
let fails = 0;
const ok = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); fails++; } };

const dag = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const IDAG = dag(0), IGAR = dag(1), GAMMAL = dag(10);
const HEAD = 'datum;starttid;variant;langd_s;langd_mmss;lag_start_manniska;lag_slut_manniska;lag_blev_bot;utfall;ar';
const tmp = mkdtempSync(join(tmpdir(), 'ecomejl-'));
const FIL = join(tmp, 'partier.csv');
writeFileSync(FIL, ['sep=;', HEAD,
  `${GAMMAL};10:00:00;flash;300;5:00;4;4;0;vinst;3`,
  `${IGAR};11:00:00;flash;290;4:50;4;3;1;forlust;3`,
  `${IDAG};13:00:00;flash;310;5:10;4;4;0;vinst;3`,
  `${IDAG};14:00:00;flash;250;4:10;3;2;1;forlust;2`,
  `${IDAG};15:00:00;mellan;900;15:00;2;2;0;vinst;7`].join('\n') + '\n');

// ── Låtsas-SMTP: tar emot allt, sparar DATA-delen ──
const mejl = [];
const srv = createServer(sock => {
  let data = false, buf = '', text = '';
  sock.write('220 test\r\n');
  sock.on('data', d => {
    buf += d.toString('latin1');
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const rad = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) { if (rad === '.') { data = false; mejl.push(text); text = ''; sock.write('250 ok\r\n'); } else text += rad + '\n'; continue; }
      const c = rad.slice(0, 4).toUpperCase();
      if (c === 'EHLO') sock.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (c === 'AUTH') sock.write('235 ok\r\n');
      else if (c === 'DATA') { data = true; sock.write('354 go\r\n'); }
      else if (c === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 ok\r\n');
    }
  });
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const PORT = srv.address().port;

const LOSEN = 'hemligt-test-losen-123';
const envFil = join(tmp, 'env');
const kor = (env, ...args) => new Promise(r => {
  // körs asynkront så låtsasservern i samma process kan svara
  import('node:child_process').then(({ execFile }) => execFile('python3', ['-I', SKRIPT, ...args], { env: { PATH: process.env.PATH, ECO_STATISTIK_FIL: FIL, ECO_ENV_FIL: envFil, ECO_SMTP_UTAN_TLS: '1', ...env } }, (err, out, errOut) => r({ kod: err ? err.code : 0, ut: out + errOut })));
});

// 1) Mejlet inte inställt → dagsfilerna sparas, inget skickas, inget antecknas
writeFileSync(envFil, '# tomt\n');
let r = await kor({});
ok(r.kod === 0 && /inte inställt/.test(r.ut), 'oinställt mejl: säger det och avslutar utan fel');
ok(existsSync(join(tmp, 'dagar', `${IDAG}.csv`)) && existsSync(join(tmp, 'dagar', `${IGAR}.csv`)), 'oinställt mejl: dagsfilerna för igår och idag sparas ändå');
ok(!existsSync(join(tmp, 'dagar', `${GAMMAL}.csv`)), 'dag äldre än 7 dagar tas inte med');
ok(!existsSync(join(tmp, 'skickat.txt')) && mejl.length === 0, 'oinställt mejl: inget skickat, inget antecknat');

// 2) Inställt → ett mejl per oskickad speldag (igår missades → tas igen), lösenordet syns aldrig
writeFileSync(envFil, [`STATISTIK_TILL=madde@exempel.se`, `STATISTIK_FRAN=station@exempel.se`, `STATISTIK_SMTP_SERVER=127.0.0.1`,
  `STATISTIK_SMTP_PORT=${PORT}`, `STATISTIK_SMTP_ANVANDARE=station@exempel.se`, `STATISTIK_SMTP_LOSENORD="${LOSEN}"`].join('\n') + '\n');
r = await kor({});
ok(r.kod === 0 && mejl.length === 2, `två mejl (igår som missades + idag): ${mejl.length}`);
ok(!r.ut.includes(LOSEN), 'lösenordet skrivs aldrig ut');
const idagMejl = mejl.find(m => m.includes(`Maktspelet ${IDAG}`)) || '';
// Brödtexten: första text/plain-delen, avkodad (base64 eller quoted-printable — Python väljer efter å/ä/ö)
const brodtext = m => {
  const del = m.split(/\n--[^\n]+\n/).find(d => /Content-Type: text\/plain/i.test(d)) || '';
  const [huvud, ...kropp] = del.split('\n\n'); const k = kropp.join('\n\n');
  if (/base64/i.test(huvud)) return Buffer.from(k.replace(/\s/g, ''), 'base64').toString('utf8');
  if (/quoted-printable/i.test(huvud)) return Buffer.from(k.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
  return Buffer.from(k, 'latin1').toString('utf8');
};
const text = brodtext(idagMejl);
ok(/Subject: Maktspelet .* 3 partier/.test(idagMejl), 'ämnesraden: datum + antal partier (3)');
ok(/To: madde@exempel\.se/.test(idagMejl), 'går till mottagaren i .env');
ok(/Flash: 2 partier/.test(text) && /Mellan: 1 parti\b/.test(text), 'texten: antal per version');
ok(/snittlängd 4:40/.test(text), 'texten: snittlängd Flash 4:40');
ok(/ön överlevde 1 · ön föll 1/.test(text), 'texten: vinst/förlust');
ok(/filename="?maktspelet-.*\.csv/.test(idagMejl), 'dagens CSV ligger som bilaga');
const bil = readFileSync(join(tmp, 'dagar', `${IDAG}.csv`), 'utf8').trim().split('\n');
ok(bil[0] === 'sep=;' && bil[1] === HEAD && bil.length === 5, 'bilagan: Excel-hint, rubrikrad och bara dagens 3 partier');
const sk = readFileSync(join(tmp, 'skickat.txt'), 'utf8').split('\n').filter(Boolean).sort();
ok(sk.join(',') === [IGAR, IDAG].sort().join(','), 'skickade dagar antecknas');

// 3) Körs igen → inget skickas två gånger
r = await kor({});
ok(mejl.length === 2 && /Inga oskickade/.test(r.ut), 'andra körningen samma dag skickar inget');

// 4) --torrkor skickar aldrig
r = await kor({}, '--torrkor', '--datum', IDAG);
ok(mejl.length === 2 && /TORRKÖRNING/.test(r.ut), '--torrkor visar mejlet men skickar inget');

// 5) Dag utan partier → inget mejl
r = await kor({}, '--datum', dag(3));
ok(mejl.length === 2 && /inga partier/.test(r.ut), 'dag utan partier: inget mejl');

// 6) Mejlservern svarar inte → fel-kod, dagen antecknas inte (tas igen nästa gång)
writeFileSync(FIL, readFileSync(FIL, 'utf8') + `${IDAG};16:00:00;skola;600;10:00;1;1;0;vinst;5\n`);
writeFileSync(join(tmp, 'skickat.txt'), IGAR + '\n');
writeFileSync(envFil, readFileSync(envFil, 'utf8').replace(`PORT=${PORT}`, 'PORT=1'));
r = await kor({});
ok(r.kod === 1 && /kunde inte skicka/.test(r.ut) && !r.ut.includes(LOSEN), 'nere mejlserver: felkod, tydlig rad, inget lösenord');
ok(!readFileSync(join(tmp, 'skickat.txt'), 'utf8').includes(IDAG), 'misslyckad dag antecknas inte som skickad');

srv.close();
console.log(fails ? `\nFAIL: ${fails}` : '\nALLA KONTROLLER GRÖNA — statistikmejlet');
process.exit(fails ? 1 : 0);

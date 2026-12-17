// tools/publika-filer-test.js — vad spelservern lämnar ut över HTTP (server/publika-filer.js).
// Kör servern i en KOPIA i en tillfällig mapp med ofarliga låtsasfiler (.env, data/, .git …) på en ledig port.
// Inga riktiga hemligheter läses. Riggen kan inte nås (broker 127.0.0.1:1).
//
//   node tools/publika-filer-test.js                  → testa arbetskatalogens server
//   node tools/publika-filer-test.js --bara-kontroll  → skriv bara ut vad som går att hämta (för jämförelse mot äldre kod)

import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, rmSync, symlinkSync, existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const baraKontroll = process.argv.includes('--bara-kontroll');
const MARKE = 'LATSASHEMLIGHET-OFARLIG';
let fel = 0; const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
const delay = ms => new Promise(r => setTimeout(r, ms));
const ledigPort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

const bas = mkdtempSync(join(tmpdir(), 'eco-publika-')), rot = join(bas, 'spel');
mkdirSync(rot);
for (const n of ['server', 'spec', 'src', 'node_modules', 'assets', 'package.json', 'spel.html', 'spelledare.html', 'diag.html', 'trailer.html', 'fas1.html', 'README.md'])
  if (existsSync(join(REPO, n))) cpSync(join(REPO, n), join(rot, n), { recursive: true });
const plantera = (rel, txt = MARKE) => { const f = join(rot, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, txt); };
const HEMLIGA = ['.env', '.env.local', '.gitignore', '.git/config', '.git/HEAD', '.vscode/settings.json', '.claude/settings.local.json', 'strateg/server/.env', 'strateg/server/index.js',
  'data/sessions/parti.jsonl', 'data/sessions/parti.summary.json', 'data/spelledare-lage.json', 'firmware/rigg-esp/src/config.h', 'drift/mint/touch/touch.env', 'drift/mint/uppdatera.sh',
  'tools/verktyg.js', 'design/skiss.html', 'server/hemlig.js', 'node_modules/ws/hemlig.js', 'spel.html.bak', 'spel.html~', 'backup.zip', 'README.md', 'package.json', 'rost-prov.html',
  'src/ui.js.bak', 'src/.env', 'src/.hemlig.js', 'src/karta.map', 'spec/assets.json.bak', 'spec/anteckning.md', 'assets/.env', 'assets/.dold/bild.png', 'assets/kopia.zip', 'assets/audio/rigg/README.md'];
HEMLIGA.forEach(f => plantera(f, f === 'package.json' ? `{"type":"module","x":"${MARKE}"}` : MARKE));
writeFileSync(join(bas, 'utanfor.json'), MARKE);
mkdirSync(join(bas, 'spel-granne')); writeFileSync(join(bas, 'spel-granne', 'x.json'), MARKE);   // delar början av namnet med projektmappen
symlinkSync(join(rot, 'data', 'spelledare-lage.json'), join(rot, 'assets', 'lank.json'));
symlinkSync(join(bas, 'utanfor.json'), join(rot, 'assets', 'lank2.json'));
const SMYG = ['/../utanfor.json', '/assets/../../utanfor.json', '/assets/..%2f..%2futanfor.json', '/%2e%2e/utanfor.json', '/..%5cutanfor.json', '/assets/..%5c..%5cutanfor.json', '/%2e%2e%2fspel-granne/x.json',
  '/..%2fspel-granne%2fx.json', '/%2eenv', '/%2Eenv', '/.env?x=1', '/.env%00.png', '/./.env', '//.env', '/.ENV', '/assets/..%2f.env', '/src/..%2f.env', '/src/%2e%2e%2fdata/spelledare-lage.json', '/DATA/spelledare-lage.json', '/DATA/sessions/parti.jsonl', '/SRC/../data/sessions/parti.jsonl', '/src/%2e%2e/data/sessions/parti.jsonl', '/%64ata/sessions/parti.jsonl',
  '/assets/%2e%2e%2fdata/spelledare-lage.json', '/assets/lank.json', '/assets/lank2.json', '/data/', '/data', '/assets/', '/assets', '/.git', '/constructor/x.js', '/__proto__/x.js'];

const PORT = await ledigPort();
const srv = spawn(process.execPath, ['server/server.js'], { cwd: rot, env: { ...process.env, PORT: String(PORT), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1' }, stdio: 'ignore' });
let lever = true; srv.on('exit', () => { lever = false; });
// http.request skickar sökvägen orörd (fetch städar bort "..").
const hamta = (path, headers = {}) => new Promise(r => {
  const q = http.request({ host: '127.0.0.1', port: PORT, path, headers }, s => { const b = []; s.on('data', d => b.push(d)); s.on('end', () => r({ kod: s.statusCode, typ: s.headers['content-type'] || '', data: Buffer.concat(b) })); });
  q.on('error', e => r({ kod: 0, typ: '', data: Buffer.from(''), e })); q.end();
});
const stada = () => { srv.kill(); rmSync(bas, { recursive: true, force: true }); };
try {
  for (let i = 0; i < 60 && (await hamta('/time')).kod !== 200; i++) await delay(150);
  const start = (await hamta('/')).data;   // '//.env' tolkas som värdnamn + '/' → startsidan, ofarligt
  const lackor = [];
  for (const p of [...HEMLIGA.map(f => '/' + f), ...SMYG]) { const s = await hamta(p); if (s.data.includes(MARKE) || (s.kod < 400 && !s.data.equals(start))) lackor.push(p); }
  for (const p of HEMLIGA.map(f => '/' + f)) { const s = await hamta(p, { Range: 'bytes=0-9' }); if (s.kod < 400) lackor.push(p + ' (Range)'); }
  if (baraKontroll) { console.log(`går att hämta (${lackor.length}):\n  ` + lackor.join('\n  ')); }
  else {
    ok(!lackor.length, `${HEMLIGA.length + SMYG.length} otillåtna adresser nekas${lackor.length ? ' — GÅR ATT HÄMTA: ' + lackor.join(', ') : ''}`);
    for (const p of ['/%', '/%zz', '/%E0%A4%A', '//', '/assets/%']) { const s = await hamta(p); ok(s.kod === 400 || s.kod === 404, `trasig adress ${p} → ${s.kod}`); }
    ok(lever && (await hamta('/time')).kod === 200, 'servern lever efter trasiga adresser');

    for (const [p, typ] of [['/', 'text/html'], ['/spel.html?online=1&lag=aker', 'text/html'], ['/spelledare.html', 'text/html'], ['/diag.html', 'text/html'], ['/trailer.html', 'text/html'], ['/src/ui.js', 'text/javascript'],
      ['/spec/engine.js', 'text/javascript'], ['/spec/assets.json', 'application/json'], ['/assets/fonts/fonts.css', 'text/css'], ['/assets/trailer-film/skarm.html', 'text/html'], ['/version', 'application/json'], ['/time', 'application/json'], ['/forladda.json', 'application/json'], ['/admin/reload', 'text/plain']]) {
      const s = await hamta(p); ok(s.kod === 200 && s.typ.startsWith(typ) && s.data.length > 0, `${p} → ${s.kod} ${s.typ}`);
    }
    // Varje riktig fil i assets/, src/ och spec/ ska gå att hämta, utom dokumentation och det planterade.
    const lista = d => readdirSync(join(REPO, d)).flatMap(n => { const p = `${d}/${n}`; return n[0] === '.' ? [] : statSync(join(REPO, p)).isDirectory() ? lista(p) : [p]; });
    const filer = ['assets', 'src', 'spec'].flatMap(lista).filter(f => !f.endsWith('.md')), nekade = [];
    for (const f of filer) { const s = await hamta('/' + f.split('/').map(encodeURIComponent).join('/'), { Range: 'bytes=0-0' }); if (s.kod !== 206 && !(s.kod === 200 && f === 'src/ui.js')) nekade.push(f); }   // ui.js byggstämplas och skickas alltid hel
    ok(!nekade.length, `alla ${filer.length} spelfiler (bild, ljud, film, kod) går att hämta${nekade.length ? ' — NEKADE: ' + nekade.join(', ') : ''}`);
    const forladda = JSON.parse((await hamta('/forladda.json')).data); let bra = 0; for (const f of forladda) if ((await hamta('/' + f)).kod === 200) bra++;
    ok(forladda.length > 0 && bra === forladda.length, `förladdningens ${forladda.length} filer går att hämta`);
  }
} finally { stada(); }
if (!baraKontroll) console.log(fel ? `\n[publika-filer] ${fel} FEL` : '\n[publika-filer] ALLA TESTER OK');
process.exit(fel ? 1 : 0);

// film-lokalt-test.js — bänkens lokala filmserver: introfilmen och alla slutfilmer, men inget annat ur repot.
// Port 8965. Rör varken rigg eller station.
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = fileURLToPath(new URL('..', import.meta.url)), PORT = 8965;
const p = spawn('python3', [join(ROT, 'drift/mint/film-lokalt.py')], { env: { ...process.env, ECO_FILM_PORT: String(PORT) }, stdio: 'ignore' });
let fel = 0;
const ok = (c, t) => { console.log(`  ${c ? '✓' : '✗'} ${t}`); if (!c) fel++; };
const hamta = (path, headers = {}) => new Promise(res => {   // rå sökväg: fetch hade städat bort ../
  const r = request({ host: '127.0.0.1', port: PORT, path, headers }, s => { const b = []; s.on('data', d => b.push(d)); s.on('end', () => res({ kod: s.statusCode, data: Buffer.concat(b) })); });
  r.on('error', () => res({ kod: 0, data: Buffer.alloc(0) })); r.end();
});
const summa = b => createHash('sha256').update(b).digest('hex');
for (let i = 0; i < 50 && (await hamta('/ok')).kod !== 200; i++) await new Promise(r => setTimeout(r, 100));

const filer = (d) => readdirSync(join(ROT, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? filer(`${d}/${e.name}`) : [`${d}/${e.name}`]);
for (const d of ['assets/trailer-film', ...['k1', 'k2', 'k1f', 'k2f'].map(x => 'assets/slutfilm/' + x)]) {
  const alla = filer(d).filter(f => !f.includes('/.')); let bra = 0;
  for (const f of alla) { const r = await hamta('/' + f); if (r.kod === 200 && summa(r.data) === summa(readFileSync(join(ROT, f)))) bra++; }
  ok(alla.length > 10 && bra === alla.length, `${d}: ${bra} av ${alla.length} filer identiska`);
}
const klipp = filer('assets/slutfilm/k1').find(f => f.endsWith('.mp4')), del = await hamta('/' + klipp, { Range: 'bytes=100-199' });
ok(del.kod === 206 && del.data.length === 100 && del.data.equals(readFileSync(join(ROT, klipp)).subarray(100, 200)), 'spolning i klippen fungerar');
for (const v of ['/package.json', '/assets/audio/rigg/trailer.mp3', '/assets/slutfilm/../../package.json', '/assets/slutfilm/%2e%2e/%2e%2e/package.json', '/assets/slutfilm-x/a', '/assets/slutfilm/'])
  ok((await hamta(v)).kod === 404, `nekas: ${v}`);
p.kill();
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna');
process.exit(fel ? 1 : 0);

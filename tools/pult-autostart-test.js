// pult-autostart-test.js — pulten + coachen öppnas vid start på spelledardatorn, aldrig på en bänk,
// och väntar in servern och nätverket. Riktiga skript i en tillfällig hemkatalog med låtsaskommandon.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const H = mkdtempSync(join(tmpdir(), 'pult-')), BIN = join(H, 'stubbar'), M = join(H, 'repo/drift/mint');
const AUTO = join(H, '.config/autostart/eco-loco-pult.desktop');
mkdirSync(BIN);
cpSync(fileURLToPath(new URL('../drift/mint', import.meta.url)), M, { recursive: true });
mkdirSync(join(H, 'repo/strateg/node_modules'), { recursive: true });
const stub = (n, kod) => writeFileSync(join(BIN, n), '#!/bin/bash\n' + kod + '\n', { mode: 0o755 });
for (const n of ['gio', 'update-desktop-database', 'install', 'xdg-user-dir', 'sleep', 'ss']) stub(n, 'exit 0');
// Som på riktigt: en lång lista, där läsaren kan sluta lyssna efter träffen (det gav fel ikoner på spelledardatorn 2026-12-17).
stub('systemctl', `if [ "$2" = cat ]; then [ -f "$HOME/server" ]; exit; fi
[ -f "$HOME/server" ] && echo "eco-loco-server.service enabled"; seq 1 200000`);
// svarar först på tredje försöket
const tredje = f => `n=$(cat "$HOME/${f}" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$HOME/${f}"; [ $n -ge 3 ] || exit 7`;
stub('curl', tredje('curl'));
stub('ip', tredje('ip') + '\necho "1.1.1.1 via 192.0.2.1 dev x src 192.0.2.70 uid 1000"');
stub('setsid', 'echo "$@" >> "$HOME/coach"');
stub('xdg-open', 'echo "$1 efter $(cat "$HOME/curl")" >> "$HOME/oppnad"');
const env = { ...process.env, HOME: H, PATH: BIN + ':/usr/bin:/bin' };
const kor = (f, ...a) => spawnSync('bash', [join(M, f), ...a], { env, encoding: 'utf8', timeout: 60000 });
const las = f => existsSync(join(H, f)) ? readFileSync(join(H, f), 'utf8') : '';
let fel = 0;
const ok = (c, t, mer = '') => { console.log(`  ${c ? '✓' : '✗'} ${t}${c ? '' : ' ' + mer}`); if (!c) fel++; };

writeFileSync(join(H, 'server'), '');
let r = kor('installera-knappar.sh');
ok(r.status === 0 && existsSync(AUTO) && readFileSync(AUTO, 'utf8').includes(`Exec=bash "${M}/oppna-pulten.sh" --vid-start`), 'spelledardatorn får autostart', r.stdout + r.stderr);
r = kor('oppna-pulten.sh', '--vid-start');
for (let i = 0; i < 30 && !(las('oppnad') && las('coach')); i++) spawnSync('/bin/sleep', ['0.1']);
ok(las('oppnad').trim() === 'http://192.0.2.70:8765/spelledare.html efter 3', 'väntar in server och nät, öppnar sedan pulten med nätverksadressen', las('oppnad') + r.stderr);
ok(/strateg\/server\/index\.js/.test(las('coach')), 'coachen startas');
rmSync(join(H, 'server'));
kor('installera-knappar.sh');
ok(!existsSync(AUTO), 'en bänk får ingen pult vid start');
rmSync(H, { recursive: true, force: true });
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna');
process.exit(fel ? 1 : 0);

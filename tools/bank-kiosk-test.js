// bank-kiosk-test.js — bänkens uppdatering får aldrig skriva sönder spelets adress (örnen 2026-12-17).
// Kör de riktiga skripten i en tillfällig hemkatalog med låtsaskommandon. Rör varken skärm, rigg eller nätverk.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const MINT = join(dirname(fileURLToPath(import.meta.url)), '..', 'drift', 'mint');
const H = mkdtempSync(join(tmpdir(), 'bank-')), BIN = join(H, 'stubbar'), K = join(H, '.local/bin/eco-loco-kiosk.sh');
mkdirSync(BIN); mkdirSync(dirname(K), { recursive: true });
const stub = (n, kod) => writeFileSync(join(BIN, n), '#!/bin/bash\n' + kod + '\n', { mode: 0o755 });
for (const n of ['systemctl', 'xset', 'unclutter', 'gio', 'update-desktop-database', 'cinnamon-screensaver-command', 'curl', 'install', 'xdg-user-dir']) stub(n, 'exit 0');
stub('gsettings', 'echo false'); stub('chromium', 'echo "$@" >> "$HOME/startad"'); stub('sleep', 'exit 0');
stub('setsid', 'exec "$@"');
stub('pgrep', '[ -f "$HOME/frusen" ]');                                   // "webbläsaren lever" så länge filen finns
stub('pkill', 'echo "$@" >> "$HOME/pkill"; [ "$1" = -9 ] && rm -f "$HOME/frusen"; exit 0');   // frusen: lyder bara -9
const env = { ...process.env, HOME: H, PATH: BIN + ':/usr/bin:/bin' };
const kor = (f, ...a) => spawnSync('bash', [join(MINT, f), ...a], { env, encoding: 'utf8', timeout: 60000 });
const adress = () => (readFileSync(K, 'utf8').match(/^URL="(.*)"$/m) || [])[1];
let fel = 0; const ok = (c, t, mer = '') => { console.log(`  ${c ? '✓' : '✗'} ${t}${c ? '' : ' ' + mer}`); if (!c) fel++; };
const URL_ = 'http://192.0.2.1:8765/spel.html?online=1&lag=stad', gammal = `#!/bin/bash\nchromium --kiosk \\\n  --app="${URL_}"\n`;

writeFileSync(K, gammal, { mode: 0o755 });
let r = kor('bank-kiosk.sh'); ok(r.status === 0 && adress() === URL_, 'första körningen: adressen läses ur det gamla skriptet', r.stdout + r.stderr);
r = kor('bank-kiosk.sh'); ok(adress() === URL_, 'andra körningen: adressen är kvar', adress());
r = kor('bank-kiosk.sh'); ok(adress() === URL_ && /redan aktuellt/.test(r.stdout), 'tredje körningen: inget ändras', r.stdout);
writeFileSync(K, readFileSync(K, 'utf8').replace(/^URL=.*$/m, 'URL="$URL"'));
r = kor('bank-kiosk.sh'); ok(adress() === URL_, 'redan trasigt skript lagas från säkerhetskopian', adress());
rmSync(K); rmSync(K + '.fore-bank-kiosk', { force: true });
r = kor('bank-kiosk.sh'); ok(r.status === 1 && !existsSync(K), 'ingen adress: avbryter och skriver inget skript');
r = kor('bank-kiosk.sh', URL_); ok(adress() === URL_, 'adress som argument fungerar');

writeFileSync(join(H, 'frusen'), ''); const start = readFileSync(K, 'utf8').match(/^(\S*chromium) --kiosk/m)?.[1];
ok(start === join(BIN, 'chromium'), 'testet startar låtsaswebbläsaren, inte en riktig', start);
r = kor('ladda-om-skarm.sh'); const pk = readFileSync(join(H, 'pkill'), 'utf8');
ok(/^-9 /m.test(pk) && !existsSync(join(H, 'frusen')), 'frusen webbläsare stängs med tvång', pk);
for (let i = 0; i < 30 && !existsSync(join(H, 'startad')); i++) spawnSync('/bin/sleep', ['0.1']);
const st = existsSync(join(H, 'startad')) ? readFileSync(join(H, 'startad'), 'utf8').trim().split('\n') : [];
ok(st.length === 1 && st[0].includes('--app=' + URL_), 'spelskärmen startas igen, en gång, med rätt adress', JSON.stringify(st));
rmSync(H, { recursive: true, force: true });
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna'); process.exit(fel ? 1 : 0);

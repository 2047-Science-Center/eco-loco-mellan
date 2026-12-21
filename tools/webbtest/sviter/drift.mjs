// DRIFT: versionsdiagnostiken mot en körande testserver.
// /version och /diag.html svarar · byggstämpeln i spel.html = i src/ui.js = serverns diskClientHash ·
// körande kod = installerad kod · VERSION-kortet finns i spelledarpanelen · en spelflik rapporterar matchande build.
// (Anropar ALDRIG /admin/reload — det laddar om alla anslutna skärmar.)
import { BASE, openTab, delay, version } from '../lib/cdp.mjs';
const fel = []; const check = (ok, txt) => { console.log(`  ${ok ? '✓' : '✗'} ${txt}`); if (!ok) fel.push(txt); };
const v = await version();
check(!!v.bootCommit && !!v.diskCommit, `/version svarar: commit ${v.diskCommit}, gren ${v.branch}, node ${v.node}`);
check(v.codeChanged === false && v.clientHashChanged === false, `körande = installerad (codeChanged=${v.codeChanged}, clientHashChanged=${v.clientHashChanged})`);
const diag = await fetch(BASE + '/diag.html'); check(diag.status === 200, `/diag.html ${diag.status}`);
const html = await (await fetch(BASE + '/spel.html')).text();
const ui = await (await fetch(BASE + '/src/ui.js')).text();
const sh = (html.match(/name="eco-build" content="([^"]*)"/) || [])[1];
const su = (ui.match(/__ECO_BUILD = '([^']*)'/) || [])[1];
check(sh && sh === su && sh === v.diskClientHash, `stämpel spel.html=${sh} · ui.js=${su} · server=${v.diskClientHash}`);
check(sh !== '__ECOBUILD__', 'platshållaren ersätts vid servering');
const sl = await (await fetch(BASE + '/spelledare.html')).text();
check(/id="versioncard"/.test(sl), 'VERSION-kortet finns i spelledare.html');
const t = await openTab(BASE + '/spel.html?online=1', 'drift-klient'); await delay(4000);
const v2 = await version(); const me = (v2.clients || []).filter(c => c.build === sh);
check(me.length >= 1 && me.every(c => c.match), `spelflik rapporterar build ${sh} → match i /version (${me.length} st)`);
const e = t.realErrors(); check(!e.runtime.length && !e.http.length, `inga JS-/HTTP-fel i spelfliken (${e.runtime.length}/${e.http.length})`);
await t.close();
console.log(fel.length ? '✗ DRIFT FEL' : '✓ DRIFT OK'); process.exit(fel.length ? 1 : 0);

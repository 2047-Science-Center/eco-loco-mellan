// tools/centralmakten-reglage-test.js — manusstödet i spelledarpulten: rätt moment, rätt text i lägena PÅ/AV, ryms i raden.
//   node tools/centralmakten-reglage-test.js
import { MANUS } from '../spec/content/spelledarmanus.js';
import { Spelledarstod } from '../src/spelledarstod.js';
import { DILEMMAS } from '../spec/content/dilemmas.js';
import { GM_PANEL } from '../spec/config/gm-panel.js';
import { GM_EVENTS } from '../spec/content/gm-events.js';
import { PROPOSALS } from '../spec/content/proposals.js';

let fel = 0; const ok = (c, m) => { if (!c) fel++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
let tid = 0; const ny = () => new Spelledarstod({ forslagNamn: id => PROPOSALS.find(x => x.id === id)?.namn, dilemma: id => DILEMMAS.find(x => x.id === id), kroningSek: () => 60, nu: () => tid });
const spel = (s = {}, x = {}) => ({ fas: 'spel', slut: false, finnsLag: true, pris: null, orad: false, s: { powerTeam: 'skog', ...s }, ...x });
const lista = t => Array.isArray(t) ? t : t ? [t] : [];

console.log('Texterna:');
const poster = Object.entries(MANUS);
ok(poster.every(([, p]) => p.alltid ? !p.av && !p.pa : p.av && p.pa), 'varje moment har antingen "alltid" eller både "av" och "pa"');
ok(poster.every(([, p]) => !p.pa || !lista(p.pa.sag).length), 'PÅ: inget moment ber spelledaren tala');
for (const id of ['radet_samlas', 'pris_led', 'pris_eld', 'pris_sab', 'ordforande', 'omrostning', 'handelse', 'dilemma']) ok(lista(MANUS[id].av.sag).length, `AV: ${id} har en replik`);
ok(['film', 'kroning', 'kris'].every(id => MANUS[id].alltid && !MANUS[id].alltid.sag), 'film/roller, kriser och kröning är Centralmaktens i båda lägena');
const langst = { lag: 'Björnen', ordforande: 'Björnen', ar: '8', forslag: PROPOSALS.map(p => p.namn).sort((a, b) => b.length - a.length)[0] };
const stod = ny(), forLang = [];
const data = [...DILEMMAS.filter(d => GM_PANEL.some(g => g.id === d.id)), ...GM_EVENTS].map(d => ({ namn: d.namn, text: d.text }));
for (const [id, p] of poster) for (const l of ['alltid', 'av', 'pa']) for (const d of /\{text\}/.test(p[l]?.sag || '') ? data : [langst]) {
  for (const t of lista(p[l]?.sag)) { const u = stod._fyll(t, { ...langst, ...d }); if (u.length > 170) forLang.push(`${id}/${l} (${u.length})`); if (/[{}]/.test(u)) forLang.push(`${id}: okänt fält`); }
  for (const t of lista(p[l]?.gor)) { const u = stod._fyll(t, { ...langst, namn: 'Den övergivna industrin', ...d }); if (u.length > (p[l].sag ? 90 : 150)) forLang.push(`${id}/${l} gör (${u.length})`); }
}
ok(!forLang.length, `alla texter ryms i raden ${forLang.join(', ')}`);

console.log('Momenten:');
const m = (s, x) => s.moment(x).id; let s = ny();
ok(m(s, spel({}, { fas: 'lobby', finnsLag: false })) === 'lobby_tom' && m(s, spel({}, { fas: 'lobby' })) === 'lobby' && m(s, spel({}, { fas: 'intro' })) === 'film' && m(s, spel({}, { fas: 'tutorial' })) === 'ovning', 'lobby → film → övning');
s.hant('roundStart', { round: 1 }); ok(m(s, spel()) === 'forsta_aret', 'år 1 börjar'); tid += 21e3; ok(m(s, spel()) === 'bygge', 'sedan bygge');
s.hant('companyEvent', { namn: 'BRA SKÖRD', text: 'Oxens skördar slår alla rekord!' }); let t = s.text(s.moment(spel()), false);
ok(t.id === 'handelse' && t.sag === 'Bra skörd. Oxens skördar slår alla rekord!', `händelse, AV: "${t.sag}"`); ok(!s.text(s.moment(spel()), true).sag, 'händelse, PÅ: spelledaren är tyst');
s.hant('eventClosed'); ok(m(s, spel()) === 'bygge', 'rutan stängs → tillbaka till bygge');
t = s.text(s.moment(spel({ proposal: { kind: 'dilemma', dilemmaId: 'markkonflikt', votes: {} } })), false); ok(t.id === 'dilemma' && t.sag.startsWith('Striden om den sista marken.'), `spelledarens dilemma: "${t.sag}"`);
ok(m(s, spel({ proposal: { type: 'event', event: { rubrik: 'Ett erbjudande', rostFraga: 'Ja?' }, votes: {} } })) === 'dilemma', 'Sponsrat räknas som dilemma mitt i året');
s.hant('crisis', { on: true }); t = s.text(s.moment(spel()), false); ok(t.id === 'kris' && !t.sag, 'kris, AV: Centralmakten talar ändå'); tid += 15e3;
ok(m(s, spel({}, { pris: { i: -1 } })) === 'radet_samlas', 'Örådet samlas');
for (const ordning of [['awardCeremony', 'crisis', 'roundStart'], ['crisis', 'awardCeremony', 'roundStart'], ['crisis', 'roundStart', 'awardCeremony']]) { for (const e of ordning) s.hant(e, { on: true }); ok(m(s, spel({}, { pris: { i: -1 } })) === 'kris', `kris när Örådet samlas (${ordning.join(' → ')}): krisen visas först`); }
ok(m(s, spel({}, { pris: { i: 0, typ: 'led', w: null } })) === 'pris_ingen', 'första priset visas även under krisen'); tid += 15e3;
ok(m(s, spel({}, { pris: { i: -1 } })) === 'radet_samlas', 'efter krisen: Örådet samlas');
t = s.text(s.moment(spel({}, { pris: { i: 0, typ: 'sab', w: { teamId: 'tundra', namn: 'Räven' } } })), false); ok(t.id === 'pris_sab' && /Räven/.test(t.sag), `pris, AV: "${t.sag}"`);
ok(m(s, spel({}, { pris: { i: 0, typ: 'sab', w: null } })) === 'pris_ingen', 'ingen sabotör');
ok(m(s, spel({}, { orad: true })) === 'ordforande', 'ordföranden väljer');
t = s.text(s.moment(spel({ proposal: { type: 'gron', votes: {} } }, { orad: true })), false); ok(t.id === 'omrostning' && /[Rr]östa/.test(t.sag), `omröstning, AV: "${t.sag}"`);
ok(m(s, spel({ proposal: { type: 'gron', resolved: true, passed: true } }, { orad: true })) === 'forslag_ja' && m(s, spel({ proposal: { type: 'gron', resolved: true, passed: false } }, { orad: true })) === 'forslag_nej', 'resultatet: gick igenom / föll');
s.hant('oradUtanForslag'); ok(m(s, spel({}, { orad: true })) === 'utan_forslag', 'inget förslag i tid');
s.hant('gameEnd', {}); ok(m(s, spel({}, { slut: true })) === 'kroning', 'glappet före kröningen: ingen uppmaning att trycka Ny grupp');
s.hant('kroning', {}); ok(m(s, spel({}, { slut: true })) === 'kroning', 'kröning'); tid += 61e3; ok(m(s, spel({}, { slut: true })) === 'slut', 'sedan slut');
s.hant('crisis', { on: true }); s.hant('tilllobby'); ok(m(s, spel()) === 'bygge', 'omstart: inget gammalt moment hänger kvar');
const lst = ny(); const svar = new Set(Array.from({ length: 30 }, () => lst._valj({ id: 'x' }, ['a', 'b', 'c'], false))); ok(svar.size === 1, 'flera repliker: samma visas så länge momentet varar');
console.log(fel ? `✗ ${fel} fel` : '✓ alla gröna'); process.exit(fel ? 1 : 0);

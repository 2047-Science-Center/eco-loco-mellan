// tools/generera-rost.js — CENTRALMAKTENS RÖST (text-till-tal via ElevenLabs).
// Skild från generera-rigg-ljud.js (som är röstlös SFX). Här läses faktiska
// meddelanden in med Helmut-rösten – auktoritär, pampig myndighets-PA.
//
// Körning:  node tools/generera-rost.js            (hoppar över filer som finns)
//           node tools/generera-rost.js --force     (gör om alla)
//           node tools/generera-rost.js kroning     (bara filer vars id börjar så)
//
// Nyckel läses ur .env (ELEVENLABS_API_KEY). PA-/bandbehandling (worn PA) läggs
// på separat i efterhand med ffmpeg så det matchar ljudidentiteten – se not nedan.

import fs from 'node:fs';
import path from 'node:path';

// ——— Röst ———
// Helmut – German Epic Trailer Voice (vald av Josef 2026-12-15).
const VOICE_ID = 'g1jpii0iyvtRs8fqXsd1';
const MODEL = 'eleven_multilingual_v2';          // svenskt tal
const OUT_DIR = 'assets/audio/rost';
const OUT_FMT = 'mp3_44100_128';

// Röstinställningar. Högre stability + lägre style = neutralare, tydligare uttal
// (mindre överdriven brytning). Kan överstyras per körning med miljövariabler:
//   ROST_STABILITY=0.7 ROST_STYLE=0 node tools/generera-rost.js ...
const VOICE_SETTINGS = {
  stability: Number(process.env.ROST_STABILITY ?? 0.65),
  similarity_boost: Number(process.env.ROST_SIMILARITY ?? 0.8),
  style: Number(process.env.ROST_STYLE ?? 0.0),
  use_speaker_boost: true,
};

// ——— Meddelanden [id, text] ———  Godkänd av Klara 2026-12-15.
// Prisutdelningen är SPLITTAD: pris-intro + lagnamn + kommentar spelas som tre
// bitar så kommentarerna kan blandas fritt mellan lag och år.
const MEDDELANDEN = [
  // —— Intro / ramtext ——
  ['intro_meddelande', 'Ön behöver en ny borjmästare. Fyra företag tävlar om makten. Rikaste företaget tar över styret.'],  // "borjmästare" = omstavning för mjukt svenskt g→j (godkänt)
  ['uppdrag_mellan',   'Ni har åtta år på er. Bygg, handla, påverka ön.'],
  ['uppdrag_flash',    'Ni har fyra år på er. Bygg, handla, påverka ön.'],
  // Rollsteget är SPLITTAT så varje roll sägs när klipp 1 når den rollen (synkas i runRollerBeat).
  ['roller_intro',       'Dags att fördela era roller.'],
  ['roller_strateg',     'En strateg som lägger planen.'],
  ['roller_operator',    'En operatör som bygger.'],
  ['roller_forhandlare', 'En förhandlare som ringer de andra lagen.'],
  ['roller_slut',        'Bestäm nu — vem gör vad.'],

  // —— "Åren har gått" (öppnar slut/kröning) ——
  ['ar_gatt_mellan',   'Åtta år har gått. Nu avgörs öns framtid.'],
  ['ar_gatt_flash',    'Fyra år har gått. Nu avgörs öns framtid.'],

  // —— Örådet ——
  ['orad_samlas',      'Örådet samlas. Hur har det gått i år?'],

  // —— Lagnamn (delas av alla priser) ——
  ['namn_oxen',        'Oxen.'],
  ['namn_bjornen',     'Björnen.'],
  ['namn_raven',       'Räven.'],
  ['namn_ornen',       'Önen.'],   // omstavning utan r (Helmut rullar annars r:et); låter som "Örnen" (godkänt)

  // —— Pris-intron ——
  ['sab_intro',        'Årets sabotör.'],
  ['eld_intro',        'Årets eldsjäl.'],
  ['led_intro',        'Årets ledande företag.'],

  // —— Kommentarspool: sabotör (generiska, blandas mellan lag) ——
  ['sab_komm_1',       'Inte er finaste insats.'],
  ['sab_komm_2',       'Det där kostade på.'],
  ['sab_komm_3',       'Ön minns det här.'],
  ['sab_komm_4',       'Mindre lyckat i år.'],
  ['sab_komm_5',       'Centralmakten noterar det.'],

  // —— Kommentarspool: eldsjäl ——
  ['eld_komm_1',       'Fint jobbat i år.'],
  ['eld_komm_2',       'Snyggt gjort.'],
  ['eld_komm_3',       'Ön tackar.'],
  ['eld_komm_4',       'Det märks.'],
  ['eld_komm_5',       'Oväntat ansvarsfullt.'],

  // —— Kommentarspool: ledande företag ——
  ['led_komm_1',       'Rikast i år.'],
  ['led_komm_2',       'Mest kapital av alla.'],
  ['led_komm_3',       'I topp i år.'],
  ['led_komm_4',       'Går bra för er.'],
  ['led_komm_5',       'Pengarna talar.'],

  // —— Kröning (hela meningar – namnet böjs mitt i) ——
  ['kroning_oxen',     'Centralmakten utser härmed Oxen till borjmästare.'],
  ['kroning_bjornen',  'Centralmakten utser härmed Björnen till borjmästare.'],
  ['kroning_raven',    'Centralmakten utser härmed Räven till borjmästare.'],
  ['kroning_ornen',    'Centralmakten utser härmed Önen till borjmästare.'],
  ['kroning_ingen',    'Ön föll. Centralmakten utser ingen borjmästare.'],

  // —— Kris ——
  ['kris',             'Centralmakten meddelar: ön står inför kollaps.'],
];

// ——————————————————————————————————————————————————————————
function laddaNyckel() {
  // .env i repo-roten: ELEVENLABS_API_KEY=...
  const envPath = path.resolve(process.cwd(), '.env');
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  if (fs.existsSync(envPath)) {
    for (const rad of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = rad.match(/^\s*ELEVENLABS_API_KEY\s*=\s*(.+?)\s*$/);
      if (m) return m[1].replace(/^['"]|['"]$/g, '');
    }
  }
  console.error('Saknar ELEVENLABS_API_KEY (sätt i .env eller miljövariabel).');
  process.exit(1);
}

async function tts(KEY, text, utfil) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=${OUT_FMT}`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: MODEL, voice_settings: VOICE_SETTINGS }),
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  fs.writeFileSync(utfil, Buffer.from(await r.arrayBuffer()));
}

async function main() {
  const KEY = laddaNyckel();
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const bara = args.find(a => !a.startsWith('--'));
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const jobb = MEDDELANDEN.filter(([id]) => !bara || id.startsWith(bara));
  console.log(`Röst: Helmut (${VOICE_ID}) · modell ${MODEL} · ${jobb.length} meddelanden`);
  for (const [id, text] of jobb) {
    const utfil = path.join(OUT_DIR, `${id}.mp3`);
    if (!force && fs.existsSync(utfil)) { console.log(`  = ${id} (finns, hoppar)`); continue; }
    process.stdout.write(`  → ${id} … `);
    try { await tts(KEY, text, utfil); console.log('ok'); }
    catch (e) { console.log('FEL:', e.message); }
  }
  console.log('Klart. Filer i', OUT_DIR);
  console.log('OBS: "worn PA"-behandling läggs på separat med ffmpeg för att matcha ljudidentiteten.');
}

main();

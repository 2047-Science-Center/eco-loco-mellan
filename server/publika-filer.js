// server/publika-filer.js — vilka filer spelservern får lämna ut över HTTP (2026-12-16).
//
// TILLÅTELSELISTA: allt som inte står här svarar 404. Servern ligger i projektmappen, där det också finns .env,
// partiloggar (data/), .git, riggens config.h och verktyg. Behöver skärmarna en ny sida, katalog eller filtyp:
// lägg till den här och i tools/publika-filer-test.js.

import { statSync, realpathSync } from 'node:fs';
import { join, extname, sep } from 'node:path';

export const SIDOR = ['spel.html', 'spelledare.html', 'diag.html', 'trailer.html'];
export const KATALOGER = {
  assets: ['.html', '.css', '.js', '.json', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.mp3', '.wav', '.mp4', '.mov', '.webm', '.woff2', '.vtt'],
  src: ['.js', '.css'],
  spec: ['.js', '.json'],   // motorn, innehållet och versionsinställningarna körs även i webbläsaren
};

// Adressen i förfrågan → avkodad sökväg ("/src/ui.js"), eller null om den är trasig (får aldrig fälla servern).
export function lasSokvag(url) {
  try { return decodeURIComponent(new URL(url, 'http://x').pathname); } catch { return null; }
}

// Avkodad sökväg → filens fullständiga sökväg, eller null om den inte får lämnas ut / inte finns.
export function publikFil(rot, p) {
  if (typeof p !== 'string' || p[0] !== '/' || /[\\\0:]/.test(p)) return null;
  const delar = p.slice(1).split('/');
  if (delar.some(d => !d || d[0] === '.' || d === 'node_modules')) return null;   // punktfiler, "..", tomma led
  if (delar.length === 1 ? !SIDOR.includes(delar[0])
    : !Object.hasOwn(KATALOGER, delar[0]) || !KATALOGER[delar[0]].includes(extname(p).toLowerCase())) return null;
  try {
    const fil = join(rot, ...delar), akta = realpathSync(fil), r = realpathSync(rot);
    // En länk får inte peka ut ur sin egen katalog (t.ex. assets/x.json → data/…).
    if (delar.length === 1 ? akta !== join(r, delar[0]) : !akta.startsWith(join(r, delar[0]) + sep)) return null;
    return statSync(akta).isFile() ? fil : null;
  } catch { return null; }
}

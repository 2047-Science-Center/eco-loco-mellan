#!/usr/bin/env bash
# uppdatera.sh — robust "Uppdatera spelet" (ECO-UPPDATERA-V2).
# Självständig: hittar repot via server-tjänsten eller sin egen plats. Behåller manuell kioskstart
# (ingen watchdog). Ljuger ALDRIG om framgång.
#
# SERVER-NUC (har eco-loco-server): hämtar senaste från 2047/main (fast-forward-only), startar om
#   servern, hälsokollar, och ber anslutna bänkar ladda om sig.
# KLIENT-BÄNK: spelet bor på servern. Hämtar bara de lokala skripten (ff-only) och laddar om
#   den här skärmens webbläsare. Uppdaterar INTE det centrala spelet.
#
# Efter lyckad körning pekas knappen "Uppdatera spelet" om till repots git-hanterade kopia,
# så en ev. tillfällig kopia i ~/.local/bin aldrig blir kvar och föråldras.
set -u
EXPECTED_RE='github.com[:/]2047-Science-Center/eco-loco-mellan(\.git)?$'
PORT=8765
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pause(){ [ -t 1 ] && read -rp "Tryck Enter för att stänga..."; }
fail(){ echo; echo "✖ MISSLYCKADES: $*"; echo "  Inget uppdaterat. Åtgärda och kör igen."; pause; exit 1; }
is_server(){ systemctl --user list-unit-files 2>/dev/null | grep -q '^eco-loco-server'; }

find_repo(){   # server-tjänstens katalog › skriptets eget repo › ~/eco-loco-mellan
  local wd; wd="$(systemctl --user show -p WorkingDirectory --value eco-loco-server 2>/dev/null)"
  for c in "$wd" "$(cd "$HERE/../.." 2>/dev/null && pwd)" "$HOME/eco-loco-mellan"; do
    [ -n "$c" ] && [ -d "$c/.git" ] && [ -f "$c/drift/mint/uppdatera.sh" ] && { echo "$c"; return 0; }
  done
  return 1
}

# git_ff REPO — verifiera 2047-remote, gren main, rent träd; hämta + fast-forward-only.
# Sätter GIT_BEFORE/GIT_AFTER. Returnerar 1 med felmeddelande i GIT_ERR.
git_ff(){
  local repo="$1" remote="" u r
  cd "$repo" || { GIT_ERR="hittar inte repot ($repo)"; return 1; }
  for r in $(git remote); do u="$(git remote get-url "$r" 2>/dev/null)"
    if printf '%s\n' "$u" | grep -Eq "$EXPECTED_RE"; then remote="$r"; echo "  ✓ remote '$r' → $u"; break; fi; done
  [ -z "$remote" ] && { GIT_ERR="ingen remote pekar på 2047-Science-Center/eco-loco-mellan (git remote -v: $(git remote -v | tr '\n' ' '))"; return 1; }
  [ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || { GIT_ERR="står på gren '$(git rev-parse --abbrev-ref HEAD)', inte main. Kör: git checkout main"; return 1; }
  if [ -n "$(git status --porcelain)" ]; then git status --short | sed 's/^/    /'; GIT_ERR="lokala ändringar — skriver aldrig över. Säg till Klara/Josef."; return 1; fi
  GIT_BEFORE="$(git rev-parse --short HEAD)"
  git fetch "$remote" main || { GIT_ERR="git fetch misslyckades (nätverk?)."; return 1; }
  git merge --ff-only "$remote/main" || { GIT_ERR="ej fast-forward (avvikande historik på NUC:en)."; return 1; }
  GIT_AFTER="$(git rev-parse --short HEAD)"
  if [ "$GIT_BEFORE" = "$GIT_AFTER" ]; then echo "  (redan på senaste: $GIT_AFTER)"; else echo "  ✓ $GIT_BEFORE → $GIT_AFTER"; fi
}

repoint_button(){   # knappen → repots git-hanterade uppdatera.sh; ta bort ev. ~/.local/bin-kopia
  local repo="$1" target="$1/drift/mint/uppdatera.sh" f desk
  desk="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  for f in "$HOME/.local/share/applications/eco-loco-uppdatera.desktop" "$desk/eco-loco-uppdatera.desktop"; do
    [ -f "$f" ] || continue
    grep -q "^Exec=bash \"\?$target\"\?$" "$f" && continue
    sed -i "s|^Exec=.*|Exec=bash \"$target\"|" "$f" && echo "  ✓ knappen pekar nu på repots version ($(basename "$f"))"
  done
  [ -f "$HOME/.local/bin/eco-loco-uppdatera.sh" ] && rm -f "$HOME/.local/bin/eco-loco-uppdatera.sh" && echo "  ✓ tog bort tillfällig kopia i ~/.local/bin"
  return 0
}

reload_browser(){   # klient: ladda om kiosken så den hämtar serverns nya kod
  echo "== Laddar om spelskärmen =="
  pkill -f 'chromium.*--app=.*spel\.html' 2>/dev/null
  rm -f "$HOME/.config/chromium/Singleton"* 2>/dev/null    # stale-lås efter kill → annars startar inte chromium igen
  sleep 1.5
  if [ -x "$HOME/.local/bin/eco-loco-kiosk.sh" ]; then
    setsid bash "$HOME/.local/bin/eco-loco-kiosk.sh" >/tmp/eco-kiosk.log 2>&1 </dev/null &
    sleep 4
    if [ "$(pgrep -c chromium 2>/dev/null || echo 0)" -gt 0 ]; then echo "  ✓ skärmen omladdad (hämtar serverns nuvarande version)"
    else echo "  ! webbläsaren kom inte upp — öppna skrivbordsikonen 'Starta spelare' manuellt"; fi
  else
    echo "  (hittar inget kiosk-skript — stäng med Alt+F4 och öppna 'Starta spelare')"
  fi
}

REPO="$(find_repo)" || REPO=""

if is_server; then
  [ -n "$REPO" ] || fail "hittar inte spelets repo (server-tjänstens katalog saknar .git)."
  echo "== SERVER-NUC · repo: $REPO =="
  git_ff "$REPO" || fail "$GIT_ERR"
  # beroenden bara om package ändrats
  git -C "$REPO" diff --name-only "$GIT_BEFORE" "$GIT_AFTER" 2>/dev/null | grep -q 'package.*json' && { echo "== npm install =="; (cd "$REPO" && npm install) || fail "npm install misslyckades."; }
  # tjänsten MÅSTE köra från detta repo
  WD="$(systemctl --user show -p WorkingDirectory --value eco-loco-server 2>/dev/null)"
  [ -n "$WD" ] && [ "$WD" != "$REPO" ] && fail "server-tjänsten kör från '$WD' men repot är '$REPO'. Fel katalog — säg till Klara/Josef."
  echo "== Startar om servern =="
  systemctl --user restart eco-loco-server || fail "kunde inte starta om eco-loco-server."
  ok=0; for i in $(seq 1 15); do curl -fsS "http://localhost:$PORT/spel.html" >/dev/null 2>&1 && { ok=1; break; }; sleep 1; done
  [ "$ok" = 1 ] || fail "servern svarar inte på http://localhost:$PORT efter omstart."
  if curl -fsS "http://localhost:$PORT/version" >/dev/null 2>&1; then
    curl -fsS "http://localhost:$PORT/version" 2>/dev/null | grep -q '"codeChanged": *true' && fail "servern rapporterar codeChanged=true — kör fortfarande gammal kod."
    echo "  ✓ servern svarar och kör installerad kod ($GIT_AFTER)"
  else
    echo "  ✓ servern svarar ($GIT_AFTER)"
  fi
  systemctl --user list-unit-files 2>/dev/null | grep -q '^eco-loco-hjarna' && { systemctl --user restart eco-loco-hjarna && echo "  ✓ rigg-hjärna omstartad"; }
  # strateg-coachen (startas av pult-knappen, ingen tjänst) stoppas → nästa pult-öppning kör den nya koden
  pkill -f "strateg/server/index.js" 2>/dev/null && echo "  ✓ strateg-coachen stoppad (startar igen när pulten öppnas)"
  # be anslutna bänkar ladda om sig (via reloadScreens; ingen watchdog behövs)
  sleep 3
  if [ -d "$REPO/node_modules/ws" ]; then
    node -e 'const W=require(process.argv[1]+"/node_modules/ws");const ws=new W("ws://localhost:'"$PORT"'");ws.on("open",()=>{ws.send(JSON.stringify({type:"gmcmd",cmd:"reloadScreens"}));setTimeout(()=>process.exit(0),900)});ws.on("error",()=>process.exit(1));' "$REPO" 2>/dev/null \
      && echo "  ✓ bad anslutna bänkar att ladda om sig" || echo "  (kunde inte signalera bänkarna — tryck 'LADDA OM ALLA SKÄRMAR' i spelledar-panelen)"
  fi
  repoint_button "$REPO"
  echo; echo "✔ SERVERN uppdaterad till $GIT_AFTER, omstartad, och bänkarna ombedda att ladda om."
  echo "  Verifiera i spelledar-panelen (VERSION-kortet) eller http://localhost:$PORT/diag.html"
else
  echo "== KLIENT-BÄNK — spelet bor på servern (denna dator kör det inte) =="
  echo "  Den här knappen uppdaterar INTE det centrala spelet — det görs på SERVER-NUC:en."
  if [ -n "$REPO" ]; then
    echo "== Hämtar lokala skript =="
    if git_ff "$REPO"; then repoint_button "$REPO"
    else echo "  ! skripten kunde inte uppdateras: $GIT_ERR (spelet påverkas inte)"; fi
    # T3: introfilmen från bänkens egen disk (repots assets/trailer-film/, samma commit som servern)
    echo "== Introfilmen på bänkens disk =="
    [ -f "$REPO/drift/mint/installera-film-lokalt.sh" ] && bash "$REPO/drift/mint/installera-film-lokalt.sh"
    # Kioskstation: inget skärmlås, autostart, kioskskript, bänkens knappar (Klara 2026-12-14)
    echo "== Kioskinställningar =="
    [ -f "$REPO/drift/mint/bank-kiosk.sh" ] && bash "$REPO/drift/mint/bank-kiosk.sh"
  fi
  reload_browser
fi
pause

#!/usr/bin/env bash
# ladda-om-skarm.sh — stänger spelskärmen (kiosk-fönstret) och STARTAR DEN IGEN.
# Används av "Starta om spelet" (starta-om.sh) och "Starta om allt" (starta-om-allt.sh).
# Samma metod som reload_browser i uppdatera.sh:
#  - dödar BARA spelfönstret (chromium --app=…spel.html) — inte spelledarpulten eller andra fönster
#  - tar bort Chromiums kvarglömda lås (annars startar den inte igen efter kill)
#  - startar kiosken på nytt (eco-loco-kiosk.sh kör en gång, ingen watchdog → måste startas av oss)
# Saknas kiosk-skriptet (t.ex. server-NUC:en utan spelskärm) görs inget — bänkarna återansluter själva.
set -u
KIOSK="$HOME/.local/bin/eco-loco-kiosk.sh"
if [ ! -x "$KIOSK" ]; then
  echo "  (ingen spelskärm på den här datorn — bänkarnas skärmar återansluter själva)"
  exit 0
fi
echo "== Laddar om spelskärmen =="
# En kiosk som ännu väntar på servern ska inte starta ett eget fönster bredvid det nya.
pkill -f 'eco-loco-kiosk\.sh' 2>/dev/null
pkill -f 'chromium.*--app=.*spel\.html' 2>/dev/null
# Har webbläsaren frusit lyder den inte → vänta max 3 s, stäng den sedan med tvång.
for i in 1 2 3 4 5 6; do pgrep -f 'chromium.*--app=.*spel\.html' >/dev/null 2>&1 || break; sleep 0.5; done
pkill -9 -f 'chromium.*--app=.*spel\.html' 2>/dev/null
rm -f "$HOME/.config/chromium/Singleton"* 2>/dev/null
sleep 1.5
export DISPLAY="${DISPLAY:-:0}"
setsid bash "$KIOSK" >/tmp/eco-kiosk.log 2>&1 </dev/null &
sleep 4
if pgrep -f 'chromium.*--app=.*spel\.html' >/dev/null 2>&1; then
  echo "  ✓ spelskärmen startad igen"
else
  echo "  ! spelskärmen kom inte upp — tryck startknappen på skrivbordet (Starta Oxen/Björnen/Räven/Örnen)"
fi

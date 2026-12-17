#!/usr/bin/env bash
# overvakning-kiosk.sh — SPELLEDARE02: en NUC med fyra små skärmar som speglar lagens spelvyer
# så en spelledare kan se allt som händer (byten, händelser, dilemman) i realtid. (Klara 2026-12-17)
#
# Varje skärm visar ETT lags riktiga spelvy i observatörsläge (?observe=<lag>): skrivskyddad,
# ljudlös, speglar byten + bytesfönster. Ingen egen server — NUC:en är en ren kioskklient som
# pekar på spelservern (spelledare01, port 8765).
#
#   bash drift/mint/overvakning-kiosk.sh
#
# Konfig läses ur drift/mint/overvakning.env (maskinspecifik, git-ignorerad; kopiera .exempel).
# Utan env används inbyggda standarder (localhost:8765, lagordning skog/aker/tundra/stad).
# Idempotent: kör igen för att starta om fönstren.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export DISPLAY="${DISPLAY:-:0}"
[ -n "${DBUS_SESSION_BUS_ADDRESS:-}" ] || export DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u)/bus"

# ── Konfig ──
# Standarder (kan överskridas av overvakning.env):
SERVER="http://localhost:8765"     # spelservern (spelledare01). På NUC:en: http://<spelledare01-ip>:8765
TEAMS="skog aker tundra stad"      # ett lag per skärm, i skärmordning (vänster→höger, upp→ner)
ENVFIL="$HERE/overvakning.env"
[ -f "$ENVFIL" ] && . "$ENVFIL"
SERVER="${SERVER%/}"               # ingen avslutande slash

CHROMIUM="$(command -v chromium || command -v chromium-browser || command -v google-chrome || echo /usr/bin/chromium)"
PROFILBAS="$HOME/.config/eco-loco-overvakning"   # egen profil per fönster (fyra oberoende Chromium)

echo "Eco Loco · observatörs-kiosk (spelledare02)"
echo "  server : $SERVER"
echo "  lag    : $TEAMS"

# ── Inga skärmlås/skärmsläckare (obevakad station) ──
gsettings set org.cinnamon.desktop.screensaver lock-enabled false 2>/dev/null || true
gsettings set org.cinnamon.desktop.screensaver idle-activation-enabled false 2>/dev/null || true
gsettings set org.cinnamon.desktop.session idle-delay 0 2>/dev/null || true
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-display-ac 0 2>/dev/null || true
xset s off 2>/dev/null || true; xset -dpms 2>/dev/null || true; xset s noblank 2>/dev/null || true

# ── Vänta in spelservern (max 3 min) — NUC:en kan vara uppe före spelledare01 ──
echo -n "  väntar in servern"
for i in $(seq 1 90); do
  curl -fsS -m 2 "$SERVER/time" >/dev/null 2>&1 && { echo " — uppe"; break; }
  echo -n "."; sleep 2
  [ "$i" = 90 ] && echo " — svarar inte än, startar ändå (sidorna återansluter själva)"
done

# ── Redan igång? Stäng gamla observatörsfönster så vi inte får dubbletter ──
pkill -f "chromium.*eco-loco-overvakning" 2>/dev/null && sleep 1 || true
rm -f "$PROFILBAS"*/Singleton* 2>/dev/null || true

# ── Skärmarnas geometri via xrandr: "BxH+X+Y" per ansluten skärm, sorterad vänster→höger, upp→ner ──
mapfile -t GEOM < <(xrandr --query 2>/dev/null \
  | grep -oE '[0-9]+x[0-9]+\+[0-9]+\+[0-9]+' \
  | sort -t+ -k2 -n -k3 -n | uniq)
NSK=${#GEOM[@]}
read -ra LAG <<< "$TEAMS"
NLAG=${#LAG[@]}
echo "  skärmar: $NSK  (lag att visa: $NLAG)"

# Öppnar ett --app-fönster på en given geometri (BxH+X+Y) för ett lag.
oppna() {
  local lag="$1" geom="$2"
  local b=${geom%%x*} rest=${geom#*x}
  local h=${rest%%+*} rest2=${rest#*+}
  local x=${rest2%%+*} y=${rest2#*+}
  local url="$SERVER/spel.html?online=1&observe=$lag"
  echo "    $lag → ${b}x${h} @ ${x},${y}"
  "$CHROMIUM" \
    --user-data-dir="$PROFILBAS-$lag" \
    --app="$url" \
    --window-position="${x},${y}" --window-size="${b},${h}" \
    --start-fullscreen --kiosk \
    --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
    --autoplay-policy=no-user-gesture-required \
    --check-for-update-interval=31536000 --password-store=basic \
    >/dev/null 2>&1 &
  sleep 1   # ge varje fönster tid att ta sin plats innan nästa öppnas
}

command -v unclutter >/dev/null 2>&1 && { unclutter -idle 1 >/dev/null 2>&1 & }

if [ "$NSK" -ge "$NLAG" ]; then
  # En skärm per lag (det fysiska fallet: fyra skärmar).
  for i in "${!LAG[@]}"; do oppna "${LAG[$i]}" "${GEOM[$i]}"; done
else
  # Färre skärmar än lag (t.ex. en testmaskin): lägg alla lag i rutnät på första skärmen.
  g="${GEOM[0]:-1920x1080+0+0}"
  B=${g%%x*}; r=${g#*x}; H=${r%%+*}; r2=${r#*+}; X0=${r2%%+*}; Y0=${r2#*+}
  cols=2; rows=$(( (NLAG + cols - 1) / cols ))
  cw=$(( B / cols )); ch=$(( H / rows ))
  echo "  (få skärmar → ${cols}x${rows}-rutnät på första skärmen för test)"
  for i in "${!LAG[@]}"; do
    cx=$(( X0 + (i % cols) * cw )); cy=$(( Y0 + (i / cols) * ch ))
    oppna "${LAG[$i]}" "${cw}x${ch}+${cx}+${cy}"
  done
fi

echo "  ✓ observatörsfönstren startade"
# Körs EN gång. Autostart vid inloggning: kopiera eco-loco-overvakning.desktop till
# ~/.config/autostart/ (se README-OVERVAKNING.md).

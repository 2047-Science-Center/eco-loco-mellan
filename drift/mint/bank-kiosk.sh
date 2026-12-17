#!/usr/bin/env bash
# bank-kiosk.sh — BÄNK: allt som gör en bänk till en obevakad kioskstation (Klara 2026-12-14).
# Idempotent: körs av installera-mint.sh (kiosk) och av uppdatera.sh på varje bänk.
#
#   bash drift/mint/bank-kiosk.sh [spel-URL]
#   (utan URL läses den ur befintligt ~/.local/bin/eco-loco-kiosk.sh)
#
#  1. Kioskskriptet ~/.local/bin/eco-loco-kiosk.sh: väntar in servern (annars felsida vid kallstart),
#     startar inte en andra kopia, --password-store=basic (ingen "Lås upp nyckelring"-ruta) och
#     stänger av skärmlås/skärmsläckare vid varje start.
#  2. Inget skärmlås och ingen skärmsläckare på bänken (Cinnamon låste efter 15 min → lösenord krävdes).
#     Gäller BARA bänkar — spelledar-NUC:en behåller sitt lås.
#  3. Autostart av spelskärmen vid inloggning (autologin → spelet kommer upp av sig självt).
#  4. Skrivbordsknapparna för en bänk (installera-knappar.sh väljer efter roll).
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIOSK="$HOME/.local/bin/eco-loco-kiosk.sh"
export DISPLAY="${DISPLAY:-:0}"
[ -n "${DBUS_SESSION_BUS_ADDRESS:-}" ] || export DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u)/bus"

if systemctl --user list-unit-files 2>/dev/null | grep -q '^eco-loco-server'; then
  echo "  (spelledar-NUC — bank-kiosk.sh gäller bara bänkar, inget ändrat)"; exit 0
fi

URL="${1:-}"
# Bara en RIKTIG adress räknas: vårt eget kioskskript innehåller --app="$URL", och att läsa den raden skrev sönder adressen
# andra gången skriptet kördes (örnen 2026-12-17). Är kioskskriptet redan trasigt tas adressen ur säkerhetskopian.
[ -n "$URL" ] || URL="$(cat "$KIOSK" "$KIOSK.fore-bank-kiosk" 2>/dev/null | grep -oE 'https?://[^"$ ]+/spel\.html[^"$ ]*' | head -1)"
[ -n "$URL" ] || { echo "  ! hittar ingen spel-URL — kör: bash drift/mint/bank-kiosk.sh http://<server>:8765/spel.html?online=1&lag=<lag>"; exit 1; }
CHROMIUM="$(command -v chromium || command -v chromium-browser || echo /usr/bin/chromium)"

# ── 1. Kioskskriptet ──
mkdir -p "$HOME/.local/bin"
NY="$(cat <<EOF
#!/usr/bin/env bash
# Eco Loco kiosk — genererad av drift/mint/bank-kiosk.sh (skriv inte här, kör bank-kiosk.sh igen).
# Startas automatiskt vid inloggning (~/.config/autostart) och från skrivbordsikonen.
URL="${URL}"
SERVER="\${URL%%/spel.html*}"
export DISPLAY="\${DISPLAY:-:0}"
# Redan igång → gör inget (autostart + knapptryck ska inte ge två fönster).
pgrep -f 'chromium.*--app=.*spel\\.html' >/dev/null 2>&1 && exit 0
# Inget skärmlås/ingen skärmsläckare på bänken (annars krävs lösenord efter 15 min utan touch).
gsettings set org.cinnamon.desktop.screensaver lock-enabled false 2>/dev/null || true
gsettings set org.cinnamon.desktop.screensaver idle-activation-enabled false 2>/dev/null || true
gsettings set org.cinnamon.desktop.session idle-delay 0 2>/dev/null || true
xset s off 2>/dev/null || true; xset -dpms 2>/dev/null || true; xset s noblank 2>/dev/null || true
# Vänta in servern (max 3 min) — vid kallstart kan bänken vara uppe före servern → annars felsida.
for i in \$(seq 1 90); do curl -fsS -m 2 "\$SERVER/time" >/dev/null 2>&1 && break; sleep 2; done
# Kvarglömda lås efter krasch/strömavbrott hindrar Chromium från att starta (bara om ingen Chromium kör).
pgrep -x chromium >/dev/null 2>&1 || rm -f "\$HOME/.config/chromium/Singleton"* 2>/dev/null
unclutter -idle 1 & UNC=\$!
${CHROMIUM} --kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble \\
  --autoplay-policy=no-user-gesture-required --check-for-update-interval=31536000 \\
  --password-store=basic \\
  --app="\$URL"
kill \$UNC 2>/dev/null || true
# Körs EN gång. Stänger du fönstret är du tillbaka på skrivbordet; starta igen med skrivbordsikonen.
EOF
)"
if [ ! -f "$KIOSK" ] || [ "$(cat "$KIOSK")" != "$NY" ]; then
  [ -f "$KIOSK" ] && ! grep -q 'bank-kiosk.sh' "$KIOSK" && cp "$KIOSK" "$KIOSK.fore-bank-kiosk"
  printf '%s\n' "$NY" > "$KIOSK"; chmod +x "$KIOSK"
  echo "  ✓ kioskskriptet uppdaterat ($URL)"
else
  echo "  ✓ kioskskriptet redan aktuellt"
fi
rm -f "$HOME/.local/bin/eco-loco-kiosk.sh.bak-local"

# ── 2. Inget skärmlås/ingen skärmsläckare (bänk) ──
gsettings set org.cinnamon.desktop.screensaver lock-enabled false 2>/dev/null
gsettings set org.cinnamon.desktop.screensaver idle-activation-enabled false 2>/dev/null
gsettings set org.cinnamon.desktop.session idle-delay 0 2>/dev/null
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-display-ac 0 2>/dev/null
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-inactive-ac-timeout 0 2>/dev/null
if [ "$(gsettings get org.cinnamon.desktop.screensaver lock-enabled 2>/dev/null)" = "false" ]; then
  echo "  ✓ skärmlås och skärmsläckare av"
else
  echo "  ! kunde inte stänga av skärmlåset (kör knappen 'Uppdatera spelet' på bänken själv)"
fi
# Redan låst/släckt nu → lås upp (samma användare, inget lösenord behövs via sessionsbussen).
cinnamon-screensaver-command -q 2>/dev/null | grep -qiE 'är aktiv|is active' && \
  cinnamon-screensaver-command -d >/dev/null 2>&1 && echo "  ✓ skärmsläckaren var aktiv — avstängd"

# ── 3. Autostart vid inloggning ──
mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/eco-loco-kiosk.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Eco Loco spelskärm
Comment=Startar spelskärmen automatiskt (drift/mint/bank-kiosk.sh)
Exec=bash "$KIOSK"
X-GNOME-Autostart-enabled=true
X-GNOME-Autostart-Delay=5
NoDisplay=true
EOF
echo "  ✓ spelskärmen startar automatiskt vid inloggning"

# ── 4. Skrivbordsknappar för bänk ──
bash "$HERE/installera-knappar.sh" | grep -E '✓|−|!' || true
exit 0

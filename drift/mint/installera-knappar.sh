#!/usr/bin/env bash
# installera-knappar.sh — lägger skrivbordsknappar så stationen sköts UTAN terminal. Väljer efter roll:
#   SPELLEDAR-NUC (har eco-loco-server): Starta om spelet, Uppdatera, Starta om ALLT, Starta om/Testa
#     riggen, Hälsokoll, Öppna spelledar-pulten.
#   BÄNK: Ladda om skärmen, Uppdatera, Hälsokoll (+ "Starta <lag>" från installera-mint.sh kiosk).
#     Knappar som bara hör till spelledar-NUC:en tas bort från bänken.
# "Reset touch"-knappen kommer från mint-touchstation-bas (install-base.sh), om touch används.
#
#   bash drift/mint/installera-knappar.sh
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
chmod +x "$HERE"/*.sh

apps="$HOME/.local/share/applications"
desktop_dir="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
mkdir -p "$apps"

lagg_knapp() {  # <desktop-mall> <målskript>
  local mall="$HERE/$1" skript="$HERE/$2" namn="$1"
  local tmp; tmp="$(mktemp)"
  sed "s|@EXEC@|bash \"$skript\"|g" "$mall" > "$tmp"
  install -m 0755 "$tmp" "$apps/$namn"                       # appmenyn (betrodd → funkar alltid)
  if [ -d "$desktop_dir" ]; then
    install -m 0755 "$tmp" "$desktop_dir/$namn"              # skrivbordet
    chmod +x "$desktop_dir/$namn"
    # Markera som betrodd launcher. Nemo (Cinnamon) vill ha "yes", Nautilus (GNOME) "true".
    # OBS: gio måste köras i den grafiska sessionen — annars förblir ikonen grå
    # (då: högerklick → Tillåt start, eller starta från Menyn).
    gio set -t string "$desktop_dir/$namn" metadata::trusted yes  2>/dev/null || true
    gio set -t string "$desktop_dir/$namn" metadata::trusted true 2>/dev/null || true
  fi
  rm -f "$tmp"
  echo "  ✓ $namn"
}

ta_bort_knapp() {  # <desktop-filnamn> — knapp som inte hör hemma på denna roll
  local f
  for f in "$apps/$1" "$desktop_dir/$1"; do [ -f "$f" ] && rm -f "$f" && echo "  − $1 (hör inte hemma här)"; done
  return 0
}

# Inte `list-unit-files | grep -q`: med pipefail kan den ibland missa tjänsten (grep stänger röret tidigt) → spelledardatorn
# fick bänkens ikoner (2026-12-17).
if systemctl --user cat eco-loco-server.service >/dev/null 2>&1; then
  echo "== Lägger skrivbordsknappar (SPELLEDAR-NUC) =="
  lagg_knapp "eco-loco-starta-om.desktop"   "starta-om.sh"
  lagg_knapp "eco-loco-uppdatera.desktop"   "uppdatera.sh"
  lagg_knapp "eco-loco-riggomstart.desktop" "starta-om-riggen.sh"
  lagg_knapp "eco-loco-allt.desktop"        "starta-om-allt.sh"
  lagg_knapp "eco-loco-testarig.desktop"    "testa-riggen.sh"
  lagg_knapp "eco-loco-halsokoll.desktop"   "halsokoll.sh"
  lagg_knapp "eco-loco-pult.desktop"        "oppna-pulten.sh"
  # Pulten + coachen öppnas av sig själva när datorn startar (Klara 2026-12-17).
  mkdir -p "$HOME/.config/autostart"
  cat > "$HOME/.config/autostart/eco-loco-pult.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Eco Loco spelledarpult
Comment=Öppnar spelledarpulten och startar coachen (drift/mint/installera-knappar.sh)
Exec=bash "$HERE/oppna-pulten.sh" --vid-start
X-GNOME-Autostart-enabled=true
X-GNOME-Autostart-Delay=5
NoDisplay=true
EOF
  echo "  ✓ pulten och coachen öppnas automatiskt vid start"
else
  # BÄNK (Klara 2026-12-14): bara knappar som gör något här. Spelet, riggen och pulten bor på
  # spelledar-NUC:en. "Starta <lag>" (eco-loco-starta.desktop) läggs av installera-mint.sh kiosk.
  echo "== Lägger skrivbordsknappar (BÄNK) =="
  lagg_knapp "eco-loco-ladda-om.desktop"    "ladda-om-skarm.sh"
  lagg_knapp "eco-loco-uppdatera.desktop"   "uppdatera.sh"
  lagg_knapp "eco-loco-halsokoll.desktop"   "halsokoll.sh"
  rm -f "$HOME/.config/autostart/eco-loco-pult.desktop"
  for k in eco-loco-starta-om.desktop eco-loco-allt.desktop eco-loco-riggomstart.desktop \
           eco-loco-testarig.desktop eco-loco-pult.desktop; do ta_bort_knapp "$k"; done
fi
update-desktop-database "$apps" 2>/dev/null || true

echo
echo "✔ Klart. Knapparna finns på skrivbordet + i appmenyn."
echo "  Grå/inaktiv ikon på skrivbordet? → HÖGERKLICKA den → 'Tillåt start' (Allow Launching),"
echo "  ELLER starta från MENYN (sök namnet) — menyposten är alltid betrodd."
echo "  Touch-station? Kör även mint-touchstation-bas/install-base.sh för 'Reset touch'-knappen."

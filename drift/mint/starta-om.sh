#!/usr/bin/env bash
# starta-om.sh — nollställ spelet: starta om servern (och hjärnan om den finns) + ladda om kiosken.
# Mål för skrivbordsknappen "Starta om spelet". Kräver inget lösenord (--user-tjänster).
set -u
pause() { [ -t 1 ] && read -rp "Tryck Enter för att stänga..."; }

if systemctl --user list-unit-files 2>/dev/null | grep -q eco-loco-server; then
  echo "== Startar om spelservern =="
  systemctl --user restart eco-loco-server && echo "  ✓ eco-loco-server omstartad" || echo "  ! kunde inte starta om servern"
else
  echo "== Ingen lokal server på denna NUC (klient) — laddar bara om skärmen =="
fi

if systemctl --user list-unit-files 2>/dev/null | grep -q eco-loco-hjarna; then
  echo "== Startar om rigg-hjärnan =="
  systemctl --user restart eco-loco-hjarna && echo "  ✓ eco-loco-hjarna omstartad"
fi

# Spelskärmen: stäng OCH starta igen (kiosk-skriptet har ingen watchdog — förr försvann fönstret bara).
# Rör inte spelledarpulten eller andra webbläsarfönster.
bash "$(dirname "$0")/ladda-om-skarm.sh"

echo; echo "✔ Klart — rent bord. Skärmarna återansluter själva och hamnar i lobbyn."
pause

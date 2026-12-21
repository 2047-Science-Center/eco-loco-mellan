#!/usr/bin/env bash
# installera-statistik.sh — SERVER-NUC: dagligt statistikmejl kl 18 (Klara 2026-12-21).
# Installerar/uppdaterar systemd-user-timern eco-loco-statistik.timer som kör drift/mint/statistik-mejl.py.
# Persistent=true: var datorn avstängd kl 18 körs den vid nästa start (oskickade speldagar tas igen).
# Idempotent — körs av uppdatera.sh på servern och kan köras för hand. Rör inte spelservern.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKRIPT="$HERE/statistik-mejl.py"
UNIT_DIR="$HOME/.config/systemd/user"

command -v python3 >/dev/null || { echo "  ! python3 saknas — inget statistikmejl"; exit 0; }
[ -f "$SKRIPT" ] || { echo "  ! hittar inte $SKRIPT"; exit 0; }
mkdir -p "$UNIT_DIR"

SERVICE="[Unit]
Description=Eco Loco: dagens partistatistik som mejl

[Service]
Type=oneshot
ExecStart=/usr/bin/env python3 $SKRIPT"
TIMER="[Unit]
Description=Eco Loco: statistikmejl kl 18 varje dag

[Timer]
OnCalendar=*-*-* 18:00:00
Persistent=true

[Install]
WantedBy=timers.target"

andrat=0
if [ ! -f "$UNIT_DIR/eco-loco-statistik.service" ] || [ "$(cat "$UNIT_DIR/eco-loco-statistik.service")" != "$SERVICE" ]; then
  printf '%s\n' "$SERVICE" > "$UNIT_DIR/eco-loco-statistik.service"; andrat=1
fi
if [ ! -f "$UNIT_DIR/eco-loco-statistik.timer" ] || [ "$(cat "$UNIT_DIR/eco-loco-statistik.timer")" != "$TIMER" ]; then
  printf '%s\n' "$TIMER" > "$UNIT_DIR/eco-loco-statistik.timer"; andrat=1
fi
[ "$andrat" = 1 ] && systemctl --user daemon-reload
systemctl --user enable --now eco-loco-statistik.timer >/dev/null 2>&1
if systemctl --user is-active --quiet eco-loco-statistik.timer; then
  if grep -q '^STATISTIK_SMTP_LOSENORD=.' "$HERE/../../.env" 2>/dev/null; then
    echo "  ✓ statistikmejlet skickas kl 18 de dagar partier spelats (eco-loco-statistik.timer)"
  else
    echo "  ✓ statistiken sparas varje kväll kl 18 — mejlet är inte inställt än (se drift/mint/statistik.env.exempel)"
  fi
else
  echo "  ! eco-loco-statistik.timer startade inte (se: systemctl --user status eco-loco-statistik.timer)"
fi
exit 0

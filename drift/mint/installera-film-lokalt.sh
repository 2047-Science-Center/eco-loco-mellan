#!/usr/bin/env bash
# installera-film-lokalt.sh — BÄNK: introfilmen och slutfilmerna från bänkens egen disk (T3, 2026-12-14).
# Installerar/uppdaterar systemd-user-tjänsten eco-loco-film som kör drift/mint/film-lokalt.py
# (127.0.0.1:8767, serverar bara assets/trailer-film/ och assets/slutfilm/ ur detta repo). Idempotent — körs av
# uppdatera.sh på varje bänk, och kan köras för hand. Rör inget på servern (har egen filmkopia).
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKRIPT="$HERE/film-lokalt.py"
UNIT_DIR="$HOME/.config/systemd/user"
UNIT="$UNIT_DIR/eco-loco-film.service"

command -v python3 >/dev/null || { echo "  ! python3 saknas — filmen spelas från servern som förut"; exit 0; }
[ -f "$SKRIPT" ] || { echo "  ! hittar inte $SKRIPT"; exit 0; }

mkdir -p "$UNIT_DIR"
NY="[Unit]
Description=Eco Loco: introfilmen från bänkens egen disk (127.0.0.1:8767)

[Service]
ExecStart=/usr/bin/env python3 $SKRIPT
Restart=always
RestartSec=3

[Install]
WantedBy=default.target"
if [ ! -f "$UNIT" ] || [ "$(cat "$UNIT")" != "$NY" ]; then
  printf '%s\n' "$NY" > "$UNIT"
  systemctl --user daemon-reload
fi
systemctl --user enable eco-loco-film >/dev/null 2>&1
systemctl --user restart eco-loco-film       # läs ev. nytt skript/nya filmfiler
sleep 1
if curl -fsS -m 3 http://127.0.0.1:8767/ok >/dev/null 2>&1; then
  echo "  ✓ introfilmen och slutfilmerna serveras från bänkens disk (eco-loco-film)"
else
  echo "  ! eco-loco-film svarar inte — filmen spelas från servern som förut (se: journalctl --user -u eco-loco-film)"
fi
exit 0

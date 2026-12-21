#!/usr/bin/env bash
# oppna-pulten.sh — startar strateg-coachen (AI-strategicoach för coach-iPaden, port 8790) och öppnar
# spelledar-pulten i webbläsaren (helskärm = tryck F11 själv).
# Mål för skrivbordsknappen "Öppna spelledar-pulten" och för autostarten vid inloggning (båda läggs av installera-knappar.sh). Körs på navet.
#
# Coachen är INGEN alltid-på-tjänst (Klara 2026-11-30): den startas med pulten och får dö vid omstart/
# uppdatering (uppdatera.sh stoppar den, så nästa pult-öppning kör ny kod). Redan igång → rörs inte.
# Nyckeln ligger i strateg/server/.env (ALDRIG i git). Saknas .env svarar coachen ändå, men utan AI.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
STRATEG="$REPO/strateg"
LOGG="/tmp/eco-strateg.log"

if [ -d "$STRATEG" ] && ! (ss -ltn 2>/dev/null | grep -q ':8790 '); then
  if [ ! -d "$STRATEG/node_modules" ]; then        # första gången / ny maskin: hämta coachens beroenden
    (cd "$STRATEG" && npm install --omit=dev >>"$LOGG" 2>&1)
  fi
  # full sökväg i kommandoraden → uppdatera.sh kan stoppa den med pkill -f "strateg/server/index.js"
  (cd "$STRATEG" && setsid nohup node "$STRATEG/server/index.js" >>"$LOGG" 2>&1 </dev/null &)
fi

# --vid-start (autostart vid inloggning): vänta in servern och nätverket, annars öppnas en felsida eller iPaden får fel adress.
if [ "${1:-}" = "--vid-start" ]; then
  for _ in $(seq 1 90); do curl -fsS -m 2 http://localhost:8765/time >/dev/null 2>&1 && break; sleep 2; done
  for _ in $(seq 1 30); do ip -4 route get 1.1.1.1 >/dev/null 2>&1 && break; sleep 2; done
fi

# Öppna pulten via en adress som iPadsen når → panelens COACH-iPad-ruta visar en länk som
# iPadsen kan skriva in.
# (2026-12-01) .local-namnet nås INTE från iPads/bänkar på 2047-wifin → använd maskinens LAN-IPv4 (den som
# används ut mot routern), så COACH-iPad-rutan visar t.ex. http://192.168.0.72:8790. Annars localhost.
HOST="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1)"
[ -n "$HOST" ] || HOST="localhost"
# Bara EN pult (Klara 2026-12-21): står pulten redan öppen → lyft fram fönstret i stället för att öppna en flik till.
# (Ligger pulten i en bakre flik syns den inte här — då öppnas en ny, och pulten själv stänger den gamla: src/pult-ensam.js.)
if command -v wmctrl >/dev/null 2>&1 && wmctrl -l 2>/dev/null | grep -q 'Spelledarpult'; then
  wmctrl -a 'Spelledarpult'
  exit 0
fi
xdg-open "http://$HOST:8765/spelledare.html" >/dev/null 2>&1 &

#!/usr/bin/env bash
# tools/sts-rost.sh — SPEECH-TO-SPEECH: konverterar Klaras egen inläsning till
# Helmut-rösten (ElevenLabs voice conversion). Din röst styr tempo/pauser/uttal,
# Helmut ger klangen. Bättre än text-till-tal för knepiga ord och exakt timing.
#
#   bash tools/sts-rost.sh <din-inspelning> <id>
#   ex:  bash tools/sts-rost.sh ~/Desktop/uppdrag.m4a uppdrag_mellan
#
# Skapar assets/audio/rost/<id>.mp3 (konverterad) + kör PA → <id>_pa.mp3.
# Nyckel läses ur .env (ELEVENLABS_API_KEY). Stödjer m4a/mp3/wav m.m.

set -euo pipefail
IN="${1:?Ange din inspelning, t.ex. ~/Desktop/uppdrag.m4a}"
ID="${2:?Ange id, t.ex. uppdrag_mellan}"
R=assets/audio/rost
VOICE=g1jpii0iyvtRs8fqXsd1          # Helmut
MODEL=eleven_multilingual_sts_v2    # svenskt speech-to-speech

# Nyckel ur .env (källa in hela filen – robust)
if [ -z "${ELEVENLABS_API_KEY:-}" ] && [ -f .env ]; then set -a; . ./.env; set +a; fi
KEY="${ELEVENLABS_API_KEY:-}"
[ -z "$KEY" ] && { echo "Saknar ELEVENLABS_API_KEY i .env"; exit 1; }

mkdir -p "$R"
echo "Konverterar '$IN' → Helmut (id: $ID) …"
curl -s -X POST "https://api.elevenlabs.io/v1/speech-to-speech/$VOICE?output_format=mp3_44100_128" \
  -H "xi-api-key: $KEY" \
  -F "audio=@$IN" \
  --form-string "model_id=$MODEL" \
  --form-string "remove_background_noise=true" \
  --form-string 'voice_settings={"stability":0.5,"similarity_boost":0.85,"style":0.0,"use_speaker_boost":true}' \
  --output "$R/$ID.mp3"

# Kolla att det blev ljud och inte ett fel-JSON
if file "$R/$ID.mp3" | grep -qiE "audio|mpeg"; then
  bash tools/pa-behandla.sh "$R/$ID.mp3" >/dev/null
  echo "Klart: $R/$ID.mp3  +  $R/${ID}_pa.mp3"
else
  echo "FEL – servern svarade inte med ljud:"; cat "$R/$ID.mp3"; echo; rm -f "$R/$ID.mp3"; exit 1
fi

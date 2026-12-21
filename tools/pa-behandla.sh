#!/usr/bin/env bash
# tools/pa-behandla.sh — lägger "Centralmaktens slitna PA" på en röstfil med ffmpeg.
# Standard = den VALDA stilen (tung/mörk röst, lagom PA-eko och brus, jämn nivå).
# Skapar <bas>_pa.mp3 bredvid originalet.
#
#   bash tools/pa-behandla.sh assets/audio/rost/kris.mp3        # bara vald stil
#   bash tools/pa-behandla.sh --alla assets/audio/rost/kris.mp3 # + experiment-varianter

set -euo pipefail
ALLA=0; REN=0
while [ "${1:-}" = "--alla" ] || [ "${1:-}" = "--ren" ]; do
  [ "$1" = "--alla" ] && ALLA=1; [ "$1" = "--ren" ] && REN=1; shift
done
IN="${1:?Ange infil, t.ex. assets/audio/rost/kris.mp3}"
DIR="$(dirname "$IN")"
BAS="$(basename "$IN" .mp3)"

# ——— REN-INGÅNG (för egna inläsningar via speech-to-speech) ———
# Brusreducerar FÖRST bort rumsljudet från inspelningen (afftdn), sen EXAKT samma
# PA som text-till-tal-klippen (inkl. samma subtila högtalartextur) så allt matchar.
if [ "$REN" = "1" ]; then
  # Nedtoning justerbar för egna inläsningar (STS-röst är redan mörkare).
  # ROST_PITCH=0.96 bash tools/pa-behandla.sh --ren <fil>   (1.0 = ingen nedtoning)
  P="${ROST_PITCH:-0.90}"; T=$(awk "BEGIN{printf \"%.4f\", 1/$P}")
  ffmpeg -y -loglevel error -i "$IN" -af "\
afftdn=nf=-25,\
asetrate=44100*$P,aresample=44100,atempo=$T,\
highpass=f=160,lowpass=f=3300,\
bass=g=3:f=110:w=0.7,\
volume=5dB,asoftclip=type=atan,volume=-4.5dB,\
vibrato=f=4.7:d=0.08,\
aecho=0.8:0.88:55:0.18,\
volume=5dB,alimiter=limit=0.95,\
afade=t=in:st=0:d=0.025,areverse,afade=t=in:st=0:d=0.04,areverse" \
    -ac 1 -ar 44100 -b:a 128k "$DIR/${BAS}_pa.mp3"
  echo "  $DIR/${BAS}_pa.mp3 (brusreducerad, ren PA)"
  exit 0
fi

# ——— VALD STIL (Klara 2026-12-15) ———
# tyngre/mörkare röst (nedstämd ~1 ton, basförstärkt), smalbands-PA + bandmättnad,
# lätt flutter, ett kort rumseko, lite brus. Konstant nivå från start (inget dynaudnorm),
# limiter + makeup för en lagom hög, jämn mix.
ffmpeg -y -loglevel error -i "$IN" -af "\
asetrate=44100*0.90,aresample=44100,atempo=1.1111,\
highpass=f=160,lowpass=f=3300,\
bass=g=3:f=110:w=0.7,\
volume=5dB,asoftclip=type=atan,volume=-4.5dB,\
vibrato=f=4.7:d=0.11,\
aecho=0.8:0.88:55:0.20,\
volume=5dB,alimiter=limit=0.95,\
afade=t=in:st=0:d=0.025,areverse,afade=t=in:st=0:d=0.04,areverse" \
  -ac 1 -ar 44100 -b:a 128k "$DIR/${BAS}_pa.mp3"
echo "  $DIR/${BAS}_pa.mp3"

[ "$ALLA" = "0" ] && exit 0

# ——— Experiment-varianter (för jämförelse) ———
# MEDEL: ljusare, mindre pitch-ner
ffmpeg -y -loglevel error -i "$IN" -filter_complex "\
[0:a]asetrate=44100*0.94,aresample=44100,atempo=1.0638,highpass=f=180,lowpass=f=3600,\
volume=4dB,asoftclip=type=atan,volume=-4dB,vibrato=f=5:d=0.10,aecho=0.8:0.88:55:0.20[v];\
anoisesrc=color=pink:amplitude=0.005[n];\
[v][n]amix=inputs=2:duration=first:dropout_transition=0,dynaudnorm=f=200:g=6[out]" \
  -map "[out]" -ac 1 -ar 44100 -b:a 128k "$DIR/${BAS}_pa-medel.mp3"
# TUNG: mörk, dubbelt eko
ffmpeg -y -loglevel error -i "$IN" -filter_complex "\
[0:a]asetrate=44100*0.90,aresample=44100,atempo=1.1111,highpass=f=150,lowpass=f=3100,\
bass=g=4:f=110:w=0.7,volume=6dB,asoftclip=type=atan,volume=-5dB,vibrato=f=4.5:d=0.14,\
aecho=0.85:0.9:75|140:0.28|0.18[v];\
anoisesrc=color=pink:amplitude=0.007[n];\
[v][n]amix=inputs=2:duration=first:dropout_transition=0,dynaudnorm=f=200:g=7[out]" \
  -map "[out]" -ac 1 -ar 44100 -b:a 128k "$DIR/${BAS}_pa-tung.mp3"
echo "  $DIR/${BAS}_pa-medel.mp3 + _pa-tung.mp3"

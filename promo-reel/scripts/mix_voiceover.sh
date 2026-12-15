#!/usr/bin/env bash
# Places each voiceover phrase on its scene, cleans the voice and ducks the
# music under it. Output: public/soundtrack.wav (46 s), used by src/Promo.tsx.
#
# Usage: scripts/mix_voiceover.sh voice/locucion-adam.mp3
set -euo pipefail
cd "$(dirname "$0")/.."
VO="${1:-voice/locucion-adam.mp3}"

# source_start source_end target_start   (seconds)
SEGMENTS=(
  "0.00  3.35  0.50"   # ¿Todavía gestionás tu negocio...?           → escena 1
  "3.60  8.75  5.50"   # Yo creo aplicaciones y sistemas...          → escena 2
  "9.15  14.15 12.15"  # Barberías...                                → 3a
  "14.60 19.02 17.30"  # Gimnasios...                                → 3b
  "19.50 23.62 22.35"  # Comercios...                                → 3c
  "23.98 28.15 27.70"  # Y con inteligencia artificial...            → 4
  "28.50 32.30 34.50"  # Planes con suscripción... 7 días gratis     → 5
  "32.78 33.50 40.15"  # Tu idea.                                    → 6
  "33.98 34.85 40.95"  # Tu negocio.
  "35.25 36.60 41.85"  # Tu propia aplicación.
  "36.95 39.16 43.35"  # Escribime por DM y empecemos.
)

FILTER=""
LABELS=""
i=0
for seg in "${SEGMENTS[@]}"; do
  read -r s e t <<<"$seg"
  ms=$(python3 -c "print(int(round($t*1000)))")
  FILTER+="[0:a]atrim=${s}:${e},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=$(python3 -c "print(round($e-$s-0.04,3))"):d=0.04,adelay=${ms}:all=1[v$i];"
  LABELS+="[v$i]"
  i=$((i+1))
done
FILTER+="${LABELS}amix=inputs=$i:normalize=0,apad=whole_dur=46,atrim=0:46,"
# voice polish: rumble cut, presence, gentle compression, stereo
FILTER+="highpass=f=80,equalizer=f=3500:t=q:w=1:g=2.5,acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=3,aformat=channel_layouts=stereo,volume=1.5[voice];"
FILTER+="[voice]asplit=2[vmix][vsc];"
# duck music under the voice
FILTER+="[1:a]volume=0.5[mus];[mus][vsc]sidechaincompress=threshold=0.02:ratio=10:attack=20:release=350:makeup=1[ducked];"
FILTER+="[ducked][vmix]amix=inputs=2:normalize=0,alimiter=limit=0.89:level=0[out]"

ffmpeg -hide_banner -loglevel error -y -i "$VO" -i public/music.wav \
  -filter_complex "$FILTER" -map "[out]" -ar 44100 -ac 2 public/soundtrack.wav
echo "wrote public/soundtrack.wav"

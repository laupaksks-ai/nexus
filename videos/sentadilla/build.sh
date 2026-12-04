#!/usr/bin/env bash
# Renderiza el video completo: fotogramas 4K -> mezcla de audio -> MP4 H.264.
set -euo pipefail
cd "$(dirname "$0")"
FR="${FRAMES_DIR:-/tmp/sentadilla-frames}"
rm -rf "$FR"; mkdir -p "$FR"
for i in 0 1 2 3; do node render/render.js $((i*435)) $(((i+1)*435)) "$FR" & done; wait
(cd audio && python3 synth.py && ffmpeg -v error -y -i v1.mp3 -i v2.mp3 -i v3.mp3 -i v4.mp3 -i v5.mp3 -i music.wav -i sfx.wav -filter_complex "
[0]aresample=48000,adelay=1000|1000[a1];[1]aresample=48000,adelay=5300|5300[a2];[2]aresample=48000,adelay=15300|15300[a3];[3]aresample=48000,adelay=32300|32300[a4];[4]aresample=48000,adelay=50000|50000[a5];
[a1][a2][a3][a4][a5]amix=inputs=5:normalize=0,pan=stereo|c0=c0|c1=c0,apad=whole_dur=58,highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=5:release=80,volume=2.5dB,asplit=2[vo][sc];
[5]volume=-6dB[mus];[mus][sc]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350[duck];
[6]volume=-5dB[fx];
[vo][duck][fx]amix=inputs=3:normalize=0,atrim=0:58,loudnorm=I=-14:TP=-1.0:LRA=9[out]" -map "[out]" -ar 48000 mix.wav)
ffmpeg -v error -y -framerate 30 -i "$FR/f%05d.jpg" -i audio/mix.wav \
  -c:v libx264 -preset medium -crf 17 -profile:v high -level 5.2 -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 256k -shortest sentadilla_4k.mp4
echo "listo: sentadilla_4k.mp4"

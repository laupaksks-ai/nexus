# Promo Reel — Apps y sistemas a medida con IA

Video publicitario vertical (9:16) para Instagram Reels, 46 s con locución, hecho con [Remotion](https://remotion.dev).

## Escenas (30 fps)

| # | Tiempo | Escena | Archivo |
|---|--------|--------|---------|
| 1 | 0–5 s | El problema (comerciante entre papeles) | `src/scenes/S1Problem.tsx` |
| 2 | 5–12 s | La solución (laptop + celular) | `src/scenes/S2Solution.tsx` |
| 3 | 12–27 s | Barberías / Gimnasios / Comercios | `src/scenes/S3Examples.tsx` |
| 4 | 27–34 s | Asistente de IA | `src/scenes/S4AI.tsx` |
| 5 | 34–40 s | Oferta: suscripción + 7 días gratis | `src/scenes/S5Offer.tsx` |
| 6 | 40–46 s | Llamado a la acción | `src/scenes/S6CTA.tsx` |

Los tiempos de cada escena están en `src/Promo.tsx` (`TIMELINE`). Colores y fuentes en `src/theme.ts`.
En los titulares, las palabras entre `*asteriscos*` salen en rojo.

## Música

`public/music.wav` (no versionado: se genera con el script) es una pista electrónica original (120 BPM, La menor) sintetizada por código,
con golpes alineados a cada corte de escena:

```bash
python3 scripts/make_music.py public/music.wav
```

Para usar otra canción, reemplazá `public/music.wav` (46 s).

## Locución

`voice/locucion-adam.mp3` es la voz (ElevenLabs, voz Adam, modelo v4). El script ubica cada frase en su
escena, limpia la voz y baja la música mientras habla. El video usa el resultado, `public/soundtrack.wav`:

```bash
python3 scripts/make_music.py public/music.wav
scripts/mix_voiceover.sh voice/locucion-adam.mp3
```

Si cambiás la locución, ajustá los tiempos de corte en `SEGMENTS` dentro de `scripts/mix_voiceover.sh`.

## Comandos

```bash
npm i
npx remotion studio                       # vista previa / edición
npx remotion render PromoReel out/reel-4k.mp4 --scale=2 --crf=16   # 2160×3840 (4K)
npx remotion render PromoReel out/reel-1080.mp4                    # 1080×1920
```

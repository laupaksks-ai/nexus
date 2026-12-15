# Promo Reel — Apps y sistemas a medida con IA

Video publicitario vertical (9:16) para Instagram Reels, 45 s, hecho con [Remotion](https://remotion.dev).

## Escenas (30 fps)

| # | Tiempo | Escena | Archivo |
|---|--------|--------|---------|
| 1 | 0–5 s | El problema (comerciante entre papeles) | `src/scenes/S1Problem.tsx` |
| 2 | 5–12 s | La solución (laptop + celular) | `src/scenes/S2Solution.tsx` |
| 3 | 12–27 s | Barberías / Gimnasios / Comercios | `src/scenes/S3Examples.tsx` |
| 4 | 27–34 s | Asistente de IA | `src/scenes/S4AI.tsx` |
| 5 | 34–40 s | Oferta: suscripción + 7 días gratis | `src/scenes/S5Offer.tsx` |
| 6 | 40–45 s | Llamado a la acción | `src/scenes/S6CTA.tsx` |

Los tiempos de cada escena están en `src/Promo.tsx` (`TIMELINE`). Colores y fuentes en `src/theme.ts`.
En los titulares, las palabras entre `*asteriscos*` salen en rojo.

## Música

`public/music.wav` (no versionado: se genera con el script) es una pista electrónica original (120 BPM, La menor) sintetizada por código,
con golpes alineados a cada corte de escena:

```bash
python3 scripts/make_music.py public/music.wav
```

Para usar otra canción, reemplazá `public/music.wav` (45 s).

## Comandos

```bash
npm i
npx remotion studio                       # vista previa / edición
npx remotion render PromoReel out/reel-4k.mp4 --scale=2 --crf=16   # 2160×3840 (4K)
npx remotion render PromoReel out/reel-1080.mp4                    # 1080×1920
```

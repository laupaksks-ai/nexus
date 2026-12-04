# Sentadilla libre — video explicativo (9:16, 4K, 58 s)

Video procedural: el atleta es un maniquí 3D con cinemática de sentadilla resuelta
(barra siempre sobre el medio pie, cadera y rodillas coordinadas, columna neutra),
renderizado en canvas 2160×3840 con Chromium/Playwright y codificado con ffmpeg.

| Tramo | Contenido |
|---|---|
| 0–5 s | Intro: discos, agarre, colocación de pies, título "SENTADILLA LIBRE / DOMINA LA TÉCNICA" |
| 5–15 s | Posición inicial con cámara orbital: barra, pies, puntas, abdomen |
| 15–32 s | Ejecución: repetición en cámara lenta + repetición a velocidad normal |
| 32–47 s | Errores comunes (talones, tronco, rodillas en valgo) con X roja y corrección |
| 47–58 s | Cierre: repetición lenta y "TÉCNICA PRIMERO. PESO DESPUÉS." |

- Narración: ElevenLabs, voz "JosePlan" (español latino), `audio/v1..v5.mp3`.
  Los subtítulos usan las marcas de tiempo por palabra (`render/vo.js`).
- Música y efectos: sintetizados en `audio/synth.py` (120 BPM; los cortes caen en el pulso).

## Reconstruir

```bash
./build.sh            # renderiza fotogramas, mezcla audio y codifica sentadilla_4k.mp4
node render/preview.js 9.5 23 43.6   # fotogramas de prueba en preview/
```

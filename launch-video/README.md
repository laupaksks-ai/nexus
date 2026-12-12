# VETGUARD — Cinematic Official Launch

Video de lanzamiento (≈136 s, 16:9, 30 fps, 3840×2160) hecho con Remotion.

## Estructura

- `src/Film.tsx` — composición principal: 8 actos, subtítulos, música con ducking, SFX y voz.
- `src/scenes/` — un archivo por acto (Origin, Challenge, LogoReveal, Ecosystem, Intelligence, Offline, Purpose, Finale).
- `src/lib.tsx` — paleta, tipografía Geist local, efectos (grano, viñeta, partículas, Ken Burns), mockups de teléfono y navegador.
- `src/timing.ts` / `src/timeline.json` — tiempos de cada acto, narración y subtítulos.
- `public/screens/` — capturas reales de la app (organización de demostración con datos ficticios).
- `public/img/` — imágenes cinematográficas originales generadas localmente (SSD-1B + LCM-LoRA).
- `public/audio/` — narración (Chatterbox Multilingual, TTS local MIT), música y SFX originales sintetizados.
- `tools/` — scripts de producción: base local + mini PostgREST para correr la app, capturas Playwright,
  TTS, verificación por reconocimiento de voz, generación de imágenes y síntesis de música/SFX.

## Render

```bash
npm i
npx remotion render VetguardLaunch out/vetguard-launch-4k.mp4 --scale=2 --concurrency=2
```

Las pantallas usan la organización de demostración de la propia app ("todos los datos son ficticios");
el video no muestra estadísticas reales ni funciones que la app no tenga.

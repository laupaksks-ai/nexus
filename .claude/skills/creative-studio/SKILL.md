---
name: creative-studio
description: Make a finished video (ad, promo, product film, social clip) from a plain description with the local Claude Creative Studio in creative-studio/ - script and storyboard, 3D product shots, transitions, animated captions, voice, music, SFX, render in 9:16, 16:9 and 1:1. Use for "haz un anuncio / vídeo / reel / spot", product videos and brand promos. For editing existing footage by conversation use video-use; for HTML-native motion graphics use hyperframes.
---

# Claude Creative Studio

Local, free pipeline in `creative-studio/`. Everything runs offline once installed (Kokoro TTS, Whisper, Three.js + Remotion, Blender, FFmpeg). ElevenLabs is optional and paid: never use it without the user's explicit OK.

## Flow

1. **Brief → project.json.** Write `creative-studio/projects/<id>/project.json` yourself following `creative-studio/pipeline/project.schema.md` (that file is the contract and the creative rules), or run
   `node pipeline/studio.mjs new "<descripción>" --style <style> --formats 9x16,1x1 --brand X --product Y`
   (uses `claude -p`; `--template` for the offline template).
2. **Check it.** Numbers in `vo` written out in words; titles ≤ 3 short words per line; first scene `hook`, last `endcard`; camera `none` unless the product is a phone (the 3D model is a smartphone). Do not invent technical claims: mark placeholders.
3. **Preview.** `npm run ui` → http://localhost:5178 (Remotion Player, live 3D), or `npm run studio`.
4. **Build.** `node pipeline/studio.mjs build <id> [--formats 9x16,16x9,1x1] [--profile auto] [--blender]`
   voice (Kokoro) → timeline → Whisper word timing → procedural score + SFX → mix, ducking, −14 LUFS → Remotion render → NVENC/x264 encode → QA report + contact sheet in `exports/<id>/`.
5. **Verify before claiming success:** read `exports/<id>/report.json` (duration, LUFS, true peak) and look at `contact-<format>.jpg`.

## Styles
cinematic-premium · futuristic-tech · minimalist-luxury · realistic-3d · high-energy · social-viral (`src/styles/presets.ts`).

## Where things are
- Engine: `src/engine/Film.tsx` (+ `layers/`, `three/`), formats `src/formats.ts`, per-format layout `src/engine/layout.ts`.
- Pipeline: `pipeline/studio.mjs`, `voice.py`, `audio_synth.py`, `blender/phone.py`. Hardware profiles: `profiles/`.
- Imported media: `public/uploads/<id>/`, referenced from a scene as `media: {src, type}`; a user music file as `music: {mode: "file", file}`.
- Remotion rules: follow the `remotion-best-practices` skill (no CSS animations, everything from `useCurrentFrame()`).

import { Audio } from "@remotion/media";
import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Video } from "@remotion/media";
import { resolveStyle } from "../styles/presets";
import type { FilmProps, ResolvedScene, TransitionId } from "../types";
import { Captions } from "./layers/Captions";
import { AnamorphicFlare, Background, Grain, HUD, Letterbox, Particles, ProgressBar, ScanBeam, Scanlines, TechGrid, Vignette } from "./layers/FX";
import { contentFx, TransitionOverlay } from "./layers/Transitions";
import { SceneText } from "./layers/Typography";
import { layoutFor } from "./layout";
import { Scene3D } from "./three/Scene3D";
import { shotPose } from "./three/shots";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const WIDE_SHOTS = new Set(["silhouette-rise", "orbit-reveal", "spin-energy", "hero-front", "hero-back"]);

const transitionOf = (scene: ResolvedScene, i: number, vocab: TransitionId[]): TransitionId =>
  scene.transitionOut ?? vocab[i % vocab.length] ?? "cut";

/** Photoreal Blender still with a slow push-in and a light sweep across it. */
const BlenderShot: React.FC<{ src: string; scene: ResolvedScene; accent: string }> = ({ src, scene, accent }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const local = frame - scene.from;
  const p = local / scene.durationInFrames;
  const sweep = interpolate(p, [0.15, 0.6], [-0.4, 1.4], clamp);
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Img
        src={staticFile(src)}
        style={{
          position: "absolute",
          // 9:16 render: covers vertical/square frames; in landscape it sits whole on the right
          // third (black studio background blends with the frame) and leaves room for the type.
          height: height,
          width: width > height ? (height * 9) / 16 : Math.max((height * 9) / 16, width),
          objectFit: "cover",
          objectPosition: "50% 30%",
          left: width > height ? "71%" : "50%",
          maskImage: width > height ? "linear-gradient(90deg, transparent, #000 22%, #000 80%, transparent)" : undefined,
          translate: "-50% 0",
          scale: String(interpolate(p, [0, 1], [1.08, 1.0], { ...clamp, easing: Easing.bezier(0.25, 1, 0.5, 1) })),
        }}
      />
      <AbsoluteFill style={{ mixBlendMode: "screen", background: `linear-gradient(105deg, transparent ${sweep * 100 - 12}%, ${accent}33 ${sweep * 100 - 4}%, #ffffff55 ${sweep * 100}%, ${accent}33 ${sweep * 100 + 4}%, transparent ${sweep * 100 + 12}%)` }} />
    </AbsoluteFill>
  );
};

export const Film: React.FC<FilmProps> = ({ project, format }) => {
  const endcardRanges = project.scenes
    .filter((s) => s.kind === "endcard")
    .map((s) => [s.from / project.fps, (s.from + s.durationInFrames) / project.fps] as const);
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const style = resolveStyle(project.style, project.brand);
  const layout = layoutFor(format);
  const scenes = project.scenes;

  const idx = Math.max(0, scenes.findIndex((s) => frame >= s.from && frame < s.from + s.durationInFrames));
  const scene = scenes[idx] ?? scenes[scenes.length - 1];
  const t = (frame - scene.from) / scene.durationInFrames;

  // Content-layer transform from whichever cut we are near.
  let fx = { scale: 1, x: 0, blur: 0, chroma: 0, brightness: 1 };
  scenes.forEach((s, i) => {
    if (i === scenes.length - 1) return;
    const at = s.from + s.durationInFrames;
    const f = contentFx(transitionOf(s, i, style.transitions), frame, at, width, style.shake);
    if (f.scale !== 1 || f.x !== 0 || f.blur || f.chroma || f.brightness !== 1) fx = f;
  });
  // Shake on musical hits for energetic styles.
  const hitShake = project.hits.reduce((acc, h) => {
    const d = frame / fps - h;
    return d >= 0 && d < 0.25 ? acc + (1 - d / 0.25) : acc;
  }, 0);
  const shakeX = Math.sin(frame * 2.7) * style.shake * 0.6 * hitShake * (width / 1080);
  const shakeY = Math.cos(frame * 3.1) * style.shake * 0.4 * hitShake * (width / 1080);

  const shot = scene.camera ?? "hero-front";
  const pose = shotPose(shot, t);
  const wide = WIDE_SHOTS.has(shot);
  const show3D = !scene.blenderStill && !scene.media && shot !== "none";

  const chroma = fx.chroma;
  const contentFilter = [
    fx.blur > 0.1 ? `blur(${fx.blur}px)` : "",
    fx.brightness !== 1 ? `brightness(${fx.brightness})` : "",
    chroma > 0.1 ? `drop-shadow(${chroma}px 0 0 rgba(255,0,40,0.75)) drop-shadow(${-chroma}px 0 0 rgba(0,220,255,0.6))` : "",
  ]
    .filter(Boolean)
    .join(" ");

  // FX timing inside the scene.
  const beam = scene.kind === "hook" ? interpolate(t, [0.18, 0.7], [0, 1], clamp) : scene.kind === "reveal" ? interpolate(t, [0.05, 0.4], [0, 1], clamp) : 0;
  const flare = scene.kind === "reveal" ? interpolate(t, [0.3, 0.45, 0.8], [0, 1, 0.2], clamp) : scene.kind === "endcard" ? interpolate(t, [0.1, 0.3, 1], [0, 0.8, 0.4], clamp) : 0;
  const hud = style.hud && (scene.kind === "feature" || scene.kind === "macro") ? interpolate(t, [0, 0.15, 0.85, 1], [0, 0.9, 0.9, 0], clamp) : 0;

  return (
    <AbsoluteFill style={{ background: style.palette.bg, overflow: "hidden" }}>
      <Background style={style} glow={scene.kind === "hook" ? interpolate(t, [0, 1], [0.2, 0.8], clamp) : 1} />
      {style.hud ? <TechGrid color={`${style.palette.accent}55`} opacity={scene.kind === "energy" ? 0.5 : 0.18} /> : null}

      <AbsoluteFill style={{ scale: String(fx.scale), translate: `${fx.x + shakeX}px ${shakeY}px`, filter: contentFilter || undefined }}>
        {show3D ? (
          <Scene3D
            pose={pose}
            style={style}
            brand={project.brand.name}
            product={project.brand.product}
            // Close-up shots sit ~1 unit from the subject: scale the format truck down so it stays in frame.
            offset={[layout.camOffset[0] * (shot === "macro-lens" ? 0.32 : 1), wide ? layout.camOffset[1] : layout.camOffset[1] * 0.3]}
            fit={wide ? layout.fit : 1}
          />
        ) : null}
        {scene.blenderStill ? <BlenderShot src={scene.blenderStill} scene={scene} accent={style.palette.accent} /> : null}
        {scene.media?.type === "image" ? <Img src={staticFile(scene.media.src)} style={{ width, height, objectFit: "cover" }} /> : null}
        {scene.media?.type === "video" ? (
          <Sequence from={scene.from} durationInFrames={scene.durationInFrames} layout="none">
            <Video src={staticFile(scene.media.src)} style={{ width, height, objectFit: "cover" }} muted />
          </Sequence>
        ) : null}
        <Particles count={style.particles} color={style.palette.accent} />
      </AbsoluteFill>

      <HUD style={style} opacity={hud} cx={0.5 - layout.camOffset[0] * 0.23} cy={0.5} label={scene.kind === "macro" ? "OPTICS.LOCK" : "DISPLAY.120"} />
      <ScanBeam progress={beam} color={style.palette.accent} strength={style.bloom} />
      <AnamorphicFlare x={0.5 - layout.camOffset[0] * 0.23} y={scene.kind === "endcard" ? 0.33 : 0.42} intensity={flare * style.bloom} color={style.palette.accent} />

      {scenes.map((s) => (
        <Sequence key={s.id} from={s.from} durationInFrames={s.durationInFrames} name={`${s.kind}: ${s.title ?? s.stat?.value ?? s.id}`}>
          <SceneText scene={s} style={style} layout={layout} brand={project.brand} />
        </Sequence>
      ))}

      {project.captions ? (
        <Captions
          // End cards already show the spoken line as type: drop captions there.
          words={project.words.filter((w) => !endcardRanges.some(([a, b]) => w.start >= a && w.start < b))}
          style={style}
          layout={layout}
        />
      ) : null}

      {scenes.map((s, i) =>
        i < scenes.length - 1 ? (
          <TransitionOverlay key={`tr-${s.id}`} type={transitionOf(s, i, style.transitions)} frame={frame} at={s.from + s.durationInFrames} style={style} seed={i + 1} />
        ) : null,
      )}

      {style.scanlines ? <Scanlines opacity={0.5} /> : null}
      <Vignette amount={style.vignette} />
      <Grain amount={style.grain} />
      {style.letterbox && format === "16x9" ? <Letterbox /> : null}
      {style.id === "social-viral" ? <ProgressBar color={style.palette.accent} /> : null}
      {/* Fade in from black and out to black */}
      <AbsoluteFill style={{ background: "#000", pointerEvents: "none", opacity: interpolate(frame, [0, 8], [1, 0], clamp) }} />
      {project.audio.mix ? <Audio src={staticFile(project.audio.mix)} /> : null}
    </AbsoluteFill>
  );
};

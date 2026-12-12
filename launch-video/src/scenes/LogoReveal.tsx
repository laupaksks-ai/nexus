import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { C, EASE, EASE_IN_OUT, Grain, KineticText, LogoMark, Particles, Vignette } from "../lib";

/**
 * Logo VETGUARD en 3D: el escudo se extruye en capas, gira hacia la cámara entre
 * partículas que convergen, con rayos volumétricos esmeralda y un barrido de luz.
 * Se usa en el Acto 3 (nacimiento) y en el gran final.
 */
export const LogoReveal: React.FC<{ subtitleAt?: number; finalLines?: boolean; titleAt?: number }> = ({ subtitleAt = 4.2, finalLines = false, titleAt = 2.2 }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const c = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const enter = interpolate(t, [0, 2.2], [0, 1], { ...c, easing: EASE });
  const rotY = interpolate(t, [0, 2.4], [-75, 0], { ...c, easing: EASE }) + Math.sin(t * 0.6) * 4 * enter;
  const rotX = interpolate(t, [0, 2.4], [18, 0], { ...c, easing: EASE }) + Math.sin(t * 0.45 + 1) * 2 * enter;
  const scale = interpolate(t, [0, 2.4, 12], [0.55, 1, 1.06], { ...c, easing: EASE });
  const lift = interpolate(t, [titleAt - 0.3, titleAt + 1.2], [0, -110], { ...c, easing: EASE_IN_OUT });
  const sweep = interpolate(t, [1.6, 3.2], [-1, 2], c);
  const rays = interpolate(t, [0.2, 2], [0, 1], { ...c, easing: EASE });
  const ring = interpolate(t, [0.05, 1.4], [0, 1], { ...c, easing: EASE });
  const SIZE = 300;
  const LAYERS = 16;
  return (
    <AbsoluteFill style={{ background: `radial-gradient(900px 600px at 50% 46%, rgba(16,60,70,0.55), rgba(2,4,9,1) 70%)` }}>
      {/* rayos volumétricos */}
      <AbsoluteFill style={{ opacity: rays * 0.55, mixBlendMode: "screen" }}>
        <div style={{ position: "absolute", left: width / 2 - 1100, top: height / 2 - 1100 + lift, width: 2200, height: 2200, borderRadius: "50%", background: "repeating-conic-gradient(from 0deg, rgba(46,230,166,0.20) 0deg 3deg, rgba(0,0,0,0) 3deg 14deg)", rotate: `${t * 4}deg`, maskImage: "radial-gradient(circle, black 0%, transparent 55%)", filter: "blur(10px)" }} />
      </AbsoluteFill>
      {/* onda expansiva */}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", translate: `0 ${lift}px` }}>
        <div style={{ width: 200 + ring * 1500, height: 200 + ring * 1500, borderRadius: "50%", border: `${2 + (1 - ring) * 6}px solid rgba(46,230,166,${0.6 * (1 - ring)})`, boxShadow: `0 0 80px rgba(46,230,166,${0.4 * (1 - ring)})` }} />
      </AbsoluteFill>
      <Particles count={120} seed="logo" speed={0.6} converge={{ start: 0, dur: 1.8, x: width / 2, y: height / 2, reverse: true }} opacity={0.9} />
      <Particles count={110} seed="logo2" speed={0.35} size={0.8} opacity={0.75 * enter} />
      {/* escudo extruido */}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", perspective: 1400, translate: `0 ${lift}px` }}>
        <div style={{ position: "relative", width: SIZE, height: SIZE, transformStyle: "preserve-3d", rotate: `y ${rotY}deg`, scale: String(scale), opacity: interpolate(t, [0, 0.4], [0, 1], c) }}>
          <div style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", rotate: `x ${rotX}deg` }}>
            {new Array(LAYERS).fill(0).map((_, i) => (
              <div key={i} style={{ position: "absolute", inset: 0, transform: `translateZ(${-i * 2.6}px)`, filter: i === 0 ? "drop-shadow(0 0 40px rgba(46,230,166,0.55))" : `brightness(${0.75 - i * 0.03})` }}>
                <LogoMark size={SIZE} dark={i > 0} idSuffix={`l${i}${finalLines ? "f" : ""}`} />
              </div>
            ))}
            {/* barrido de luz especular */}
            <div style={{ position: "absolute", inset: 0, transform: "translateZ(1px)", maskImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><path d='M16 2.5 4.5 7v8.2c0 7 4.9 12.6 11.5 14.3 6.6-1.7 11.5-7.3 11.5-14.3V7L16 2.5Z'/></svg>")`, maskSize: "100% 100%" }}>
              <div style={{ position: "absolute", top: -SIZE, left: sweep * SIZE - SIZE * 0.5, width: SIZE * 0.35, height: SIZE * 3, rotate: "20deg", background: "linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.75), rgba(255,255,255,0))" }} />
            </div>
          </div>
        </div>
      </AbsoluteFill>
      {/* reflejo en el piso */}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", translate: `0 ${lift + 300}px`, opacity: 0.35 * enter }}>
        <div style={{ width: 520, height: 60, borderRadius: "50%", background: "radial-gradient(ellipse, rgba(46,230,166,0.45), rgba(0,0,0,0) 70%)", filter: "blur(8px)" }} />
      </AbsoluteFill>
      {/* nombre y subtítulo */}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", flexDirection: "column", translate: "0 210px" }}>
        <KineticText text="VETGUARD" start={titleAt} size={124} weight={600} tracking={[0.9, 0.3]} stagger={0.06} style={{ textShadow: "0 0 50px rgba(46,230,166,0.35)", marginRight: "-0.3em" }} />
        <div style={{ height: 22 }} />
        <KineticText text="ANIMAL HEALTH INTELLIGENCE" start={subtitleAt} size={34} weight={400} color={C.emerald} tracking={[0.7, 0.42]} stagger={0.025} style={{ marginRight: "-0.42em" }} />
        {finalLines ? (
          <>
            <div style={{ height: 60 }} />
            <div style={{ width: interpolate(t, [subtitleAt + 2.6, subtitleAt + 3.8], [0, 420], { ...c, easing: EASE }), height: 1.5, background: "linear-gradient(90deg, rgba(46,230,166,0), rgba(46,230,166,0.9), rgba(46,230,166,0))" }} />
            <div style={{ height: 40 }} />
            <KineticText text="EL FUTURO DE LA SANIDAD ANIMAL." start={subtitleAt + 3.2} size={40} weight={500} tracking={[0.4, 0.2]} stagger={0.03} style={{ marginRight: "-0.2em" }} />
          </>
        ) : null}
      </AbsoluteFill>
      <Vignette strength={0.7} />
      <Grain opacity={0.06} />
    </AbsoluteFill>
  );
};

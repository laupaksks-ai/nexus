import React from "react";
import { AbsoluteFill, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, EASE, KenBurns, Vignette } from "../lib";
import { LOGO_FINAL, ACT } from "../timing";
import { LogoReveal } from "./LogoReveal";

// ACTO 8 — EL GRAN FINAL (118–136 s, local 0–18): montaje rápido de pantallas reales y logo final.
const CUT = 0.55;
const MONTAGE: { src: string; pos?: string }[] = [
  { src: "screens/d_dashboard.jpg" },
  { src: "screens/m_animal.jpg", pos: "center 8%" },
  { src: "screens/d_alerts.jpg" },
  { src: "screens/off_8b_top.jpg", pos: "center 0%" },
  { src: "screens/d_analysis.jpg" },
  { src: "screens/d_calendar.jpg" },
  { src: "screens/m_dashboard.jpg", pos: "center 2%" },
  { src: "screens/d_inspections.jpg" },
  { src: "screens/d_animal_history.jpg" },
  { src: "img/a8_horse_run.jpg" },
  { src: "screens/d_statistics.jpg" },
  { src: "screens/d_biosecurity.jpg" },
];
const LOCAL_LOGO = LOGO_FINAL - ACT.finale[0]; // 7.5

const Cut: React.FC<{ src: string; pos?: string; i: number }> = ({ src, pos, i }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = frame / (CUT * fps);
  const isMobile = src.includes("/m_") || src.includes("/off_");
  const flash = interpolate(frame, [0, 3], [0.55, 0], { extrapolateRight: "clamp" });
  const z = 1.06 + p * 0.08 * (i % 2 ? 1 : -1);
  if (src.startsWith("img/")) {
    return (
      <AbsoluteFill>
        <KenBurns src={src} dur={CUT} from={[1.1, 0, 0]} to={[1.2, 0, 0]} brightness={0.9} />
        <AbsoluteFill style={{ background: "#fff", opacity: flash }} />
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ background: "#03070d", justifyContent: "center", alignItems: "center" }}>
      {isMobile ? (
        <div style={{ height: 980, aspectRatio: "430 / 932", borderRadius: 48, overflow: "hidden", boxShadow: "0 0 120px rgba(46,230,166,0.25)", scale: String(z), rotate: `${(i % 3) - 1}deg` }}>
          <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: pos ?? "top" }} />
        </div>
      ) : (
        <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: pos ?? "top left", scale: String(z * 1.08), filter: "brightness(1.05)" }} />
      )}
      <AbsoluteFill style={{ background: "#fff", opacity: flash }} />
    </AbsoluteFill>
  );
};

export const Finale: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const montageEnd = MONTAGE.length * CUT; // 6.6
  const toBlack = interpolate(t, [montageEnd - 0.2, montageEnd + 0.15], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const endFade = interpolate(t, [16.6, 18], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE });
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {MONTAGE.map((m, i) => (
        <Sequence key={m.src} from={Math.round(i * CUT * fps)} durationInFrames={Math.round(CUT * fps) + 1} layout="absolute-fill">
          <Cut src={m.src} pos={m.pos} i={i} />
        </Sequence>
      ))}
      <AbsoluteFill style={{ background: "#000", opacity: toBlack }} />
      <Sequence from={Math.round(LOCAL_LOGO * fps)} layout="absolute-fill">
        <AbsoluteFill style={{ opacity: endFade }}>
          <LogoReveal titleAt={0.9} subtitleAt={2.6} finalLines />
        </AbsoluteFill>
      </Sequence>
      <Vignette strength={0.5} />
      <AbsoluteFill style={{ pointerEvents: "none", boxShadow: `inset 0 0 0 0 ${C.black}` }} />
    </AbsoluteFill>
  );
};

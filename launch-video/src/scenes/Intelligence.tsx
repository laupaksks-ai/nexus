import React from "react";
import { AbsoluteFill, interpolate, random, useCurrentFrame, useVideoConfig } from "remotion";
import { Browser, C, EASE, EASE_IN_OUT, FONT, MONO, Particles, Phone, TechBackdrop, Vignette } from "../lib";

// ACTO 5 — INTELIGENCIA ARTIFICIAL (72–90 s, local 0–18). Interfaz real de VETGUARD Intelligence.
const INPUT = "Ternero con tos y decaído desde ayer. Come menos que el resto del lote.";
// Secciones que realmente muestra el análisis de la app.
const CHIPS = ["Signos observados", "Hipótesis orientativas", "Riesgos", "Bioseguridad", "Cuándo consultar al veterinario", "Nivel de prioridad"];

const Network: React.FC<{ opacity: number }> = ({ opacity }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const pts = new Array(26).fill(0).map((_, i) => ({ x: random(`nx${i}`) * width, y: random(`ny${i}`) * height, p: random(`np${i}`) * 6.28 }));
  const pos = pts.map((p) => ({ x: p.x + Math.sin(frame / 50 + p.p) * 30, y: p.y + Math.cos(frame / 60 + p.p) * 24 }));
  return (
    <svg width={width} height={height} style={{ position: "absolute", inset: 0, opacity }}>
      {pos.flatMap((a, i) => pos.slice(i + 1).map((b, j) => {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 360) return null;
        const pulse = 0.5 + 0.5 * Math.sin(frame / 12 + i + j);
        return <line key={`${i}-${j}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={C.emerald} strokeOpacity={(1 - d / 360) * 0.35 * pulse} strokeWidth={1.2} />;
      }))}
      {pos.map((a, i) => <circle key={i} cx={a.x} cy={a.y} r={3} fill={C.emerald} fillOpacity={0.6} />)}
    </svg>
  );
};

export const Intelligence: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const c = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const fade = interpolate(t, [0, 0.6, 17.4, 18], [0, 1, 1, 0], c);
  // Etapa 1: consulta (0–4 s)
  const typed = Math.floor(interpolate(t, [0.8, 3.4], [0, INPUT.length], c));
  const stage1 = interpolate(t, [0, 0.7, 3.8, 4.4], [0, 1, 1, 0], { ...c, easing: EASE });
  // Etapa 2: análisis (4–18 s)
  const stage2 = interpolate(t, [3.9, 4.8], [0, 1], { ...c, easing: EASE });
  const scan = interpolate(t, [4.2, 5.6], [0, 1], { ...c, easing: EASE_IN_OUT });
  const zoom = interpolate(t, [9.5, 13], [1, 1.12], { ...c, easing: EASE_IN_OUT });
  const disclaimer = interpolate(t, [12.6, 13.4], [0, 1], { ...c, easing: EASE });
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <TechBackdrop hue="rgba(30,120,200,0.18)" />
      <Network opacity={0.6} />
      <Particles count={40} seed="ai" speed={0.3} size={0.6} opacity={0.35} />
      <div style={{ position: "absolute", left: 150, top: 54, fontFamily: MONO, fontSize: 20, letterSpacing: "0.35em", color: C.muted }}>VETGUARD INTELLIGENCE</div>

      {/* Etapa 1: el usuario describe lo observado */}
      <AbsoluteFill style={{ opacity: stage1, justifyContent: "center", alignItems: "center", flexDirection: "row", gap: 110 }}>
        <div style={{ rotate: "y 14deg", perspective: 1600 }}>
          <Phone screen="m_intelligence" navFrom="mv_intelligence" height={800} scrollFrom={900} scrollTo={1500} scrollStart={0.3} scrollDur={3} />
        </div>
        <div style={{ width: 760 }}>
          <div style={{ fontFamily: FONT, fontSize: 30, color: C.muted, marginBottom: 20 }}>¿Qué observaste?</div>
          <div style={{ fontFamily: FONT, fontSize: 52, lineHeight: 1.3, color: C.text, minHeight: 210, padding: "28px 34px", borderRadius: 18, background: "rgba(10,20,34,0.7)", border: "1px solid rgba(46,230,166,0.35)", boxShadow: "0 0 60px rgba(46,230,166,0.12)" }}>
            {INPUT.slice(0, typed)}
            <span style={{ opacity: Math.floor(t * 2.5) % 2 ? 1 : 0, color: C.emerald }}>▍</span>
          </div>
        </div>
      </AbsoluteFill>

      {/* Etapa 2: el análisis organiza la información */}
      <AbsoluteFill style={{ opacity: stage2, justifyContent: "center", alignItems: "center", scale: String(zoom) }}>
        <div style={{ position: "relative", translate: `${(1 - stage2) * 80 - 250}px 20px`, rotate: "y -8deg", perspective: 1800 }}>
          <Browser screen="d_analysis" width={1080} viewH={1000} scrollFrom={0} scrollTo={420} scrollStart={6} scrollDur={6} />
          {/* barrido de análisis */}
          <div style={{ position: "absolute", left: 0, right: 0, top: 44 + scan * 700, height: 3, background: C.emerald, opacity: scan < 1 ? 0.9 : 0, boxShadow: `0 0 40px 12px rgba(46,230,166,0.5)` }} />
        </div>
      </AbsoluteFill>
      <div style={{ position: "absolute", right: 90, top: 210, display: "flex", flexDirection: "column", gap: 16, opacity: stage2 }}>
        {CHIPS.map((ch, i) => {
          const s = 4.0 + i * 0.4;
          const o = interpolate(t, [s, s + 0.45], [0, 1], { ...c, easing: EASE });
          return (
            <div key={ch} style={{ opacity: o, translate: `${(1 - o) * 40}px 0`, display: "flex", alignItems: "center", gap: 14, padding: "14px 22px", borderRadius: 999, background: "rgba(8,18,30,0.85)", border: "1px solid rgba(46,230,166,0.4)", fontFamily: FONT, fontSize: 28, color: C.text, boxShadow: "0 12px 30px rgba(0,0,0,0.4)" }}>
              <span style={{ width: 10, height: 10, borderRadius: 5, background: i === 5 ? C.amber : C.emerald, boxShadow: `0 0 12px ${i === 5 ? C.amber : C.emerald}` }} />
              {ch}
            </div>
          );
        })}
      </div>

      {/* El criterio profesional siempre primero */}
      <div style={{ position: "absolute", left: "50%", bottom: 250, translate: `-50% ${(1 - disclaimer) * 20}px`, opacity: disclaimer, width: 1320, display: "flex", gap: 22, alignItems: "center", padding: "22px 34px", borderRadius: 16, background: "rgba(6,12,22,0.97)", backdropFilter: "blur(16px)", border: "1px solid rgba(245,181,68,0.45)", boxShadow: "0 30px 60px rgba(0,0,0,0.5)" }}>
        <span style={{ fontSize: 40 }}>⚕</span>
        <span style={{ fontFamily: FONT, fontSize: 29, lineHeight: 1.35, color: "#e8eef3" }}>
          Herramienta de apoyo: <b style={{ color: C.amber, fontWeight: 600 }}>no emite diagnósticos ni indica medicamentos</b>. No reemplaza el criterio profesional veterinario.
        </span>
      </div>
      <Vignette strength={0.6} />
    </AbsoluteFill>
  );
};

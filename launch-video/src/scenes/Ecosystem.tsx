import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { Browser, C, EASE, EASE_IN_OUT, FONT, MONO, Particles, Phone, TechBackdrop, Vignette } from "../lib";

// ACTO 4 — UN ECOSISTEMA INTELIGENTE (45–72 s). Diez módulos reales de la app, 2,6 s cada uno.
export const FEATURE_START = 0.5;
export const FEATURE_LEN = 2.6;

type Device =
  | { kind: "phone"; screen: string; nav?: string; scroll?: [number, number] }
  | { kind: "browser"; screen: string; scroll?: [number, number]; viewH?: number }
  | { kind: "pair"; phone: string; nav?: string; browser: string };

const FEATURES: { n: string; title: string; desc: string; device: Device }[] = [
  { n: "01", title: "Registro inteligente de animales", desc: "Búsqueda por nombre, código, caravana o microchip.", device: { kind: "pair", browser: "d_animals", phone: "m_animals", nav: "mv_animals" } },
  { n: "02", title: "Fichas individuales", desc: "Identificación, ubicación, estado sanitario y código QR propio.", device: { kind: "browser", screen: "d_animal", scroll: [0, 260] } },
  { n: "03", title: "Historial sanitario", desc: "Vacunaciones, desparasitaciones, tratamientos e inspecciones.", device: { kind: "phone", screen: "m_animal_history", nav: "mv_animal_history", scroll: [900, 2200] } },
  { n: "04", title: "Inspecciones de campo", desc: "Individuales, por grupo o lote y de bioseguridad.", device: { kind: "phone", screen: "m_inspection_new", nav: "mv_inspection_new", scroll: [0, 1300] } },
  { n: "05", title: "Calendario sanitario", desc: "Vacunaciones, controles y tareas organizadas en el tiempo.", device: { kind: "browser", screen: "d_calendar", scroll: [0, 0] } },
  { n: "06", title: "Alertas", desc: "Lo más urgente primero, por nivel de prioridad.", device: { kind: "phone", screen: "m_alerts", nav: "mv_alerts", scroll: [0, 1500] } },
  { n: "07", title: "Códigos QR", desc: "Etiquetas imprimibles y escaneo para abrir la ficha al instante.", device: { kind: "pair", browser: "d_label", phone: "m_scan", nav: "mv_scan" } },
  { n: "08", title: "Informes profesionales", desc: "Informes PDF con fecha, responsable y código de verificación.", device: { kind: "browser", screen: "d_reports", scroll: [0, 0] } },
  { n: "09", title: "Mapa sanitario", desc: "Situación sanitaria por establecimiento y por zona.", device: { kind: "phone", screen: "m_map", nav: "mv_map", scroll: [0, 900] } },
  { n: "10", title: "Prevención y bioseguridad", desc: "Listas de verificación y biblioteca de medidas preventivas.", device: { kind: "browser", screen: "d_biosecurity", scroll: [0, 500] } },
];

const FeatureCard: React.FC<{ f: (typeof FEATURES)[number]; index: number }> = ({ f, index }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const c = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const inP = interpolate(t, [0, 0.55], [0, 1], { ...c, easing: EASE });
  const outP = interpolate(t, [FEATURE_LEN - 0.05, FEATURE_LEN + 0.35], [0, 1], { ...c, easing: EASE_IN_OUT });
  const side = index % 2 === 0 ? 1 : -1; // alterna lados
  const devX = interpolate(inP, [0, 1], [260 * side, 0]) - outP * 300 * side;
  const rotY = interpolate(inP, [0, 1], [-28 * side, -12 * side]) + t * 2.2 * side;
  const textX = (1 - inP) * -60 * side;
  const d = f.device;
  const devStyle: React.CSSProperties = { rotate: `y ${rotY}deg`, transformStyle: "preserve-3d" };
  return (
    <AbsoluteFill style={{ opacity: inP * (1 - outP), filter: `blur(${(1 - inP) * 10 + outP * 12}px)` }}>
      {/* texto */}
      <div style={{ position: "absolute", top: 0, bottom: 0, display: "flex", flexDirection: "column", justifyContent: "center", width: 640, ...(side === 1 ? { left: 150 } : { right: 150 }), translate: `${textX}px 0` }}>
        <div style={{ fontFamily: MONO, fontSize: 26, color: C.emerald, letterSpacing: "0.3em", marginBottom: 22 }}>{f.n} / 10</div>
        <div style={{ fontFamily: FONT, fontSize: 70, lineHeight: 1.05, fontWeight: 600, color: C.text, letterSpacing: "-0.01em" }}>{f.title}</div>
        <div style={{ width: 90 * inP, height: 3, background: C.emerald, margin: "30px 0", boxShadow: `0 0 18px ${C.emerald}` }} />
        <div style={{ fontFamily: FONT, fontSize: 36, lineHeight: 1.35, fontWeight: 400, color: C.muted }}>{f.desc}</div>
      </div>
      {/* dispositivo con la app real */}
      <div style={{ position: "absolute", top: 0, bottom: 0, display: "flex", alignItems: "center", justifyContent: "center", width: 1000, perspective: 1800, ...(side === 1 ? { right: 40 } : { left: 40 }), translate: `${devX}px 0` }}>
        {d.kind === "phone" ? (
          <div style={devStyle}>
            <Phone screen={d.screen} navFrom={d.nav} height={820} scrollFrom={d.scroll?.[0] ?? 0} scrollTo={d.scroll?.[1] ?? 0} scrollStart={0.3} scrollDur={2.3} />
          </div>
        ) : d.kind === "browser" ? (
          <div style={devStyle}>
            <Browser screen={d.screen} width={940} viewH={d.viewH ?? 1000} scrollFrom={d.scroll?.[0] ?? 0} scrollTo={d.scroll?.[1] ?? 0} scrollStart={0.3} scrollDur={2.3} />
          </div>
        ) : (
          <div style={{ position: "relative", ...devStyle }}>
            <Browser screen={d.browser} width={800} />
            <div style={{ position: "absolute", right: -40, bottom: -110, transform: "translateZ(80px)" }}>
              <Phone screen={d.phone} navFrom={d.nav} height={560} scrollFrom={0} scrollTo={500} scrollStart={0.4} scrollDur={2.2} />
            </div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const Ecosystem: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fade = interpolate(frame, [0, 0.6 * fps, 26.4 * fps, 27 * fps], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const progress = interpolate(frame, [FEATURE_START * fps, (FEATURE_START + FEATURE_LEN * 10) * fps], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <TechBackdrop />
      <Particles count={50} seed="eco" speed={0.4} size={0.6} opacity={0.4} />
      {FEATURES.map((f, i) => (
        <Sequence key={f.n} from={Math.round((FEATURE_START + i * FEATURE_LEN) * fps)} durationInFrames={Math.round((FEATURE_LEN + 0.45) * fps)} layout="absolute-fill">
          <FeatureCard f={f} index={i} />
        </Sequence>
      ))}
      {/* barra de progreso de módulos */}
      <div style={{ position: "absolute", left: 150, right: 150, top: 92, height: 2, background: "rgba(255,255,255,0.08)" }}>
        <div style={{ width: `${progress * 100}%`, height: 2, background: C.emerald, boxShadow: `0 0 12px ${C.emerald}` }} />
      </div>
      <div style={{ position: "absolute", left: 150, top: 54, fontFamily: MONO, fontSize: 20, letterSpacing: "0.35em", color: C.muted }}>UN ECOSISTEMA INTELIGENTE</div>
      <div style={{ position: "absolute", right: 150, top: 54, fontFamily: MONO, fontSize: 18, letterSpacing: "0.2em", color: "rgba(147,163,181,0.7)" }}>APP REAL · DATOS DE DEMOSTRACIÓN</div>
      <Vignette strength={0.6} />
    </AbsoluteFill>
  );
};

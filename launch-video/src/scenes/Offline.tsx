import React from "react";
import { AbsoluteFill, interpolate, random, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { C, EASE, EASE_IN_OUT, FONT, Grade, KenBurns, KineticText, MONO, Particles, Phone, TechBackdrop, Vignette } from "../lib";
import { ACT, OFFLINE_AT, ONLINE_AT } from "../timing";

// ACTO 6 — MÁS ALLÁ DE LA CONECTIVIDAD (90–108 s). Grabación real del modo campo sin conexión.
const OFF = OFFLINE_AT - ACT.offline[0]; // 5.0
const ON = ONLINE_AT - ACT.offline[0]; // 13.5

// Estados reales capturados de la app (local: segundos desde el inicio del acto).
const STATES: { at: number; screen: string; label: string }[] = [
  { at: 5.6, screen: "off_3_offline", label: "Sin conexión" },
  { at: 7.2, screen: "off_4_typed", label: "Registro en el campo" },
  { at: 8.8, screen: "off_5_saved", label: "Guardado en el dispositivo" },
  { at: 10.3, screen: "off_6b_pending_top", label: "Pendiente de sincronizar" },
  { at: 11.8, screen: "off_6_pending", label: "Pendiente de sincronizar" },
  { at: 13.5, screen: "off_7_online", label: "Conexión recuperada" },
  { at: 14.4, screen: "off_7b_syncing", label: "Sincronizando" },
  { at: 15.6, screen: "off_8_synced", label: "Todo sincronizado" },
];
const SAVED = ["Fichas de animales", "Inspecciones", "Observaciones", "Casos sanitarios", "Fotografías"];

const Signal: React.FC<{ level: number; off: boolean }> = ({ level, off }) => (
  <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 44 }}>
    {[0, 1, 2, 3].map((i) => (
      <div key={i} style={{ width: 10, height: 12 + i * 10, borderRadius: 3, background: i < level ? (off ? C.red : C.emerald) : "rgba(255,255,255,0.18)" }} />
    ))}
  </div>
);

export const Offline: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const t = frame / fps;
  const c = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const fade = interpolate(t, [0, 0.6, 17.4, 18], [0, 1, 1, 0], c);
  const field = interpolate(t, [0, 0.8, 4.7, 5.5], [0, 1, 1, 0], c);
  const level = t < OFF - 2 ? 4 : t < OFF ? Math.max(0, Math.ceil(4 - (t - (OFF - 2)) * 2)) : t < ON ? 0 : Math.min(4, Math.floor((t - ON) * 6) + 1);
  const glitch = t > OFF - 0.1 && t < OFF + 0.45;
  const app = interpolate(t, [OFF + 0.2, OFF + 1.0, 14.6, 15.3], [0, 1, 1, 0.0], { ...c, easing: EASE });
  const state = [...STATES].reverse().find((s) => t >= s.at) ?? STATES[0];
  const prev = STATES[Math.max(0, STATES.indexOf(state) - 1)];
  const xf = interpolate(t, [state.at, state.at + 0.35], [0, 1], c);
  const online = t >= ON;
  const sync = interpolate(t, [ON + 0.4, ON + 2.2], [0, 1], { ...c, easing: EASE_IN_OUT });
  const tagline = interpolate(t, [15.0, 15.6], [0, 1], { ...c, easing: EASE });
  return (
    <AbsoluteFill style={{ opacity: fade, background: "#000" }}>
      {/* trabajador recorriendo el campo */}
      <AbsoluteFill style={{ opacity: field }}>
        <KenBurns src="img/a6_worker.jpg" dur={3.2} from={[1.05, 0, 0]} to={[1.14, -30, -8]} brightness={0.72} />
        <Sequence from={Math.round(2.6 * fps)} layout="absolute-fill">
          <AbsoluteFill style={{ opacity: interpolate(t, [2.6, 3.2], [0, 1], c) }}>
            <KenBurns src="img/a6_hands_phone.jpg" dur={3} from={[1.12, 0, 0]} to={[1.22, 0, -10]} brightness={0.72} />
          </AbsoluteFill>
        </Sequence>
        <Grade tint="rgba(8,24,60,0.55)" />
      </AbsoluteFill>

      {/* interfaz de campo */}
      <AbsoluteFill style={{ opacity: app }}>
        <TechBackdrop hue={online ? "rgba(46,230,166,0.18)" : "rgba(255,90,95,0.10)"} />
        <Particles count={36} seed="off" speed={online ? 0.6 : 0.15} size={0.6} opacity={0.35} color={online ? C.emerald : "rgba(160,180,200,0.8)"} />
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", flexDirection: "row", gap: 150 }}>
          <div style={{ width: 640 }}>
            <div style={{ fontFamily: MONO, fontSize: 22, letterSpacing: "0.3em", color: online ? C.emerald : C.amber, marginBottom: 26 }}>{online ? "CONEXIÓN RECUPERADA" : "MODO CAMPO · SIN CONEXIÓN"}</div>
            <div style={{ fontFamily: FONT, fontSize: 60, fontWeight: 600, color: C.text, lineHeight: 1.08, marginBottom: 36 }}>{state.label}</div>
            {!online ? (
              <div style={{ display: "grid", gap: 14 }}>
                {SAVED.map((s, i) => {
                  const o = interpolate(t, [OFF + 1 + i * 0.35, OFF + 1.4 + i * 0.35], [0, 1], { ...c, easing: EASE });
                  return (
                    <div key={s} style={{ opacity: o, translate: `${(1 - o) * -30}px 0`, display: "flex", alignItems: "center", gap: 16, fontFamily: FONT, fontSize: 32, color: "#d6e0e8" }}>
                      <span style={{ width: 34, height: 34, borderRadius: 9, display: "grid", placeItems: "center", background: "rgba(46,230,166,0.12)", border: "1px solid rgba(46,230,166,0.4)", color: C.emerald, fontSize: 20 }}>✓</span>
                      {s} <span style={{ color: C.muted, fontSize: 24 }}>· en el dispositivo</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
                <svg width={120} height={120} viewBox="0 0 120 120">
                  <circle cx={60} cy={60} r={50} stroke="rgba(255,255,255,0.1)" strokeWidth={8} fill="none" />
                  <circle cx={60} cy={60} r={50} stroke={C.emerald} strokeWidth={8} fill="none" strokeLinecap="round" strokeDasharray={314} strokeDashoffset={314 * (1 - sync)} transform="rotate(-90 60 60)" style={{ filter: `drop-shadow(0 0 8px ${C.emerald})` }} />
                  <text x={60} y={70} textAnchor="middle" fontFamily={FONT} fontSize={28} fill={C.text}>{Math.round(sync * 100)}%</text>
                </svg>
                <div style={{ fontFamily: FONT, fontSize: 32, color: "#d6e0e8", lineHeight: 1.35 }}>Los registros se envían<br />solos al volver la señal.</div>
              </div>
            )}
          </div>
          <div style={{ position: "relative" }}>
            <div style={{ position: "absolute", inset: 0, opacity: 1 - xf }}>
              <Phone screen={prev.screen} noChrome height={840} glow={online ? 0.8 : 0.2} />
            </div>
            <div style={{ opacity: xf }}>
              <Phone screen={state.screen} noChrome height={840} glow={online ? 0.8 : 0.2} />
            </div>
          </div>
        </AbsoluteFill>
      </AbsoluteFill>

      {/* indicador de señal */}
      <div style={{ position: "absolute", right: 150, top: 70, display: "flex", alignItems: "center", gap: 18, opacity: interpolate(t, [0.5, 1.2, 15.2, 15.8], [0, 1, 1, 0], c) }}>
        <span style={{ fontFamily: MONO, fontSize: 22, letterSpacing: "0.2em", color: level === 0 ? C.red : C.text }}>{level === 0 ? "SIN SEÑAL" : online ? "EN LÍNEA" : "SEÑAL"}</span>
        <Signal level={level} off={level <= 1 && !online} />
      </div>

      {/* falla de señal (glitch) */}
      {glitch ? (
        <AbsoluteFill style={{ mixBlendMode: "screen" }}>
          {new Array(9).fill(0).map((_, i) => (
            <div key={i} style={{ position: "absolute", left: 0, width, top: random(`g${frame}${i}`) * 1080, height: 4 + random(`h${frame}${i}`) * 40, background: i % 2 ? "rgba(255,90,95,0.35)" : "rgba(46,230,166,0.25)", translate: `${(random(`x${frame}${i}`) - 0.5) * 80}px 0` }} />
          ))}
        </AbsoluteFill>
      ) : null}

      {/* YOUR WORK NEVER STOPS */}
      <AbsoluteFill style={{ opacity: tagline, justifyContent: "center", alignItems: "center", background: `rgba(2,4,9,${0.85 * tagline})` }}>
        <KineticText text="YOUR WORK NEVER STOPS." start={ACT.offline[0] + 15.0 - ACT.offline[0]} size={104} weight={700} tracking={[0.6, 0.12]} stagger={0.04} style={{ textShadow: "0 0 60px rgba(46,230,166,0.4)" }} />
      </AbsoluteFill>
      <Vignette strength={0.65} />
    </AbsoluteFill>
  );
};

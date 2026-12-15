import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BORDER, CLAMP, MUTED, RED, UI, WHITE, prog } from "../theme";
import { Bars, CheckIcon, Glow, Headline, SceneShell, TechBackground } from "../ui";

const typed = (text: string, frame: number, start: number, cps = 1.6) =>
  text.slice(0, Math.max(0, Math.floor((frame - start) * cps)));

const Orb: React.FC<{ frame: number }> = ({ frame }) => {
  const pulse = 1 + Math.sin(frame / 6) * 0.05;
  return (
    <div style={{ position: "relative", width: 300, height: 300 }}>
      {[0, 1, 2].map((k) => (
        <div
          key={k}
          style={{
            position: "absolute",
            inset: k * 34,
            borderRadius: "50%",
            border: `${3 - k * 0.6}px solid rgba(255,30,45,${0.7 - k * 0.15})`,
            borderTopColor: "transparent",
            borderLeftColor: k === 1 ? "transparent" : undefined,
            rotate: `${(k % 2 ? -1 : 1) * frame * (3 + k * 1.5)}deg`,
            boxShadow: `0 0 30px rgba(255,30,45,0.35)`,
          }}
        />
      ))}
      <div
        style={{
          position: "absolute",
          inset: 105,
          borderRadius: "50%",
          scale: `${pulse}`,
          background: `radial-gradient(circle at 35% 35%, #ffd0d4 0%, ${RED} 35%, #5a000a 100%)`,
          boxShadow: `0 0 80px ${RED}, 0 0 160px rgba(255,30,45,0.6)`,
        }}
      />
    </div>
  );
};

const Bubble: React.FC<{
  children: React.ReactNode;
  side: "user" | "ai";
  p: number;
}> = ({ children, side, p }) => (
  <div
    style={{
      alignSelf: side === "user" ? "flex-end" : "flex-start",
      maxWidth: "86%",
      padding: "24px 30px",
      borderRadius: 30,
      borderBottomRightRadius: side === "user" ? 8 : 30,
      borderBottomLeftRadius: side === "ai" ? 8 : 30,
      backgroundColor: side === "user" ? RED : "rgba(255,255,255,0.07)",
      border: side === "ai" ? `1px solid ${BORDER}` : undefined,
      fontSize: 40,
      lineHeight: 1.3,
      fontWeight: 500,
      opacity: p,
      translate: `0px ${(1 - p) * 30}px`,
    }}
  >
    {children}
  </div>
);

export const S4AI: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const q = "¿Cómo vienen las ventas este mes?";
  const a = "Tus ventas subieron un 23% respecto al mes pasado. El servicio más vendido es “Combo Premium”.";
  const aStart = 52;
  const panelP = prog(frame, 14, 24);
  const scan = interpolate(frame, [0, duration], [0, 1], CLAMP);
  const tasks = ["48 recordatorios de turnos enviados", "Reporte semanal generado", "Pedido de stock automatizado"];
  return (
    <SceneShell duration={duration}>
      <TechBackground glowY={20} glowStrength={0.45} />
      <Glow size={700} x={540} y={300} opacity={0.5} />
      <div style={{ position: "absolute", top: 120, left: 390 }}>
        <Orb frame={frame} />
      </div>
      <div
        style={{
          position: "absolute",
          top: 440,
          left: 0,
          right: 0,
          textAlign: "center",
          fontFamily: UI,
          fontSize: 34,
          fontWeight: 700,
          letterSpacing: "0.25em",
          color: MUTED,
        }}
      >
        ASISTENTE IA{" "}
        <span style={{ color: RED }}>{frame < 140 ? "· ANALIZANDO" + ".".repeat(Math.floor(frame / 8) % 4) : "· LISTO"}</span>
      </div>
      {/* chat panel */}
      <div
        style={{
          position: "absolute",
          top: 520,
          left: 70,
          width: 940,
          height: 860,
          borderRadius: 40,
          padding: 36,
          background: "rgba(14,14,18,0.9)",
          border: `1.5px solid rgba(255,255,255,0.1)`,
          boxShadow: "0 40px 120px rgba(0,0,0,0.8), 0 0 80px rgba(255,30,45,0.18)",
          fontFamily: UI,
          color: WHITE,
          display: "flex",
          flexDirection: "column",
          gap: 22,
          opacity: panelP,
          scale: `${interpolate(panelP, [0, 1], [0.92, 1])}`,
          overflow: "hidden",
        }}
      >
        {/* scanning line */}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `${((scan * 3) % 1) * 100}%`,
            height: 2,
            background: `linear-gradient(90deg, transparent, ${RED}, transparent)`,
            boxShadow: `0 0 20px ${RED}`,
            opacity: 0.6,
          }}
        />
        <Bubble side="user" p={prog(frame, 20, 12)}>
          {typed(q, frame, 22, 1.4)}
        </Bubble>
        <Bubble side="ai" p={prog(frame, aStart - 4, 12)}>
          {typed(a, frame, aStart, 2.6)}
          {frame > aStart && frame < aStart + a.length / 2.6 ? (
            <span style={{ color: RED, opacity: frame % 10 < 5 ? 1 : 0 }}>▍</span>
          ) : null}
          <div style={{ marginTop: 22, opacity: prog(frame, 95, 12) }}>
            <Bars width={640} height={170} start={96} values={[38, 44, 41, 52, 49, 61, 74]} />
          </div>
        </Bubble>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 6 }}>
          {tasks.map((t, i) => {
            const p = prog(frame, 118 + i * 9, 14);
            return (
              <div
                key={t}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                  fontSize: 34,
                  fontWeight: 600,
                  opacity: p,
                  translate: `${(1 - p) * -40}px 0px`,
                }}
              >
                <div
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 46,
                    backgroundColor: RED,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: `0 0 20px ${RED}`,
                    flexShrink: 0,
                  }}
                >
                  <CheckIcon size={28} />
                </div>
                {t}
              </div>
            );
          })}
        </div>
      </div>
      <AbsoluteFill
        style={{ background: "linear-gradient(0deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.6) 18%, transparent 30%)" }}
      />
      <AbsoluteFill style={{ justifyContent: "flex-end", padding: "0 70px 130px" }}>
        <Headline
          text={"Soluciones *inteligentes*\ncon IA para simplificar\ntu trabajo y\n*ahorrar tiempo.*"}
          start={30}
          size={66}
          weight={800}
          stagger={2}
        />
      </AbsoluteFill>
    </SceneShell>
  );
};

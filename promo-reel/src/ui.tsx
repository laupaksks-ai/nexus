import React from "react";
import {
  AbsoluteFill,
  interpolate,
  random,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  BG,
  BORDER,
  CLAMP,
  DISPLAY,
  EASE_IN,
  EASE_OUT,
  MUTED,
  PANEL,
  PANEL_2,
  RED,
  UI,
  WHITE,
  prog,
} from "./theme";

/* ------------------------------------------------------------------ */
/* Background                                                          */
/* ------------------------------------------------------------------ */

export const TechBackground: React.FC<{
  glowX?: number;
  glowY?: number;
  glowStrength?: number;
  grid?: boolean;
  particles?: number;
}> = ({ glowX = 50, glowY = 40, glowStrength = 0.35, grid = true, particles = 40 }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const drift = Math.sin(frame / 45) * 4;
  return (
    <AbsoluteFill style={{ backgroundColor: BG, overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse 70% 45% at ${glowX + drift}% ${glowY}%, rgba(255,30,45,${glowStrength}) 0%, rgba(158,0,18,${glowStrength * 0.35}) 40%, transparent 75%)`,
        }}
      />
      {grid ? (
        <AbsoluteFill
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)",
            backgroundSize: "90px 90px",
            backgroundPosition: `0px ${(frame * 0.6) % 90}px`,
            maskImage:
              "radial-gradient(ellipse 80% 60% at 50% 50%, black 20%, transparent 80%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 80% 60% at 50% 50%, black 20%, transparent 80%)",
          }}
        />
      ) : null}
      {new Array(particles).fill(0).map((_, i) => {
        const x = random(`px${i}`) * width;
        const speed = 0.6 + random(`ps${i}`) * 1.8;
        const y = (random(`py${i}`) * height - frame * speed + height * 2) % height;
        const size = 2 + random(`pz${i}`) * 4;
        const isRed = random(`pc${i}`) > 0.55;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: size,
              backgroundColor: isRed ? RED : WHITE,
              opacity: 0.15 + random(`po${i}`) * 0.45,
              boxShadow: isRed ? `0 0 ${size * 4}px ${RED}` : undefined,
            }}
          />
        );
      })}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse 85% 75% at 50% 50%, transparent 55%, rgba(0,0,0,0.85) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ */
/* Scene wrapper with cinematic in/out                                 */
/* ------------------------------------------------------------------ */

export const SceneShell: React.FC<{
  duration: number;
  children: React.ReactNode;
  inFrames?: number;
  outFrames?: number;
}> = ({ duration, children, inFrames = 10, outFrames = 9 }) => {
  const frame = useCurrentFrame();
  const inP = prog(frame, 0, inFrames);
  const outP = interpolate(frame, [duration - outFrames, duration], [0, 1], {
    ...CLAMP,
    easing: EASE_IN,
  });
  return (
    <AbsoluteFill
      style={{
        opacity: inP * (1 - outP),
        scale: `${interpolate(inP, [0, 1], [1.06, 1]) * interpolate(outP, [0, 1], [1, 0.96])}`,
        filter: `blur(${(1 - inP) * 14 + outP * 18}px)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

/* Red light sweep used on every cut */
export const CutFlash: React.FC = () => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, 14], [0, 1], CLAMP);
  const op = interpolate(frame, [0, 3, 14], [0, 1, 0], CLAMP);
  return (
    <AbsoluteFill style={{ pointerEvents: "none", opacity: op }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: `${interpolate(p, [0, 1], [-10, 110])}%`,
          height: 260,
          background:
            "linear-gradient(180deg, transparent, rgba(255,30,45,0.55), rgba(255,255,255,0.9), rgba(255,30,45,0.55), transparent)",
          filter: "blur(18px)",
          mixBlendMode: "screen",
        }}
      />
      <AbsoluteFill style={{ backgroundColor: "rgba(255,30,45,0.12)" }} />
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ */
/* Kinetic headline. Wrap words in *asterisks* to make them red.       */
/* ------------------------------------------------------------------ */

export const Headline: React.FC<{
  text: string;
  start?: number;
  size?: number;
  weight?: number;
  stagger?: number;
  align?: "center" | "left";
  color?: string;
  style?: React.CSSProperties;
  font?: string;
  uppercase?: boolean;
  lineHeight?: number;
}> = ({
  text,
  start = 0,
  size = 88,
  weight = 800,
  stagger = 3,
  align = "center",
  color = WHITE,
  style,
  font = DISPLAY,
  uppercase = false,
  lineHeight = 1.08,
}) => {
  const frame = useCurrentFrame();
  const lines = text.split("\n");
  let idx = 0;
  let inRed = false;
  return (
    <div
      style={{
        fontFamily: font,
        fontSize: size,
        fontWeight: weight,
        lineHeight,
        letterSpacing: "-0.02em",
        textAlign: align,
        color,
        textTransform: uppercase ? "uppercase" : undefined,
        ...style,
      }}
    >
      {lines.map((line, li) => (
        <div key={li} style={{ display: "block" }}>
          {line.split(" ").map((raw, wi) => {
            const opens = raw.startsWith("*");
            const closes = raw.endsWith("*") && (raw.length > 1 || !opens);
            const red = inRed || opens;
            if (opens) inRed = true;
            if (closes) inRed = false;
            const word = raw.replace(/\*/g, "");
            const p = prog(frame, start + idx * stagger, 16);
            idx++;
            return (
              <span
                key={wi}
                style={{
                  display: "inline-block",
                  whiteSpace: "pre",
                  opacity: p,
                  translate: `0px ${(1 - p) * 40}px`,
                  filter: `blur(${(1 - p) * 10}px)`,
                  color: red ? RED : undefined,
                  textShadow: red ? `0 0 40px rgba(255,30,45,0.55)` : undefined,
                }}
              >
                {word}
                {wi < line.split(" ").length - 1 ? " " : ""}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Devices                                                             */
/* ------------------------------------------------------------------ */

export const Phone: React.FC<{
  width: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ width, children, style }) => {
  const height = width * 2.05;
  const r = width * 0.13;
  return (
    <div
      style={{
        width,
        height,
        borderRadius: r,
        padding: width * 0.03,
        background: "linear-gradient(145deg, #2a2a30, #0b0b0d 40%, #1d1d22)",
        boxShadow:
          "0 40px 120px rgba(0,0,0,0.9), 0 0 0 2px rgba(255,255,255,0.08), 0 0 90px rgba(255,30,45,0.25)",
        position: "relative",
        ...style,
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: r * 0.82,
          overflow: "hidden",
          backgroundColor: "#08080A",
          position: "relative",
        }}
      >
        {children}
        <div
          style={{
            position: "absolute",
            top: width * 0.03,
            left: "50%",
            translate: "-50% 0",
            width: width * 0.3,
            height: width * 0.075,
            borderRadius: 100,
            backgroundColor: "#000",
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(115deg, rgba(255,255,255,0.08) 0%, transparent 35%, transparent 100%)",
            pointerEvents: "none",
          }}
        />
      </div>
    </div>
  );
};

export const Laptop: React.FC<{
  width: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ width, children, style }) => {
  const screenH = width * 0.62;
  return (
    <div style={{ width, position: "relative", ...style }}>
      <div
        style={{
          width,
          height: screenH,
          borderRadius: width * 0.03,
          padding: width * 0.018,
          background: "linear-gradient(160deg, #26262b, #0c0c0e)",
          boxShadow:
            "0 0 0 2px rgba(255,255,255,0.07), 0 50px 120px rgba(0,0,0,0.9), 0 0 120px rgba(255,30,45,0.22)",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            borderRadius: width * 0.012,
            overflow: "hidden",
            backgroundColor: "#08080A",
            position: "relative",
          }}
        >
          {children}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(120deg, rgba(255,255,255,0.07) 0%, transparent 30%)",
            }}
          />
        </div>
      </div>
      <div
        style={{
          width: width * 1.14,
          marginLeft: -width * 0.07,
          height: width * 0.035,
          background: "linear-gradient(180deg, #3a3a40, #151518)",
          borderRadius: `0 0 ${width * 0.04}px ${width * 0.04}px`,
          boxShadow: "0 30px 60px rgba(0,0,0,0.8)",
        }}
      />
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Small UI atoms                                                      */
/* ------------------------------------------------------------------ */

export const CountUp: React.FC<{
  to: number;
  start: number;
  dur?: number;
  prefix?: string;
  suffix?: string;
}> = ({ to, start, dur = 40, prefix = "", suffix = "" }) => {
  const frame = useCurrentFrame();
  const v = Math.round(to * prog(frame, start, dur));
  return (
    <>
      {prefix}
      {v.toLocaleString("es-AR")}
      {suffix}
    </>
  );
};

export const LineChart: React.FC<{
  width: number;
  height: number;
  start: number;
  points: number[];
  dur?: number;
}> = ({ width, height, start, points, dur = 45 }) => {
  const frame = useCurrentFrame();
  const p = prog(frame, start, dur);
  const max = Math.max(...points);
  const step = width / (points.length - 1);
  const coords = points.map((v, i) => [i * step, height - (v / max) * height * 0.9]);
  const d = coords
    .map(([x, y], i) => {
      if (i === 0) return `M ${x} ${y}`;
      const [px, py] = coords[i - 1];
      const cx = (px + x) / 2;
      return `C ${cx} ${py}, ${cx} ${y}, ${x} ${y}`;
    })
    .join(" ");
  const area = `${d} L ${width} ${height} L 0 ${height} Z`;
  const id = `g${Math.round(width)}${Math.round(height)}`;
  return (
    <svg width={width} height={height} style={{ overflow: "visible" }}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={RED} stopOpacity={0.45} />
          <stop offset="100%" stopColor={RED} stopOpacity={0} />
        </linearGradient>
        <clipPath id={`${id}c`}>
          <rect x={0} y={-20} width={width * p} height={height + 40} />
        </clipPath>
      </defs>
      <path d={area} fill={`url(#${id})`} clipPath={`url(#${id}c)`} />
      <path
        d={d}
        fill="none"
        stroke={RED}
        strokeWidth={Math.max(2, width / 160)}
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={1 - p}
        style={{ filter: `drop-shadow(0 0 6px ${RED})` }}
      />
    </svg>
  );
};

export const Bars: React.FC<{
  width: number;
  height: number;
  start: number;
  values: number[];
  highlight?: number;
}> = ({ width, height, start, values, highlight = values.length - 1 }) => {
  const frame = useCurrentFrame();
  const max = Math.max(...values);
  const gap = width * 0.04;
  const bw = (width - gap * (values.length - 1)) / values.length;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap, width, height }}>
      {values.map((v, i) => {
        const p = prog(frame, start + i * 3, 22);
        return (
          <div
            key={i}
            style={{
              width: bw,
              height: (v / max) * height * p,
              borderRadius: bw * 0.18,
              background:
                i === highlight
                  ? `linear-gradient(180deg, ${RED}, #a00015)`
                  : "rgba(255,255,255,0.16)",
              boxShadow: i === highlight ? `0 0 24px rgba(255,30,45,0.6)` : undefined,
            }}
          />
        );
      })}
    </div>
  );
};

export const Card: React.FC<{
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ children, style }) => (
  <div
    style={{
      backgroundColor: PANEL_2,
      border: `1px solid ${BORDER}`,
      borderRadius: 14,
      ...style,
    }}
  >
    {children}
  </div>
);

export const CheckIcon: React.FC<{ size: number; color?: string }> = ({
  size,
  color = WHITE,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <path
      d="M5 12.5l4.2 4.2L19 7"
      fill="none"
      stroke={color}
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/* ------------------------------------------------------------------ */
/* Generic business dashboard (laptop)                                 */
/* ------------------------------------------------------------------ */

export const DesktopDashboard: React.FC<{ start: number; scale: number }> = ({
  start,
  scale: s,
}) => {
  const frame = useCurrentFrame();
  const nav = ["Inicio", "Clientes", "Turnos", "Ventas", "Stock", "Reportes"];
  const kpis = [
    { l: "Ingresos del mes", v: 1845000, p: "$ " },
    { l: "Clientes activos", v: 312, p: "" },
    { l: "Turnos hoy", v: 27, p: "" },
  ];
  return (
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        fontFamily: UI,
        color: WHITE,
        backgroundColor: PANEL,
      }}
    >
      <div
        style={{
          width: 150 * s,
          backgroundColor: "#09090B",
          borderRight: `1px solid ${BORDER}`,
          padding: 16 * s,
          display: "flex",
          flexDirection: "column",
          gap: 8 * s,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 * s, marginBottom: 14 * s }}>
          <div
            style={{
              width: 22 * s,
              height: 22 * s,
              borderRadius: 6 * s,
              background: `linear-gradient(135deg, ${RED}, #7a000e)`,
            }}
          />
          <div style={{ fontWeight: 800, fontSize: 14 * s }}>Tu Negocio</div>
        </div>
        {nav.map((n, i) => (
          <div
            key={n}
            style={{
              fontSize: 11 * s,
              padding: `${7 * s}px ${9 * s}px`,
              borderRadius: 7 * s,
              color: i === 0 ? WHITE : MUTED,
              backgroundColor: i === 0 ? "rgba(255,30,45,0.16)" : "transparent",
              borderLeft: i === 0 ? `${3 * s}px solid ${RED}` : `${3 * s}px solid transparent`,
              opacity: prog(frame, start + 4 + i * 2, 12),
            }}
          >
            {n}
          </div>
        ))}
      </div>
      <div style={{ flex: 1, padding: 18 * s, display: "flex", flexDirection: "column", gap: 12 * s }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 10 * s, color: MUTED }}>Hola, bienvenido</div>
            <div style={{ fontSize: 17 * s, fontWeight: 800 }}>Panel general</div>
          </div>
          <div
            style={{
              fontSize: 10 * s,
              padding: `${6 * s}px ${12 * s}px`,
              borderRadius: 30 * s,
              backgroundColor: RED,
              fontWeight: 700,
            }}
          >
            + Nuevo
          </div>
        </div>
        <div style={{ display: "flex", gap: 10 * s }}>
          {kpis.map((k, i) => (
            <Card
              key={k.l}
              style={{
                flex: 1,
                padding: 11 * s,
                borderRadius: 10 * s,
                opacity: prog(frame, start + 8 + i * 4, 14),
                translate: `0px ${(1 - prog(frame, start + 8 + i * 4, 14)) * 20 * s}px`,
              }}
            >
              <div style={{ fontSize: 9 * s, color: MUTED }}>{k.l}</div>
              <div style={{ fontSize: 17 * s, fontWeight: 800, marginTop: 3 * s }}>
                <CountUp to={k.v} start={start + 10} prefix={k.p} />
              </div>
              <div style={{ fontSize: 8.5 * s, color: "#4ade80", marginTop: 2 * s }}>▲ {12 + i * 7}%</div>
            </Card>
          ))}
        </div>
        <div style={{ display: "flex", gap: 10 * s, flex: 1 }}>
          <Card style={{ flex: 1.6, padding: 12 * s, borderRadius: 10 * s }}>
            <div style={{ fontSize: 10 * s, fontWeight: 700, marginBottom: 8 * s }}>Ventas</div>
            <LineChart
              width={300 * s}
              height={100 * s}
              start={start + 14}
              points={[20, 34, 28, 46, 40, 58, 52, 70, 66, 88]}
            />
          </Card>
          <Card style={{ flex: 1, padding: 12 * s, borderRadius: 10 * s }}>
            <div style={{ fontSize: 10 * s, fontWeight: 700, marginBottom: 8 * s }}>Próximos</div>
            {["Martín · 10:30", "Sofía · 11:00", "Lucas · 11:45", "Ana · 12:15"].map((t, i) => (
              <div
                key={t}
                style={{
                  fontSize: 9 * s,
                  padding: `${5 * s}px 0`,
                  borderBottom: `1px solid ${BORDER}`,
                  display: "flex",
                  alignItems: "center",
                  gap: 6 * s,
                  opacity: prog(frame, start + 20 + i * 4, 12),
                }}
              >
                <div style={{ width: 6 * s, height: 6 * s, borderRadius: 6 * s, backgroundColor: i === 0 ? RED : "rgba(255,255,255,0.3)" }} />
                {t}
              </div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
};

/* Generic mobile home screen */
export const MobileDashboard: React.FC<{ start: number; scale: number }> = ({
  start,
  scale: s,
}) => {
  const frame = useCurrentFrame();
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        fontFamily: UI,
        color: WHITE,
        backgroundColor: PANEL,
        padding: `${42 * s}px ${14 * s}px ${14 * s}px`,
        display: "flex",
        flexDirection: "column",
        gap: 10 * s,
      }}
    >
      <div style={{ fontSize: 10 * s, color: MUTED }}>Hoy</div>
      <div style={{ fontSize: 18 * s, fontWeight: 800 }}>Resumen</div>
      <div
        style={{
          borderRadius: 14 * s,
          padding: 12 * s,
          background: `linear-gradient(135deg, ${RED}, #6d000c)`,
          boxShadow: "0 10px 30px rgba(255,30,45,0.35)",
        }}
      >
        <div style={{ fontSize: 9 * s, opacity: 0.85 }}>Ingresos de hoy</div>
        <div style={{ fontSize: 22 * s, fontWeight: 800 }}>
          <CountUp to={96400} start={start + 8} prefix="$ " />
        </div>
      </div>
      <Bars width={150 * s} height={70 * s} start={start + 14} values={[30, 45, 38, 60, 52, 75, 90]} />
      {["Turno confirmado", "Pago recibido", "Stock actualizado"].map((t, i) => (
        <Card
          key={t}
          style={{
            padding: 8 * s,
            borderRadius: 9 * s,
            fontSize: 9 * s,
            display: "flex",
            alignItems: "center",
            gap: 6 * s,
            opacity: prog(frame, start + 22 + i * 5, 12),
          }}
        >
          <div
            style={{
              width: 14 * s,
              height: 14 * s,
              borderRadius: 14 * s,
              backgroundColor: RED,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CheckIcon size={10 * s} />
          </div>
          {t}
        </Card>
      ))}
    </div>
  );
};

export const Glow: React.FC<{ size: number; x: number; y: number; opacity?: number }> = ({
  size,
  x,
  y,
  opacity = 0.5,
}) => (
  <div
    style={{
      position: "absolute",
      left: x - size / 2,
      top: y - size / 2,
      width: size,
      height: size,
      borderRadius: size,
      background: `radial-gradient(circle, rgba(255,30,45,${opacity}) 0%, transparent 70%)`,
      pointerEvents: "none",
    }}
  />
);

export { EASE_OUT };

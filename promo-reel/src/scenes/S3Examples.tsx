import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BORDER, DISPLAY, MUTED, PANEL, RED, UI, WHITE, prog } from "../theme";
import {
  Bars,
  Card,
  CheckIcon,
  CountUp,
  Glow,
  Headline,
  LineChart,
  Phone,
  SceneShell,
  TechBackground,
} from "../ui";

/* ---------------------------- icons ---------------------------- */

const Scissors: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={WHITE} strokeWidth={2.2} strokeLinecap="round">
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12" />
  </svg>
);
const Dumbbell: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={WHITE} strokeWidth={2.2} strokeLinecap="round">
    <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
  </svg>
);
const Store: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={WHITE} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 9l1.5-5h15L21 9M3 9h18M3 9c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3M5 12v8h14v-8M10 20v-5h4v5" />
  </svg>
);

/* ------------------------- phone screens ------------------------ */

const S = 2.2; // phone UI scale (phone width 480 ≈ 218 * 2.2)

const ScreenHeader: React.FC<{ app: string; title: string }> = ({ app, title }) => (
  <div style={{ marginBottom: 10 * S }}>
    <div style={{ display: "flex", alignItems: "center", gap: 6 * S }}>
      <div style={{ width: 14 * S, height: 14 * S, borderRadius: 4 * S, background: `linear-gradient(135deg, ${RED}, #6d000c)` }} />
      <div style={{ fontSize: 9 * S, fontWeight: 700, color: MUTED }}>{app}</div>
    </div>
    <div style={{ fontSize: 17 * S, fontWeight: 800, marginTop: 4 * S }}>{title}</div>
  </div>
);

const Row: React.FC<{ children: React.ReactNode; delay: number; highlight?: boolean }> = ({
  children,
  delay,
  highlight,
}) => {
  const frame = useCurrentFrame();
  const p = prog(frame, delay, 14);
  return (
    <Card
      style={{
        padding: `${7 * S}px ${8 * S}px`,
        borderRadius: 9 * S,
        marginBottom: 6 * S,
        display: "flex",
        alignItems: "center",
        gap: 7 * S,
        fontSize: 8.5 * S,
        opacity: p,
        translate: `${(1 - p) * 40}px 0px`,
        borderColor: highlight ? "rgba(255,30,45,0.6)" : BORDER,
        backgroundColor: highlight ? "rgba(255,30,45,0.12)" : undefined,
      }}
    >
      {children}
    </Card>
  );
};

const Avatar: React.FC<{ letter: string; red?: boolean }> = ({ letter, red }) => (
  <div
    style={{
      width: 20 * S,
      height: 20 * S,
      borderRadius: 20 * S,
      backgroundColor: red ? RED : "rgba(255,255,255,0.12)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontWeight: 800,
      fontSize: 8 * S,
      flexShrink: 0,
    }}
  >
    {letter}
  </div>
);

const Pill: React.FC<{ text: string; tone: "ok" | "warn" | "bad" }> = ({ text, tone }) => (
  <div
    style={{
      marginLeft: "auto",
      fontSize: 7 * S,
      fontWeight: 700,
      padding: `${2.5 * S}px ${6 * S}px`,
      borderRadius: 20 * S,
      color: tone === "ok" ? "#4ade80" : tone === "warn" ? "#fbbf24" : RED,
      backgroundColor:
        tone === "ok" ? "rgba(74,222,128,0.12)" : tone === "warn" ? "rgba(251,191,36,0.12)" : "rgba(255,30,45,0.15)",
      whiteSpace: "nowrap",
    }}
  >
    {text}
  </div>
);

const screenBase: React.CSSProperties = {
  width: "100%",
  height: "100%",
  backgroundColor: PANEL,
  color: WHITE,
  fontFamily: UI,
  padding: `${40 * S}px ${12 * S}px ${12 * S}px`,
};

const BarberScreen: React.FC<{ d: number }> = ({ d }) => (
  <div style={screenBase}>
    <ScreenHeader app="BarberPro" title="Turnos de hoy" />
    <div
      style={{
        borderRadius: 12 * S,
        padding: 10 * S,
        marginBottom: 8 * S,
        background: `linear-gradient(135deg, ${RED}, #6d000c)`,
        boxShadow: "0 10px 30px rgba(255,30,45,0.35)",
      }}
    >
      <div style={{ fontSize: 8 * S, opacity: 0.85 }}>Ingresos de hoy</div>
      <div style={{ fontSize: 20 * S, fontWeight: 800 }}>
        <CountUp to={84500} start={d + 6} prefix="$ " />
      </div>
    </div>
    {[
      ["10:00", "Martín G.", "Corte + barba", "Leo"],
      ["10:45", "Nicolás P.", "Fade clásico", "Tomi"],
      ["11:30", "Julián R.", "Corte", "Leo"],
      ["12:15", "Diego S.", "Barba", "Tomi"],
      ["13:00", "Franco M.", "Corte + lavado", "Leo"],
    ].map(([h, n, s, b], i) => (
      <Row key={h} delay={d + 10 + i * 5} highlight={i === 0}>
        <div style={{ fontWeight: 800, fontSize: 9 * S, width: 30 * S }}>{h}</div>
        <Avatar letter={n[0]} red={i === 0} />
        <div>
          <div style={{ fontWeight: 700 }}>{n}</div>
          <div style={{ color: MUTED, fontSize: 7.5 * S }}>
            {s} · {b}
          </div>
        </div>
        <Pill text={i < 2 ? "Confirmado" : "Reservado"} tone={i < 2 ? "ok" : "warn"} />
      </Row>
    ))}
  </div>
);

const GymScreen: React.FC<{ d: number }> = ({ d }) => (
  <div style={screenBase}>
    <ScreenHeader app="FitControl" title="Alumnos" />
    <div style={{ display: "flex", gap: 6 * S, marginBottom: 8 * S }}>
      {[
        ["Activos", 248],
        ["Al día", 221],
        ["Vencen", 27],
      ].map(([l, v], i) => (
        <Card key={l} style={{ flex: 1, padding: 7 * S, borderRadius: 9 * S, borderColor: i === 2 ? "rgba(255,30,45,0.5)" : BORDER }}>
          <div style={{ fontSize: 7 * S, color: MUTED }}>{l}</div>
          <div style={{ fontSize: 15 * S, fontWeight: 800, color: i === 2 ? RED : WHITE }}>
            <CountUp to={v as number} start={d + 6} dur={30} />
          </div>
        </Card>
      ))}
    </div>
    {[
      ["Camila R.", "Plan Full · Musculación", "Al día", "ok"],
      ["Tomás B.", "Plan 3x semana · Crossfit", "Vence en 3 días", "warn"],
      ["Lucía F.", "Plan Full · Funcional", "Al día", "ok"],
      ["Matías L.", "Plan Libre · Musculación", "Cuota vencida", "bad"],
      ["Sofía V.", "Plan 2x semana · Yoga", "Al día", "ok"],
    ].map(([n, p, st, tone], i) => (
      <Row key={n} delay={d + 10 + i * 5} highlight={tone === "bad"}>
        <Avatar letter={n[0]} red={tone === "bad"} />
        <div>
          <div style={{ fontWeight: 700 }}>{n}</div>
          <div style={{ color: MUTED, fontSize: 7 * S }}>{p}</div>
        </div>
        <Pill text={st} tone={tone as "ok" | "warn" | "bad"} />
      </Row>
    ))}
  </div>
);

const StoreScreen: React.FC<{ d: number }> = ({ d }) => (
  <div style={screenBase}>
    <ScreenHeader app="TiendaSmart" title="Ventas y stock" />
    <Card style={{ padding: 9 * S, borderRadius: 11 * S, marginBottom: 8 * S }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 8 * S }}>
        <span style={{ color: MUTED }}>Ventas de la semana</span>
        <span style={{ color: "#4ade80", fontWeight: 700 }}>▲ 23%</span>
      </div>
      <div style={{ fontSize: 18 * S, fontWeight: 800, margin: `${2 * S}px 0 ${6 * S}px` }}>
        <CountUp to={1284900} start={d + 6} prefix="$ " />
      </div>
      <Bars width={170 * S} height={48 * S} start={d + 10} values={[40, 52, 47, 63, 58, 80, 96]} />
    </Card>
    {[
      ["Remera básica", "Stock: 48 u.", "ok", "OK"],
      ["Zapatilla urbana", "Stock: 3 u.", "bad", "Stock bajo"],
      ["Gorra negra", "Stock: 21 u.", "ok", "OK"],
    ].map(([n, s, tone, label], i) => (
      <Row key={n} delay={d + 18 + i * 5} highlight={tone === "bad"}>
        <div>
          <div style={{ fontWeight: 700 }}>{n}</div>
          <div style={{ color: MUTED, fontSize: 7 * S }}>{s}</div>
        </div>
        <Pill text={label} tone={tone as "ok" | "bad"} />
      </Row>
    ))}
    <Row delay={d + 36} highlight>
      <div
        style={{
          width: 18 * S,
          height: 18 * S,
          borderRadius: 6 * S,
          background: `linear-gradient(135deg, ${RED}, #6d000c)`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 900,
          fontSize: 7 * S,
          flexShrink: 0,
        }}
      >
        IA
      </div>
      <div style={{ fontSize: 7.5 * S, lineHeight: 1.3 }}>
        Pedido automático a proveedor generado para “Zapatilla urbana”.
      </div>
    </Row>
  </div>
);

/* --------------------------- category --------------------------- */

type CategoryProps = {
  duration: number;
  index: string;
  title: string;
  icon: React.ReactNode;
  features: string[];
  tagline: string;
  screen: React.ReactNode;
  chartBg?: boolean;
  subtitle?: string;
};

const FeatureCard: React.FC<{ text: string; i: number; frame: number }> = ({ text, i, frame }) => {
  const left = i % 2 === 0;
  const p = prog(frame, 22 + i * 11, 18);
  const top = 600 + i * 165;
  const bob = Math.sin((frame + i * 20) / 18) * 6;
  return (
    <div
      style={{
        position: "absolute",
        top: top + bob,
        left: left ? 56 : undefined,
        right: left ? undefined : 56,
        maxWidth: 560,
        display: "flex",
        alignItems: "center",
        gap: 20,
        padding: "22px 30px 22px 22px",
        borderRadius: 26,
        background: "rgba(18,18,22,0.82)",
        backdropFilter: "blur(14px)",
        border: "1.5px solid rgba(255,255,255,0.12)",
        boxShadow: "0 25px 60px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,30,45,0.15)",
        opacity: p,
        translate: `${(1 - p) * (left ? -120 : 120)}px 0px`,
        scale: `${interpolate(p, [0, 1], [0.85, 1])}`,
        fontFamily: UI,
        fontWeight: 700,
        fontSize: 40,
        color: WHITE,
        zIndex: 5,
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 56,
          backgroundColor: RED,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: `0 0 26px ${RED}`,
          flexShrink: 0,
        }}
      >
        <CheckIcon size={34} />
      </div>
      <span style={{ lineHeight: 1.12 }}>{text}</span>
    </div>
  );
};

const Category: React.FC<CategoryProps> = ({ duration, index, title, icon, features, tagline, screen, chartBg, subtitle }) => {
  const frame = useCurrentFrame();
  const phoneP = prog(frame, 4, 30);
  const tp = prog(frame, 2, 18);
  return (
    <SceneShell duration={duration} inFrames={8} outFrames={8}>
      <TechBackground glowY={55} glowStrength={0.38} />
      <Glow size={900} x={540} y={1000} opacity={0.4} />
      {chartBg ? (
        <div style={{ position: "absolute", left: 0, top: 1150, opacity: 0.25 }}>
          <LineChart width={1080} height={300} start={0} dur={90} points={[10, 22, 18, 30, 27, 42, 38, 55, 60, 80]} />
        </div>
      ) : null}
      {/* header */}
      <div
        style={{
          position: "absolute",
          top: 150,
          left: 0,
          right: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 18,
          opacity: tp,
          translate: `0px ${(1 - tp) * -30}px`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 84,
              height: 84,
              borderRadius: 24,
              background: `linear-gradient(135deg, ${RED}, #6d000c)`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: `0 0 40px rgba(255,30,45,0.6)`,
            }}
          >
            {icon}
          </div>
          <div style={{ fontFamily: UI, fontSize: 34, fontWeight: 700, color: MUTED, letterSpacing: "0.2em" }}>
            {index} / 03
          </div>
        </div>
        <div
          style={{
            fontFamily: DISPLAY,
            fontWeight: 900,
            fontSize: 112,
            color: WHITE,
            letterSpacing: "0.02em",
            lineHeight: 1,
          }}
        >
          {title}
        </div>
        {subtitle ? (
          <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 44, color: RED, letterSpacing: "0.12em", marginTop: -6 }}>
            {subtitle}
          </div>
        ) : null}
        <div
          style={{
            height: 8,
            borderRadius: 8,
            width: interpolate(prog(frame, 8, 24), [0, 1], [0, 260]),
            backgroundColor: RED,
            boxShadow: `0 0 20px ${RED}`,
          }}
        />
      </div>
      {/* phone */}
      <div
        style={{
          position: "absolute",
          left: 540 - 240,
          top: 480,
          opacity: phoneP,
          translate: `0px ${(1 - phoneP) * 400}px`,
          rotate: `${interpolate(phoneP, [0, 1], [-8, 0])}deg`,
        }}
      >
        <Phone width={480}>{screen}</Phone>
      </div>
      {/* feature cards */}
      {features.map((f, i) => (
        <FeatureCard key={f} text={f} i={i} frame={frame} />
      ))}
      {/* bottom fade + tagline */}
      <AbsoluteFill
        style={{
          background: "linear-gradient(0deg, rgba(0,0,0,0.97) 0%, rgba(0,0,0,0.85) 16%, transparent 32%)",
        }}
      />
      <AbsoluteFill style={{ justifyContent: "flex-end", padding: "0 80px 170px" }}>
        <Headline text={tagline} start={70} size={78} weight={900} stagger={3} />
      </AbsoluteFill>
    </SceneShell>
  );
};

export const S3Barber: React.FC<{ duration: number }> = ({ duration }) => (
  <Category
    duration={duration}
    index="01"
    title="BARBERÍAS"
    icon={<Scissors s={50} />}
    features={["Registro de clientes", "Turnos y reservas", "Historial de servicios", "Control de ingresos", "Gestión de empleados"]}
    tagline={"Tu barbería, *organizada*\nen un solo lugar."}
    screen={<BarberScreen d={14} />}
  />
);

export const S3Gym: React.FC<{ duration: number }> = ({ duration }) => (
  <Category
    duration={duration}
    index="02"
    title="GIMNASIOS"
    icon={<Dumbbell s={52} />}
    features={["Registro de alumnos", "Seguimiento de cuotas", "Control de pagos", "Rutinas y seguimiento", "Gestión de membresías"]}
    tagline={"Tu gimnasio,\nbajo *control.*"}
    screen={<GymScreen d={14} />}
  />
);

export const S3Store: React.FC<{ duration: number }> = ({ duration }) => (
  <Category
    duration={duration}
    index="03"
    title="COMERCIOS"
    subtitle="Y EMPRENDIMIENTOS"
    icon={<Store s={50} />}
    features={["Control de stock", "Ventas y estadísticas", "Ingresos y egresos", "Gestión de clientes", "Automatizaciones con IA"]}
    tagline={"Tu comercio,\nmás *inteligente.*"}
    screen={<StoreScreen d={14} />}
    chartBg
  />
);

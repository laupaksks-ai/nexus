import React from "react";
import { AbsoluteFill, interpolate, random, useCurrentFrame } from "remotion";
import { CLAMP, EASE_IN, HAND, RED, prog } from "../theme";
import { Headline, SceneShell, TechBackground } from "../ui";

const NOTES = [
  "¿Quién pagó?",
  "Turno 15hs ??",
  "Falta stock",
  "Caja no cierra",
  "Llamar a Juan",
  "Deuda $$$",
  "¿Cuota marzo?",
  "Pedido URGENTE",
  "Revisar cuentas",
  "Vence hoy!!",
];

const depthOf = (i: number) => 0.45 + random(`paper-${i}-d`) * 0.9;
const PAPERS = new Array(16).fill(0).map((_, i) => i);

/** A sheet of paper / sticky note that tumbles across the frame. */
const Paper: React.FC<{ i: number; frame: number; duration: number }> = ({ i, frame, duration }) => {
  const r = (k: string) => random(`paper-${i}-${k}`);
  const depth = depthOf(i); // parallax depth
  const isNote = i % 3 === 0;
  const w = (isNote ? 230 : 300) * depth;
  const h = (isNote ? 230 : 390) * depth;
  const x0 = depth >= 1.1 ? (r("x") < 0.5 ? -120 : 820) + r("x2") * 120 : r("x") * 1180 - 50;
  const y0 = r("y") * 1500 - 250;
  const vx = (r("vx") - 0.5) * 2.4 * depth;
  const vy = (0.6 + r("vy") * 1.6) * depth;
  const rot0 = (r("r") - 0.5) * 60;
  const vr = (r("vr") - 0.5) * 1.6;

  // At the end everything gets sucked to the centre.
  const suck = interpolate(frame, [duration - 30, duration - 6], [0, 1], { ...CLAMP, easing: EASE_IN });
  const fx = x0 + vx * frame;
  const fy = y0 + vy * frame;
  const x = interpolate(suck, [0, 1], [fx, 540 - w / 2]);
  const y = interpolate(suck, [0, 1], [fy, 1100 - h / 2]);
  const appear = prog(frame, r("a") * 18, 14);
  const blur = Math.abs(depth - 0.85) * 7 + suck * 10;
  const note = NOTES[i % NOTES.length];

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: w,
        height: h,
        rotate: `${rot0 + vr * frame + suck * 200}deg`,
        scale: `${appear * (1 - suck * 0.9)}`,
        opacity: appear * (1 - suck),
        filter: `blur(${blur}px) brightness(${0.55 + depth * 0.4})`,
        backgroundColor: isNote ? (i % 2 ? "#f3e7c9" : "#ffd5d5") : "#e9e7e2",
        boxShadow: "0 20px 50px rgba(0,0,0,0.7)",
        borderRadius: 4,
        padding: 22 * depth,
        overflow: "hidden",
        zIndex: Math.round(depth * 10),
      }}
    >
      {isNote ? (
        <div
          style={{
            fontFamily: HAND,
            fontWeight: 700,
            fontSize: 54 * depth,
            lineHeight: 1.05,
            color: i % 2 ? "#2b2b2b" : "#b3001b",
          }}
        >
          {note}
        </div>
      ) : (
        <>
          <div style={{ fontFamily: HAND, fontWeight: 700, fontSize: 40 * depth, color: "#333" }}>
            {note}
          </div>
          {new Array(9).fill(0).map((_, k) => (
            <div
              key={k}
              style={{
                height: 7 * depth,
                marginTop: 18 * depth,
                width: `${50 + random(`l${i}-${k}`) * 45}%`,
                backgroundColor: k === 4 ? "rgba(200,0,20,0.55)" : "rgba(0,0,0,0.22)",
                borderRadius: 4,
              }}
            />
          ))}
        </>
      )}
    </div>
  );
};

/** Stylised silhouette of an overwhelmed shop owner at a desk. */
const Merchant: React.FC<{ frame: number }> = ({ frame }) => {
  const breathe = Math.sin(frame / 9) * 4;
  const shake = frame > 90 ? Math.sin(frame * 2.3) * 2 : 0;
  return (
    <svg
      width={1080}
      height={1000}
      viewBox="0 0 1080 1000"
      style={{ position: "absolute", left: 0, bottom: 0, translate: `${shake}px 0px`, scale: "1.18", transformOrigin: "50% 100%" }}
    >
      <defs>
        <radialGradient id="lamp" cx="50%" cy="0%" r="90%">
          <stop offset="0%" stopColor="rgba(255,240,220,0.35)" />
          <stop offset="100%" stopColor="rgba(255,240,220,0)" />
        </radialGradient>
        <linearGradient id="rim" x1="1" x2="0" y1="0" y2="0">
          <stop offset="0%" stopColor={RED} stopOpacity={0.9} />
          <stop offset="40%" stopColor={RED} stopOpacity={0} />
        </linearGradient>
        <linearGradient id="desk" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#1d1d22" />
          <stop offset="100%" stopColor="#050505" />
        </linearGradient>
      </defs>
      {/* lamp cone */}
      <polygon points="540,0 180,720 900,720" fill="url(#lamp)" opacity={0.9 + Math.sin(frame / 3) * 0.05} />
      {/* body */}
      <g transform={`translate(0 ${breathe})`}>
        <path
          d="M300 1000 C 300 760, 380 640, 540 630 C 700 640, 780 760, 780 1000 Z"
          fill="#0c0c0f"
        />
        <path
          d="M300 1000 C 300 760, 380 640, 540 630 C 700 640, 780 760, 780 1000 Z"
          fill="url(#rim)"
          opacity={0.8}
        />
        {/* head bowed */}
        <ellipse cx={540} cy={545} rx={92} ry={108} fill="#0e0e12" />
        <ellipse cx={540} cy={545} rx={92} ry={108} fill="url(#rim)" opacity={1} />
        {/* arms up to head */}
        <path
          d="M360 760 C 370 640, 410 560, 455 520 L 480 560 C 450 600, 425 680, 420 770 Z"
          fill="#111116"
        />
        <path
          d="M720 760 C 710 640, 670 560, 625 520 L 600 560 C 630 600, 655 680, 660 770 Z"
          fill="#111116"
        />
        <path
          d="M720 760 C 710 640, 670 560, 625 520 L 600 560 C 630 600, 655 680, 660 770 Z"
          fill="url(#rim)"
          opacity={0.8}
        />
        {/* hands on head */}
        <ellipse cx={462} cy={512} rx={38} ry={30} fill="#15151b" />
        <ellipse cx={618} cy={512} rx={38} ry={30} fill="#15151b" />
      </g>
      {/* desk */}
      <rect x={0} y={800} width={1080} height={200} fill="url(#desk)" />
      <rect x={0} y={798} width={1080} height={3} fill={RED} opacity={0.35} />
      {/* paper stacks */}
      {[120, 780].map((x, s) =>
        new Array(7).fill(0).map((_, k) => (
          <rect
            key={`${s}-${k}`}
            x={x + (random(`st${s}${k}`) - 0.5) * 24}
            y={790 - k * 16}
            width={180}
            height={14}
            rx={2}
            fill={k % 2 ? "#cfcac0" : "#e8e4dc"}
            opacity={0.55}
            transform={`rotate(${(random(`sr${s}${k}`) - 0.5) * 8} ${x + 90} ${790 - k * 16})`}
          />
        )),
      )}
    </svg>
  );
};

export const S1Problem: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const push = interpolate(frame, [0, duration], [1, 1.1], CLAMP);
  const flicker = frame % 37 < 2 ? 0.75 : 1;
  return (
    <SceneShell duration={duration} inFrames={6}>
      <TechBackground glowX={80} glowY={70} glowStrength={0.28} grid={false} particles={0} />
      <AbsoluteFill
        style={{
          scale: `${push}`,
          opacity: flicker,
          maskImage: "linear-gradient(180deg, transparent 0%, transparent 28%, black 42%)",
          WebkitMaskImage: "linear-gradient(180deg, transparent 0%, transparent 28%, black 42%)",
        }}
      >
        {PAPERS.filter((i) => depthOf(i) < 1.1).map((i) => (
          <Paper key={i} i={i} frame={frame} duration={duration} />
        ))}
        <Merchant frame={frame} />
        {PAPERS.filter((i) => depthOf(i) >= 1.1).map((i) => (
          <Paper key={i} i={i} frame={frame} duration={duration} />
        ))}
      </AbsoluteFill>
      {/* top gradient for legibility */}
      <AbsoluteFill
        style={{
          background: "linear-gradient(180deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.7) 26%, transparent 42%)",
        }}
      />
      <AbsoluteFill style={{ padding: "190px 80px 0", zIndex: 20 }}>
        <Headline
          text={"¿Todavía\ngestionás\ntu negocio\nde forma\n*complicada?*"}
          start={6}
          size={88}
          lineHeight={1.0}
          weight={900}
          stagger={3}
        />
      </AbsoluteFill>
    </SceneShell>
  );
};

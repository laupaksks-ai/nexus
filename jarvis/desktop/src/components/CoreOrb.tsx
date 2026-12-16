// Núcleo visual de JARVIS: anillos holográficos en canvas que reaccionan al estado.
// Se detiene cuando la ventana está oculta y respeta "reducir movimiento".
import { useEffect, useRef } from "react";
import type { CoreState } from "../lib/protocol";

export type OrbMode = CoreState | "offline" | "listening" | "speaking";

interface Palette {
  core: string;
  ring: string;
  glow: string;
  speed: number;
  pulse: number;
}

const PALETTES: Record<OrbMode, Palette> = {
  idle: { core: "#7fe3ff", ring: "#2fb8ff", glow: "rgba(47,184,255,0.35)", speed: 0.25, pulse: 0.6 },
  thinking: { core: "#b8f1ff", ring: "#4cc9ff", glow: "rgba(76,201,255,0.55)", speed: 1.1, pulse: 2.4 },
  acting: { core: "#d4fbff", ring: "#5ee6ff", glow: "rgba(94,230,255,0.6)", speed: 1.6, pulse: 3.2 },
  waiting_confirmation: { core: "#ffe0a3", ring: "#ffb547", glow: "rgba(255,181,71,0.45)", speed: 0.5, pulse: 1.6 },
  listening: { core: "#a8ffef", ring: "#3fe0d0", glow: "rgba(63,224,208,0.45)", speed: 0.7, pulse: 3.6 },
  speaking: { core: "#c9f4ff", ring: "#6fd2ff", glow: "rgba(111,210,255,0.55)", speed: 0.9, pulse: 5.2 },
  offline: { core: "#5b6b7a", ring: "#34404c", glow: "rgba(52,64,76,0.25)", speed: 0.06, pulse: 0.2 },
};

export function CoreOrb({ mode, size = 360 }: { mode: OrbMode; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = performance.now();
    let t = 0;
    let speed = PALETTES[modeRef.current].speed;
    const c = size / 2;

    const draw = (now: number) => {
      const p = PALETTES[modeRef.current];
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      speed += (p.speed - speed) * Math.min(1, dt * 3); // transiciones suaves entre estados
      t += dt * (reduce ? 0.15 : 1) * speed;
      const pulse = 0.5 + 0.5 * Math.sin(now / 1000 * p.pulse * (reduce ? 0.2 : 1));

      ctx.clearRect(0, 0, size, size);

      // Halo
      const halo = ctx.createRadialGradient(c, c, size * 0.05, c, c, size * 0.5);
      halo.addColorStop(0, p.glow);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, size, size);

      ctx.lineCap = "round";
      // Anillo exterior de marcas
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(t * 0.15);
      for (let i = 0; i < 120; i++) {
        const a = (i / 120) * Math.PI * 2;
        const long = i % 10 === 0;
        const r1 = size * 0.46;
        const r2 = r1 - (long ? size * 0.03 : size * 0.012);
        ctx.strokeStyle = long ? p.ring : `${p.ring}66`;
        ctx.lineWidth = long ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
        ctx.stroke();
      }
      ctx.restore();

      // Arcos segmentados que giran en sentidos opuestos
      const arcs: [number, number, number, number, number][] = [
        // radio, grosor, segmentos, hueco, velocidad
        [0.39, 3, 3, 0.5, 0.6],
        [0.34, 1.5, 6, 0.25, -1.0],
        [0.29, 6, 4, 0.9, 1.4],
        [0.235, 1.2, 24, 0.12, -0.5],
      ];
      for (const [rr, w, segs, gap, sp] of arcs) {
        const r = size * rr;
        const span = (Math.PI * 2) / segs;
        ctx.lineWidth = w;
        ctx.strokeStyle = p.ring;
        ctx.shadowColor = p.ring;
        ctx.shadowBlur = 8;
        for (let s = 0; s < segs; s++) {
          const start = s * span + t * sp;
          ctx.beginPath();
          ctx.arc(c, c, r, start, start + span * (1 - gap));
          ctx.stroke();
        }
      }
      ctx.shadowBlur = 0;

      // Anillo de energía que respira
      ctx.strokeStyle = p.core;
      ctx.globalAlpha = 0.35 + 0.4 * pulse;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c, c, size * (0.17 + 0.012 * pulse), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Núcleo
      const core = ctx.createRadialGradient(c, c, 0, c, c, size * 0.15);
      core.addColorStop(0, "#ffffff");
      core.addColorStop(0.25, p.core);
      core.addColorStop(0.7, `${p.ring}55`);
      core.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(c, c, size * (0.13 + 0.015 * pulse), 0, Math.PI * 2);
      ctx.fill();

      // Triángulo interior (reactor)
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(-t * 0.3);
      ctx.strokeStyle = `${p.core}aa`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 - Math.PI / 2;
        const r = size * 0.085;
        if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      raf = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    };
    raf = requestAnimationFrame(draw);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      className="core-orb"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Núcleo de JARVIS: ${mode}`}
    />
  );
}

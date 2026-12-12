// Deterministic phone UI painted into a canvas each frame (used as an emissive
// texture on the 3D screen). Everything is a function of `frame`.

export interface ScreenPaint {
  frame: number;
  fps: number;
  brand: string;
  product?: string;
  accent: string;
  font: string;
  on: number; // 0..1 power-on
}

const hexToRgb = (hex: string) => {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};

export const paintScreen = (ctx: CanvasRenderingContext2D, w: number, h: number, p: ScreenPaint) => {
  const [r, g, b] = hexToRgb(p.accent);
  const t = p.frame / p.fps;
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  if (p.on <= 0.001) {
    ctx.restore();
    return;
  }
  ctx.globalAlpha = Math.min(1, p.on * 1.1);

  // Wallpaper: deep black with a slow red aurora and orbiting light ribbons.
  const grd = ctx.createRadialGradient(w * 0.5, h * 0.62, 10, w * 0.5, h * 0.62, h * 0.7);
  grd.addColorStop(0, `rgba(${r},${g},${b},0.85)`);
  grd.addColorStop(0.35, `rgba(${Math.round(r * 0.45)},${Math.round(g * 0.2)},${Math.round(b * 0.2)},0.75)`);
  grd.addColorStop(1, "rgba(0,0,0,1)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 7; i++) {
    const phase = t * (0.35 + i * 0.05) + i * 0.9;
    ctx.beginPath();
    for (let x = -20; x <= w + 20; x += 16) {
      const y = h * 0.6 + Math.sin(x / w * Math.PI * 2 + phase) * h * (0.04 + i * 0.012) + Math.cos(phase * 0.7 + i) * 40;
      if (x === -20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i % 3 === 0 ? `rgba(255,255,255,${0.16 - i * 0.012})` : `rgba(${r},${g},${b},${0.42 - i * 0.04})`;
    ctx.lineWidth = 6 - i * 0.6;
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";

  // Status bar.
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = `600 ${Math.round(w * 0.042)}px ${p.font}`;
  ctx.textBaseline = "middle";
  ctx.fillText("10:24", w * 0.09, h * 0.035);
  ctx.textAlign = "right";
  ctx.fillText("5G  ▮▮▮", w * 0.91, h * 0.035);
  ctx.textAlign = "left";

  // Clock + brand lockup.
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff";
  ctx.font = `300 ${Math.round(w * 0.27)}px ${p.font}`;
  ctx.fillText("10:24", w / 2, h * 0.2);
  ctx.font = `500 ${Math.round(w * 0.05)}px ${p.font}`;
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.fillText("VIERNES 12 DE DICIEMBRE", w / 2, h * 0.29);

  ctx.font = `700 ${Math.round(w * 0.1)}px ${p.font}`;
  ctx.fillStyle = "#fff";
  ctx.fillText(p.brand.toUpperCase(), w / 2, h * 0.86);
  if (p.product) {
    ctx.font = `500 ${Math.round(w * 0.045)}px ${p.font}`;
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillText(p.product.toUpperCase(), w / 2, h * 0.9);
  }
  ctx.textAlign = "left";

  // Power-on flash.
  if (p.on < 1) {
    ctx.globalAlpha = (1 - p.on) * 0.6;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
};

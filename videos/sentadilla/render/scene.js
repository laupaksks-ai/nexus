// Sentadilla libre — escena procedural (canvas 2D + proyección 3D).
// Lienzo lógico 1080x1920 (9:16), supermuestreado x2 => 2160x3840 (4K vertical).
'use strict';
const W = 1080, H = 1920, FPS = 30, DUR = 58, TOTAL = DUR * FPS;
const SS = 2;
const cv = document.getElementById('c');
cv.width = W * SS; cv.height = H * SS;
const ctx = cv.getContext('2d');
const D2R = Math.PI / 180;

// ---------- utilidades ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ramp = (t, a, b) => clamp((t - a) / (b - a));
const eio = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const eo = t => 1 - Math.pow(1 - t, 3);
const eoBack = t => { const c1 = 2.2, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const sstep = t => t * t * (3 - 2 * t);
const win = (t, a, b, fi = 0.25, fo = 0.25) => Math.min(ramp(t, a, a + fi), 1 - ramp(t, b - fo, b));
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const vlerp = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Hermite con tangentes tipo Catmull-Rom sobre claves [[t, v], ...]
function spline(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0; while (keys[i + 1][0] < t) i++;
  const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
  const m = j => (j <= 0 || j >= n - 1) ? 0 : (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0]);
  const h = t1 - t0, u = (t - t0) / h;
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
  return h00 * v0 + h10 * h * m(i) + h01 * v1 + h11 * h * m(i + 1);
}
// claves con easing in-out entre cada par (para poses)
function seg(keys, t, ease = eio) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) return lerp(v0, v1, ease(clamp((t - t0) / (t1 - t0))));
  }
  return keys[keys.length - 1][1];
}

// ---------- colores ----------
const RED = '#ff2436', RED2 = '#c3101f', GREEN = '#2ef07a', WHITE = '#f4f4f6';

// ---------- biomecánica ----------
// Atleta ~1,80 m. Ejes: x = adelante, y = arriba, z = izquierda del atleta.
const L = { shin: 0.43, thigh: 0.45, trunk: 0.5, ua: 0.29, fa: 0.27 };
function ik2(A, C, l1, l2, P) {
  const AC = sub(C, A);
  let d = clamp(len(AC), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const dir = norm(AC);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const AP = sub(P, A);
  const pd = norm(sub(AP, mul(dir, dot(AP, dir))));
  return add(add(A, mul(dir, a)), mul(pd, hh));
}

function solvePose(p) {
  const s = p.s || 0, h = p.h || 0, v = p.v || 0, k = p.k || 0;
  const sw = p.stance ?? 1, breath = p.breath || 0, grip = p.grip ?? 1, time = p.time || 0;
  const ankZ = lerp(0.1, 0.17, sw), toe = lerp(6, 22, sw) * D2R;
  const a = (33 * s + 12 * h * s) * D2R;        // inclinación de la tibia (dorsiflexión)
  const th = 97 * s * D2R;                       // ángulo del muslo desde la vertical
  const ankleY = 0.085 + 0.075 * h * Math.min(1, s * 1.5);
  const ankleX = 0.035 * h * Math.min(1, s * 1.5);
  const kneeF = L.shin * Math.sin(a), kneeUp = L.shin * Math.cos(a);
  const kneeX = ankleX + kneeF * Math.cos(toe);
  const hipX = kneeX - L.thigh * Math.sin(th) + 0.03 * (1 - s);
  const hipY = ankleY + kneeUp + L.thigh * Math.cos(th);
  const J = { side: {} };
  for (const sd of [1, -1]) {
    const dir = [Math.cos(toe), 0, sd * Math.sin(toe)];
    const ank = [ankleX, ankleY, sd * ankZ];
    const val = v * 0.12 * Math.min(1, s * 1.6);
    const knee = [kneeX, ankleY + kneeUp, sd * (ankZ + kneeF * Math.sin(toe)) - sd * val];
    const heelLift = 0.1 * h * Math.min(1, s * 1.5);
    const heel = [ank[0] - dir[0] * 0.06, 0.04 + heelLift, ank[2] - dir[2] * 0.06];
    const toeP = [ank[0] + dir[0] * 0.17 - (h ? 0.02 * h : 0), 0.035, ank[2] + dir[2] * 0.17];
    const hip = [hipX, hipY, sd * 0.1];
    J.side[sd] = { ank, knee, heel, toe: toeP, hip, dir };
  }
  const pelvis = [hipX, hipY + 0.07, 0];
  // tronco: barra sobre el medio pie
  const midX = 0.03 + 0.06 * k * s;
  const barBack = 0.07, barUp = 0.02;
  const fbar = t => pelvis[0] + (L.trunk + barUp) * Math.sin(t) - barBack * Math.cos(t) - midX;
  let lo = -0.3, hi = 1.3;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (fbar(m) > 0) hi = m; else lo = m; }
  let theta = (lo + hi) / 2 + k * 20 * D2R * Math.min(1, s * 1.4);
  const wob = k * Math.sin(time * 8.5) * 5 * D2R * Math.min(1, s * 1.5);
  const u = norm([Math.sin(theta), Math.cos(theta), Math.sin(wob)]);
  const n = norm([Math.cos(theta), -Math.sin(theta), 0]);
  const shoulderC = add(pelvis, mul(u, L.trunk));
  // columna: curva natural (neutra) o redondeada (error)
  const mid = add(add(pelvis, mul(u, L.trunk * 0.48)), mul(n, -(0.012 + 0.075 * k * Math.min(1, s * 1.4))));
  const bar = add(add(shoulderC, mul(u, barUp)), mul(n, -barBack));
  const headAng = theta * 0.55 - 4 * D2R;
  const hu = [Math.sin(headAng), Math.cos(headAng), u[2]];
  const neck = add(shoulderC, mul(u, 0.05));
  const head = add(add(neck, mul(hu, 0.15)), mul(n, 0.015));
  J.pelvis = pelvis; J.mid = mid; J.shoulderC = shoulderC; J.bar = bar; J.neck = neck; J.head = head;
  J.u = u; J.n = n; J.theta = theta; J.breath = breath;
  for (const sd of [1, -1]) {
    const sh = add(shoulderC, [0, -0.02, sd * 0.19]);
    const handT = add(bar, [0, -0.012, sd * 0.43]);
    const hand = vlerp(add(handT, [0.05, -0.18, -sd * 0.05]), handT, grip);
    const pole = add(add(sh, mul(n, -0.25)), mul(u, -0.35));
    const elbow = ik2(sh, hand, L.ua, L.fa, pole);
    Object.assign(J.side[sd], { sh, hand, elbow });
  }
  return J;
}

// ---------- cámara ----------
let CAM = null;
function setCam(c) {
  const yaw = c.yaw * D2R, pitch = c.pitch * D2R;
  const pos = add(c.target, mul([Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], c.dist));
  const f = norm(sub(c.target, pos));
  let r = norm(cross(f, [0, 1, 0]));
  let up = cross(r, f);
  const roll = (c.roll || 0) * D2R;
  if (roll) { const cr = Math.cos(roll), sr = Math.sin(roll); const r2 = add(mul(r, cr), mul(up, sr)); up = add(mul(up, cr), mul(r, -sr)); r = r2; }
  const focal = H / (2 * Math.tan((c.fov || 34) * D2R / 2));
  CAM = { pos, f, r, up, focal, cx: W / 2 + (c.ox || 0), cy: H * (c.cyf ?? 0.5) };
}
function P(p) {
  const d = sub(p, CAM.pos);
  const z = Math.max(0.05, dot(d, CAM.f));
  const sc = CAM.focal / z;
  return { x: CAM.cx + dot(d, CAM.r) * sc, y: CAM.cy - dot(d, CAM.up) * sc, z, sc };
}

// ---------- recursos pre-generados ----------
const grain = document.createElement('canvas'); grain.width = grain.height = 512;
{
  const g = grain.getContext('2d'); const id = g.createImageData(512, 512); const R = rng(7);
  for (let i = 0; i < id.data.length; i += 4) { const v = 128 + (R() - 0.5) * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
  g.putImageData(id, 0, 0);
}
const dust = []; { const R = rng(11); for (let i = 0; i < 160; i++) dust.push({ x: R(), y: R(), z: R(), s: R(), p: R() * 6.28 }); }
const bokeh = []; { const R = rng(23); for (let i = 0; i < 26; i++) bokeh.push({ x: R(), y: R() * 0.55, r: 18 + R() * 60, red: R() < 0.55, a: 0.05 + R() * 0.12, p: R() }); }
const racks = []; { const R = rng(5); let x = 0; while (x < 4000) { x += 120 + R() * 260; racks.push({ x, w: 14 + R() * 22, h: 0.45 + R() * 0.25, kind: R() }); } }

// ---------- dibujo del fondo ----------
function drawBackground(t, env) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, env.dark ? '#050304' : '#0b0507');
  g.addColorStop(0.45, env.dark ? '#030303' : '#08080a');
  g.addColorStop(1, '#020202');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // halo rojo superior
  const rg = ctx.createRadialGradient(W * 0.5, -100, 50, W * 0.5, -100, 1300);
  rg.addColorStop(0, `rgba(255,30,45,${env.redGlow})`); rg.addColorStop(1, 'rgba(255,30,45,0)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  // siluetas del gimnasio (paralaje con el yaw de la cámara)
  const shift = (env.yaw * 9 + t * 6) % 4000;
  ctx.save();
  const horizon = H * env.horizon;
  for (const r of racks) {
    const x = ((r.x - shift) % 4000 + 4000) % 4000 - 400;
    if (x < -100 || x > W + 100) continue;
    const top = horizon - r.h * 900;
    ctx.fillStyle = 'rgba(28,24,26,0.85)';
    ctx.fillRect(x, top, r.w, horizon - top);
    if (r.kind < 0.5) { ctx.fillRect(x - 40, top + 120, 80 + r.w, 10); ctx.fillRect(x - 40, top + 300, 80 + r.w, 10); }
    ctx.fillStyle = 'rgba(255,40,50,0.35)';
    ctx.fillRect(x, top, r.w, 3);
  }
  ctx.restore();
  // haces de luz volumétricos
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const cx = W * (0.2 + i * 0.3) + Math.sin(t * 0.3 + i) * 30 - env.yaw * 1.5;
    const fl = 0.85 + 0.15 * Math.sin(t * 7 + i * 3) * Math.sin(t * 2.3 + i);
    const a = env.beam * fl * (i === 1 ? 1.2 : 0.7);
    const bg = ctx.createLinearGradient(0, 0, 0, H * 0.95);
    bg.addColorStop(0, `rgba(255,${i === 1 ? 235 : 60},${i === 1 ? 225 : 70},${a})`);
    bg.addColorStop(1, 'rgba(255,40,50,0)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.moveTo(cx - 30, 0); ctx.lineTo(cx + 30, 0); ctx.lineTo(cx + 330, H * 0.95); ctx.lineTo(cx - 330, H * 0.95); ctx.fill();
  }
  // bokeh
  for (const b of bokeh) {
    const x = ((b.x * W * 1.6 - env.yaw * 4 - t * 4) % (W * 1.6) + W * 1.6) % (W * 1.6) - W * 0.3;
    const y = b.y * H;
    const a = b.a * env.bokeh * (0.7 + 0.3 * Math.sin(t * 1.5 + b.p * 6));
    const gg = ctx.createRadialGradient(x, y, 0, x, y, b.r);
    gg.addColorStop(0, b.red ? `rgba(255,40,55,${a})` : `rgba(255,240,230,${a * 0.7})`);
    gg.addColorStop(0.7, b.red ? `rgba(255,40,55,${a * 0.6})` : `rgba(255,240,230,${a * 0.4})`);
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(x, y, b.r, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}

function drawFloor(t, env) {
  // plataforma
  const S = 1.35, cx = 0.03;
  const corners = [[cx - S, 0, -S], [cx + S, 0, -S], [cx + S, 0, S], [cx - S, 0, S]].map(P);
  ctx.save();
  const fg = ctx.createLinearGradient(0, H * 0.45, 0, H);
  fg.addColorStop(0, '#0d0b0c'); fg.addColorStop(1, '#171214');
  ctx.fillStyle = fg;
  ctx.beginPath(); corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y))); ctx.closePath(); ctx.fill();
  // tablas de madera centrales
  ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 1.2;
  for (let i = -4; i <= 4; i++) {
    const z = i * 0.3; const a = P([cx - S, 0, z]), b = P([cx + S, 0, z]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    const x = cx + i * 0.3; const c = P([x, 0, -S]), d = P([x, 0, S]);
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
  }
  // borde LED rojo
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(255,36,54,${0.55 * env.led})`; ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(255,36,54,0.9)'; ctx.shadowBlur = 18;
  ctx.beginPath(); corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y))); ctx.closePath(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.restore();
  // sombra de contacto
  const c0 = P([0.03, 0, 0]);
  const rr = P([0.03 + 0.6, 0, 0]);
  const rad = Math.max(40, Math.hypot(rr.x - c0.x, rr.y - c0.y));
  ctx.save();
  ctx.translate(c0.x, c0.y); ctx.scale(1, 0.32);
  const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, rad * 1.1);
  sg.addColorStop(0, 'rgba(0,0,0,0.75)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, rad * 1.1, 0, 6.283); ctx.fill();
  // charco de luz del foco
  ctx.globalCompositeOperation = 'lighter';
  const lg = ctx.createRadialGradient(0, 0, 0, 0, 0, rad * 2.4);
  lg.addColorStop(0, `rgba(255,60,70,${0.16 * env.spot})`); lg.addColorStop(1, 'rgba(255,60,70,0)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(0, 0, rad * 2.4, 0, 6.283); ctx.fill();
  ctx.restore();
}

// ---------- primitivas del cuerpo ----------
function capsulePath(a, b, r1, r2) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.beginPath();
  ctx.arc(b.x, b.y, r2, ang - Math.PI / 2, ang + Math.PI / 2);
  ctx.arc(a.x, a.y, r1, ang + Math.PI / 2, ang + Math.PI * 1.5);
  ctx.closePath();
}
function shadeCapsule(a, b, r1, r2, look) {
  capsulePath(a, b, r1, r2);
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, rm = (r1 + r2) / 2;
  let px = -(b.y - a.y), py = b.x - a.x; const pl = Math.hypot(px, py) || 1; px /= pl; py /= pl;
  if (px > 0) { px = -px; py = -py; } // borde rojo hacia la izquierda
  const g = ctx.createLinearGradient(mx + px * rm, my + py * rm, mx - px * rm, my - py * rm);
  const rim = look.rim;
  g.addColorStop(0, rim); g.addColorStop(0.1, look.rimDark);
  g.addColorStop(0.42, look.base); g.addColorStop(0.86, look.shadow); g.addColorStop(1, look.cool);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.4; ctx.stroke();
}
function sphere(c, r, look) {
  const g = ctx.createRadialGradient(c.x + r * 0.25, c.y - r * 0.2, r * 0.1, c.x, c.y, r);
  g.addColorStop(0, look.base); g.addColorStop(0.8, look.shadow); g.addColorStop(1, look.cool);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 6.283); ctx.fill();
  const rg = ctx.createRadialGradient(c.x - r * 0.9, c.y, r * 0.6, c.x - r * 0.4, c.y, r * 1.05);
  rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(0.75, 'rgba(0,0,0,0)'); rg.addColorStop(1, look.rim);
  ctx.save(); ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 6.283); ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  const lg = ctx.createLinearGradient(c.x - r, 0, c.x - r * 0.55, 0);
  lg.addColorStop(0, look.rim); lg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = lg; ctx.fillRect(c.x - r, c.y - r, r * 2, r * 2);
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 6.283); ctx.stroke();
}
function discPoly(center, r, n = 56) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283; pts.push(P(add(center, [Math.cos(a) * r, Math.sin(a) * r, 0]))); }
  return pts;
}
function polyPath(pts) { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); }

// ---------- atleta + barra ----------
function buildDrawList(J, look, hl) {
  const items = [];
  const cap = (A, B, r1, r2, tag) => { const a = P(A), b = P(B); items.push({ z: (a.z + b.z) / 2, draw: () => { shadeCapsule(a, b, r1 * a.sc, r2 * b.sc, look); glow(tag, () => capsulePath(a, b, r1 * a.sc, r2 * b.sc)); } }); };
  const sph = (C, r, tag) => { const c = P(C); items.push({ z: c.z, draw: () => { sphere(c, r * c.sc, look); glow(tag, () => { ctx.beginPath(); ctx.arc(c.x, c.y, r * c.sc, 0, 6.283); }); } }); };
  const glow = (tag, pathFn) => {
    const a = hl[tag]; if (!a) return;
    ctx.save(); pathFn(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = (hl.color || 'rgba(255,36,54,') + (0.55 * a) + ')'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = (hl.color || 'rgba(255,36,54,') + (0.9 * a) + ')'; ctx.stroke();
    ctx.restore();
  };
  for (const sd of [1, -1]) {
    const S = J.side[sd];
    cap(S.heel, S.toe, 0.045, 0.04, 'foot');
    cap(S.ank, S.knee, 0.042, 0.058, 'shin');
    // gemelo
    cap(add(S.ank, mul(sub(S.knee, S.ank), 0.35)), add(S.ank, mul(sub(S.knee, S.ank), 0.75)), 0.05, 0.062, 'shin');
    cap(S.knee, S.hip, 0.064, 0.098, 'quad');
    cap(S.sh, S.elbow, 0.055, 0.043, 'arm');
    cap(S.elbow, S.hand, 0.04, 0.032, 'arm');
    sph(S.hand, 0.042, 'hand');
  }
  const br = 1 + 0.06 * J.breath;
  cap(J.side[1].hip, J.side[-1].hip, 0.115, 0.115, 'glute');
  cap(J.pelvis, J.mid, 0.135, 0.13 * br, 'core');
  cap(J.mid, J.shoulderC, 0.14 * br, 0.15 * br, 'chest');
  cap(J.side[1].sh, J.side[-1].sh, 0.08, 0.08, 'chest');
  cap(J.shoulderC, J.head, 0.055, 0.05, 'neck');
  sph(J.head, 0.105, 'head');
  // barra olímpica (segmentada para ordenar profundidad)
  const bar = J.bar;
  const barLook = { rim: 'rgba(255,210,210,0.95)', rimDark: '#8d8f96', base: '#cfd2d8', shadow: '#55575e', cool: '#e8ecf4' };
  for (let i = 0; i < 12; i++) {
    const z0 = -1.1 + (i / 12) * 2.2, z1 = -1.1 + ((i + 1) / 12) * 2.2;
    const sleeve = Math.abs((z0 + z1) / 2) > 0.62;
    const A = add(bar, [0, 0, z0]), B = add(bar, [0, 0, z1]);
    const a = P(A), b = P(B);
    const r = sleeve ? 0.025 : 0.0145;
    items.push({ z: (a.z + b.z) / 2 + 0.001, draw: () => shadeCapsule(a, b, r * a.sc, r * b.sc, barLook) });
  }
  // discos (bumper rojo/negro)
  for (const sd of [1, -1]) {
    const plates = [{ z: 0.665, t: 0.065, r: 0.225, col: RED2 }, { z: 0.735, t: 0.05, r: 0.225, col: '#1a1a1c' }, { z: 0.79, t: 0.03, r: 0.16, col: '#26262a' }];
    for (const pl of plates) {
      const zc = sd * (pl.z + pl.t / 2);
      const c = P(add(bar, [0, 0, zc]));
      items.push({
        z: c.z, draw: () => {
          const steps = 6;
          const fA = add(bar, [0, 0, sd * pl.z]), fB = add(bar, [0, 0, sd * (pl.z + pl.t)]);
          const nearB = len(sub(fB, CAM.pos)) < len(sub(fA, CAM.pos));
          for (let kk = 0; kk <= steps; kk++) {
            const k = nearB ? kk : steps - kk;
            const zz = sd * (pl.z + (pl.t * k) / steps);
            const pts = discPoly(add(bar, [0, 0, zz]), pl.r);
            polyPath(pts);
            const edge = k === 0 || k === steps;
            ctx.fillStyle = edge ? pl.col : shadeHex(pl.col, -40);
            ctx.fill();
            if (edge) { ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.2; ctx.stroke(); }
          }
          // cara exterior con detalles
          const cc = nearB ? fB : fA;
          const outer = discPoly(cc, pl.r * 0.97), inner = discPoly(cc, pl.r * 0.22), ring = discPoly(cc, pl.r * 0.8);
          ctx.save();
          polyPath(outer);
          const cp = P(cc);
          const gg = ctx.createRadialGradient(cp.x - 20, cp.y - 30, 5, cp.x, cp.y, pl.r * cp.sc);
          gg.addColorStop(0, shadeHex(pl.col, 35)); gg.addColorStop(1, shadeHex(pl.col, -25));
          ctx.fillStyle = gg; ctx.fill();
          ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; polyPath(ring); ctx.stroke();
          polyPath(inner); ctx.fillStyle = '#9a9ca3'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke();
          // destello especular que barre el disco
          if (hl.plateSweep) {
            ctx.save(); polyPath(outer); ctx.clip(); ctx.globalCompositeOperation = 'lighter';
            const sx = cp.x + (hl.plateSweep - 0.5) * pl.r * cp.sc * 4;
            const sgr = ctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
            sgr.addColorStop(0, 'rgba(255,255,255,0)'); sgr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); sgr.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = sgr; ctx.fillRect(sx - 80, cp.y - 800, 160, 1600); ctx.restore();
          }
          ctx.restore();
        }
      });
    }
  }
  items.sort((a, b) => b.z - a.z);
  return items;
}
function shadeHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}

const LOOK = {
  normal: { rim: 'rgba(255,40,56,1)', rimDark: '#5a0d14', base: '#2a2a30', shadow: '#121215', cool: '#7d8594' },
  dark: { rim: 'rgba(255,50,64,1)', rimDark: '#4a0a10', base: '#1e1e23', shadow: '#0b0b0d', cool: '#555b66' },
};

// ---------- gráficos superpuestos ----------
function font(sz, w = 900, fam = 'Inter Display') { return `${w} ${sz}px "${fam}"`; }
function skewText(txt, x, y, sz, color, opts = {}) {
  ctx.save();
  ctx.translate(x, y); ctx.transform(1, 0, -0.14, 1, 0, 0);
  ctx.font = font(sz, opts.w || 900); ctx.textAlign = opts.align || 'center'; ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = (opts.ls ?? -1) + 'px';
  if (opts.glow) { ctx.shadowColor = opts.glow; ctx.shadowBlur = 30; }
  ctx.fillStyle = color; ctx.fillText(txt, 0, 0);
  ctx.restore();
}
function arrow(pts, prog, color, w = 9) {
  // pts: lista de puntos de pantalla; prog 0..1 dibuja parcialmente
  if (prog <= 0) return;
  const total = []; let acc = 0;
  for (let i = 1; i < pts.length; i++) { acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); total.push(acc); }
  const target = acc * prog;
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.shadowColor = color; ctx.shadowBlur = 22;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  let last = pts[0], prev = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const segStart = i === 1 ? 0 : total[i - 2];
    if (total[i - 1] <= target) { ctx.lineTo(pts[i].x, pts[i].y); prev = pts[i - 1]; last = pts[i]; }
    else { const f = (target - segStart) / (total[i - 1] - segStart); last = { x: lerp(pts[i - 1].x, pts[i].x, f), y: lerp(pts[i - 1].y, pts[i].y, f) }; prev = pts[i - 1]; ctx.lineTo(last.x, last.y); break; }
  }
  ctx.stroke();
  const ang = Math.atan2(last.y - prev.y, last.x - prev.x);
  const hs = w * 3.2;
  ctx.beginPath(); ctx.moveTo(last.x + Math.cos(ang) * hs * 0.6, last.y + Math.sin(ang) * hs * 0.6);
  ctx.lineTo(last.x + Math.cos(ang + 2.5) * hs, last.y + Math.sin(ang + 2.5) * hs);
  ctx.lineTo(last.x + Math.cos(ang - 2.5) * hs, last.y + Math.sin(ang - 2.5) * hs); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function curve3(A, B, bulge, n = 16) {
  // arco en pantalla entre dos puntos 3D
  const a = P(A), b = P(B);
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  const c = { x: mx - dy * bulge, y: my + dx * bulge };
  const pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y }); }
  return pts;
}
function callout(anchor, lx, ly, title, sub, a, color = RED) {
  if (a <= 0) return;
  const p = anchor;
  ctx.save(); ctx.globalAlpha = a;
  // punto pulsante
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, 6.283); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.globalAlpha = a * 0.6;
  const pr = 14 + (performanceT * 40) % 26; ctx.beginPath(); ctx.arc(p.x, p.y, pr, 0, 6.283); ctx.stroke();
  ctx.globalAlpha = a;
  // línea guía
  const e = eo(clamp(a * 1.4));
  const edgeX0 = lx < W / 2 ? lx + (ctx.font = font(40, 900), 0) : lx;
  const ex = lerp(p.x, edgeX0, e), ey = lerp(p.y, ly, e);
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(ex, ey); ctx.stroke();
  // etiqueta
  ctx.font = font(40, 900); ctx.letterSpacing = '0px';
  const tw = Math.max(ctx.measureText(title).width, sub ? (ctx.font = font(28, 600, 'Inter'), ctx.measureText(sub).width) : 0);
  const bw = tw + 56, bh = sub ? 112 : 72;
  const right = lx < W / 2;
  const bx = right ? lx : lx - bw, by = ly - bh / 2;
  const edgeX = right ? bx : bx + bw;
  const reveal = eo(ramp(a, 0.3, 1));
  ctx.save(); ctx.beginPath(); ctx.rect(right ? bx : bx + bw * (1 - reveal), by - 4, bw * reveal, bh + 8); ctx.clip();
  ctx.fillStyle = 'rgba(8,8,10,0.82)'; ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = color; ctx.fillRect(bx, by, 8, bh);
  ctx.fillStyle = WHITE; ctx.font = font(40, 900); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(title, bx + 30, by + (sub ? 38 : bh / 2 + 2));
  if (sub) { ctx.font = font(28, 600, 'Inter'); ctx.fillStyle = 'rgba(240,240,245,0.75)'; ctx.fillText(sub, bx + 30, by + 80); }
  ctx.restore();
  ctx.restore();
}
function stampX(x, y, a, sc = 1) {
  if (a <= 0) return;
  const s = eoBack(clamp(a)) * sc;
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = clamp(a * 2);
  ctx.shadowColor = RED; ctx.shadowBlur = 40;
  ctx.strokeStyle = RED; ctx.lineWidth = 16; ctx.beginPath(); ctx.arc(0, 0, 110, 0, 6.283); ctx.stroke();
  ctx.lineWidth = 26; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-55, -55); ctx.lineTo(55, 55); ctx.moveTo(55, -55); ctx.lineTo(-55, 55); ctx.stroke();
  ctx.restore();
}
function stampCheck(x, y, a, sc = 1) {
  if (a <= 0) return;
  const s = eoBack(clamp(a)) * sc;
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = clamp(a * 2);
  ctx.shadowColor = GREEN; ctx.shadowBlur = 40;
  ctx.strokeStyle = GREEN; ctx.lineWidth = 16; ctx.beginPath(); ctx.arc(0, 0, 110, 0, 6.283); ctx.stroke();
  ctx.lineWidth = 26; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const pr = clamp(a * 1.6);
  ctx.beginPath(); ctx.moveTo(-55, 5);
  if (pr < 0.4) ctx.lineTo(lerp(-55, -15, pr / 0.4), lerp(5, 45, pr / 0.4));
  else { ctx.lineTo(-15, 45); ctx.lineTo(lerp(-15, 60, (pr - 0.4) / 0.6), lerp(45, -45, (pr - 0.4) / 0.6)); }
  ctx.stroke();
  ctx.restore();
}
function dashedLine(A, B, color, w = 4, a = 1, dash = [14, 12]) {
  if (a <= 0) return;
  const p = P(A), q = P(B);
  ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.lineDashOffset = -performanceT * 60;
  ctx.shadowColor = color; ctx.shadowBlur = 12;
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); ctx.restore();
}
function badge(txt, x, y, a, color = RED) {
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  ctx.font = font(30, 800, 'Inter'); ctx.letterSpacing = '4px';
  const w = ctx.measureText(txt).width + 70;
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; roundRect(x - w / 2, y - 28, w, 56, 28); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2.5; roundRect(x - w / 2, y - 28, w, 56, 28); ctx.stroke();
  const blink = 0.5 + 0.5 * Math.sin(performanceT * 8);
  ctx.fillStyle = color; ctx.globalAlpha = a * (0.4 + 0.6 * blink); ctx.beginPath(); ctx.arc(x - w / 2 + 30, y, 8, 0, 6.283); ctx.fill();
  ctx.globalAlpha = a; ctx.fillStyle = WHITE; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x + 12, y + 2);
  ctx.restore();
}
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

// ---------- subtítulos ----------
const VO = window.VO; // [{offset, words:[{text,start,end}]}]
const PHRASES = [];
for (const clip of VO) {
  let cur = [];
  for (const w of clip.words) {
    cur.push({ text: w.text, s: w.start + clip.offset, e: w.end + clip.offset });
    if (/[.!?:]$/.test(w.text)) { PHRASES.push(cur); cur = []; }
  }
  if (cur.length) PHRASES.push(cur);
}
function drawSubtitles(t, yBase) {
  let ph = null;
  for (let i = 0; i < PHRASES.length; i++) {
    const p = PHRASES[i]; const next = PHRASES[i + 1];
    const end = Math.min(p[p.length - 1].e + 0.55, next ? next[0].s - 0.05 : 1e9);
    if (t >= p[0].s - 0.12 && t <= end) { ph = { p, a: win(t, p[0].s - 0.12, end, 0.12, 0.15) }; break; }
  }
  if (!ph) return;
  ctx.save();
  ctx.font = font(52, 800, 'Inter'); ctx.letterSpacing = '0px';
  const space = ctx.measureText(' ').width * 1.6;
  // ajuste de líneas
  const lines = []; let line = [], lw = 0;
  for (const w of ph.p) {
    const ww = ctx.measureText(w.text.toUpperCase()).width;
    if (lw + ww > 880 && line.length) { lines.push({ line, lw }); line = []; lw = 0; }
    line.push({ ...w, ww }); lw += ww + space;
  }
  lines.push({ line, lw });
  const lh = 70;
  const totalH = lines.length * lh;
  let y = yBase - totalH / 2 + lh / 2;
  const maxW = Math.max(...lines.map(l => l.lw));
  ctx.globalAlpha = ph.a;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(W / 2 - maxW / 2 - 34, y - lh / 2 - 16, maxW + 68 - space, totalH + 32, 22); ctx.fill();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  for (const { line, lw } of lines) {
    let x = W / 2 - (lw - space) / 2;
    for (const w of line) {
      const active = t >= w.s && t <= w.e, past = t > w.e;
      const pop = active ? 1 + 0.05 * Math.sin(clamp((t - w.s) / Math.max(0.1, w.e - w.s)) * Math.PI) : 1;
      ctx.save(); ctx.translate(x + w.ww / 2, y); ctx.scale(pop, pop);
      ctx.fillStyle = active ? RED : past ? WHITE : 'rgba(255,255,255,0.55)';
      if (active) { ctx.shadowColor = 'rgba(255,36,54,0.8)'; ctx.shadowBlur = 18; }
      ctx.fillText(w.text.toUpperCase(), -w.ww / 2, 0);
      ctx.restore();
      x += w.ww + space;
    }
    y += lh;
  }
  ctx.restore();
}

// ---------- HUD ----------
const SECTIONS = [
  { n: '01', name: 'INTRO', a: 0, b: 5 },
  { n: '02', name: 'POSICIÓN INICIAL', a: 5, b: 15 },
  { n: '03', name: 'EJECUCIÓN', a: 15, b: 32 },
  { n: '04', name: 'ERRORES COMUNES', a: 32, b: 47 },
  { n: '05', name: 'CIERRE', a: 47, b: 58 },
];
function drawHUD(t) {
  // barra de progreso segmentada
  const x0 = 60, x1 = W - 60, y = 64, gap = 10;
  const tw = x1 - x0 - gap * (SECTIONS.length - 1);
  let x = x0;
  ctx.save();
  for (const s of SECTIONS) {
    const w = tw * (s.b - s.a) / DUR;
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x, y, w, 6);
    const pr = clamp((t - s.a) / (s.b - s.a));
    ctx.fillStyle = RED; ctx.fillRect(x, y, w * pr, 6);
    x += w + gap;
  }
  // chip de sección
  const sec = SECTIONS.find(s => t >= s.a && t < s.b) || SECTIONS[SECTIONS.length - 1];
  if (sec.name !== 'INTRO' && sec.name !== 'CIERRE') {
    const a = win(t, sec.a + 0.15, sec.b, 0.4, 0.2);
    const slide = (1 - eo(ramp(t, sec.a + 0.15, sec.a + 0.65))) * -60;
    ctx.globalAlpha = a;
    ctx.font = font(30, 900); ctx.letterSpacing = '3px'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = RED; ctx.fillText(sec.n, 60 + slide, 124);
    ctx.fillStyle = WHITE; ctx.fillText(sec.name, 112 + slide, 124);
  }
  ctx.restore();
}

// ---------- línea de tiempo ----------
const CUTS = [1.5, 2.5, 3.5, 5, 15, 32, 36.6, 41.6, 47];
let performanceT = 0;

function shotAt(t) {
  // devuelve {cam, pose, env, hl, overlays()}
  const env = { yaw: 0, horizon: 0.62, redGlow: 0.32, beam: 0.07, bokeh: 1, led: 1, spot: 1, dark: false };
  const pose = { s: 0, h: 0, v: 0, k: 0, stance: 1, breath: 0, grip: 1, time: t };
  const hl = {};
  let cam, look = LOOK.normal, ov = () => { }, tint = null;

  if (t < 5) {
    // ===== 1. INTRO =====
    if (t < 1.5) {
      const u = t / 1.5;
      cam = { yaw: lerp(38, 30, u), pitch: 4, dist: lerp(1.25, 1.0, eo(u)), target: [0.0, 1.38, 0.62], fov: 34, cyf: 0.45 };
      hl.plateSweep = ramp(t, 0.2, 1.3);
      pose.grip = 1;
    } else if (t < 2.5) {
      const u = (t - 1.5) / 1.0;
      pose.grip = eo(ramp(t, 1.55, 2.1));
      cam = { yaw: lerp(150, 140, u), pitch: lerp(8, 4, u), dist: lerp(1.05, 0.9, u), target: [-0.02, 1.4, 0.36], fov: 34 };
    } else if (t < 3.5) {
      const u = (t - 2.5) / 1.0;
      pose.stance = eio(ramp(t, 2.55, 3.15));
      cam = { yaw: lerp(62, 70, u), pitch: lerp(14, 10, u), dist: lerp(1.5, 1.35, u), target: [0.06, 0.12, 0], fov: 34, cyf: 0.55 };
    } else {
      const u = (t - 3.5) / 1.5;
      cam = { yaw: lerp(44, 34, u), pitch: -6, dist: lerp(4.9, 4.2, eo(u)), target: [0.02, 1.0, 0], fov: 34, cyf: 0.5 };
      pose.breath = 0.3 * Math.sin(t * 2);
    }
    env.yaw = cam.yaw;
    ov = () => {
      // título
      const a1 = ramp(t, 0.95, 1.15);
      if (t < 1.0) {
        ctx.save(); ctx.globalAlpha = win(t, 0.15, 1.0, 0.3, 0.1);
        ctx.font = font(30, 700, 'Inter'); ctx.letterSpacing = '12px'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillText('BARBELL BACK SQUAT', W / 2, H * 0.2); ctx.restore();
      }
      if (a1 > 0) {
        const sc = lerp(1.6, 1, eo(a1));
        const out = ramp(t, 4.7, 5.0);
        ctx.save(); ctx.globalAlpha = a1 * (1 - out); ctx.translate(W / 2, H * 0.22); ctx.scale(sc, sc);
        skewText('SENTADILLA', 0, 0, 132, WHITE, { glow: 'rgba(0,0,0,0.8)' });
        skewText('LIBRE', 0, 125, 132, RED, { glow: 'rgba(255,36,54,0.7)' });
        ctx.restore();
        const a2 = eo(ramp(t, 1.8, 2.25));
        if (a2 > 0) {
          ctx.save(); ctx.globalAlpha = 1 - out;
          const bw = 640 * a2; ctx.fillStyle = RED;
          ctx.translate(W / 2, H * 0.22 + 200); ctx.transform(1, 0, -0.14, 1, 0, 0);
          ctx.fillRect(-bw / 2, -40, bw, 80);
          ctx.beginPath(); ctx.rect(-bw / 2, -40, bw, 80); ctx.clip();
          ctx.font = font(50, 900); ctx.letterSpacing = '6px'; ctx.fillStyle = WHITE; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('DOMINA LA TÉCNICA', 0, 3);
          ctx.restore();
        }
      }
    };
  } else if (t < 15) {
    // ===== 2. POSICIÓN INICIAL (órbita) =====
    const yawK = [[5, 40], [7.3, 56], [9.0, 86], [10.6, 72], [12.6, 52], [14.0, 40], [15, 38]];
    const pitK = [[5, 5], [7.3, 7], [9.0, 7], [10.6, 34], [12.6, 26], [14.0, 6], [15, 4]];
    const dstK = [[5, 4.6], [7.3, 3.6], [9.0, 4.4], [10.6, 3.1], [12.6, 3.4], [14.0, 3.7], [15, 4.4]];
    const tyK = [[5, 1.0], [7.3, 1.2], [9.0, 0.95], [10.6, 0.35], [12.6, 0.5], [14.0, 1.0], [15, 1.0]];
    const cyK = [[5, 0.45], [7.3, 0.45], [9.0, 0.43], [10.6, 0.5], [12.6, 0.5], [14.0, 0.45], [15, 0.43]];
    cam = { yaw: spline(yawK, t), pitch: spline(pitK, t), dist: spline(dstK, t), target: [0.03, spline(tyK, t), 0], fov: 34, cyf: spline(cyK, t) };
    env.yaw = cam.yaw;
    pose.breath = eio(ramp(t, 13.2, 14.2)) * 0.9;
    hl.core = win(t, 13.2, 15.0, 0.3, 0.3) * (0.7 + 0.3 * Math.sin(t * 9));
    hl.color = 'rgba(255,36,54,';
    ov = (J) => {
      const sh = P(J.bar);
      callout(sh, W - 70, H * 0.3, 'BARRA', 'Parte alta de la espalda', win(t, 5.3, 8.2, 0.5, 0.3));
      // pies al ancho de hombros
      const aF = win(t, 8.4, 10.9, 0.4, 0.3);
      if (aF > 0) {
        for (const sd of [1, -1]) dashedLine(add(J.side[sd].sh, [0, 0.05, 0]), [J.side[sd].sh[0], 0.01, J.side[sd].sh[2]], WHITE, 4, aF);
        const fl = P(J.side[1].ank), fr = P(J.side[-1].ank);
        callout({ x: (fl.x + fr.x) / 2, y: (fl.y + fr.y) / 2 }, W - 70, H * 0.7, 'PIES', 'Al ancho de los hombros', aF);
      }
      // puntas hacia afuera
      const aT = win(t, 10.5, 13.0, 0.4, 0.3);
      if (aT > 0) {
        for (const sd of [1, -1]) {
          const S = J.side[sd];
          const straight = add(S.ank, [0.32, 0, 0]);
          dashedLine([S.ank[0], 0.012, S.ank[2]], [straight[0], 0.012, straight[2]], 'rgba(255,255,255,0.8)', 3, aT, [8, 10]);
          const tip = add([S.ank[0], 0.012, S.ank[2]], mul(S.dir, 0.36));
          arrow([P([S.ank[0], 0.012, S.ank[2]]), P(tip)], eo(ramp(t, 10.6, 11.4)) * aT, RED, 7);
        }
        callout(P(add(J.side[1].toe, [0.05, 0, 0.05])), 70, H * 0.7, 'PUNTAS', 'Ligeramente hacia afuera', aT);
      }
      const aC = win(t, 13.1, 15.0, 0.4, 0.3);
      if (aC > 0) {
        callout(P(J.mid), 70, H * 0.36, 'ABDOMEN', 'Activado y firme', aC);
        // anillos de bracing
        for (let i = 0; i < 3; i++) {
          const c = P(add(J.pelvis, mul(J.u, 0.12 + i * 0.09)));
          ctx.save(); ctx.globalAlpha = aC * (0.5 - i * 0.12); ctx.strokeStyle = RED; ctx.lineWidth = 3;
          ctx.translate(c.x, c.y); ctx.scale(1, 0.28);
          ctx.beginPath(); ctx.arc(0, 0, 0.2 * c.sc * (1 + 0.08 * Math.sin(t * 6 + i)), 0, 6.283); ctx.stroke(); ctx.restore();
        }
      }
    };
  } else if (t < 32) {
    // ===== 3. EJECUCIÓN =====
    pose.breath = seg([[15, 0], [15.3, 0], [16.4, 1], [29.8, 1], [30, 0.6]], t);
    pose.s = seg([[16.8, 0], [25.0, 1], [27.0, 1], [29.8, 0], [30.05, 0], [31.0, 1], [31.15, 1], [31.95, 0]], t);
    const yawK = [[15, 38], [17, 36], [23, 34], [25, 38], [27, 42], [29.8, 36], [30, 52], [32, 56]];
    const dstK = [[15, 4.0], [16.8, 4.4], [24, 4.2], [25.5, 3.6], [27, 3.5], [29.8, 4.3], [30, 4.6], [32, 4.4]];
    const tyK = [[15, 1.1], [16.8, 1.0], [24, 0.9], [25.5, 0.75], [27, 0.75], [29.8, 1.0], [30, 1.0], [32, 1.0]];
    const cyK = [[15, 0.42], [16.8, 0.43], [24, 0.47], [25.5, 0.5], [27, 0.5], [29.8, 0.43], [30, 0.43], [32, 0.43]];
    cam = { yaw: spline(yawK, t), pitch: t < 30 ? 4 : 6, dist: spline(dstK, t), target: [0.03, spline(tyK, t), 0], fov: 34, cyf: spline(cyK, t) };
    env.yaw = cam.yaw;
    hl.core = win(t, 15.2, 17.2, 0.3, 0.4) * 0.8;
    const asc = win(t, 27.2, 29.9, 0.3, 0.3);
    hl.quad = asc * 0.75; hl.glute = asc * 0.75;
    hl.foot = win(t, 22.3, 23.9, 0.2, 0.3) * 0.9;
    if (hl.foot) hl.color = 'rgba(46,240,122,';
    ov = (J) => {
      badge('CÁMARA LENTA', W / 2, 200, win(t, 16.7, 29.8, 0.3, 0.3));
      badge('VELOCIDAD NORMAL', W / 2, 200, win(t, 30.0, 32.0, 0.2, 0.2), WHITE);
      callout(P(J.mid), 70, H * 0.3, 'RESPIRA', 'Bloquea el tronco', win(t, 15.3, 17.3, 0.3, 0.3));
      // flechas de cadera y rodillas
      const aA = win(t, 17.8, 20.6, 0.3, 0.4);
      if (aA > 0) {
        const hip = J.side[1].hip;
        arrow(curve3(add(hip, [-0.05, 0.02, 0.14]), add(hip, [-0.3, -0.22, 0.14]), 0.25), eo(ramp(t, 17.9, 18.8)) * aA, RED, 9);
        const kn = J.side[1].knee;
        arrow(curve3(add(kn, [0.06, 0.0, 0.1]), add(add(kn, [0.06, 0.0, 0.1]), mul(J.side[1].dir, 0.24)), -0.2), eo(ramp(t, 18.6, 19.5)) * aA, RED, 9);
        ctx.save(); ctx.globalAlpha = aA;
        const hp = P(add(hip, [-0.3, -0.22, 0.14]));
        ctx.font = font(36, 900); ctx.fillStyle = WHITE; ctx.textAlign = 'right'; ctx.fillText('CADERA', hp.x - 20, hp.y + 54);
        const kp = P(add(add(kn, [0.06, 0.0, 0.1]), mul(J.side[1].dir, 0.24)));
        ctx.textAlign = 'left'; ctx.fillText('RODILLAS', kp.x + 16, kp.y - 30);
        ctx.restore();
      }
      // espalda neutra
      const aB = win(t, 20.7, 22.9, 0.3, 0.3);
      if (aB > 0) {
        const back = mul(J.n, -0.14);
        dashedLine(add(J.pelvis, back), add(J.shoulderC, add(back, mul(J.u, 0.03))), GREEN, 6, aB, [1, 0]);
        callout(P(add(J.mid, back)), 70, H * 0.26, 'ESPALDA NEUTRA', 'Estable de cadera a cabeza', aB, GREEN);
      }
      // pies firmes
      const aP = win(t, 22.3, 23.9, 0.2, 0.3);
      if (aP > 0) {
        const c = P([0.06, 0, 0.17]);
        ctx.save(); ctx.globalAlpha = aP; ctx.strokeStyle = GREEN; ctx.lineWidth = 4;
        for (let i = 0; i < 2; i++) { const rr = ((t - 22.3) * 1.2 + i * 0.5) % 1; ctx.globalAlpha = aP * (1 - rr); ctx.save(); ctx.translate(c.x, c.y); ctx.scale(1, 0.3); ctx.beginPath(); ctx.arc(0, 0, 60 + rr * 220, 0, 6.283); ctx.restore(); ctx.stroke(); }
        ctx.restore();
        callout(c, W - 70, H * 0.72, 'PIES APOYADOS', 'Talón, base y dedos', aP, GREEN);
      }
      // profundidad
      const aD = win(t, 24.0, 27.4, 0.4, 0.4);
      if (aD > 0) {
        const kn = J.side[1].knee, hp = J.side[1].hip;
        dashedLine([kn[0] + 0.25, kn[1], 0.25], [kn[0] - 0.75, kn[1], 0.25], 'rgba(255,255,255,0.9)', 3, aD);
        dashedLine([hp[0] + 0.55, hp[1], 0.25], [hp[0] - 0.4, hp[1], 0.25], RED, 3, aD);
        callout(P(hp), 70, H * 0.7, 'PROFUNDIDAD', 'Según tu movilidad y control', aD);
      }
      // empuja el suelo
      const aU = win(t, 27.9, 29.9, 0.3, 0.3);
      if (aU > 0) {
        for (const dz of [0.17, -0.17]) {
          for (let i = 0; i < 3; i++) {
            const x0 = -0.04 + i * 0.07;
            const base = P([x0, 0.02, dz]); const top = P([x0, 0.32, dz]);
            arrow([base, top], eo(ramp(t, 28.0 + i * 0.08, 28.6 + i * 0.08)) * aU, i === 1 ? RED : 'rgba(255,255,255,0.85)', 6);
          }
        }
        callout(P([0.05, 0.3, 0.2]), W - 70, H * 0.3, 'EMPUJA EL SUELO', 'Sube estable, cadera y pecho juntos', aU);
        // etiquetas anatómicas
        ctx.save(); ctx.globalAlpha = aU * 0.9; ctx.font = font(26, 800, 'Inter'); ctx.letterSpacing = '4px'; ctx.fillStyle = 'rgba(255,160,165,1)';
        const qm = P(vlerp(J.side[1].knee, J.side[1].hip, 0.5)); ctx.textAlign = 'center'; ctx.fillText('CUÁDRICEPS', qm.x, qm.y - 40);
        const gm = P(add(J.side[1].hip, [-0.12, 0, 0.12])); ctx.fillText('GLÚTEOS', gm.x - 40, gm.y + 10);
        ctx.restore();
      }
      // línea de barra sobre medio pie (toda la ejecución)
      dashedLine(add(J.bar, [0, 0.05, 0.0]), [J.bar[0], 0.01, 0], 'rgba(255,255,255,0.5)', 2.5, win(t, 16.8, 29.8, 0.6, 0.4) * 0.8, [6, 10]);
    };
  } else if (t < 47) {
    // ===== 4. ERRORES COMUNES =====
    let X = 0, C = 0, errName = '', fixName = '';
    if (t < 36.6) {
      // E1 talones
      pose.s = seg([[32.3, 0], [33.6, 0.85], [35.6, 0.85], [36.5, 0]], t);
      pose.h = 1 - eio(ramp(t, 34.7, 35.2));
      cam = { yaw: lerp(34, 40, ramp(t, 32, 36.6)), pitch: 3, dist: lerp(2.9, 2.6, ramp(t, 32, 36.6)), target: [0.06, 0.42, 0], fov: 34, cyf: 0.58 };
      X = ramp(t, 33.45, 33.85) * (1 - ramp(t, 34.6, 34.8)); C = ramp(t, 34.85, 35.25) * (1 - ramp(t, 36.3, 36.6));
      errName = 'TALONES ARRIBA'; fixName = 'APOYA TODO EL PIE';
      hl.foot = (pose.h > 0.5 ? 1 : C) * 0.9; hl.color = pose.h > 0.5 ? 'rgba(255,36,54,' : 'rgba(46,240,122,';
    } else if (t < 41.6) {
      pose.s = seg([[36.7, 0], [38.0, 0.8], [40.7, 0.8], [41.55, 0]], t);
      pose.k = 1 - eio(ramp(t, 39.9, 40.4));
      cam = { yaw: lerp(30, 36, ramp(t, 36.6, 41.6)), pitch: 4, dist: lerp(4.3, 4.0, ramp(t, 36.6, 41.6)), target: [0.03, 0.9, 0], fov: 34, cyf: 0.5 };
      X = ramp(t, 38.05, 38.45) * (1 - ramp(t, 39.7, 39.9)); C = ramp(t, 39.95, 40.35) * (1 - ramp(t, 41.3, 41.6));
      errName = 'TRONCO INESTABLE'; fixName = 'BLOQUEA EL ABDOMEN';
      hl.core = (pose.k > 0.5 ? 0.8 : C) ; hl.color = pose.k > 0.5 ? 'rgba(255,36,54,' : 'rgba(46,240,122,';
    } else {
      pose.s = seg([[41.8, 0], [43.0, 0.8], [46.2, 0.8], [46.95, 0]], t);
      pose.v = 1 - eio(ramp(t, 45.0, 45.5));
      cam = { yaw: 88, pitch: lerp(10, 7, ramp(t, 41.6, 47)), dist: lerp(3.9, 3.6, ramp(t, 41.6, 47)), target: [0.05, 0.75, 0], fov: 34, cyf: 0.52 };
      X = ramp(t, 43.15, 43.55) * (1 - ramp(t, 44.9, 45.1)); C = ramp(t, 45.1, 45.5) * (1 - ramp(t, 46.6, 46.95));
      errName = 'RODILLAS HACIA DENTRO'; fixName = 'RODILLAS SOBRE LAS PUNTAS';
      hl.quad = pose.v > 0.5 ? ramp(t, 42.5, 43.2) * 0.6 : C * 0.6; hl.color = pose.v > 0.5 ? 'rgba(255,36,54,' : 'rgba(46,240,122,';
    }
    env.yaw = cam.yaw;
    const wrongPhase = X > 0.01;
    if (wrongPhase) { look = { ...LOOK.normal, base: '#3a1c20', rimDark: '#7a0d16' }; tint = `rgba(255,20,40,${0.13 * X})`; }
    if (C > 0.01) tint = `rgba(20,255,120,${0.06 * C})`;
    ov = (J) => {
      // cabecera
      const hA = ramp(t, 32.05, 32.4);
      const big = 1 - eo(ramp(t, 32.9, 33.35));
      ctx.save(); ctx.globalAlpha = hA;
      skewText('ERRORES', W / 2, lerp(250, H * 0.38, big), lerp(70, 140, big), WHITE, { glow: 'rgba(0,0,0,0.9)' });
      skewText('COMUNES', W / 2, lerp(250, H * 0.38, big) + lerp(66, 132, big), lerp(70, 140, big), RED, { glow: 'rgba(255,36,54,0.6)' });
      ctx.restore();
      // etiquetas de error/corrección
      const ix = t < 36.6 ? 1 : t < 41.6 ? 2 : 3;
      if (X > 0) {
        stampX(W - 150, H * 0.31, X, 0.6);
        ctx.save(); ctx.globalAlpha = clamp(X * 2); skewText(errName, W / 2 - 60, H * 0.235, 60, RED, { glow: 'rgba(0,0,0,0.9)' }); ctx.restore();
      }
      if (C > 0) {
        stampCheck(W - 150, H * 0.31, C, 0.6);
        ctx.save(); ctx.globalAlpha = clamp(C * 2); skewText(fixName, W / 2 - 60, H * 0.235, 56, GREEN, { glow: 'rgba(0,0,0,0.9)' }); ctx.restore();
      }
      if (ix === 1) {
        const hs = P(J.side[1].heel);
        if (X > 0 || pose.h > 0.5) arrow([{ x: hs.x, y: hs.y + 70 }, { x: hs.x, y: hs.y - 10 }], ramp(t, 33.2, 33.7) * (1 - ramp(t, 34.6, 34.8)), RED, 8);
        if (C > 0) arrow([{ x: hs.x, y: hs.y - 110 }, { x: hs.x, y: hs.y - 20 }], C, GREEN, 8);
      }
      if (ix === 2) {
        const back = mul(J.n, -0.15);
        if (pose.k > 0.4) {
          const pts = []; for (let i = 0; i <= 12; i++) { const u = i / 12; const p = u < 0.5 ? vlerp(J.pelvis, J.mid, u * 2) : vlerp(J.mid, J.shoulderC, (u - 0.5) * 2); pts.push(P(add(p, back))); }
          ctx.save(); ctx.strokeStyle = RED; ctx.lineWidth = 6; ctx.shadowColor = RED; ctx.shadowBlur = 16; ctx.globalAlpha = ramp(t, 37.4, 37.9);
          ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); ctx.restore();
        } else {
          dashedLine(add(J.pelvis, back), add(J.shoulderC, back), GREEN, 6, C, [1, 0]);
        }
      }
      if (ix === 3) {
        for (const sd of [1, -1]) {
          const S = J.side[sd];
          const col = pose.v > 0.5 ? RED : GREEN;
          const a = pose.v > 0.5 ? ramp(t, 42.6, 43.1) : C;
          dashedLine([S.toe[0] + 0.05, 0.02, S.toe[2]], add(S.knee, [0.05, 0, 0]), col, 5, a, pose.v > 0.5 ? [12, 10] : [1, 0]);
          dashedLine(S.hip, S.knee, col, 5, a * 0.8, pose.v > 0.5 ? [12, 10] : [1, 0]);
          if (pose.v <= 0.5 && C > 0) {
            const kp = P(S.knee);
            arrow([{ x: kp.x - sd * 0, y: kp.y }, { x: kp.x + (P(add(S.knee, [0, 0, sd * 0.1])).x - kp.x), y: kp.y }], C, GREEN, 7);
          }
        }
      }
    };
  } else {
    // ===== 5. CIERRE =====
    env.dark = true; env.redGlow = 0.42; env.beam = 0.11; env.bokeh = 0.5; env.led = 0.7; env.spot = 1.6;
    look = LOOK.dark;
    pose.s = seg([[47.2, 0], [49.9, 1], [50.5, 1], [52.0, 0]], t);
    pose.breath = 0.8;
    const yawK = [[47, 60], [50, 48], [52, 42], [55, 37], [58, 35]];
    const dstK = [[47, 4.8], [50, 4.3], [52, 4.4], [55, 4.6], [58, 4.5]];
    const pitK = [[47, -5], [52, -8], [58, -9]];
    cam = { yaw: spline(yawK, t), pitch: spline(pitK, t), dist: spline(dstK, t), target: [0.03, 0.95, 0], fov: 34, cyf: lerp(0.47, 0.66, eio(ramp(t, 51.6, 53.2))) };
    env.yaw = cam.yaw;
    const asc = win(t, 50.5, 52.2, 0.3, 0.4);
    hl.quad = asc * 0.5; hl.glute = asc * 0.5;
    ov = () => {
      badge('CÁMARA LENTA', W / 2, 200, win(t, 47.2, 51.9, 0.3, 0.3));
      const a1 = ramp(t, 52.05, 52.25), a2 = ramp(t, 53.65, 53.85);
      const fade = 1 - ramp(t, 57.2, 57.9);
      const band = ramp(t, 51.8, 52.4) * fade;
      if (band > 0) { const bg = ctx.createLinearGradient(0, 0, 0, H * 0.55); bg.addColorStop(0, `rgba(0,0,0,${0.75 * band})`); bg.addColorStop(0.7, `rgba(0,0,0,${0.45 * band})`); bg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H * 0.55); }
      if (a1 > 0) {
        const sc = lerp(1.5, 1, eo(a1));
        ctx.save(); ctx.globalAlpha = a1 * fade; ctx.translate(W / 2, H * 0.14); ctx.scale(sc, sc);
        skewText('TÉCNICA', 0, 0, 140, WHITE, { glow: 'rgba(0,0,0,0.9)' });
        skewText('PRIMERO.', 0, 128, 140, WHITE, { glow: 'rgba(0,0,0,0.9)' });
        ctx.restore();
      }
      if (a2 > 0) {
        const sc = lerp(1.5, 1, eo(a2));
        ctx.save(); ctx.globalAlpha = a2 * fade; ctx.translate(W / 2, H * 0.14 + 290); ctx.scale(sc, sc);
        skewText('PESO', 0, 0, 140, RED, { glow: 'rgba(255,36,54,0.7)' });
        skewText('DESPUÉS.', 0, 128, 140, RED, { glow: 'rgba(255,36,54,0.7)' });
        ctx.restore();
      }
    };
  }
  // golpe de zoom en cortes
  for (const c of CUTS) { if (t >= c && t < c + 0.35) cam.dist *= lerp(0.93, 1, eo((t - c) / 0.35)); }
  return { cam, pose, env, hl, look, ov, tint };
}

// ---------- render ----------
function renderFrame(f) {
  const t = f / FPS; performanceT = t;
  const shot = shotAt(t);
  ctx.setTransform(SS, 0, 0, SS, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.letterSpacing = '0px'; ctx.setLineDash([]);
  const J = solvePose(shot.pose);
  // la cámara sigue al atleta en altura cuando target.y = 0
  const c = { ...shot.cam };
  if (false) c.target = [c.target[0], lerp(J.pelvis[1], J.shoulderC[1], 0.35) + 0.05, c.target[2]];
  // vibración de cámara (handheld sutil + impactos)
  let shake = 0.15;
  for (const s of [1.0, 32.05, 52.1, 53.7]) if (t >= s && t < s + 0.4) shake += 2.2 * (1 - (t - s) / 0.4);
  c.yaw += Math.sin(t * 1.3) * 0.4 * shake + Math.sin(t * 17) * 0.15 * shake;
  c.pitch += Math.sin(t * 1.1 + 1) * 0.3 * shake + Math.cos(t * 13) * 0.12 * shake;
  c.roll = Math.sin(t * 0.7) * 0.4 + Math.sin(t * 19) * 0.25 * (shake - 0.15);
  setCam(c);
  drawBackground(t, shot.env);
  drawFloor(t, shot.env);
  const items = buildDrawList(J, shot.look, shot.hl);
  for (const it of items) it.draw();
  // polvo en el haz de luz
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const d of dust) {
    const x = ((d.x * W + t * (8 + d.s * 14) - shot.env.yaw * (2 + d.z * 4)) % W + W) % W;
    const y = ((d.y * H - t * (5 + d.s * 10)) % H + H) % H;
    const a = (0.08 + 0.18 * d.z) * (0.6 + 0.4 * Math.sin(t * 2 + d.p));
    ctx.fillStyle = `rgba(255,${200 - d.z * 120},${190 - d.z * 120},${a})`;
    ctx.beginPath(); ctx.arc(x, y, 1 + d.z * 2.6, 0, 6.283); ctx.fill();
  }
  ctx.restore();
  if (shot.tint) { ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = shot.tint; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  shot.ov(J);
  drawHUD(t);
  drawSubtitles(t, t >= 47 ? H * 0.86 : H * 0.9);
  // viñeta
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${t >= 47 ? 0.85 : 0.7})`);
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  // destello en cortes
  for (const cc of CUTS) if (t >= cc && t < cc + 0.22) { ctx.fillStyle = `rgba(255,${cc === 5 || cc === 15 || cc === 32 || cc === 47 ? 60 : 255},${cc === 5 || cc === 15 || cc === 32 || cc === 47 ? 70 : 255},${0.32 * (1 - (t - cc) / 0.22)})`; ctx.fillRect(0, 0, W, H); }
  // grano de película
  ctx.save(); ctx.globalAlpha = 0.07; ctx.globalCompositeOperation = 'overlay';
  const ox = (f * 137) % 512, oy = (f * 251) % 512;
  ctx.translate(-ox, -oy);
  for (let x = 0; x < W + 512; x += 512) for (let y = 0; y < H + 512; y += 512) ctx.drawImage(grain, x, y);
  ctx.restore();
  // fundido de entrada/salida
  const fadeA = Math.max(1 - ramp(t, 0, 0.35), ramp(t, 57.3, 58));
  if (fadeA > 0) { ctx.fillStyle = `rgba(0,0,0,${fadeA})`; ctx.fillRect(0, 0, W, H); }
}
window.TOTAL = TOTAL; window.FPS = FPS;
window.renderFrame = renderFrame;

// The concert hall behind every screen: a spotlight cone, dust motes drifting in the light, velvet curtains at
// the edges, a polished floor, and ripples of light from each correct note. Drawn on one canvas at 30 fps in
// menus and 60 fps in play; paused when the tab is hidden.
import { Q, reduced, sampleFrame } from "./fx.js?v=15";

let cv, cx, W = 0, H = 0, dpr = 1, last = 0, lastDraw = 0, t = 0;
let fps = 30, phone = false;
const st = {
  sx: 0.5, sy: 0.4, tx: 0.5, ty: 0.4,  // spotlight position (fractions), eased toward the target
  light: 1, lightTo: 1, lightRate: 2,  // overall level (the intro starts dark)
  fever: 0, feverTo: 0,                // 0 calm, 1 fever, 2 the top tier
  narrow: 0, narrowTo: 0,              // Rush's last seconds tighten the cone
  flash: 0,
};
let col = { bg: [8, 7, 10], light: [255, 232, 186], curtain: [42, 13, 18], floor: [216, 178, 106] };
const motes = [], ripples = [];
let curt = null, val = null, floor = null; // cached static layers, rebuilt on resize and theme change
let mx = 0, my = 0, pmx = 0, pmy = 0;

export function init() {
  cv = document.createElement("canvas");
  cv.id = "hall";
  document.body.prepend(cv);
  cx = cv.getContext("2d", { alpha: false });
  resize(); addEventListener("resize", resize);
  addEventListener("pointermove", e => { mx = e.clientX / W - 0.5; my = e.clientY / H - 0.5; }, { passive: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { last = performance.now(); requestAnimationFrame(loop); } });
  refreshTheme();
  requestAnimationFrame(loop);
}
function resize() {
  dpr = Math.min(2, devicePixelRatio || 1);
  W = innerWidth; H = innerHeight; phone = W < 700;
  cv.width = W * dpr; cv.height = H * dpr;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  seedMotes(); buildStatic();
}
function seedMotes() {
  const n = Math.round((phone ? 36 : 70) * (Q.low ? 0.5 : 1));
  motes.length = 0;
  for (let i = 0; i < n * 2; i++) motes.push({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 1.6, v: 4 + Math.random() * 8, ph: Math.random() * 6.3, d: 0.3 + Math.random() * 0.7, extra: i >= n });
}
export function refreshTheme() {
  const cs = getComputedStyle(document.documentElement);
  const rgb = (v, d) => { const m = (cs.getPropertyValue(v) || "").match(/\d+/g); return m && m.length >= 3 ? m.slice(0, 3).map(Number) : d; };
  col = { bg: rgb("--bg-rgb", col.bg), light: rgb("--light-rgb", col.light), curtain: rgb("--curtain-rgb", col.curtain), floor: rgb("--gold-rgb", col.floor) };
  seedMotes(); buildStatic();
}

/* ---------- static layers: curtains, valance, stage floor ---------- */
function layer(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w * dpr)); c.height = Math.max(1, Math.ceil(h * dpr));
  const g = c.getContext("2d"); g.scale(dpr, dpr); paint(g, w, h);
  return c;
}
const rgba = (c, a, k = 1) => `rgba(${c.map(v => Math.min(255, Math.round(v * k))).join(",")},${a})`;
function buildStatic() {
  if (!cx || !W) return;
  const gold = col.floor, cur = col.curtain, floorY = H * 0.82;
  // the stage floor: boards running away from us, varnished, catching a little gold
  floor = layer(W, H - floorY, (g, w, h) => {
    const vx = w / 2, vy = -h * 2.6;
    g.lineWidth = 1;
    for (let i = -14; i <= 14; i++) {
      const x = w / 2 + i * w / 14;
      g.strokeStyle = rgba(gold, 0.035); g.beginPath();
      g.moveTo(vx + (x - vx) * ((0 - vy) / (h - vy)), 0); g.lineTo(x, h); g.stroke();
    }
    for (let k = 1; k < 7; k++) { const y = h * Math.pow(k / 7, 1.6); g.strokeStyle = rgba(gold, 0.018 + k * 0.003); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const lip = g.createLinearGradient(0, 0, 0, 6); lip.addColorStop(0, rgba(gold, 0.16)); lip.addColorStop(1, rgba(gold, 0));
    g.fillStyle = lip; g.fillRect(0, 0, w, 6);
  });
  curt = val = null;
  if (phone) return;
  // one side curtain: deep folds lit from the stage, a gold-braid edge
  const cw = Math.round(W * 0.1), folds = 5.5;
  curt = layer(cw + 24, H, (g, w, h) => {
    for (let x = 0; x < cw; x++) {
      const u = x / cw, ph = u * folds * Math.PI * 2;
      const s1 = Math.pow(0.5 + 0.5 * Math.sin(ph - 1.2), 1.8), lit = 0.35 + 1.5 * s1 * (0.55 + 0.45 * u);
      const a = 0.5 - u * 0.18;
      const vg = g.createLinearGradient(0, 0, 0, h);
      vg.addColorStop(0, rgba(cur, a * 0.75, lit * 0.8)); vg.addColorStop(0.35, rgba(cur, a, lit)); vg.addColorStop(0.85, rgba(cur, a, lit * 0.7)); vg.addColorStop(1, rgba(cur, a * 0.9, lit * 0.35));
      g.fillStyle = vg; g.fillRect(x, 0, 1.2, h);
    }
    // a soft shadow the curtain throws onto the stage, then the braid
    const sh = g.createLinearGradient(cw, 0, cw + 24, 0); sh.addColorStop(0, "rgba(0,0,0,.35)"); sh.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sh; g.fillRect(cw, 0, 24, h);
    const br = g.createLinearGradient(0, 0, 0, h); br.addColorStop(0, rgba(gold, 0.12)); br.addColorStop(0.4, rgba(gold, 0.42)); br.addColorStop(1, rgba(gold, 0.15));
    g.fillStyle = br; g.fillRect(cw - 2.5, 0, 2.5, h);
    // tie-back: a gold cord at two thirds of the height
    const ty = h * 0.62; g.strokeStyle = rgba(gold, 0.45); g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, ty - 8); g.quadraticCurveTo(cw * 0.6, ty + 10, cw + 2, ty); g.stroke();
    g.fillStyle = rgba(gold, 0.5); g.beginPath(); g.ellipse(cw + 2, ty + 9, 3.5, 9, 0, 0, 6.3); g.fill();
  });
  // the valance: velvet swags across the top with a gold fringe
  const vh = Math.min(70, H * 0.075), n = Math.max(3, Math.round(W / 240)), sw = W / n;
  val = layer(W, vh + 14, (g, w) => {
    const bot = (x) => { const k = (x % sw) / sw; return vh * 0.55 + Math.sin(k * Math.PI) * vh * 0.45; };
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0);
    for (let x = w; x >= 0; x -= 2) g.lineTo(x, bot(x));
    g.closePath();
    const vg = g.createLinearGradient(0, 0, 0, vh); vg.addColorStop(0, rgba(cur, 0.85, 0.5)); vg.addColorStop(0.6, rgba(cur, 0.8, 1.25)); vg.addColorStop(1, rgba(cur, 0.85, 0.75));
    g.fillStyle = vg; g.fill();
    g.save(); g.clip();
    for (let i = 0; i < n; i++) { // the drape of each swag: lighter in the belly, dark at the hooks
      const x = i * sw, hg = g.createLinearGradient(x, 0, x + sw, 0);
      hg.addColorStop(0, "rgba(0,0,0,.45)"); hg.addColorStop(0.5, "rgba(0,0,0,0)"); hg.addColorStop(1, "rgba(0,0,0,.45)");
      g.fillStyle = hg; g.fillRect(x, 0, sw, vh);
      for (let k = 1; k < 4; k++) { g.strokeStyle = `rgba(0,0,0,${0.18 - k * 0.03})`; g.lineWidth = 2; g.beginPath(); g.moveTo(x, vh * 0.2 * k); g.quadraticCurveTo(x + sw / 2, vh * (0.2 * k + 0.3), x + sw, vh * 0.2 * k); g.stroke(); }
    }
    g.restore();
    g.strokeStyle = rgba(gold, 0.5); g.lineWidth = 1.5; g.beginPath();
    for (let x = 0; x <= w; x += 2) g.lineTo(x, bot(x)); g.stroke();
    g.strokeStyle = rgba(gold, 0.22); g.lineWidth = 1;
    for (let x = 1; x <= w; x += 3) { const y = bot(x); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 7 + (x % 2) * 2); g.stroke(); }
  });
}

/* ---------- controls ---------- */
export function setMode(m) { fps = m === "play" ? 60 : 30; }
export function focus(el) {
  if (!el) { st.tx = 0.5; st.ty = 0.4; return; }
  const r = el.getBoundingClientRect();
  st.tx = (r.left + r.width / 2) / W; st.ty = (r.top + r.height / 2) / H;
}
export function light(v, seconds = 0.6) { st.lightTo = v; st.lightRate = 1 / Math.max(0.05, seconds); if (seconds === 0) st.light = v; }
export function ripple(x, y) { if (!reduced.matches) { if (ripples.length > 6) ripples.shift(); ripples.push({ x, y, age: 0 }); } st.flash = Math.min(1, st.flash + 0.25); }
export function fever(level) { st.feverTo = level; }
export function narrow(k) { st.narrowTo = k; }

/* ---------- drawing ---------- */
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const AMBER = [255, 190, 110];

function loop(now) {
  if (document.hidden) return;
  requestAnimationFrame(loop);
  const raw = now - last; last = now;
  if (fps === 60) sampleFrame(raw);
  if (now - lastDraw < 1000 / fps - 2) return;
  const dt = Math.min(0.1, (now - lastDraw) / 1000); lastDraw = now;
  t += dt;
  const ease = (cur, to, rate) => cur + (to - cur) * Math.min(1, dt * rate);
  st.sx = ease(st.sx, st.tx, 1.6); st.sy = ease(st.sy, st.ty, 1.6);
  st.light = st.light + Math.sign(st.lightTo - st.light) * Math.min(Math.abs(st.lightTo - st.light), dt * st.lightRate);
  st.fever = ease(st.fever, st.feverTo, st.feverTo < st.fever ? 1.7 : 3);
  st.narrow = ease(st.narrow, st.narrowTo, 2);
  st.flash = Math.max(0, st.flash - dt * 2.5);
  pmx = ease(pmx, mx, 2); pmy = ease(pmy, my, 2);
  draw(dt);
}

function draw(dt) {
  const fv = Math.min(1, st.fever), still = reduced.matches;
  const breath = still ? 1 : 1 + Math.sin(t * Math.PI * 2 / 8) * 0.06;
  const L = st.light * breath * (1 + fv * 0.4 + st.flash * 0.15);
  const lc = mix(col.light, AMBER, fv * 0.7);
  const [br, bg, bb] = col.bg;
  cx.fillStyle = `rgb(${br},${bg},${bb})`;
  cx.fillRect(0, 0, W, H);
  if (L <= 0.002) return;

  const sx = st.sx * W + pmx * 14, floorY = H * 0.82;
  const cone = (phone ? 0.42 : 0.3) * W * (1 - st.narrow * 0.45);
  // the cone, from a lamp above the stage to a pool on the floor
  const g1 = cx.createLinearGradient(0, 0, 0, floorY);
  g1.addColorStop(0, `rgba(${lc},${0.07 * L})`);
  g1.addColorStop(1, `rgba(${lc},${0.025 * L})`);
  cx.fillStyle = g1;
  cx.beginPath(); cx.moveTo(sx - 26, -10); cx.lineTo(sx + 26, -10); cx.lineTo(sx + cone, floorY); cx.lineTo(sx - cone, floorY); cx.closePath(); cx.fill();
  // broad glow around the subject
  const gy = st.sy * H;
  const r1 = Math.max(W, H) * 0.55 * (1 - st.narrow * 0.3);
  const g2 = cx.createRadialGradient(sx, gy, 0, sx, gy, r1);
  g2.addColorStop(0, `rgba(${lc},${0.10 * L})`); g2.addColorStop(1, `rgba(${lc},0)`);
  cx.fillStyle = g2; cx.fillRect(0, 0, W, H);
  // floor: a warm pool and its mirrored glow
  cx.save(); cx.translate(sx, floorY); cx.scale(1, 0.18);
  const g3 = cx.createRadialGradient(0, 0, 0, 0, 0, cone * 1.3);
  g3.addColorStop(0, `rgba(${lc},${0.10 * L})`); g3.addColorStop(1, `rgba(${lc},0)`);
  cx.fillStyle = g3; cx.beginPath(); cx.arc(0, 0, Math.max(0, cone * 1.3), 0, 6.3); cx.fill(); cx.restore();
  if (floor) { cx.globalAlpha = Math.min(1, L); cx.drawImage(floor, 0, floorY, W, H - floorY); cx.globalAlpha = 1; }
  const g4 = cx.createLinearGradient(0, floorY, 0, H);
  g4.addColorStop(0, `rgba(${col.floor},${0.035 * L})`); g4.addColorStop(1, "rgba(0,0,0,0)");
  cx.fillStyle = g4; cx.fillRect(0, floorY, W, H - floorY);
  cx.fillStyle = `rgba(${col.floor},${0.05 * L})`; cx.fillRect(0, floorY, W, 1);

  // god rays at the top combo tier
  if (st.fever > 1.02) {
    const k = Math.min(1, st.fever - 1);
    cx.save(); cx.translate(sx, -20); cx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 7; i++) {
      const a = Math.PI / 2 + Math.sin(t * 0.3 + i * 1.7) * 0.5 + (i - 3) * 0.12;
      cx.rotate(0); cx.fillStyle = `rgba(${AMBER},${0.08 * k * (0.5 + 0.5 * Math.sin(t + i))})`;
      cx.beginPath(); cx.moveTo(0, 0);
      cx.lineTo(Math.cos(a - 0.03) * H * 1.3, Math.sin(a - 0.03) * H * 1.3);
      cx.lineTo(Math.cos(a + 0.03) * H * 1.3, Math.sin(a + 0.03) * H * 1.3); cx.closePath(); cx.fill();
    }
    cx.restore();
  }

  // motes: brighter inside the cone
  cx.globalCompositeOperation = "lighter";
  for (const m of motes) {
    if (m.extra && fv < 0.05) continue;
    if (!still) {
      m.y -= m.v * dt / H * (1 + fv);
      m.x += Math.sin(t * 0.4 + m.ph) * 0.00004;
      if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
    }
    const x = m.x * W + pmx * 14 * m.d, y = m.y * H + pmy * 8 * m.d;
    const half = 26 + (cone - 26) * Math.min(1, Math.max(0, y / floorY));
    const inCone = Math.abs(x - sx) < half && y < floorY;
    const tw = 0.6 + 0.4 * Math.sin(t * 1.3 + m.ph);
    const a = (inCone ? 0.42 : 0.12) * tw * L * (m.extra ? fv : 1);
    if (a < 0.01) continue;
    cx.fillStyle = `rgba(${lc},${Math.min(0.9, a)})`;
    cx.beginPath(); cx.arc(x, y, Math.max(0, m.s * (inCone ? 1 : 0.8)), 0, 6.3); cx.fill();
  }
  // gold ripples from correct notes
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i]; r.age += dt;
    const k = r.age / 0.7; if (k >= 1) { ripples.splice(i, 1); continue; }
    const rad = Math.max(0.01, (1 - Math.pow(1 - k, 2)) * H * 0.6);
    const g = cx.createRadialGradient(r.x, r.y, rad * 0.75, r.x, r.y, rad);
    g.addColorStop(0, `rgba(${lc},0)`); g.addColorStop(0.8, `rgba(${lc},${0.06 * (1 - k)})`); g.addColorStop(1, `rgba(${lc},0)`);
    cx.fillStyle = g; cx.beginPath(); cx.arc(r.x, r.y, Math.max(0, rad), 0, 6.3); cx.fill();
  }
  cx.globalCompositeOperation = "source-over";

  // footlights along the stage lip when the playing catches fire
  if (fv > 0.05 && !Q.low) {
    cx.globalCompositeOperation = "lighter";
    const n = phone ? 5 : 9;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n * W, fl = still ? 1 : 0.85 + 0.15 * Math.sin(t * 7 + i * 2.1);
      const g = cx.createRadialGradient(x, H + 6, 0, x, H + 6, H * 0.32);
      g.addColorStop(0, `rgba(${AMBER},${0.16 * fv * fl})`); g.addColorStop(1, `rgba(${AMBER},0)`);
      cx.fillStyle = g; cx.fillRect(x - H * 0.32, H * 0.6, H * 0.64, H * 0.4 + 6);
    }
    cx.globalCompositeOperation = "source-over";
  }
  // velvet curtains at the edges and the valance across the top (not on phones)
  if (curt) {
    cx.globalAlpha = Math.min(1, L * 1.4);
    const cw = curt.width / dpr;
    for (const side of [0, 1]) {
      const sway = still ? 0 : Math.sin(t * Math.PI * 2 / 12 + side * 1.7) * 2.5;
      cx.save();
      if (side) { cx.translate(W, 0); cx.scale(-1, 1); }
      cx.drawImage(curt, sway - 3, 0, cw, H);
      cx.restore();
    }
    if (val) cx.drawImage(val, 0, 0, W, val.height / dpr);
    cx.globalAlpha = 1;
  }
  // a soft vignette
  const v = cx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H * 0.45, Math.max(W, H) * 0.8);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.55)");
  cx.fillStyle = v; cx.fillRect(0, 0, W, H);
}

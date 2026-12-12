// Visual effects: one pooled particle canvas over everything, plus small DOM helpers (shake, count-up,
// odometer digits, curtain transitions, magnetic buttons). Effects never run inside the input handler:
// callers queue them, and the canvas draws them on the next animation frame.

export const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const Q = { setting: "auto", low: false };

/* ---------- quality: auto drops to low when frames get slow ---------- */
const frameTimes = [];
let slowSince = 0;
export function setQuality(v) {
  Q.setting = v;
  Q.low = v === "low" || (v === "auto" && (navigator.deviceMemory || 8) < 4);
  document.documentElement.dataset.quality = Q.low ? "low" : "high";
}
export function sampleFrame(dt) {
  if (Q.setting !== "auto" || Q.low) return;
  frameTimes.push(dt); if (frameTimes.length > 60) frameTimes.shift();
  const sorted = [...frameTimes].sort((a, b) => a - b), median = sorted[sorted.length >> 1];
  if (median > 22) { if (!slowSince) slowSince = performance.now(); else if (performance.now() - slowSince > 2000) setQuality("low"), Q.setting = "auto"; }
  else slowSince = 0;
}

/* ---------- theme colours, read from CSS custom properties ---------- */
export const theme = { ink: [216, 178, 106], hot: [255, 246, 220], trail: "sparks" };
export function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const rgb = v => { const m = (cs.getPropertyValue(v) || "").trim().match(/\d+/g); return m && m.length >= 3 ? m.slice(0, 3).map(Number) : null; };
  theme.ink = rgb("--ink-rgb") || theme.ink;
  theme.trail = document.documentElement.dataset.trail || "sparks";
}

/* ---------- particle canvas ---------- */
let cv = null, cx = null, W = 0, H = 0, dpr = 1, running = false, last = 0;
const MAX = 200;
const parts = [];                 // live particles; dead ones go back to the free list
const free = [];
for (let i = 0; i < MAX; i++) free.push({});
const rings = [], beams = [], texts = [];

function ensure() {
  if (cv) return;
  cv = document.createElement("canvas");
  cv.id = "fxc";
  document.body.appendChild(cv);
  cx = cv.getContext("2d");
  resize(); addEventListener("resize", resize);
}
function resize() {
  dpr = Math.min(2, devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function spawn(o) {
  const p = free.pop();
  if (!p) return null;
  Object.assign(p, { vx: 0, vy: 0, g: 0, drag: 0.98, life: 1, age: 0, size: 2, rot: 0, vr: 0, kind: "spark", color: theme.ink, alpha: 1 }, o);
  parts.push(p);
  return p;
}
function wake() { ensure(); if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); } }

function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  cx.clearRect(0, 0, W, H);
  // beams: a soft vertical shaft from a note down to its key
  for (let i = beams.length - 1; i >= 0; i--) {
    const b = beams[i]; b.age += dt;
    const k = b.age / b.life; if (k >= 1) { beams.splice(i, 1); continue; }
    const a = (1 - k) * (1 - k) * 0.55, w = b.w * (1 - k * 0.4);
    const g = cx.createLinearGradient(0, b.y1, 0, b.y2);
    const [r, gg, bb] = b.color;
    g.addColorStop(0, `rgba(${r},${gg},${bb},0)`);
    g.addColorStop(0.2, `rgba(${r},${gg},${bb},${a})`);
    g.addColorStop(1, `rgba(${r},${gg},${bb},${a * 0.6})`);
    cx.fillStyle = g;
    cx.fillRect(b.x - w / 2, b.y1, w, b.y2 - b.y1);
    cx.fillStyle = `rgba(255,248,230,${a * 0.9})`;
    cx.fillRect(b.x - 0.75, b.y1, 1.5, b.y2 - b.y1);
  }
  // rings
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.age += dt;
    const k = r.age / r.life; if (k >= 1) { rings.splice(i, 1); continue; }
    const e = 1 - Math.pow(1 - k, 3);
    cx.strokeStyle = `rgba(${r.color.join(",")},${(1 - k) * r.alpha})`;
    cx.lineWidth = r.width * (1 - k) + 0.5;
    cx.beginPath(); cx.arc(r.x, r.y, Math.max(0, r.r0 + (r.r1 - r.r0) * e), 0, Math.PI * 2); cx.stroke();
  }
  // particles
  cx.globalCompositeOperation = "lighter";
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.age += dt;
    if (p.age >= p.life || p.y > H + 40) { parts.splice(i, 1); free.push(p); continue; }
    p.vx *= Math.pow(p.drag, dt * 60); p.vy = p.vy * Math.pow(p.drag, dt * 60) + p.g * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    draw(p);
  }
  cx.globalCompositeOperation = "source-over";
  // floating words ("Bravo!", the combo break)
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i]; t.age += dt;
    const k = t.age / t.life; if (k >= 1) { texts.splice(i, 1); continue; }
    cx.save();
    cx.globalAlpha = k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.6) / 0.4);
    cx.translate(t.x, t.y - k * t.rise);
    const s = 0.8 + 0.2 * Math.min(1, k / 0.15);
    cx.scale(s, s);
    cx.font = t.font; cx.textAlign = "center"; cx.fillStyle = t.fill;
    cx.shadowColor = "rgba(0,0,0,.6)"; cx.shadowBlur = 12;
    cx.fillText(t.text, 0, 0);
    cx.restore();
  }
  if (parts.length || rings.length || beams.length || texts.length) requestAnimationFrame(loop);
  else { running = false; cx.clearRect(0, 0, W, H); }
}

function draw(p) {
  const k = p.age / p.life, a = p.alpha * (1 - k);
  const [r, g, b] = p.color;
  if (p.kind === "spark") {
    const len = Math.min(18, Math.hypot(p.vx, p.vy) * 0.03) + 1;
    const ang = Math.atan2(p.vy, p.vx);
    cx.strokeStyle = `rgba(${r},${g},${b},${a})`;
    cx.lineWidth = p.size * (1 - k * 0.5); cx.lineCap = "round";
    cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(p.x - Math.cos(ang) * len, p.y - Math.sin(ang) * len); cx.stroke();
    if (k < 0.3) { cx.fillStyle = `rgba(255,250,235,${a})`; cx.beginPath(); cx.arc(p.x, p.y, Math.max(0, p.size * 0.6), 0, 6.3); cx.fill(); }
  } else if (p.kind === "star") {                  // a four-point twinkle
    const s = p.size * (1 + Math.sin(p.age * 30) * 0.3) * (1 - k * 0.6);
    cx.fillStyle = `rgba(${r},${g},${b},${a})`;
    cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot);
    cx.beginPath();
    for (let i = 0; i < 8; i++) { const rr = i % 2 ? s * 0.28 : s * 1.6; const an = i * Math.PI / 4; cx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
    cx.fill(); cx.restore();
  } else if (p.kind === "petal") {
    cx.globalCompositeOperation = "source-over";
    cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot);
    cx.scale(1, 0.55 + 0.45 * Math.sin(p.age * 4 + p.size));
    cx.fillStyle = `rgba(${r},${g},${b},${Math.min(1, a * 1.4)})`;
    cx.beginPath(); cx.ellipse(0, 0, p.size * 1.6, p.size, 0, 0, 6.3); cx.fill();
    cx.fillStyle = `rgba(255,255,255,${a * 0.25})`;
    cx.beginPath(); cx.ellipse(-p.size * 0.4, -p.size * 0.2, p.size * 0.6, p.size * 0.3, 0, 0, 6.3); cx.fill();
    cx.restore();
    cx.globalCompositeOperation = "lighter";
  } else if (p.kind === "ember") {
    const fl = 0.7 + Math.random() * 0.3;
    const grd = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, Math.max(0.01, p.size * 3));
    grd.addColorStop(0, `rgba(255,${200 - k * 120 | 0},${90 - k * 80 | 0},${a * fl})`);
    grd.addColorStop(1, "rgba(255,80,0,0)");
    cx.fillStyle = grd; cx.beginPath(); cx.arc(p.x, p.y, Math.max(0, p.size * 3), 0, 6.3); cx.fill();
  } else if (p.kind === "dust") {
    cx.fillStyle = `rgba(${r},${g},${b},${a * 0.6})`;
    cx.beginPath(); cx.arc(p.x, p.y, Math.max(0, p.size), 0, 6.3); cx.fill();
  } else if (p.kind === "shard") {
    cx.globalCompositeOperation = "source-over";
    cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot);
    cx.fillStyle = `rgba(${r},${g},${b},${a})`;
    cx.beginPath(); cx.moveTo(-p.size, -p.size * 0.6); cx.lineTo(p.size, 0); cx.lineTo(-p.size * 0.3, p.size * 0.7); cx.closePath(); cx.fill();
    cx.restore();
    cx.globalCompositeOperation = "lighter";
  }
}

/* ---------- public effects ---------- */
const rand = (a, b) => a + Math.random() * (b - a);
const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

// A hit: the player's trail style bursting from a point. power 1 = normal, 2 = fever.
export function burst(x, y, power = 1, style = theme.trail) {
  if (reduced.matches) return;
  wake();
  const n = Math.round((Q.low ? 4 : style === "petals" ? 7 : 12) * (power > 1 ? 2 : 1));
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(120, 340) * (power > 1 ? 1.3 : 1);
    if (style === "petals") spawn({ kind: "petal", x, y, vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp * 0.5 - 80, g: 260, drag: 0.95, life: rand(0.9, 1.4), size: rand(3, 5), rot: rand(0, 6), vr: rand(-6, 6), color: [232, 130, 140] });
    else if (style === "starlight") spawn({ kind: "star", x, y, vx: Math.cos(a) * sp * 0.5, vy: Math.sin(a) * sp * 0.5, g: -20, drag: 0.93, life: rand(0.6, 1.1), size: rand(2, 3.4), rot: rand(0, 1), vr: rand(-2, 2), color: [200, 220, 255] });
    else if (style === "embers") spawn({ kind: "ember", x, y, vx: Math.cos(a) * sp * 0.4, vy: Math.sin(a) * sp * 0.3 - 60, g: -140, drag: 0.94, life: rand(0.6, 1.2), size: rand(1.2, 2.4), color: [255, 140, 40] });
    else spawn({ kind: "spark", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, g: 520, drag: 0.94, life: rand(0.4, 0.75), size: rand(1.2, 2.2), color: theme.ink });
  }
  ring(x, y, power > 1 ? 46 : 32, theme.ink);
}
export function burstAt(el, power = 1) { const [x, y] = center(el); burst(x, y, power); }
export function ring(x, y, r1 = 32, color = theme.ink, life = 0.5, width = 2.5, alpha = 0.9) {
  if (reduced.matches) return;
  wake(); if (rings.length >= 16) rings.shift();
  rings.push({ x, y, r0: 4, r1, color, life, width, alpha, age: 0 });
}
export function beam(x, y1, y2, w = 16) {
  if (reduced.matches || Q.low) return;
  wake(); if (beams.length >= 12) beams.shift();
  beams.push({ x, y1, y2, w, color: theme.ink, life: 0.25, age: 0 });
}
export function dust(x, y, n = 40) {
  if (reduced.matches) return;
  wake();
  for (let i = 0; i < (Q.low ? n / 4 : n); i++) spawn({ kind: "dust", x: x + rand(-60, 60), y: y + rand(-30, 30), vx: rand(-60, 60), vy: rand(-80, 20), g: 60, drag: 0.96, life: rand(0.8, 1.6), size: rand(0.6, 1.8), color: [230, 210, 170] });
}
export function petals(n = 60, ms = 2500) {
  if (reduced.matches) return;
  const count = Q.low ? n / 3 : n;
  for (let i = 0; i < count; i++) setTimeout(() => {
    wake();
    const c = Math.random() < 0.7 ? [222, 112, 124] : [244, 214, 160];
    spawn({ kind: "petal", x: rand(0, W), y: -20, vx: rand(-30, 30), vy: rand(40, 110), g: 30, drag: 0.995, life: 5, size: rand(3.5, 6), rot: rand(0, 6), vr: rand(-3, 3), color: c });
  }, Math.random() * ms);
}
export function shards(x, y, n = 14, color = theme.ink) {
  if (reduced.matches) return;
  wake();
  for (let i = 0; i < (Q.low ? 5 : n); i++) spawn({ kind: "shard", x: x + rand(-20, 20), y: y + rand(-14, 14), vx: rand(-120, 120), vy: rand(-160, -20), g: 900, drag: 0.98, life: rand(0.7, 1.1), size: rand(3, 7), rot: rand(0, 6), vr: rand(-12, 12), color });
}
export function word(text, x, y, { size = 64, color = "#f5deaa", life = 1.4, rise = 30 } = {}) {
  wake();
  texts.push({ text, x, y, font: `italic 500 ${size}px "Cormorant Garamond", Georgia, serif`, fill: color, life, rise, age: 0 });
}
export function sparksFrom(el, n = 18) {
  const [x, y] = center(el);
  if (reduced.matches) return;
  wake();
  for (let i = 0; i < (Q.low ? 6 : n); i++) {
    const a = rand(0, Math.PI * 2), sp = rand(80, 260);
    spawn({ kind: "spark", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 300, drag: 0.93, life: rand(0.5, 0.9), size: rand(1, 2), color: [245, 222, 170] });
  }
}

/* ---------- DOM helpers ---------- */
export function shake(el, amp = 4, ms = 180, times = 3) {
  if (!el || reduced.matches) return;
  const k = [];
  for (let i = 0; i <= times * 2; i++) k.push({ transform: `translateX(${i === times * 2 ? 0 : (i % 2 ? -amp : amp) * (1 - i / (times * 2))}px)` });
  el.animate(k, { duration: ms, easing: "ease-out" });
}
export function bump(el, s = 1.12, ms = 160) {
  if (!el || reduced.matches) return;
  el.animate([{ transform: "scale(1)" }, { transform: `scale(${s})` }, { transform: "scale(1)" }], { duration: ms, easing: "cubic-bezier(.3,1.6,.5,1)" });
}
const easeOut = t => 1 - Math.pow(1 - t, 3);
export function countUp(el, to, ms = 600, fmt = v => Math.round(v).toLocaleString("en")) {
  if (!el) return;
  if (reduced.matches || !isFinite(to)) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = fmt(to * easeOut(k));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// Odometer: each digit is a column that rolls to its new place.
export function odometer(el, value) {
  if (!el) return;
  const txt = String(value);
  if (el.dataset.v === txt) return;
  el.dataset.v = txt;
  el.setAttribute("aria-label", txt);
  if (reduced.matches) { el.textContent = txt; return; }
  let cols = [...el.querySelectorAll(".odo-c")];
  if (!el.classList.contains("odo") || cols.length !== txt.length || [...txt].some((c, i) => /\d/.test(c) !== !!cols[i]?.dataset.d)) {
    el.classList.add("odo");
    el.innerHTML = [...txt].map(c => /\d/.test(c)
      ? `<span class="odo-c" data-d="1" aria-hidden="true"><span class="odo-s">${"0123456789".split("").map(d => `<i>${d}</i>`).join("")}</span></span>`
      : `<span class="odo-c" aria-hidden="true">${c}</span>`).join("");
    cols = [...el.querySelectorAll(".odo-c")];
  }
  [...txt].forEach((c, i) => {
    const col = cols[i];
    if (col.dataset.d) col.firstChild.style.transform = `translateY(${-Number(c) * 10}%)`;
    else col.textContent = c;
  });
}

/* ---------- curtain transition between screens ---------- */
let curtain = null;
export function curtainSwap(fn, sound) {
  if (reduced.matches) {
    document.body.animate([{ opacity: 1 }, { opacity: 0.4 }, { opacity: 1 }], { duration: 300 });
    fn(); return Promise.resolve();
  }
  if (!curtain) {
    curtain = document.createElement("div");
    curtain.className = "curtain";
    curtain.innerHTML = `<i class="cl"></i><i class="cr"></i>`;
    document.body.appendChild(curtain);
  }
  sound && sound();
  curtain.classList.remove("open"); curtain.classList.add("on");
  void curtain.offsetWidth;
  curtain.classList.add("shut");
  return new Promise(res => setTimeout(() => {
    fn();
    curtain.classList.remove("shut"); curtain.classList.add("open");
    setTimeout(() => { curtain.classList.remove("on", "open"); res(); }, 400);
  }, 330));
}

// A card grows into the full page before play starts.
export function grow(fromEl, color = "var(--paper)") {
  if (!fromEl || reduced.matches) return Promise.resolve();
  const r = fromEl.getBoundingClientRect();
  const d = document.createElement("div");
  d.className = "grow";
  d.style.background = color;
  Object.assign(d.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  document.body.appendChild(d);
  const tx = innerWidth / 2 - (r.left + r.width / 2), ty = innerHeight * 0.42 - (r.top + r.height / 2);
  const sx = Math.min(innerWidth * 0.92, 1100) / r.width, sy = innerHeight * 0.5 / r.height;
  const a = d.animate([
    { transform: "translate(0,0) scale(1,1)", opacity: 1, borderRadius: "18px" },
    { transform: `translate(${tx}px,${ty}px) scale(${sx},${sy})`, opacity: 1, borderRadius: "6px", offset: 0.75 },
    { transform: `translate(${tx}px,${ty}px) scale(${sx},${sy})`, opacity: 0, borderRadius: "6px" },
  ], { duration: 560, easing: "cubic-bezier(.6,0,.2,1)" });
  a.onfinish = () => d.remove();
  return new Promise(res => setTimeout(res, 380));
}

// A page that turns away (practice page change).
export function pageTurn(el, ms = 560) {
  if (!el || reduced.matches) return Promise.resolve();
  const ghost = el.cloneNode(true);
  const host = el.closest(".paper") || el.offsetParent || document.body;
  const r = el.getBoundingClientRect(), pr = host.getBoundingClientRect();
  ghost.classList.add("turning");
  Object.assign(ghost.style, { position: "absolute", left: (r.left - pr.left) + "px", top: (r.top - pr.top) + "px", width: r.width + "px", height: r.height + "px", margin: 0 });
  host.appendChild(ghost);
  const a = ghost.animate([
    { transform: "perspective(1600px) rotateY(0deg)", filter: "brightness(1)", opacity: 1 },
    { transform: "perspective(1600px) rotateY(-100deg)", filter: "brightness(.7)", opacity: 1, offset: 0.6 },
    { transform: "perspective(1600px) rotateY(-180deg)", filter: "brightness(.5)", opacity: 0 },
  ], { duration: ms, easing: "cubic-bezier(.55,0,.35,1)" });
  a.onfinish = () => ghost.remove();
  return new Promise(res => setTimeout(res, ms * 0.25));
}

/* ---------- magnetic buttons and press ripples ---------- */
export function magnetic(root = document) {
  const fine = matchMedia("(pointer: fine)").matches;
  root.addEventListener("pointermove", e => {
    if (!fine || reduced.matches) return;
    const b = e.target.closest?.(".btn, .mode, .icon-btn, .lvl:not(.locked)");
    document.querySelectorAll(".mag").forEach(x => { if (x !== b) { x.classList.remove("mag"); x.style.translate = ""; } });
    if (!b) return;
    const r = b.getBoundingClientRect();
    const dx = (e.clientX - r.left - r.width / 2) / (r.width / 2), dy = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    b.classList.add("mag");
    b.style.translate = `${(dx * 3).toFixed(1)}px ${(dy * 3).toFixed(1)}px`;
    b.style.setProperty("--mx", ((e.clientX - r.left) / r.width * 100).toFixed(1) + "%");
    b.style.setProperty("--my", ((e.clientY - r.top) / r.height * 100).toFixed(1) + "%");
  }, { passive: true });
  root.addEventListener("pointerdown", e => {
    const b = e.target.closest?.(".btn, .mode, .mode-row, .choice, .icon-btn");
    if (!b || reduced.matches) return;
    const r = b.getBoundingClientRect();
    const s = document.createElement("i");
    s.className = "ripple";
    const d = Math.max(r.width, r.height) * 2.2;
    Object.assign(s.style, { width: d + "px", height: d + "px", left: (e.clientX - r.left - d / 2) + "px", top: (e.clientY - r.top - d / 2) + "px" });
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.appendChild(s);
    setTimeout(() => s.remove(), 650);
  }, { passive: true });
}

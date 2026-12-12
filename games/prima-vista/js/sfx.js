// Synthesised sounds: hall ambience, applause, chimes, flourishes, timpani, whooshes, page flips and clacks.
// Nothing here is sampled except the piano notes, which come from the grand in audio.js.
import * as audio from "./audio.js?v=15";

// During play with the microphone, pitched sounds would be heard as notes. Those are muted then.
export const state = { micPlay: false };
const pitchedOk = () => !state.micPlay;

let noiseBuf = null;
function noise() {
  const { ctx } = audio.buses();
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}
// One shaped noise burst through a filter.
function burst(at, { dur = 0.1, type = "bandpass", f = 1000, f2 = null, q = 1, v = 0.1, attack = 0.002, dest = null, pan = 0 } = {}) {
  const { ctx, sfx } = audio.buses();
  const s = ctx.createBufferSource(); s.buffer = noise();
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.Q.value = q;
  fl.frequency.setValueAtTime(f, at);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(v, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  let node = s.connect(fl).connect(g);
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
  node.connect(dest || sfx);
  s.start(at, Math.random() * 1.5); s.stop(at + dur + 0.05);
}
function tone(at, f, { dur = 0.3, v = 0.05, type = "sine", f2 = null, attack = 0.006, dest = null } = {}) {
  const { ctx, sfx } = audio.buses();
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, at);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(v, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(dest || sfx); o.start(at); o.stop(at + dur + 0.05);
}
const now = () => audio.buses().ctx.currentTime;
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

/* ---------- small interface sounds ---------- */
export function whoosh() { burst(now(), { dur: 0.34, f: 380, f2: 1400, q: 0.7, v: 0.05, attack: 0.14 }); }
export function pageFlip() {
  const t = now();
  burst(t, { dur: 0.32, f: 1800, f2: 5200, q: 0.9, v: 0.06, attack: 0.08 });
  for (let i = 0; i < 4; i++) burst(t + 0.05 + i * 0.05 + Math.random() * 0.03, { dur: 0.025, type: "highpass", f: 3000, v: 0.03 });
}
export function lever(on = true) {
  const t = now();
  burst(t, { dur: 0.03, type: "highpass", f: 2600, v: 0.08 });
  tone(t + 0.012, on ? 2100 : 1600, { dur: 0.05, v: 0.025, type: "triangle" });
  burst(t + 0.05, { dur: 0.04, f: 900, q: 2, v: 0.05 });
}
export function clack() {
  const t = now();
  [0, 0.04].forEach((d, i) => { burst(t + d, { dur: 0.06, f: i ? 1400 : 2000, q: 3, v: 0.16 }); tone(t + d, i ? 140 : 190, { dur: 0.08, v: 0.08, type: "triangle" }); });
}
export function thunk() {
  const t = now();
  tone(t, 110, { dur: 0.22, v: 0.14, f2: 60, type: "sine" });
  burst(t, { dur: 0.12, type: "lowpass", f: 500, v: 0.12 });
}
export function hover() { tone(now(), 3400, { dur: 0.018, v: 0.006 }); }

/* ---------- musical rewards ---------- */
// Sine bell: the fundamental plus an inharmonic partial at 2.76.
export function bell(f, at = now(), v = 0.05, dur = 1.4) {
  tone(at, f, { dur, v, attack: 0.003 });
  tone(at, f * 2.76, { dur: dur * 0.35, v: v * 0.45, attack: 0.002 });
  tone(at, f * 5.4, { dur: dur * 0.15, v: v * 0.15, attack: 0.002 });
}
export function chime(m) { if (pitchedOk()) bell(hz(m), now(), 0.05, 1.2); }
export function starDrop(i) {
  const m = [84, 88, 91][i] || 96;
  const t = now();
  audio.playNote(m, 70, t, 1.4, audio.buses().sfx);
  bell(hz(m), t, 0.035, 1.6);
  burst(t, { dur: 0.08, type: "lowpass", f: 300, v: 0.08 });
}
export function flourish() {
  const t = now(), seq = [72, 76, 79, 84, 88, 91, 96];
  seq.forEach((m, i) => audio.playNote(m, 54 + i * 3, t + i * 0.05, 1.2, audio.buses().sfx));
  shimmer(t + 0.35, 1.8);
}
export function shimmer(at = now(), dur = 1.6) {
  [2093, 2637, 3136, 4186].forEach((f, i) => tone(at + i * 0.04, f * (1 + (Math.random() - 0.5) * 0.004), { dur, v: 0.008, attack: 0.3 }));
}
export function unlock() {
  const t = now();
  for (let i = 0; i <= 12; i++) audio.playNote(60 + [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 24][i], 46, t + i * 0.035, 0.5, audio.buses().sfx);
  [72, 76, 79, 84].forEach(m => bell(hz(m), t + 0.5, 0.03, 2.2));
}
export function roll(ms = [60, 64, 67, 72], gap = 0.06, vel = 62) {
  const t = now();
  ms.forEach((m, i) => audio.playNote(m, vel, t + i * gap, 1.8, audio.buses().sfx));
}
export function dun() {
  if (!pitchedOk()) return;
  const t = now();
  tone(t, 98, { dur: 0.5, v: 0.12, f2: 70, type: "triangle", attack: 0.004 });
  audio.playNote(36, 64, t, 0.6, audio.buses().sfx);
}
export function tick(loud) { burst(now(), { dur: 0.035, type: "highpass", f: loud ? 3000 : 4200, v: loud ? 0.07 : 0.035 }); }

// Fever: a timpani roll swelling into a cymbal.
export function feverStart() {
  if (!pitchedOk()) return;
  const { ctx, sfx } = audio.buses();
  const t = now();
  const o = ctx.createOscillator(), g = ctx.createGain(), am = ctx.createOscillator(), amg = ctx.createGain();
  o.type = "sine"; o.frequency.setValueAtTime(82, t); o.frequency.linearRampToValueAtTime(90, t + 0.5);
  am.frequency.value = 17; amg.gain.value = 0.5;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
  am.connect(amg).connect(g.gain);
  o.connect(g).connect(sfx); o.start(t); am.start(t); o.stop(t + 1.4); am.stop(t + 1.4);
  for (let i = 0; i < 10; i++) burst(t + i * 0.05, { dur: 0.06, type: "lowpass", f: 180, v: 0.03 + i * 0.008 });
  burst(t + 0.05, { dur: 1.6, type: "highpass", f: 6000, v: 0.05, attack: 0.5 });
}

// Applause: many single claps, each a tiny burst of filtered noise at a random moment.
export function applause(stars) {
  if (stars <= 0) return;
  const { ctx, sfx } = audio.buses();
  const t = now() + 0.05;
  const len = [0, 1.2, 2.5, 4][stars], n = [0, 120, 200, 300][stars], peak = [0, 0.05, 0.07, 0.09][stars];
  const bus = ctx.createGain(); bus.gain.value = 1; bus.connect(sfx);
  for (let i = 0; i < n; i++) {
    const u = Math.pow(Math.random(), 0.8);
    const at = t + u * len;
    const env = Math.min(1, u * 5) * (1 - Math.pow(u, 2.5) * 0.85);
    burst(at, { dur: 0.006 + Math.random() * 0.008, f: 800 + Math.random() * 1700, q: 1.4, v: peak * (0.4 + Math.random() * 0.6) * env, attack: 0.001, dest: bus, pan: Math.random() * 1.6 - 0.8 });
  }
  burst(t, { dur: len + 0.4, f: 1500, q: 0.4, v: peak * 0.12, attack: len * 0.3, dest: bus });
  if (stars === 3) for (let i = 0; i < 3; i++) {
    const at = t + 0.6 + i * 0.7 + Math.random() * 0.3;
    tone(at, 1500, { dur: 0.32, v: 0.018, f2: 2900 });
    tone(at + 0.34, 2600, { dur: 0.4, v: 0.014, f2: 2100 });
  }
}

/* ---------- the intro ---------- */
// An orchestra tuning A: a saw through two vowel formants, swelling and fading.
export function tuningA() {
  const { ctx, sfx } = audio.buses();
  const t = now();
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.03, t + 0.7); out.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3200;
  out.connect(lp).connect(sfx);
  [[440, 0], [440.8, 0.4], [220, 0.2]].forEach(([f, d]) => {
    const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = f;
    const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 5.2; vg.gain.value = 1.6;
    vib.connect(vg).connect(o.frequency);
    [[1050, 6, 1], [2700, 8, 0.4]].forEach(([ff, q, gg]) => {
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = ff; bp.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gg * (f < 300 ? 0.5 : 1);
      o.connect(bp).connect(g).connect(out);
    });
    o.start(t + d); vib.start(t + d); o.stop(t + 2); vib.stop(t + 2);
  });
}

/* ---------- ambience: the room itself ---------- */
let amb = null, creakTimer = 0;
export function ambience(on) {
  const { ctx, amb: bus } = audio.buses();
  const t = ctx.currentTime;
  if (on && !amb) {
    const len = ctx.sampleRate * 6, b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let last = 0;
      for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
      const fade = 2000; for (let i = 0; i < fade; i++) { d[i] *= i / fade; d[len - 1 - i] *= i / fade; }
    }
    const src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 400;
    const g = ctx.createGain(); g.gain.value = 0.006;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.05; lg.gain.value = 0.002;
    lfo.connect(lg).connect(g.gain);
    src.connect(lp).connect(g).connect(bus);
    src.start(); lfo.start();
    amb = { src, lfo };
    scheduleLife();
  }
  bus.gain.cancelScheduledValues(t);
  bus.gain.setValueAtTime(bus.gain.value, t);
  bus.gain.linearRampToValueAtTime(on ? 1 : 0, t + 0.8);
  if (!on) clearTimeout(creakTimer);
  else if (amb && !creakTimer) scheduleLife();
}
function scheduleLife() {
  clearTimeout(creakTimer);
  creakTimer = setTimeout(() => {
    creakTimer = 0;
    const { amb: bus, ctx } = audio.buses();
    if (bus.gain.value < 0.5) return;
    const t = ctx.currentTime;
    if (Math.random() < 0.6) {     // a chair creak: a slow train of tiny clicks
      const n = 8 + Math.floor(Math.random() * 10), rate = 0.018 + Math.random() * 0.02, f = 400 + Math.random() * 500, pan = Math.random() * 1.4 - 0.7;
      for (let i = 0; i < n; i++) burst(t + i * rate * (1 + i * 0.04), { dur: 0.012, f: f * (1 - i * 0.01), q: 8, v: 0.012, dest: bus, pan });
    } else {                       // a distant cough
      const pan = Math.random() * 1.4 - 0.7;
      [0, 0.22].forEach((d, i) => burst(t + d, { dur: 0.16, f: 650 - i * 80, q: 1.2, v: 0.008, attack: 0.012, dest: bus, pan }));
    }
    scheduleLife();
  }, 20000 + Math.random() * 20000);
}

/* ---------- fever pad: a soft shimmer on the tonic and fifth ---------- */
let pad = null;
export function padStart(tonicMidi) {
  if (pad || !pitchedOk()) return;
  const { ctx, sfx } = audio.buses();
  const t = ctx.currentTime;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.022, t + 1.2);
  g.connect(sfx);
  const oscs = [];
  [tonicMidi, tonicMidi + 7, tonicMidi + 12, tonicMidi + 19].forEach((m, i) => {
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = hz(m) * (1 + (i % 2 ? 0.002 : -0.002));
    const og = ctx.createGain(); og.gain.value = [1, 0.6, 0.45, 0.25][i];
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.3 + i * 0.17; lg.gain.value = 0.25 * og.gain.value;
    lfo.connect(lg).connect(og.gain);
    o.connect(og).connect(g); o.start(t); lfo.start(t);
    oscs.push(o, lfo);
  });
  pad = { g, oscs };
}
export function padStop() {
  if (!pad) return;
  const { ctx } = audio.buses();
  const t = ctx.currentTime, p = pad; pad = null;
  p.g.gain.cancelScheduledValues(t); p.g.gain.setValueAtTime(p.g.gain.value, t); p.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  p.oscs.forEach(o => o.stop(t + 0.7));
}

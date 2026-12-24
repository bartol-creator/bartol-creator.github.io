// Sound: Salamander Grand Piano samples (Alexander Holm, CC-BY 3.0), a metronome and soft interface sounds.
let ctx = null, master = null, pianoBus = null, reverb = null, wet = null, clickBus = null, sfxBus = null, ambBus = null, accBus = null;
const buffers = new Map();       // midi -> AudioBuffer
const loading = new Map();
const voices = new Map();        // midi -> { src, gain }
const SAMPLE_NOTES = [];
const NAMES = ["C", "Ds", "Fs", "A"], OFFS = [0, 3, 6, 9];
for (let o = 0; o <= 8; o++) NAMES.forEach((n, i) => {
  const m = (o + 1) * 12 + OFFS[i];
  if (m >= 21 && m <= 108) SAMPLE_NOTES.push({ m, file: n + o + ".mp3" });
});
const base = new URL("../samples/", import.meta.url).href;

export const settings = { piano: true, volume: 0.8, metronome: 0.7, room: "hall" };

// Room presets: reverb send and tail length.
export const ROOMS = { dry: [0.05, 0.8], studio: [0.14, 1.6], hall: [0.24, 2.6], cathedral: [0.36, 4.2] };
let wetBase = 0.24, wetBoost = 0;

export function context() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    reverb = ctx.createConvolver();
    wet = ctx.createGain();
    reverb.connect(wet).connect(master);
    pianoBus = ctx.createGain(); pianoBus.gain.value = settings.volume;
    pianoBus.connect(master); pianoBus.connect(reverb);
    // accompaniment: its own soft, darker bus so the melody stays in front
    accBus = ctx.createGain(); accBus.gain.value = 0.8;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2200; lp.Q.value = 0.3;
    accBus.connect(lp).connect(pianoBus);
    // interface and reward sounds, with a little of the hall on them
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9;
    const send = ctx.createGain(); send.gain.value = 0.7;
    sfxBus.connect(master); sfxBus.connect(send).connect(reverb);
    ambBus = ctx.createGain(); ambBus.gain.value = 0; ambBus.connect(master);
    clickBus = ctx.createGain(); clickBus.gain.value = settings.metronome; clickBus.connect(master);
    setRoom(settings.room);
  }
  // iOS also leaves the context "interrupted" (after the microphone, a call, or the screen locking)
  if (ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(() => {});
  return ctx;
}
// Every touch or key wakes the sound again, so playback started later from a timer still sounds.
["pointerdown", "keydown", "touchend"].forEach(t => addEventListener(t, () => { if (ctx && ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(() => {}); }, { capture: true, passive: true }));
// Loads the samples a list of notes needs; resolves when all are ready.
export function ensure(midis) {
  context();
  const need = [...new Set(midis.map(m => nearest(m)))];
  return Promise.all(need.map(s => load(s).catch(() => null)));
}
export function buses() { context(); return { ctx, master, piano: pianoBus, acc: accBus, sfx: sfxBus, amb: ambBus, reverb, wet }; }
export function setVolume(v) { settings.volume = v; if (pianoBus) pianoBus.gain.value = v; }
export function setMetronomeVolume(v) { settings.metronome = v; if (clickBus) clickBus.gain.value = v; }
export function setRoom(name) {
  settings.room = ROOMS[name] ? name : "hall";
  if (!ctx) return;
  const [w, tail] = ROOMS[settings.room];
  wetBase = w;
  reverb.buffer = hallImpulse(tail);
  wet.gain.setTargetAtTime(wetBase + wetBoost, ctx.currentTime, 0.1);
}
// Fever makes the hall bloom: more reverb.
export function setWetBoost(b) {
  wetBoost = b;
  if (ctx) wet.gain.setTargetAtTime(wetBase + b, ctx.currentTime, 0.4);
}

// A synthesised concert-hall impulse: pre-delay, early reflections, then a tail that darkens as it decays.
function hallImpulse(tail) {
  const rate = ctx.sampleRate, len = Math.floor(rate * (tail + 0.1)), buf = ctx.createBuffer(2, len, rate);
  const pre = Math.floor(0.018 * rate);
  const taps = [[7, 0.5, 0.3], [13, 0.42, 0.55], [19, 0.36, 0.4], [26, 0.3, 0.62], [33, 0.25, 0.35], [42, 0.2, 0.5]];
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    taps.forEach(([ms, g, pan]) => {
      const i = pre + Math.floor((ms + (c ? 1.7 : 0)) * rate / 1000);
      if (i < len) d[i] += g * (c ? 1 - pan : pan) * 1.6 * (Math.random() < 0.5 ? -1 : 1);
    });
    let lp = 0;
    const k = Math.log(1000) / (tail * rate);       // -60 dB at the tail length
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / rate;
      const cutoff = 9000 - (6500 * Math.min(1, t / tail));
      const a = 1 - Math.exp(-2 * Math.PI * cutoff / rate);
      lp += a * ((Math.random() * 2 - 1) - lp);
      const fadeIn = Math.min(1, t / 0.03);
      d[i] += lp * Math.exp(-k * (i - pre)) * fadeIn * 0.9;
    }
  }
  return buf;
}

function nearest(m) {
  let best = SAMPLE_NOTES[0];
  for (const s of SAMPLE_NOTES) if (Math.abs(s.m - m) < Math.abs(best.m - m)) best = s;
  return best;
}
function load(s) {
  if (buffers.has(s.m)) return Promise.resolve(buffers.get(s.m));
  if (loading.has(s.m)) return loading.get(s.m);
  const p = fetch(base + s.file).then(r => r.arrayBuffer()).then(a => context().decodeAudioData(a)).then(b => { buffers.set(s.m, b); return b; });
  loading.set(s.m, p);
  return p;
}
// Loads the samples covering a MIDI range in the background (all of them, lowest priority first in range).
export function preload(lo = 36, hi = 96) {
  context();
  const list = SAMPLE_NOTES.filter(s => s.m >= lo - 3 && s.m <= hi + 3);
  return Promise.all(list.map(load)).then(() => SAMPLE_NOTES.forEach(load));
}
export function loadedCount() { return buffers.size; }

// Every note the app itself plays, in performance.now() ms: through the speakers it reaches the microphone too, and
// the mic listener must not take it for the player (mic.js selfStruck).
export const selfLog = [];
export function logSelf(m, when, dur) {
  const at = performance.now() + (when - ctx.currentTime) * 1000;
  const now = performance.now();
  while (selfLog.length && (selfLog.length > 400 || selfLog[0][2] < now - 3000)) selfLog.shift();
  selfLog.push([m, at, at + dur * 1000]);
}

export function noteOn(m, velocity = 90, when = 0, force = false) {
  if (!settings.piano && !force) return;
  const c = context();
  const s = nearest(m);
  const buf = buffers.get(s.m);
  if (!buf) { load(s); return; }
  noteOff(m, 0.05);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, (m - s.m) / 12);
  const g = c.createGain();
  const v = Math.pow(velocity / 127, 1.6) * 1.1 + 0.03;
  const t = when || c.currentTime;
  g.gain.setValueAtTime(v, t);
  src.connect(g).connect(pianoBus);
  src.start(t); logSelf(m, t, 1.5);
  voices.set(m, { src, g });
}
export function noteOff(m, release = 0.45) {
  const v = voices.get(m);
  if (!v || !ctx) return;
  const t = ctx.currentTime;
  v.g.gain.cancelScheduledValues(t);
  v.g.gain.setValueAtTime(v.g.gain.value, t);
  v.g.gain.setTargetAtTime(0, t, release / 4);
  v.src.stop(t + release * 2);
  voices.delete(m);
}
// A note that is not tied to a key: the accompaniment and reward flourishes use these, so they never cut
// off a note the player is holding.
export function playNote(m, velocity = 70, when = 0, dur = 0.8, dest = null) {
  const c = context();
  const s = nearest(m);
  const buf = buffers.get(s.m);
  if (!buf) { load(s); return; }
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, (m - s.m) / 12);
  const g = c.createGain();
  const v = Math.pow(velocity / 127, 1.6) * 1.1 + 0.02;
  const t = Math.max(c.currentTime, when || c.currentTime);
  g.gain.setValueAtTime(v, t);
  g.gain.setTargetAtTime(0, t + dur, 0.12);
  src.connect(g).connect(dest || pianoBus);
  src.start(t); src.stop(t + dur + 0.8); logSelf(m, t, dur + 0.3);
  free.add(src); src.onended = () => free.delete(src);
  return src;
}
const free = new Set();
export function stopFree() { const t = ctx ? ctx.currentTime : 0; free.forEach(s => { try { s.stop(t + 0.05); } catch (e) {} }); free.clear(); }
export function allOff() { for (const m of [...voices.keys()]) noteOff(m, 0.2); }

// Plays a list of notes (midi arrays) as a chord, or an arpeggio with spread seconds.
export function playChord(ms, dur = 1.2, vel = 80, spread = 0) {
  const c = context();
  ms.forEach((m, i) => {
    const when = c.currentTime + i * spread;
    noteOn(m, vel, when, true);
    setTimeout(() => noteOff(m, 0.6), (dur + i * spread) * 1000);
  });
}

// Metronome click at an AudioContext time.
export function click(when, accent = false, sub = false) {
  const c = context();
  if (sub) {   // a subdivision: a short, high, quiet tick
    const o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(2200, when);
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(0.22, when + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.035);
    o.connect(g).connect(clickBus); o.start(when); o.stop(when + 0.05);
    return;
  }
  const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
  o.type = "triangle";
  o.frequency.setValueAtTime(accent ? 1680 : 1180, when);
  o.frequency.exponentialRampToValueAtTime(accent ? 900 : 700, when + 0.05);
  f.type = "bandpass"; f.frequency.value = accent ? 1500 : 1100; f.Q.value = 1.2;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(accent ? 0.9 : 0.55, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
  o.connect(f).connect(g).connect(clickBus);
  o.start(when); o.stop(when + 0.09);
}

// performance.now() milliseconds to AudioContext seconds.
export function perfToCtx(ms) {
  const c = context();
  return c.currentTime + (ms - performance.now()) / 1000;
}
export function outputLatencyMs() { return ctx ? ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000 : 0; }

// Interface sounds: quiet sine blips, a warm chime for success.
export function ui(kind) {
  const c = context();
  const t = c.currentTime;
  const tone = (f, at, d, v, type = "sine") => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + at);
    g.gain.exponentialRampToValueAtTime(v, t + at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + at + d);
    o.connect(g).connect(sfxBus); o.start(t + at); o.stop(t + at + d + 0.05);
  };
  if (kind === "tap") { tone(1320, 0, 0.05, 0.04); tone(2640, 0.004, 0.03, 0.012); }
  else if (kind === "hover") tone(3100, 0, 0.02, 0.008);
  else if (kind === "wrong") { tone(155, 0, 0.18, 0.12, "triangle"); tone(146, 0.03, 0.2, 0.08, "triangle"); }
  else if (kind === "star") { tone(1568, 0, 0.5, 0.06); tone(2349, 0.04, 0.6, 0.035); }
  else if (kind === "open") { tone(660, 0, 0.12, 0.04); tone(990, 0.05, 0.16, 0.035); }
  else if (kind === "success") { playChord([72, 76, 79, 84], 1.6, 50, 0.07); }
  else if (kind === "unlock") { playChord([60, 67, 72, 76, 79, 84, 88], 2.6, 55, 0.11); }
}

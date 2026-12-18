// Acoustic piano through the microphone. Two listeners work together:
// 1. Verification (like the big piano apps): the game says which notes it expects, and for each of them the spectrum
//    is checked for its harmonics suddenly growing. A note that is only ringing on doesn't grow, a new strike does,
//    so pedal and legato don't fool it. Chords are each of their notes verified on their own. Learned per piano.
// 2. Pitch reading (McLeod method on a 2x decimated signal, energy onsets) names any note, so wrong notes are heard
//    too. While notes are expected, a wrong reading waits a moment in case the verifier hears the right one.
// 3. The ear (js/ear/): Magenta's Onsets & Frames piano-transcription model, onset head only, run frame by frame in a
//    worker. Once it is running it alone decides which keys were struck; the two listeners above keep the level,
//    the timing of each strike and the checks a wrong note must still pass (a voice or a knock isn't a piano).
import { emit, state } from "./input.js?v=16";
import { context, selfLog, outputLatencyMs } from "./audio.js?v=16";

let stream = null, src = null, timeAn = null, freqAn = null, vAn = null, timer = null;
let buf = null, dec = null, nsdf = null, spec = null;
let gate = 0.004, floor = 0.0015, current = null, currentSince = 0, lastOnset = -1e9, onsetUsed = true;
let candidate = null, candCount = 0, strength = 0, peak = 0, lastTick = 0, specAt = -1, specTop = -200;
const hist = [];                 // recent ticks: { t, rms, hf }
const recent = new Map();        // midi -> when it was last reported (to ignore notes still ringing from before)
let expected = [];
// The notes the player is expected to play next.
export function setExpect(midis) { note("expect", midis ? [...midis] : null); expected = midis ? [...new Set(midis)] : []; expHist.push([performance.now(), expected]); if (expHist.length > 12) expHist.shift(); }
const expHist = [];         // [when, expected]: the ear decides ~0.2 s late, by what was expected at the strike
export const meter = { rms: 0, midi: null, clarity: 0 };
export const supported = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
export let latencyMs = 70;      // detection delay compensation, set by calibration
export function setLatency(ms) { latencyMs = ms; }
const GATE_KEY = "primavista.micfloor";
try { const f = +localStorage.getItem(GATE_KEY); if (f > 0 && f < 0.05) floor = f; } catch (e) {}

export async function start() {
  const c = context();
  if (!stream) {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    src = c.createMediaStreamSource(stream);
    timeAn = c.createAnalyser(); timeAn.fftSize = 2048; timeAn.smoothingTimeConstant = 0;
    freqAn = c.createAnalyser(); freqAn.fftSize = 8192; freqAn.smoothingTimeConstant = 0; freqAn.minDecibels = -140;
    vAn = c.createAnalyser(); vAn.fftSize = 4096; vAn.smoothingTimeConstant = 0; vAn.minDecibels = -140;
    src.connect(timeAn); src.connect(freqAn); src.connect(vAn);
    startTape(c);
    vRing = Array.from({ length: 26 }, () => ({ t: -1e9, s: new Float32Array(vAn.frequencyBinCount), l: new Float32Array(freqAn.frequencyBinCount) }));
    noiseSpec = null; noiseL = null;
    buf = new Float32Array(timeAn.fftSize);
    dec = new Float32Array(timeAn.fftSize / 2);
    nsdf = new Float32Array(dec.length);
    spec = new Float32Array(freqAn.frequencyBinCount);
  }
  earStart(c);
  if (!timer) { timer = setInterval(tick, 10); earRun(true); }
  state.source = "mic";
  state.device = stream.getAudioTracks()[0]?.label || "Microphone";
  return state.device;
}
export function stop() {
  clearInterval(timer); timer = null; earRun(false);
  releaseAll(performance.now()); current = null; pending = null;
  try { localStorage.setItem(GATE_KEY, String(floor)); } catch (e) {}
}
// The raw microphone stream, for recording a take (null until started).
export function getStream() { return stream; }
export function active() { return !!timer; }

// Listens to the room for a second and learns its noise floor. The floor keeps adapting while you play, so this
// only gives it a head start.
export async function calibrateNoise(ms = 1000) {
  await start();
  const samples = [];
  const t0 = performance.now();
  while (performance.now() - t0 < ms) { await new Promise(r => setTimeout(r, 25)); samples.push(meter.rms); }
  samples.sort((a, b) => a - b);
  floor = Math.max(0.0003, samples[Math.floor(samples.length * 0.3)] || 0.001);
  try { localStorage.setItem(GATE_KEY, String(floor)); } catch (e) {}
  return gateNow();
}
// The level a note has to reach: well above the room, and never so low that hiss counts.
const gateNow = () => Math.max(0.0009, floor * 2.4);

// How a note is heard. Every key press starts with a hammer strike: a jump in loudness and in the high, scratchy
// part of the sound. Each strike opens a short window in which the pitch is read from the sound that came after
// it only, so a note still ringing from before (pedal, legato) can't be mistaken for the new one. Without a strike
// a note is only taken when it is clear, steady and not one that was just ringing.
function tick() {
  timeAn.getFloatTimeDomainData(buf);
  const now = performance.now(); lastTick = now;
  const sr = context().sampleRate;
  const off = now - context().currentTime * 1000; ctxOff = ctxOff == null || Math.abs(off - ctxOff) > 200 ? off : ctxOff * 0.95 + off * 0.05;
  const nShort = Math.floor(sr * 0.01);
  let e = 0, h = 0;
  for (let i = buf.length - nShort; i < buf.length; i++) { e += buf[i] * buf[i]; const d = buf[i] - buf[i - 1]; h += d * d; }
  const rms = Math.sqrt(e / nShort), hf = Math.sqrt(h / nShort);
  meter.rms = rms;
  // the room's floor: follows quiet moments down fast and creeps up slowly
  floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 1.0012;
  gate = gateNow();
  captureSpectrum(now, rms);

  // onset: louder or brighter than anything in the last ~50 ms
  while (hist.length && now - hist[0].t > 60) hist.shift();
  let minR = Infinity, minH = Infinity;
  for (const x of hist) { if (now - x.t > 12) { minR = Math.min(minR, x.rms); minH = Math.min(minH, x.hf); } }
  hist.push({ t: now, rms, hf });
  const loud = rms > gate;
  const onset = loud && now - lastOnset > 70 && minR < Infinity && (rms > minR * 1.45 || (hf > minH * 1.9 && rms > minR * 1.08) || minR < gate * 0.7);
  if (onset) { releaseOld(now, 350); note("onset", +rms.toFixed(4)); strength = Math.max(rms / Math.max(minR, 1e-6), hf / Math.max(minH, 1e-6) * 0.6); lastOnset = now; onsetUsed = false; candidate = null; candCount = 0; emit({ type: "onset", midi: null, velocity: 0, t: now - latencyMs, source: "mic" }); }

  verifyTick(now, rms);
  if (pending && lastOnset <= pending.at) pending.env.push(rms);
  flushPending(now);
  if (rms < gate * 0.55) {
    releaseAll(now); current = null;
    candidate = null; candCount = 0; meter.midi = null;
    return;
  }
  const since = now - lastOnset, fresh = !onsetUsed && since < 380;
  // after a strike, read only what came after it (from 12 ms on, once there's enough to read)
  let len = buf.length;
  if (fresh) { len = Math.min(buf.length, Math.floor((since + 4) / 1000 * sr)); if (len < sr * 0.012) return; }
  const { freq, clarity } = pitch(sr / 2, len);
  meter.clarity = clarity;
  // while a reading waits to be sent, follow how its pitch moves (a piano string holds still, a voice doesn't)
  if (pending && lastOnset <= pending.at && freq && clarity >= 0.72) { const c = 1200 * Math.log2(freq / (440 * Math.pow(2, (pending.m - 69) / 12))); if (Math.abs(c) < 80) pending.cents.push(c); }
  // one muddy frame doesn't undo a steady reading, it only sets it back
  if (!freq || clarity < (fresh ? 0.72 : 0.8)) { if (!fresh) candCount = Math.max(0, candCount - 2); return; }
  let m = Math.round(69 + 12 * Math.log2(freq / 440));
  if (current != null) peak = Math.max(peak, rms);
  // A phantom pitch (two notes ringing together share a longer period) has no fundamental in the spectrum. If the
  // note the player should play is a whole multiple of it and is sounding, it is that note; otherwise wait.
  if (!hasFundamental(m)) {
    const up = expected.find(x => [12, 19, 24, 28, 31].includes(x - m) && hasFundamental(x));
    if (up == null) { candCount = 0; return; }
    m = up;
  }
  meter.midi = m; lastRead = { m, t: now, clarity };
  if (m === candidate) candCount++; else { candidate = m; candCount = 1; }

  let take = false;
  // the same key again needs a real strike: a piano's tone swells and beats as it rings, which looks like a small onset
  const same = current != null && Math.abs(m - current) <= 1, lately = now - (recent.get(m) ?? -1e9) < 700;
  if (fresh && (same || lately) && (strength < 2.2 || (same && rms < peak * 0.45))) { onsetUsed = true; return; }
  if (fresh) take = candCount >= 2 || (candCount >= 1 && (clarity > 0.93 || expected.includes(m)) && since > 25);
  else if (current == null && candCount >= 6 && now - (recent.get(m) ?? -1e9) > 1500) take = true;   // a strike that wasn't heard
  else if (current != null && Math.abs(m - current) > 1 && candCount >= 8 && now - (recent.get(m) ?? -1e9) > 5000 && now - currentSince > 300) take = true;
  if (!take) return;
  current = m; currentSince = now; onsetUsed = true; recent.set(m, now); peak = rms;
  const vel = Math.max(30, Math.min(127, Math.round(Math.sqrt(rms / Math.max(gate, 0.004)) * 45)));
  report(m, vel, fresh ? lastOnset - latencyMs * 0.3 : now - latencyMs, now, "pitch");
}

/* ---------- what gets reported ---------- */
const held = new Map();          // midi -> when it was sent as "on"
const sentAt = new Map();        // expected midi -> when it was last counted (by either listener)
let pending = null, lastRead = null;              // a wrong-looking pitch reading, waiting to see if the verifier hears the right note
function send(m, vel, t, now) {
  // single-note play: a new note lets go of the last one; in chords the notes add up
  if (expected.length <= 1) for (const k of [...held.keys()]) if (k !== m) release(k, now);
  if (held.has(m)) release(m, now);
  held.set(m, now);
  note("on", m);
  emit({ type: "on", midi: m, velocity: vel, t, source: "mic" });
}
function release(m, now) { held.delete(m); emit({ type: "off", midi: m, velocity: 0, t: now, source: "mic" }); }
function releaseAll(now) { for (const k of [...held.keys()]) release(k, now); }
function releaseOld(now, age) { for (const [k, t] of [...held]) if (now - t > age) release(k, now); }
const relatedTo = m => expected.find(x => x === m || Math.abs(x - m) === 12);
function report(m, vel, t, now, via) {
  if (learning) {
    if (m === learning.m || Math.abs(m - learning.m) === 12) { const l = learning; vState.delete(l.m); learnCapture(l.m, now); }
    else if (learnHeard) learnHeard(m);
    return;
  }
  if (earOn() && via !== "ear") return;          // the ear decides
  if (via !== "ear" && selfSounding(m, t)) return;   // the app's own accompaniment, heard through its speakers

  // free play: nothing to compare with, so every reading is checked for being a piano at all (a short wait)
  if (!expected.length) {
    if (pending && pending.m !== m) flushPending(now, true);
    if (!pending) pending = hold(m, vel, t, now, 130);
    return;
  }
  const rel = relatedTo(m);
  if (rel != null) {
    if (now - (sentAt.get(rel) ?? -1e9) < 300) return;        // the other listener already counted it
    // in a chord the pitch reader easily lands on an octave of a note that is sounding: count only an exact chord
    // note the spectrum as a whole agrees with, and leave the rest to the verifier
    if (expected.length > 1 && (m !== rel || (vAn && NMF_MIN && (chordShares(expected, now).get(m) ?? 1) < NMF_MIN))) return;
    sentAt.set(rel, now); disarm(rel);
    // a single note an octave off already counts for the mic (noteMatches): show it as the note on the page
    if (m !== rel && (expected.length === 1 || octaveCheck(m, now) === rel)) { note("octave", [m, rel]); m = rel; }
    send(m, vel, t, now);
    return;
  }
  // not what's on the page: hold it briefly, a chord or a slow verifier may still prove the right note
  if (via === "pitch" && !pending) pending = hold(m, vel, t, now, expected.length > 1 ? 380 : 170);
}
const hold = (m, vel, t, now, wait) => ({ m, vel, t, at: now, wait, cents: [], env: [], fresh: now - lastOnset < 400 });
function flushPending(now, force) {
  if (!pending) return;
  for (const x of expected) if ((sentAt.get(x) ?? -1e9) >= pending.at - (expected.length > 1 ? 250 : 60)) { pending = null; return; }
  if (force || now - pending.at > pending.wait) {
    const p = pending; pending = null;
    // judged as heard; only then moved to the right octave
    if (pianoLike(p, now)) {
      if (expected.length <= 1) { const o = expected.length && Math.abs(p.m - expected[0]) === 12 ? expected[0] : octaveCheck(p.m, now); if (o !== p.m) { note("octave", [p.m, o]); p.m = o; if (expected.includes(o)) { sentAt.set(o, now); disarm(o); } } }
      send(p.m, p.vel, p.t, now);
    }
    else if (p.ear) roomNoise(p.m);
  }
}
// Rooms are full of pitched sounds: voices, whistling, a spoon on a cup, a knock on the table. A piano note is
// told apart by what it does after the hammer: its pitch stands still (a voice slides and wobbles), it fades
// rather than swells, and it has the string's overtones at whole multiples (a knock or a whistle is nearly a pure
// tone, a cup rings at odd ratios). Only a note that could be a piano is sent.
function pianoLike(p, now) {
  const why = [];
  const c = p.cents;
  let spread = 0;
  if (c.length >= 3) {
    const s = [...c].sort((a, b) => a - b), cut = s.length >= 7 ? 1 : 0;
    spread = s[s.length - 1 - cut] - s[cut];
    if (spread > PITCH_SPREAD) why.push("glide " + Math.round(spread));
  }
  const e = p.env, n = e.length;
  let swell = 0;
  if (n >= 6) {
    const third = Math.max(2, Math.floor(n / 3)), early = Math.max(...e.slice(0, third)), late = Math.max(...e.slice(n - third));
    swell = late / Math.max(early, 1e-9);
    if (swell > SWELL) why.push("swell " + swell.toFixed(2));
  }
  let h2 = null;
  if (vAn && partial(p.m, 2) < 5000) {
    h2 = harmonic(p.m, 2, now, 90, 230);
    const h3 = harmonic(p.m, 3, now, 90, 230);
    const real = x => x && x.peak > 6 && x.above > 4;
    if (h2 && !real(h2) && ((p.m >= 52 && p.m < 84) || !real(h3))) why.push("pure");
    if (h2) h2.h3 = h3 && [Math.round(h3.peak), Math.round(h3.above)];
  }
  if (window.__judge) window.__judge.push({ m: p.m, spread: Math.round(spread), n: c.length, swell: +swell.toFixed(2), h2: h2 && [Math.round(h2.peak), Math.round(h2.above)], h3: h2 && h2.h3, why });
  if (window.__judgeOnly) return true;
  if (why.length) { note("notpiano", [p.m, why.join(",")]); return false; }
  return true;
}
const PITCH_SPREAD = 20, SWELL = 1.6;

/* ---------- verification ---------- */
let vRing = null, vHead = 0, noiseSpec = null, noiseL = null; noiseL = null;
const vState = new Map();        // midi -> { streak, armed, last }
const PROFILE_KEY = "primavista.micprofile";
let profile = { tpl: {} };
try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY)); if (p && p.tpl) profile = p; } catch (e) {}
// "learned" means the setup step ran; notes picked up during play alone don't count
export const hasProfile = () => profile.setup ? true : !profile.n && Object.keys(profile.tpl).length >= 4;
const H = 8;

function captureSpectrum(now, rms) {
  if (!vAn) return;
  vHead = (vHead + 1) % vRing.length;
  const fr = vRing[vHead]; fr.t = now;
  vAn.getFloatFrequencyData(fr.s); freqAn.getFloatFrequencyData(fr.l);
  // the room's own spectrum, learned in quiet moments
  // (silent bins read -Infinity, which would turn the running average into NaN: floor them at -140 dB)
  const fl = v => v > -140 ? v : -140;
  if (!noiseSpec) { noiseSpec = Float32Array.from(fr.s, fl); noiseL = Float32Array.from(fr.l, fl); }
  else if (rms < gate * 0.8) {
    for (let k = 0; k < noiseSpec.length; k++) noiseSpec[k] += (fl(fr.s[k]) - noiseSpec[k]) * 0.05;
    for (let k = 0; k < noiseL.length; k++) noiseL[k] += (fl(fr.l[k]) - noiseL[k]) * 0.05;
  }
}
// Where a note's h-th harmonic sits. Piano strings are stiff, so higher partials run sharp, more so up high.
function partial(m, h) {
  const f0 = 440 * Math.pow(2, (m - 69) / 12);
  const B = Math.min(0.004, Math.max(0.0001, 0.0004 * Math.pow(2, (m - 60) / 12)));
  return f0 * h * Math.sqrt(1 + B * h * h);
}
function peakIn(s, lo, hi) { let mx = -200; for (let k = lo; k <= hi; k++) if (s[k] > mx) mx = s[k]; return mx; }
// One harmonic: how loud it is now, how much it grew over the last ~100 ms, and whether it is a real peak.
// Low partials are read from the long (sharper, slower) spectrum, where close notes don't blur into one peak.
const LOW = 600;
function harmonic(m, h, now, base0, base1) {
  const f = partial(m, h);
  if (f > 6000 || f < 45) return null;
  const big = f < LOW, key = big ? "l" : "s", bh = context().sampleRate / (big ? freqAn : vAn).fftSize;
  const c = f / bh, w = Math.max(1.5, c * 0.03);
  const cur = vRing[vHead][key];
  const lo = Math.max(1, Math.floor(c - w)), hi = Math.min(cur.length - 2, Math.ceil(c + w));
  // the strongest bin near the partial, and where exactly its peak lies: a neighbouring key's partial leaks into
  // these bins too, but its peak sits a semitone away
  let kb = lo; for (let k = lo; k <= hi; k++) if (cur[k] > cur[kb]) kb = k;
  const a = cur[kb - 1], b = cur[kb], d = cur[kb + 1];
  const off = (a - d) / (2 * (a - 2 * b + d) || 1);
  const est = (kb + Math.max(-0.5, Math.min(0.5, off))) * bh;
  const tuned = Math.abs(est - f) < Math.max(f * 0.016, bh * 0.45) && b >= a && b >= d;
  const v = tuned ? b : Math.min(b, -200 + 1);
  let base = -200;
  for (const fr of vRing) if (fr.t >= now - base1 && fr.t <= now - base0) base = Math.max(base, peakIn(fr[key], kb - 1, kb + 1));
  if (base === -200) base = v;
  // a real partial stands well above the spectrum around it (its lower quartile, so neighbouring chord notes don't count)
  const side = Math.max(6, c * 0.15), sl = Math.max(1, Math.floor(c - side)), sh = Math.min(cur.length - 1, Math.ceil(c + side));
  const loc = []; for (let k = sl; k <= sh; k++) loc.push(cur[k]);
  loc.sort((a, b) => a - b);
  const around = loc[loc.length >> 2];
  const nz = big ? noiseL : noiseSpec, noise = nz ? peakIn(nz, lo, hi) : -120;
  return { v, rise: tuned ? v - base : 0, peak: tuned ? v - around : 0, above: tuned ? v - noise : 0 };
}
// The pitch reader and the ear both slip an octave now and then: a strong second partial reads as the note above
// (a bass note through a small microphone), a loud note's partials as the one below. The odd partials settle it:
// the note an octave down has partials at 1.5x and 0.5x (or 2.5x) the reading that the note itself can't have, and
// a real note has its own 1st or 3rd partial, which the note an octave up lacks.
function octaveCheck(m, now) {
  if (!vAn || !vRing || window.__noOct) return m;
  const real = x => x && x.peak > 8 && x.above > 10;
  const at = (n, h) => harmonic(n, h, now, 90, 230);
  if (m - 12 >= 21 && !held.has(m - 12)) {
    const a = at(m - 12, 1), b = at(m - 12, 3), c = at(m - 12, 5);
    if (real(b) && (real(a) || real(c)) && (b.rise > 2 || (a && a.rise > 2))) return m - 12;
  }
  if (m + 12 <= 108 && m >= 28 && !held.has(m + 12)) {
    const a = at(m, 1), b = at(m, 3), up = at(m + 12, 1);
    if (!real(a) && !real(b) && real(up)) return m + 12;
  }
  return m;
}
// How loud each partial of note m is, relative to its strongest: learned from this piano where it can be (the key
// itself, or the learned keys on either side of it), the textbook 1/sqrt(h) otherwise.
const DEF = Array.from({ length: H }, (_, i) => 1 / Math.sqrt(i + 1));
function learnedAt(m) {
  if (profile.tpl[m]) return [profile.tpl[m], 1];
  let lo = null, hi = null;
  for (const k in profile.tpl) { const d = k - m; if (d < 0 && d >= -7 && (lo == null || k > lo)) lo = +k; if (d > 0 && d <= 7 && (hi == null || k < hi)) hi = +k; }
  if (lo != null && hi != null) { const a = (m - lo) / (hi - lo); return [profile.tpl[lo].map((v, i) => v * (1 - a) + profile.tpl[hi][i] * a), 0.8]; }
  const k = lo ?? hi;
  return k == null ? [null, 0] : [profile.tpl[k], Math.abs(k - m) <= 3 ? 0.6 : 0.4];
}
function weights(m) {
  const [t, c] = learnedAt(m);
  return t ? DEF.map((w, i) => (1 - c) * w + c * (t[i] ?? 0)) : DEF;
}
// Does note m's h-th partial land on a partial of one of the other notes?
function sharedIn(m, h, others) {
  if (!others) return false;
  const f = partial(m, h), tol = Math.max(f * 0.012, context().sampleRate / (f < LOW ? freqAn : vAn).fftSize * 1.2);
  for (const o of others) { if (o === m) continue; for (let k = 1; k <= 12; k++) if (Math.abs(partial(o, k) - f) < tol) return true; }
  return false;
}
// How sure we are that note m was just struck: 0..1. `others` are notes sounding with it (a chord): partials it
// shares with them prove nothing, so only its own count, unless it has none (an octave doubling).
function score(m, now, wts = weights(m), only = null, others = null) {
  const struck = now - lastOnset < 140;          // right after a strike, a smaller rise is enough (re-struck notes)
  // compare with the moment just before the strike, not with whatever rang 90-230 ms ago (a key struck again
  // is still sounding from last time, only quieter)
  const b0 = Math.max(15, now - lastOnset + 5), b1 = Math.max(b0 + 30, now - lastOnset + 70);
  const hx = (h) => { const a = harmonic(m, h, now, 90, 230); if (!struck || !a) return a; const b = harmonic(m, h, now, b0, b1); return b && b.rise > a.rise ? b : a; };
  const shared = h => sharedIn(m, h, others);
  const go = (skipShared) => {
    let s = 0, tot = 0;
    for (let h = 1; h <= H; h++) {
      if (only && !only(h)) continue;
      if (skipShared && shared(h)) continue;
      const x = hx(h);
      if (!x) continue;
      const w = wts[h - 1]; tot += w;
      if (x.above > 12 && x.peak > 8 && x.rise > (struck ? 2 : 3)) s += w * Math.min(1, (x.rise - 1) / (struck ? 5 : 8)) * Math.min(1, (x.above - 8) / 12);
    }
    return [s, tot];
  };
  let [s, tot] = go(!!others);
  if (others && tot < 0.6) [s, tot] = go(false);
  // the note's own fundamental (second partial in the deep bass, where the fundamental is faint) has to be there,
  // or it is some lower key whose overtones happen to land on this note's
  // (below ~A3 the second partial may stand in: an octave slip is forgiven for the mic anyway)
  if (!only) {
    const ok = h => { if (shared(h)) return true; const x = hx(h); return !x || (x.above > 12 && x.peak > 6 && x.rise > 2); };
    if (!ok(1) && !(m < 57 && ok(2))) return Math.min(0.2, tot ? s / tot : 0);
  }
  return tot ? s / tot : 0;
}
// A chord is checked once more as a whole: the spectrum is explained as a mix of piano notes (the chord, what is
// still ringing, and the lower keys whose overtones could fake a chord note), each with this piano's partials.
// A chord note the mix barely needs was not played: its partials belong to the others.
function partAmp(m, h) { const w = weights(m)[h - 1]; return w > 0.02 ? Math.pow(10, (w - 1) * 36 / 20) : 0.01; }
function chordShares(list, now) {
  const cand = new Set(list);
  for (const k of held.keys()) cand.add(k);
  for (const [k, t] of sentAt) if (now - t < 1500) cand.add(k);
  for (const x of list) for (const d of [12, 19, 24]) cand.add(x - d);
  const C = [...cand].filter(c => c >= 21 && c <= 108);
  const rate = context().sampleRate, rows = new Map();
  for (const c of C) for (let h = 1; h <= H; h++) {
    const f = partial(c, h); if (f > 6000 || f < 45) continue;
    const big = f < LOW, bh = rate / (big ? freqAn : vAn).fftSize, k = Math.round(f / bh), id = (big ? "l" : "s") + k;
    if (!rows.has(id)) rows.set(id, { big, k, f: k * bh, bh });
  }
  const R = [...rows.values()], cur = vRing[vHead];
  const y = R.map(r => {
    const sp = r.big ? cur.l : cur.s, nz = r.big ? noiseL : noiseSpec;
    const v = Math.max(sp[r.k - 1], sp[r.k], sp[r.k + 1]), n = nz ? Math.max(nz[r.k - 1], nz[r.k], nz[r.k + 1]) : -140;
    return Math.pow(Math.max(0, Math.pow(10, v / 20) - Math.pow(10, n / 20) * 1.4), 0.6);
  });
  const W = R.map(r => C.map(c => {
    let a = 0;
    for (let h = 1; h <= H; h++) { const d = (partial(c, h) - r.f) / Math.max(r.bh, r.f * 0.008); if (Math.abs(d) < 2.5) a += partAmp(c, h) * Math.exp(-d * d); }
    return Math.pow(a, 0.6);
  }));
  const A = C.map(() => 1), nC = C.length, nR = R.length;
  const col = C.map((_, j) => { let t = 0; for (let i = 0; i < nR; i++) t += W[i][j]; return t || 1e-9; });
  for (let it = 0; it < 80; it++) {
    const wh = R.map((_, i) => { let t = 0; for (let j = 0; j < nC; j++) t += W[i][j] * A[j]; return t || 1e-12; });
    for (let j = 0; j < nC; j++) { let num = 0; for (let i = 0; i < nR; i++) num += W[i][j] * y[i] / wh[i]; A[j] *= num / col[j]; }
  }
  const out = new Map(), top = Math.max(...list.map(x => A[C.indexOf(x)] * col[C.indexOf(x)]), 1e-12);
  for (const x of list) out.set(x, A[C.indexOf(x)] * col[C.indexOf(x)] / top);
  return out;
}
const THRESH = 0.42, NMF_MIN = 0.33;
function disarm(m) { const st = vState.get(m) || { streak: 0, armed: true, last: -1e9 }; st.armed = false; st.streak = 0; st.last = performance.now(); vState.set(m, st); }
function verifyTick(now, rms) {
  if (!vAn || (!expected.length && !learning) || (earOn() && !learning)) return;
  const list = learning ? [learning.m] : expected;
  for (const m of list) {
    let st = vState.get(m);
    if (!st) { st = { streak: 0, armed: true, last: -1e9 }; vState.set(m, st); }
    const sc = rms > gate * 0.7 ? score(m, now, undefined, null, list.length > 1 ? list : null) : 0;
    if (!st.armed) { if (sc < THRESH * 0.4 && now - st.last > 120) st.armed = true; else continue; }
    // a lower note whose overtones include this one (a twelfth below) is a wrong note, not this one
    // (in a chord, the low key's partials that the other chord notes explain prove nothing: C3 and C4 played
    // together light up every even partial of C2, which used to cost every low chord its fifth)
    if (sc >= THRESH && !expected.includes(m - 19)) {
      const own = list.length > 1 ? h => h % 3 !== 0 && !sharedIn(m - 19, h, list) : h => h % 3 !== 0;
      if (score(m - 19, now, undefined, own) > 0.45) { st.streak = 0; continue; }
    }
    st.streak = sc >= THRESH ? st.streak + 1 : 0;
    if (st.streak < 2) continue;
    // a voice or a TV under the note: the pitch reader clearly hears something else, with no tie to this note
    // (a piano note it reads as itself or an octave off; a phantom low pitch is already mapped onto the note above)
    if (list.length === 1 && !window.__judgeOnly && lastRead && now - lastRead.t < 50 && lastRead.clarity > 0.85 && ![0, 12, -12].includes(m - lastRead.m)) { st.streak = 0; note("othersound", [m, lastRead.m]); continue; }
    if (list.length > 1 && !learning && (chordShares(list, now).get(m) ?? 1) < NMF_MIN) { st.streak = 0; continue; }
    st.armed = false; st.streak = 0; st.last = now;
    if (learning) { learnCapture(m, now); continue; }
    if (now - (sentAt.get(m) ?? -1e9) < 300) continue;
    sentAt.set(m, now);
    if (pending && (relatedTo(pending.m) == null)) pending = null;
    const t = now - lastOnset < 160 ? lastOnset - latencyMs * 0.3 : now - 60;
    const vel = Math.max(30, Math.min(127, Math.round(Math.sqrt(rms / Math.max(gate, 0.004)) * 45)));
    send(m, vel, t, now);
    if (list.length === 1 && sc >= 0.6 && !window.__noAbsorb) absorb(m);
  }
}

/* ---------- learning a piano ---------- */
let learning = null;
// Waits for the player to strike note m and learns how its harmonics sound on this piano and in this room.
// Resolves { ok: true } or { ok: false, heard } when a clearly different note was played instead.
export function learn(m) {
  return new Promise(resolve => {
    learning = { m, resolve, since: performance.now() };
    vState.delete(m);
  });
}
export function cancelLearn() { if (learning) { const l = learning; learning = null; l.resolve({ ok: false, cancelled: true }); } }
// Each partial's strength relative to the strongest one: 0 dB down = 1, 36 dB down (or missing) = 0.
function profileOf(m) {
  const t = performance.now(), lv = [];
  for (let h = 1; h <= H; h++) { const x = harmonic(m, h, t, 45, 200); lv.push(x && x.above > 10 && x.peak > 4 ? x.v : null); }
  const top = Math.max(...lv.filter(v => v != null));
  return isFinite(top) ? lv.map(v => v == null ? 0 : +Math.max(0, Math.min(1, (v - top + 36) / 36)).toFixed(3)) : null;
}
let saveT = 0;
function saveProfile(soon) {
  clearTimeout(saveT);
  const go = () => { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch (e) {} };
  if (soon) go(); else saveT = setTimeout(go, 2000);
}
function learnCapture(m, now) {
  const l = learning; learning = null;
  setTimeout(() => {
    const lv = profileOf(m);
    if (!lv) { learning = l; return; }   // nothing usable: keep waiting for a cleaner strike
    profile.tpl[m] = lv; (profile.n ||= {})[m] = 1; if (Object.keys(profile.tpl).length >= 4) profile.setup = true;
    saveProfile(true);
    l.resolve({ ok: true });
  }, 60);
}
// While you play: every clearly heard single note teaches the profile a little more about that key.
function absorb(m) {
  setTimeout(() => {
    const lv = profileOf(m); if (!lv) return;
    const n = (profile.n ||= {})[m] || 0, old = profile.tpl[m], a = old ? Math.max(0.1, 1 / (n + 1)) : 1;
    profile.tpl[m] = old ? old.map((v, i) => +(v * (1 - a) + lv[i] * a).toFixed(3)) : lv;
    profile.n[m] = Math.min(20, n + 1);
    saveProfile(false);
  }, 60);
}
export function resetProfile() { profile = { tpl: {}, n: {} }; try { localStorage.removeItem(PROFILE_KEY); } catch (e) {} }
// While learning, a clear reading of some other note is passed back so the player can be told.
export function heardDuringLearn(cb) { learnHeard = cb; }
let learnHeard = null;

function pitch(rate, len = buf.length) {
  // decimate by 2 with a two-tap average, newest `len` samples only
  const n = Math.floor(len / 2), off = buf.length - n * 2;
  for (let i = 0; i < n; i++) dec[i] = (buf[off + 2 * i] + buf[off + 2 * i + 1]) * 0.5;
  // a lag needs at least half the window to compare against
  const maxLag = Math.min(Math.floor(n / 2), Math.floor(rate / 55)), minLag = Math.floor(rate / 2300);
  for (let tau = 0; tau < maxLag; tau++) {
    let acf = 0, m = 0;
    for (let i = 0; i < n - tau; i++) { const a = dec[i], b = dec[i + tau]; acf += a * b; m += a * a + b * b; }
    nsdf[tau] = m > 0 ? 2 * acf / m : 0;
  }
  // key maxima between positive zero crossings
  const peaks = [];
  let pos = false, best = -1, bestTau = 0;
  for (let tau = 1; tau < maxLag; tau++) {
    if (nsdf[tau - 1] <= 0 && nsdf[tau] > 0) { pos = true; best = -1; }
    if (pos && nsdf[tau] > best) { best = nsdf[tau]; bestTau = tau; }
    if (pos && nsdf[tau - 1] > 0 && nsdf[tau] <= 0) { pos = false; if (bestTau >= minLag) peaks.push(bestTau); }
  }
  if (!peaks.length) return { freq: 0, clarity: 0 };
  let top = 0;
  for (const p of peaks) top = Math.max(top, nsdf[p]);
  const th = top * 0.9;
  const tau = peaks.find(p => nsdf[p] >= th);
  // parabolic interpolation
  const a = nsdf[tau - 1] || 0, b = nsdf[tau], c = nsdf[tau + 1] || 0;
  const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
  return { freq: rate / (tau + shift), clarity: b };
}

// Is there energy at the note's fundamental (or, for the bass, its first overtones)? Rejects subharmonic ghosts.
function hasFundamental(m) {
  if (!freqAn) return true;
  const binHz = context().sampleRate / freqAn.fftSize, f0 = 440 * Math.pow(2, (m - 69) / 12);
  if (specAt !== lastTick) {
    freqAn.getFloatFrequencyData(spec); specAt = lastTick; specTop = -200;
    for (let k = 2; k < Math.min(spec.length, 5000 / binHz); k++) specTop = Math.max(specTop, spec[k]);
  }
  const top = specTop;
  const at = h => { let mx = -200; const lo = Math.floor(f0 * h * 0.975 / binHz), hi = Math.ceil(f0 * h * 1.025 / binHz); for (let k = lo; k <= hi && k < spec.length; k++) mx = Math.max(mx, spec[k]); return mx; };
  // piano bass fundamentals are weak, so the low register gets more room
  return at(1) > top - (m < 40 ? 34 : m < 52 ? 28 : 24);
}

// Harmonic salience of a MIDI note in the current spectrum (dB-weighted).
function salience(m, binHz) {
  const f0 = 440 * Math.pow(2, (m - 69) / 12);
  let s = 0;
  for (let h = 1; h <= 4; h++) {
    const f = f0 * h * Math.sqrt(1 + 0.0004 * h * h);
    const lo = Math.floor(f * 0.985 / binHz), hi = Math.ceil(f * 1.015 / binHz);
    let mx = -200;
    for (let k = lo; k <= hi && k < spec.length; k++) mx = Math.max(mx, spec[k]);
    s += (mx + 100) / h;
  }
  return s;
}
// Are all the expected notes sounding? Returns { ok, missing: [midi] }.
export function chordMatch(midis) {
  if (!freqAn) return { ok: false, missing: midis };
  freqAn.getFloatFrequencyData(spec);
  const binHz = context().sampleRate / freqAn.fftSize;
  const all = [];
  for (let m = 36; m <= 96; m++) all.push(salience(m, binHz));
  const sorted = [...all].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const missing = midis.filter(m => salience(m, binHz) < median + 16);
  return { ok: meter.rms > gate && missing.length === 0, missing };
}


/* ---------- report a miss ---------- */
// The last 10 seconds of what the microphone heard, and what the game expected and the detector reported, so a
// missed note can be saved to a file and studied later.
const TAPE_S = 10;
let tape = null, tapeAt = 0, tapeNode = null;
const log = [];
function note(kind, data) {
  const t = performance.now();
  if (log.length && log[log.length - 1].kind === kind && JSON.stringify(log[log.length - 1].data) === JSON.stringify(data)) return;
  log.push({ t, kind, data }); if (window.__micLog) window.__micLog.push([kind, data]);
  while (log.length && t - log[0].t > (TAPE_S + 2) * 1000) log.shift();
}
function startTape(c) {
  try {
    tape = new Float32Array(Math.round(c.sampleRate * TAPE_S)); tapeAt = 0;
    tapeNode = c.createScriptProcessor(4096, 1, 1);
    const mute = c.createGain(); mute.gain.value = 0;
    tapeNode.onaudioprocess = e => {
      const d = e.inputBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) { tape[tapeAt] = d[i]; tapeAt = (tapeAt + 1) % tape.length; }
    };
    src.connect(tapeNode); tapeNode.connect(mute).connect(c.destination);
  } catch (e) { tape = null; }
}
export function canReport() { return !!tape; }
// A JSON file: the audio as a 16-bit WAV (base64) plus the event log, times in ms before the moment of the report.
export function reportMiss(extra = {}) {
  if (!tape) return null;
  const rate = context().sampleRate, n = tape.length, now = performance.now();
  const wav = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, x) => { for (let i = 0; i < x.length; i++) wav.setUint8(o + i, x.charCodeAt(i)); };
  str(0, "RIFF"); wav.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); str(36, "data"); wav.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, tape[(tapeAt + i) % n])); wav.setInt16(44 + i * 2, v * 32767, true); }
  const bytes = new Uint8Array(wav.buffer); let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return new Blob([JSON.stringify({
    app: "prima-vista", kind: "mic-miss", v: 1, at: new Date().toISOString(), sampleRate: rate, seconds: TAPE_S,
    gate: +gate.toFixed(5), floor: +floor.toFixed(5), profile: hasProfile(), ...extra,
    log: log.map(x => ({ ms: Math.round(x.t - now), kind: x.kind, data: x.data })),
    wav: btoa(bin),
  })], { type: "application/json" });
}
export function _shares(list) { return [...chordShares(list, performance.now())]; }

/* ---------- the ear ---------- */
// Onset probabilities for all 88 keys arrive ~31 times a second, about 0.2 s after the sound (the model looks three
// frames ahead). A key whose probability jumps is a strike on that key. The note the game expects needs only a clear
// jump; any other key needs a confident one on a key that was quiet just before (speech hovers over the same keys)
// and then still has to sound like a piano string (pianoLike) before it counts as a wrong note.
let EAR_EXPECT = 0.4, EAR_WRONG = 0.72, EAR_QUIET = 0.1, EAR_ARM = 0.3, EAR_REST = 0.15, EAR_SLOW_MS = 24;
let earW = null, earNode = null, earLoad = null, earState = "off", ctxOff = null, earRunning = false;
const earHist = [], earKeys = new Map();
// expected now, or at the strike (a little slack: the page may move on just as the key goes down)
function wasExpected(m, at) {
  if (expected.includes(m)) return true;
  for (let i = expHist.length - 1; i >= 0; i--) { if (expHist[i][1].includes(m) && (i === expHist.length - 1 || expHist[i + 1][0] > at - 40)) return true; if (expHist[i][0] < at - 40) break; }
  return false;
}
const earOn = () => earState === "on" && earRunning;
// "off" | "loading" | "on" | "failed" | "slow"
export const earStatus = () => earState;
export function earReady(ms = 10000) { return Promise.race([earLoad || Promise.resolve(false), new Promise(r => setTimeout(() => r(false), ms))]); }
function earStart(c) {
  if (window.__earCfg) ({ EAR_EXPECT = EAR_EXPECT, EAR_WRONG = EAR_WRONG } = window.__earCfg);
  if (earLoad || window.__noEar || typeof Worker === "undefined" || !c.audioWorklet) return;
  earState = "loading";
  earLoad = (async () => {
    earW = new Worker(new URL("./ear/worker.js?v=16", import.meta.url), { type: "module" });
    const ready = new Promise((res, rej) => { earW.onmessage = e => e.data.ready ? res() : e.data.error && rej(new Error(e.data.error)); earW.onerror = e => rej(new Error(e.message || "worker")); });
    earW.postMessage({ load: new URL("../model/ear-1", import.meta.url).href });
    await c.audioWorklet.addModule(new URL("./ear/tap.js?v=16", import.meta.url));
    await ready;
    earW.onmessage = e => earFrame(e.data);
    earNode = new AudioWorkletNode(c, "pv-tap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    const ch = new MessageChannel();
    earNode.port.postMessage({ port: ch.port1 }, [ch.port1]); earW.postMessage({ port: ch.port2 }, [ch.port2]);
    const mute = c.createGain(); mute.gain.value = 0;
    src.connect(earNode); earNode.connect(mute).connect(c.destination);
    earState = "on"; earRun(!!timer);
    return true;
  })().catch(err => { earState = "failed"; note("earfail", String(err)); return false; });
}
function earRun(on) {
  earRunning = on && earState === "on"; earHist.length = 0; earKeys.clear();
  if (earW && earState === "on") earW.postMessage({ run: earRunning });
}
function earFrame({ p, t, ms }) {
  if (!earRunning) return;
  if (ms > EAR_SLOW_MS && earHist.length >= 6 && (earFrame.n = (earFrame.n || 0) + 1) > 90) {   // this device can't keep up: back to the classic listeners
    earState = "slow"; earRun(false); note("earslow", +ms.toFixed(1)); return;
  }
  const now = performance.now(), at = t * 1000 + (ctxOff ?? 0);
  for (let k = 0; k < 88; k++) {
    const v = p[k], m = k + 21; let a = earKeys.get(k);
    if (!a) {
      if (v < EAR_ARM) continue;
      let pre = 0; for (let i = 0; i < earHist.length - 1; i++) pre = Math.max(pre, earHist[i][k]);
      a = { at, pk: v, pre, n: 0, done: false }; earKeys.set(k, a);
    } else {
      a.n++; a.pk = Math.max(a.pk, v);
      if (a.learn && (a.n === 5 || v < EAR_REST)) { a.learn = false; keyLearn(m, a.pk); }   // the strike's full peak
      if (v < EAR_REST) { earKeys.delete(k); continue; }
    }
    if (a.done) continue;
    if (wasExpected(m, a.at) ? a.pk > expectAt(m) : a.n <= 3 && a.pk > wrongAt(m) && a.pre < EAR_QUIET) {
      a.done = true;
      if (!window.__noSelf && selfStruck(m, a.at, !wasExpected(m, a.at))) { note("self", m); continue; }
      earHeard(m, a, now);
    }
  }
  earHist.push(p); if (earHist.length > 6) earHist.shift();
}
function earHeard(m, a, now) {
  // a strike the energy listener also caught gives the finer time
  const t = Math.abs(lastOnset - a.at) < 50 ? lastOnset - latencyMs * 0.3 : a.at;
  const vel = Math.max(30, Math.min(127, Math.round(35 + a.pk * 80)));
    if (window.__ear) window.__ear.push([m, a.at, now, +a.pk.toFixed(2), +a.pre.toFixed(2), a.n, wasExpected(m, a.at)]);
  note("ear", [m, +a.pk.toFixed(2), +a.pre.toFixed(2), Math.round(now - a.at)]);
  if (learning) { if (m !== learning.m && learnHeard) learnHeard(m); return; }
  if (wasExpected(m, a.at)) {
    if (now - (sentAt.get(m) ?? -1e9) < 120) return;
    a.learn = true;
    sentAt.set(m, now); disarm(m); if (pending && pending.m === m) pending = null;
    send(m, vel, t, now);
    return;
  }
  // a wrong key (or free play): it waits briefly and must sound like a piano
  if (pending) flushPending(now, true);
  pending = hold(m, vel, t, now, expected.length > 1 ? 250 : 150); pending.ear = true;
}

/* ---------- the app's own sound ---------- */
// The accompaniment, demo notes and flourishes come out of the same device's speakers, and the microphone hears
// them as clearly as the piano (they are piano samples). Every note the app starts is logged (audio.js selfLog):
// a strike the ear hears on that key, just as the speakers sound it, is the app and not the player. For a wrong
// key its octaves and twelfth count too, as the model sometimes names an overtone of a loud note.
const SELF_EARLY = 80, SELF_LATE = 260;
function selfStruck(m, at, wide) {
  const lag = outputLatencyMs();
  for (let i = selfLog.length - 1; i >= 0; i--) {
    const [n, s] = selfLog[i];
    const d = at - s - lag;
    if (d < -SELF_EARLY || d > SELF_LATE) continue;
    if (n === m || (wide && (n === m - 12 || n === m + 12 || n === m - 19 || n === m - 24))) return true;
  }
  return false;
}
// the classic listeners can't tell a ringing note's start from its tail: anything the app is still sounding counts
function selfSounding(m, at) {
  const lag = outputLatencyMs();
  for (let i = selfLog.length - 1; i >= 0; i--) {
    const [n, s, e] = selfLog[i];
    if ((n === m || Math.abs(n - m) === 12) && at > s + lag - SELF_EARLY && at < e + lag + SELF_LATE) return true;
  }
  return false;
}

/* ---------- thresholds per key, learned while you play ---------- */
// One microphone hears the bass of a piano faintly and the treble loudly, another the other way round; and a room
// has its own noises that sound like particular keys (a fridge hum, a squeaky chair, a voice's usual pitch). So the
// ear's two thresholds are scaled per key: by how strongly this setup's real strikes come through in that part of
// the keyboard (from the expected notes it heard), and up for keys where non-piano sounds keep tripping it.
const KEY_KEY = "primavista.earkeys", BAND = 6, REF_PK = 0.85;
const band = m => Math.floor((m - 21) / BAND);
let keyStats = { gain: {}, noise: {} };
try { const k = JSON.parse(localStorage.getItem(KEY_KEY)); if (k && k.gain && k.noise) keyStats = k; } catch (e) {}
for (const m in keyStats.noise) keyStats.noise[m] *= 0.7;     // rooms change: old noise fades a little each visit
let keySaveT = 0;
const keySave = () => { if (!keySaveT) keySaveT = setTimeout(() => { keySaveT = 0; try { localStorage.setItem(KEY_KEY, JSON.stringify(keyStats)); } catch (e) {} }, 2000); };
// strength of this band's strikes against a clean recording's, once there's enough to go on
function keyRatio(m) {
  const g = !window.__noKeys && keyStats.gain[band(m)];
  if (!g || g.n < 5) return 1;
  return Math.max(0.78, Math.min(1.08, g.pk / REF_PK));
}
const keyNoise = m => keyStats.noise[m] || 0;
function expectAt(m) { return Math.max(0.3, Math.min(0.48, EAR_EXPECT * keyRatio(m))); }
// (a wrong key follows the band's strength only halfway: speech and noise don't get fainter with the piano)
function wrongAt(m) { return Math.max(0.64, Math.min(0.9, EAR_WRONG * (1 + keyRatio(m)) / 2 + (window.__noKeys ? 0 : 0.04 * keyNoise(m)))); }
function keyLearn(m, pk) {
  const b = band(m), g = keyStats.gain[b] || (keyStats.gain[b] = { pk: REF_PK, n: 0 });
  g.n = Math.min(g.n + 1, 50); g.pk += (Math.min(pk, 1) - g.pk) / Math.min(g.n, 20);
  if (keyStats.noise[m]) keyStats.noise[m] = Math.max(0, keyStats.noise[m] - 0.25);   // the key proves itself
  keySave();
}
function roomNoise(m) {
  keyStats.noise[m] = Math.min(4, (keyStats.noise[m] || 0) + 1);
  note("noise", m); keySave();
}
// For the setup screen: per band of the keyboard, how much the ear has learned and how strongly it hears it.
export function keyProfile() {
  const out = [];
  for (let b = 0; b < 15; b++) { const g = keyStats.gain[b]; out.push(g ? { n: g.n, r: g.pk / REF_PK } : null); }
  return out;
}
export function resetKeys() { keyStats = { gain: {}, noise: {} }; keySave(); }

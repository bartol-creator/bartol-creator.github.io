// Exercise generator: single prompts for Note Rush and short pieces for Flow and Practice.
import { KEYS, KEY_TONIC_STEP, keyAlters, fromDiatonic, midiOf, triad, diatonicIndex, isMinor, rng as makeRng } from "./theory.js?v=15";

function keyPitch(d, key) { const p = fromDiatonic(d); p.alter = keyAlters(KEYS[key])[p.step]; return p; }
function chromatic(p, r) {
  // raise or lower one step, never to a double accidental, never onto E♯/B♯/C♭/F♭
  const up = r() < 0.5;
  const q = { ...p };
  if (up && p.alter < 1 && !(p.alter === 0 && (p.step === 2 || p.step === 6))) q.alter++;
  else if (!up && p.alter > -1 && !(p.alter === 0 && (p.step === 0 || p.step === 3))) q.alter--;
  return q;
}
function staffFor(level, d) {
  if (level.staves.length === 1) return 0;
  const [tl, th] = level.range.treble, [bl, bh] = level.range.bass;
  const inT = d >= tl && d <= th, inB = d >= bl && d <= bh;
  if (inT && inB) return Math.random() < 0.5 ? 0 : 1;
  return inT ? 0 : 1;
}
function clefRange(level, s) { return level.range[level.staves[s]]; }

// Picks a diatonic index from the level's range, favouring weak notes (weights by midi) and the edges.
function pickDia(level, r, weights, s) {
  let lo, hi;
  if (s == null) {
    const all = level.staves.map(c => level.range[c]);
    lo = Math.min(...all.map(a => a[0])); hi = Math.max(...all.map(a => a[1]));
  } else [lo, hi] = clefRange(level, s);
  const cands = [], w = [];
  for (let d = lo; d <= hi; d++) {
    cands.push(d);
    let x = 1;
    if (level.edge) { const mid = (lo + hi) / 2, half = (hi - lo) / 2; x += level.edge * 3 * Math.pow(Math.abs(d - mid) / half, 2); }
    if (weights) x *= weights[midiOf(fromDiatonic(d))] || 1;
    cands.length > 0 && w.push(x);
  }
  return r.weighted(cands, w);
}

// A Note Rush prompt: { pitches: [pitch], staff, key, midis: [..] }
export function rushPrompt(level, key, weights, avoid) {
  const r = makeRng((Math.random() * 2 ** 31) | 0);
  for (let tries = 0; tries < 12; tries++) {
    const res = rushTry(level, key, weights, r);
    const sig = res.midis.join(",");
    if (sig !== avoid) return res;
  }
  return rushTry(level, key, weights, r);
}
function rushTry(level, key, weights, r) {
  const kind = level.chords || 0;
  let d = pickDia(level, r, weights);
  let s = staffFor(level, d);
  let pitches;
  if (!kind) {
    let p = keyPitch(d, key);
    if (level.accidentals && r() < level.accidentals) p = chromatic(p, r);
    pitches = [p];
  } else if (kind === "int") {
    const [lo, hi] = clefRange(level, s);
    const iv = r.pick(level.intervals || [2, 4]);
    d = Math.max(lo, Math.min(hi - iv, d));
    pitches = [keyPitch(d, key), keyPitch(d + iv, key)];
  } else if (kind === "triad" || kind === "inv") {
    const [lo, hi] = clefRange(level, s);
    const inv = kind === "inv" ? r.int(0, 2) : 0;
    const span = inv === 0 ? 4 : 5;
    d = Math.max(lo, Math.min(hi - span, d));
    // choose the root so the lowest note lands on d
    const root = inv === 0 ? d : inv === 1 ? d - 2 : d - 4;
    pitches = triad(root, key, inv);
  } else if (kind === "grand") {
    const [bl, bh] = level.range.bass, [tl, th] = level.range.treble;
    const root = r.int(bl, bh - 4);
    const top = r.int(tl, th);
    return pack([{ s: 1, ps: [keyPitch(root, key), keyPitch(root + 4, key)] }, { s: 0, ps: [keyPitch(top, key)] }], key);
  }
  return pack([{ s, ps: pitches }], key);
}
function pack(parts, key) {
  const midis = parts.flatMap(p => p.ps.map(midiOf)).sort((a, b) => a - b);
  return { parts, key, midis };
}

// Rhythm vocabulary, bars of quarter-note durations; negative = rest. T = a triplet eighth.
const T = 1 / 3;
const R4 = {
  q: [[1, 1, 1, 1], [2, 1, 1], [1, 1, 2], [2, 2], [1, 1, 1, 1]],
  h: [[2, 2], [4], [2, 2]],
  e: [[0.5, 0.5, 1, 1, 1], [1, 0.5, 0.5, 1, 1], [0.5, 0.5, 0.5, 0.5, 1, 1], [1, 1, 0.5, 0.5, 1], [1, 0.5, 0.5, 2]],
  d: [[1.5, 0.5, 1, 1], [3, 1], [1, 1.5, 0.5, 1], [1.5, 0.5, 2]],
  r: [[1, 1, 1, -1], [2, -1, 1], [-1, 1, 1, 1]],
  t: [[T, T, T, 1, 1, 1], [1, T, T, T, 2], [1, 1, T, T, T, 1], [T, T, T, T, T, T, 2]],
  s: [[0.25, 0.25, 0.25, 0.25, 1, 1, 1], [1, 0.25, 0.25, 0.5, 1, 1], [0.75, 0.25, 1, 0.75, 0.25, 1], [1, 1, 0.25, 0.25, 0.25, 0.25, 1], [0.5, 0.25, 0.25, 1, 2]],
  cad: [[1, 1, 2], [2, 2], [4]], half: [[1, 1, 2], [2, 2]],
};
const R3 = {
  q: [[1, 1, 1], [2, 1], [1, 2], [3]], h: [[3], [2, 1]],
  e: [[0.5, 0.5, 1, 1], [1, 0.5, 0.5, 1], [1, 1, 0.5, 0.5]],
  d: [[1.5, 0.5, 1], [2, 1]], r: [[1, 1, -1], [2, -1]],
  t: [[T, T, T, 1, 1], [1, T, T, T, 1]],
  s: [[0.25, 0.25, 0.25, 0.25, 1, 1], [0.75, 0.25, 1, 1]],
  cad: [[3], [1, 2]], half: [[1, 2], [2, 1]],
};
// 6/8: two dotted-quarter beats to the bar
const R68 = {
  q: [[1.5, 1.5], [1, 0.5, 1, 0.5], [1.5, 1, 0.5]], h: [[3], [1.5, 1.5]],
  e: [[0.5, 0.5, 0.5, 1.5], [1.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], [1, 0.5, 0.5, 0.5, 0.5]],
  d: [[0.75, 0.25, 0.5, 1.5], [1.5, 0.75, 0.25, 0.5]], r: [[1, -0.5, 1.5], [1.5, 1, -0.5]],
  t: [], s: [[0.25, 0.25, 0.5, 0.5, 1.5], [1.5, 0.25, 0.25, 0.5, 0.5]],
  cad: [[3], [1, 0.5, 1.5]], half: [[1.5, 1.5], [1, 0.5, 1.5]],
};
const vocab = ts => ts[1] === 8 ? R68 : ts[0] === 3 ? R3 : R4;
function barRhythm(level, ts, r, role) {
  const V = vocab(ts);
  if (role === "pac") return r.pick(V.cad);
  if (role === "hc") return r.pick(V.half);
  const pools = [];
  const rh = level.rhythm || "q";
  if (rh.includes("q")) pools.push(...V.q);
  if (rh.includes("h")) pools.push(...V.h);
  if (rh.includes("e")) pools.push(...V.e, ...V.e);
  if (rh.includes("d")) pools.push(...V.d);
  if (rh.includes("t")) pools.push(...V.t, ...V.t);
  if (rh.includes("s")) pools.push(...V.s, ...V.s);
  if (level.rests) pools.push(...V.r);
  if (!pools.length) pools.push(...V.q);
  return r.pick(pools);
}

// Phrase plan, one role per bar. a = the motif, a2 = it again (repeated or moved up or down a step),
// b = contrast (a run or an arpeggio), hc = half cadence (rests on the dominant), pac = home on the tonic.
function phrasePlan(bars) {
  if (bars <= 1) return ["pac"];
  if (bars === 2) return ["a", "pac"];
  if (bars === 3) return ["a", "a2", "pac"];
  const out = [];
  for (let b = 0; b < bars; b += 4) {
    const left = bars - b, last = left <= 4;
    if (left >= 4) out.push("a", "a2", "b", last ? "pac" : "hc");
    else out.push(...["a", "b", "pac"].slice(3 - left));
  }
  return out;
}
// One chord per bar, as a scale degree (0 = I, 3 = IV, 4 = V, 5 = vi).
function harmony(plan, r, minor) {
  return plan.map((role, b) => {
    if (role === "a") return 0;
    if (role === "pac") return 0;
    if (role === "hc") return 4;
    const next = plan[b + 1];
    if (role === "b") return next === "pac" ? r.pick([4, 4, 3]) : r.pick([3, 5]);
    return r.pick(minor ? [3, 5, 4] : [3, 5, 4, 1]);
  });
}
const mod7 = d => ((d % 7) + 7) % 7;

// The tune. notes: [{ start, dur, rest, bar, k (index in the bar) }]. Returns a diatonic index per note.
function line(level, key, notes, plan, harm, s, r, barLen) {
  const [lo, hi] = clefRange(level, s);
  const tonicStep = KEY_TONIC_STEP[key];
  const tonics = [];
  for (let d = lo - 7; d <= hi + 7; d++) if (mod7(d) === tonicStep) tonics.push(d);
  const inR = tonics.filter(d => d >= lo && d <= hi);
  const home = inR.length ? inR[Math.floor((inR.length - 1) / 2)] : tonics.reduce((a, b) => Math.abs(b - (lo + hi) / 2) < Math.abs(a - (lo + hi) / 2) ? b : a);
  const chordTone = (d, h) => [0, 2, 4].includes(mod7(d - (home + h)));
  const nearestChordTone = (d, h) => { for (const k of [0, 1, -1, 2, -2]) if (chordTone(d + k, h) && d + k >= lo && d + k <= hi) return d + k; return d; };
  const strong = st => { const x = st % barLen; return x < 1e-6 || (barLen === 4 && Math.abs(x - 2) < 1e-6) || (barLen === 3 && level.time && Math.abs(x - 1.5) < 1e-6 && notes.six8); };
  const fit = arr => {
    // keep a figure inside the range: move it by an octave if that helps, else fold the stray notes back in
    const mn = Math.min(...arr), mx = Math.max(...arr);
    if (mn < lo && mx + 7 <= hi) arr = arr.map(d => d + 7);
    else if (mx > hi && mn - 7 >= lo) arr = arr.map(d => d - 7);
    return arr.map(d => { while (d < lo) d += 2; while (d > hi) d -= 2; return Math.max(lo, Math.min(hi, d)); });
  };
  const bars = plan.length;
  const byBar = Array.from({ length: bars }, (_, b) => notes.filter(n => n.bar === b));
  const out = new Array(notes.length);
  let prev = home + (r() < 0.4 ? r.pick([2, 4]) : 0);
  let motif = null;
  const walk = (from, n, h, starts, dir0) => {
    const arr = [];
    let d = from, dir = dir0 || (r() < 0.5 ? 1 : -1);
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        const base = [0.06, 0.5, 0.27, 0.11, 0.06], iv = BIAS && BIAS.ivs;
        // smart repetition: leaps the player misses come up more (step k is the interval class k+1, 0 = repeat)
        const step = r.weighted([0, 1, 2, 3, 4], iv ? base.map((x, k) => x * (iv[k ? k + 1 : 0] || 1)) : base);
        if (r() < 0.3 || d + dir * step > hi || d + dir * step < lo) dir = -dir;
        d += dir * step;
      }
      if (starts[i] != null && strong(starts[i])) d = nearestChordTone(d, h);
      arr.push(d);
    }
    return arr;
  };
  for (let b = 0; b < bars; b++) {
    const ns = byBar[b], role = plan[b], h = harm[b];
    const live = ns.filter(n => !n.rest), n = live.length;
    if (!n) continue;
    const starts = live.map(x => x.start);
    let arr;
    if (role === "a") {
      if (motif && motif.n === n) arr = motif.arr.slice();          // the opening idea returns (second phrase)
      else {
        const from = nearestChordTone(Math.abs(prev - home) > 4 ? home + r.pick([0, 2, 4]) : prev, h);
        arr = fit(walk(from, n, h, starts));
        motif = { n, arr: arr.slice() };
      }
    } else if (role === "a2" && motif && motif.n === n) {
      // repetition or sequence: the motif moved by a step or two, inside the range
      const shifts = r() < 0.3 ? [0] : r.pick([[1, -1, 2, 0], [-1, 1, -2, 0], [2, -1, 1, 0]]);
      const sh = shifts.find(k => motif.arr.every(d => d + k >= lo && d + k <= hi)) ?? 0;
      arr = motif.arr.map(d => d + sh);
    } else if (role === "pac" || role === "hc") {
      // the cadence: step into the goal note on the last beat
      const goal = role === "pac"
        ? tonics.reduce((a, t) => (t >= lo && t <= hi && Math.abs(t - prev) < Math.abs(a - prev) ? t : a), inR[0] ?? home)
        : nearestChordTone(prev, 4);
      arr = new Array(n);
      arr[n - 1] = goal;
      if (n > 1) arr[n - 2] = goal + (role === "pac" ? (r() < 0.55 ? 1 : -1) : (r() < 0.5 ? 1 : -1));
      for (let i = n - 3; i >= 0; i--) arr[i] = arr[i + 1] + (r() < 0.5 ? 1 : -1) * r.weighted([1, 2], [0.7, 0.3]);
      arr = arr.map(d => Math.max(lo, Math.min(hi, d)));
      if (arr[n - 1] !== goal) arr[n - 1] = goal;
    } else if (n >= 4 && r() < 0.6) {
      // a figure: a scale run toward the next bar's goal, or a broken chord
      if (r() < 0.55) {
        const dir = prev > (lo + hi) / 2 ? -1 : 1;
        arr = live.map((_, i) => prev + dir * (i + 1));
      } else {
        const root = nearestChordTone(prev, h), base = root - mod7(root - (home + h));
        const tones = [];
        for (let d = base - 7; d <= base + 14; d++) if (chordTone(d, h)) tones.push(d);
        let j = tones.indexOf(root); const up = root < (lo + hi) / 2;
        arr = live.map(() => { const d = tones[Math.max(0, Math.min(tones.length - 1, j))]; j += up ? 1 : -1; return d; });
      }
      arr = fit(arr);
    } else arr = fit(walk(prev + (r() < 0.5 ? 1 : -1), n, h, starts));
    live.forEach((x, i) => (out[notes.indexOf(x)] = arr[i]));
    prev = arr[n - 1];
  }
  return out.map(d => (d == null ? home : d));
}

// Spells a diatonic note in the key; in minor the seventh rises when it leads home or sits in the V chord.
function spell(d, key, leading) {
  const p = keyPitch(d, key);
  if (leading && isMinor(key) && mod7(d) === mod7(KEY_TONIC_STEP[key] + 6) && p.alter < 1) p.alter++;
  return p;
}

// A piece of `bars` bars. Returns a score for the engraver plus a flat list of target chords to play.
// bias (optional, from store.bias()): weak keys and intervals come up more. Left out when a piece must
// come back the same from its seed (replays, today's piece).
let BIAS = null;
export function piece(level, bars = 8, seed, bias = null) {
  BIAS = bias;
  try { return makePiece(level, bars, seed); } finally { BIAS = null; }
}
function makePiece(level, bars, seed) {
  seed = seed || ((Math.random() * 2 ** 31) | 0);
  const r = makeRng(seed);
  const key = BIAS && BIAS.keys && level.keys.length > 1 ? r.weighted(level.keys, level.keys.map(k => BIAS.keys[k] || 1)) : r.pick(level.keys);
  const ts = level.time ? r.pick(level.time) : [4, 4];
  const beats = ts[0], barLen = beats * 4 / ts[1], six8 = ts[1] === 8;
  const events = [];
  const bassOnly = level.staves.length === 1 && level.staves[0] === "bass";
  const twoStaves = level.staves.length > 1;
  const plan = phrasePlan(bars);
  const harm = harmony(plan, r, isMinor(key));
  // right hand (or the single staff): a rhythm per role, so the opening rhythm comes back with its motif
  let t = 0;
  const notes = [];
  const byRole = {};
  for (let b = 0; b < bars; b++) {
    let rh;
    if (level.chords) rh = b === bars - 1 ? [barLen] : six8 ? r.pick([[1.5, 1.5], [3]]) : beats === 3 ? r.pick([[2, 1], [3], [1, 1, 1]]) : r.pick([[2, 2], [2, 1, 1], [1, 1, 2], [4]]);
    else {
      const role = plan[b], k = role === "a2" ? "a" : role;
      rh = (role === "a" || role === "a2") && byRole[k] ? byRole[k] : barRhythm(level, ts, r, role);
      if (role === "a") byRole.a = byRole.a || rh;
    }
    rh.forEach((v, k) => { notes.push({ start: t, dur: Math.abs(v), rest: v < 0, bar: b, k }); t += Math.abs(v); });
  }
  notes.six8 = six8;
  const starts = notes.map(n => n.start), durs = notes.map(n => n.dur), rests = notes.map(n => n.rest);
  const ev = (staff, i, pitches, extra) => {
    const e = { staff, start: starts[i], dur: durs[i], pitches };
    if (Math.abs(durs[i] - T) < 1e-3) e.tuplet = 3;
    return Object.assign(e, extra);
  };
  const lead = (mel, i) => { const nx = mel[i + 1]; return nx != null && mod7(nx) === KEY_TONIC_STEP[key] || harm[notes[i].bar] === 4; };
  const melStaff = bassOnly ? 0 : (twoStaves && !level.lh && !level.chords ? null : 0);
  if (level.chords && level.chords !== "grand") {
    starts.forEach((st, i) => {
      const pr = rushTry({ ...level, staves: level.staves }, key, null, r);
      pr.parts.forEach(p => events.push({ staff: p.s, start: st, dur: durs[i], pitches: p.ps }));
      // the idle staff shows a rest of the same length
      if (twoStaves) [0, 1].filter(k => !pr.parts.some(p => p.s === k)).forEach(k => events.push({ staff: k, start: st, dur: durs[i], pitches: [], rest: true }));
    });
  } else if (level.chords === "grand") {
    const mel = line(level, key, notes, plan, harm, 0, r, barLen);
    starts.forEach((st, i) => events.push(ev(0, i, [spell(mel[i], key, lead(mel, i))])));
    lhPart(level, key, bars, ts, r, events, "fifths", harm);
  } else if (melStaff === null) {
    // grand staff, one hand at a time: the melody passes between the hands every two bars
    const melT = line(level, key, notes, plan, harm, 0, r, barLen), melB = line(level, key, notes, plan, harm, 1, r, barLen);
    const firstBass = r() < 0.5;
    starts.forEach((st, i) => {
      const b = notes[i].bar;
      const s = (Math.floor(b / 2) % 2 === 0) !== firstBass ? 0 : 1;
      const mel = s === 0 ? melT : melB;
      if (rests[i]) events.push(ev(s, i, [], { rest: true }));
      else events.push(ev(s, i, [maybeChromatic(spell(mel[i], key, lead(mel, i)), level, r)]));
    });
    fillRests(events, bars, barLen);
  } else {
    const mel = line(level, key, notes, plan, harm, 0, r, barLen);
    starts.forEach((st, i) => {
      if (rests[i]) events.push(ev(0, i, [], { rest: true }));
      else events.push(ev(0, i, [maybeChromatic(spell(mel[i], key, lead(mel, i)), level, r)]));
    });
    if (twoStaves && level.lh) lhPart(level, key, bars, ts, r, events, level.lh, harm, mel, notes);
  }
  const clefs = [];
  if (level.clefChange && twoStaves && bars >= 4) {
    const a = Math.floor(bars / 2) - 1, z = Math.min(bars - 1, a + 2);
    clefs.push({ staff: 1, at: a * barLen, clef: "treble" }, { staff: 1, at: z * barLen, clef: "bass" });
    relocate(events, level, key, a * barLen, z * barLen);
  }
  if (level.ties) addTies(events, r, barLen, bars);
  if (level.slurs) addSlurs(events, barLen, bars);
  if (level.dynamics) addDynamics(events, plan, barLen, r);
  events.sort((a, b) => a.start - b.start || a.staff - b.staff);
  const score = { fifths: KEYS[key], beats, beatType: ts[1], staves: level.staves, events, key, clefs };
  return { score, key, targets: targetsOf(events), beats, barLen, length: bars * barLen, bars, seed };
}

function maybeChromatic(p, level, r) { return level.accidentals && r() < level.accidentals ? chromatic(p, r) : p; }

// While the left hand reads the treble clef its notes move up an octave or so, near middle C.
function relocate(events, level, key, from, to) {
  events.forEach(e => {
    if (e.staff !== 1 || e.rest || e.start < from - 1e-6 || e.start >= to - 1e-6) return;
    const ds = e.pitches.map(p => p.octave * 7 + p.step);
    let k = 0; while (Math.min(...ds) + k < 27) k += 7;
    if (Math.max(...ds) + k > 35) k -= 7;
    e.pitches = e.pitches.map(p => ({ ...p, octave: p.octave + k / 7 }));
  });
}

// Ties a bar's last note into the next bar's first, same pitch; the tied note is held, not played again.
function addTies(events, r, barLen, bars) {
  const mel = events.filter(e => e.staff === 0 && !e.rest && e.pitches.length === 1);
  let made = 0;
  for (let b = 1; b < bars - 1 && made < 2; b++) {
    const first = mel.find(e => Math.abs(e.start - b * barLen) < 1e-6);
    const last = mel.filter(e => e.start < b * barLen - 1e-6 && e.start + e.dur > b * barLen - 1e-6 - 1e-3).pop();
    if (!first || !last || Math.abs(last.start + last.dur - b * barLen) > 1e-3 || first.dur > 2 || r() < 0.45) continue;
    last.pitches = [{ ...first.pitches[0] }];        // an anticipation: the downbeat note arrives early and is held
    last.tieNext = true; first.tied = true; made++;
  }
}
// Legato slurs over each run of three or more notes that stays inside a two-bar span.
function addSlurs(events, barLen, bars) {
  for (let b = 0; b < bars - 1; b += 2) {
    const span = events.filter(e => e.staff === 0 && e.start >= b * barLen - 1e-6 && e.start < (b + 2) * barLen - 1e-6).sort((x, y) => x.start - y.start);
    let run = [];
    const close = () => { if (run.length >= 3) { run[0].slurStart = true; run[run.length - 1].slurEnd = true; } run = []; };
    span.forEach(e => (e.rest || !e.pitches.length ? close() : run.push(e)));
    close();
  }
}
// Dynamics for the eye: a level at the start of each phrase and a swell toward the climax. Not judged.
function addDynamics(events, plan, barLen, r) {
  const mel = events.filter(e => e.staff === 0 && !e.rest).sort((a, b) => a.start - b.start);
  const at = b => mel.find(e => e.start >= b * barLen - 1e-6);
  const open = r.pick(["p", "mp", "mf"]);
  plan.forEach((role, b) => {
    const e = at(b); if (!e) return;
    if (b === 0) e.dyn = open;
    else if (role === "a") e.dyn = open === "p" ? "mf" : open === "mf" ? "p" : "f";
    if (role === "b" && r() < 0.8) e.hairpin = { type: plan[b + 1] === "pac" ? ">" : "<", end: (b + 1) * barLen };
  });
}
// Left hand under the shared progression (one chord per bar). Kinds: whole, half, fifths, quarters, chords,
// alberti (broken eighths root-fifth-third-fifth) and contrary (the tune's shape turned upside down).
function lhPart(level, key, bars, ts, r, events, kind, harm, mel, notes) {
  const [lo, hi] = level.range.bass;
  const tonicStep = KEY_TONIC_STEP[key];
  const beats = ts[0], barLen = beats * 4 / ts[1], six8 = ts[1] === 8;
  if (!harm) {
    const prog = r.pick([[0, 3, 4, 0], [0, 5, 3, 4], [0, 4, 5, 3], [0, 3, 0, 4]]);
    harm = Array.from({ length: bars }, (_, b) => b === bars - 1 ? 0 : b === bars - 2 ? 4 : prog[b % 4]);
  }
  let base = lo; while (mod7(base) !== tonicStep) base++;
  if (base + 4 > hi) base -= 7;
  const push = (start, dur, ds, deg) => events.push({ staff: 1, start, dur, pitches: ds.map(d => spell(d, key, deg === 4)) });
  if (kind === "contrary" && mel && notes) {
    // mirror image: when the right hand climbs, the left falls, around the key's home note
    const m0 = mel[notes.findIndex(n => !n.rest)] ?? mel[0];
    const axis = base + 7 <= hi ? base + 7 : base;
    notes.forEach((n, i) => {
      if (n.rest) return events.push({ staff: 1, start: n.start, dur: n.dur, pitches: [], rest: true });
      let d = axis - (mel[i] - m0);
      while (d < lo) d += 7; while (d > hi) d -= 7;
      const e = { staff: 1, start: n.start, dur: n.dur, pitches: [spell(d, key, harm[n.bar] === 4)] };
      if (Math.abs(n.dur - T) < 1e-3) e.tuplet = 3;
      events.push(e);
    });
    return;
  }
  for (let b = 0; b < bars; b++) {
    const deg = harm[b];
    let root = base + deg; if (root + 4 > hi + 2) root -= 7;
    const t0 = b * barLen;
    if (kind === "whole" || (kind === "half" && beats === 3 && !six8)) push(t0, barLen, [root], deg);
    else if (kind === "half") {
      const h = barLen / 2;
      push(t0, h, [root], deg); push(t0 + h, h, [r() < 0.5 ? root + 4 : root + 2], deg);
    } else if (kind === "fifths") push(t0, barLen, [root, root + 4], deg);
    else if (kind === "quarters") {
      if (six8) { push(t0, 1.5, [root], deg); push(t0 + 1.5, 1.5, [root + 4], deg); }
      else for (let k = 0; k < beats; k++) push(t0 + k, 1, [root + [0, 2, 4, 2][k]], deg);
    } else if (kind === "alberti") {
      const pat = six8 ? [0, 2, 4, 2, 4, 2] : [0, 4, 2, 4];
      const n = Math.round(barLen / 0.5);
      for (let k = 0; k < n; k++) {
        // the last bar settles on a held root
        if (b === bars - 1 && k > 0) { events[events.length - 1].dur = barLen; break; }
        push(t0 + k * 0.5, 0.5, [root + pat[k % pat.length]], deg);
      }
    } else if (kind === "chords") {
      const tri = [root, root + 2, root + 4];
      if (six8) { push(t0, 1.5, [root], deg); push(t0 + 1.5, 1.5, tri.slice(1), deg); }
      else if (beats === 3) { push(t0, 1, [root], deg); push(t0 + 1, 2, tri.slice(1), deg); }
      else { push(t0, 2, [tri[0], tri[2]], deg); push(t0 + 2, 2, tri, deg); }
    }
  }
}

function fillRests(events, bars, beats) {
  for (let b = 0; b < bars; b++) {
    for (let s = 0; s < 2; s++) {
      const has = events.some(e => e.staff === s && e.start >= b * beats - 1e-6 && e.start < (b + 1) * beats - 1e-6);
      if (!has) events.push({ staff: s, start: b * beats, dur: beats, pitches: [], rest: true, wholeBar: true });
    }
  }
}

// Target chords in time order: all non-rest events starting at the same beat merge.
export function targetsOf(events, staff = null) {
  const map = new Map();
  events.forEach((e, idx) => {
    if (e.rest || !e.pitches.length || e.tied || (staff != null && e.staff !== staff)) return;   // a tied note is held over, not struck again
    const k = Math.round(e.start * 1000);
    if (!map.has(k)) map.set(k, { start: e.start, midis: [], events: [] });
    const t = map.get(k);
    e.pitches.forEach(p => t.midis.push(midiOf(p)));
    t.events.push(idx);
  });
  return [...map.values()].sort((a, b) => a.start - b.start).map(t => ({ ...t, midis: [...new Set(t.midis)].sort((a, b) => a - b) }));
}

export { diatonicIndex };

// Bars b0..b1 (inclusive) of a piece, moved to start at beat 0: for replaying the hard part.
export function slicePiece(pc, b0, b1) {
  const L = pc.barLen || pc.beats, from = b0 * L, to = (b1 + 1) * L;
  const inside = e => e.start >= from - 1e-6 && e.start < to - 1e-6;
  const events = pc.score.events.filter(inside).map(e => {
    const c = { ...e, start: e.start - from };
    if (c.tieNext && e.start + e.dur >= to - 1e-6) delete c.tieNext;
    if (c.tied && e.start < from + 1e-6) delete c.tied;   // its first half was cut off: play it
    return c;
  });
  const open = events.filter(e => e.slurStart).length, close = events.filter(e => e.slurEnd).length;
  if (open !== close) events.forEach(e => { delete e.slurStart; delete e.slurEnd; });
  const clefs = (pc.score.clefs || []).map(c => ({ ...c, at: c.at - from }));
  // a clef already changed before the slice becomes the starting clef
  const staves = pc.score.staves.map((cl, s) => { let k = cl; clefs.forEach(c => { if (c.staff === s && c.at <= 0) k = c.clef; }); return k; });
  const score = { ...pc.score, events, staves, clefs: clefs.filter(c => c.at > 0 && c.at < to - from) };
  return { ...pc, score, targets: targetsOf(events), length: to - from };
}

// One hand of a two-staff piece: the targets come from that staff only; the other staff's notes are returned as
// "other" (struck events, with how long each sounds) for the app to play or show greyed.
export function handOnly(pc, hand) {
  if (hand == null || pc.score.staves.length < 2) return pc;
  const evs = pc.score.events;
  const struck = evs.map((e, i) => ({ e, i })).filter(({ e }) => e.staff !== hand && !e.rest && e.pitches.length && !e.tied);
  const other = struck.map(({ e, i }) => {
    let end = e.start + e.dur, cur = e;
    while (cur.tieNext) { const nx = evs.find(o => o.staff === cur.staff && o.tied && Math.abs(o.start - end) < 1e-3); if (!nx) break; end = nx.start + nx.dur; cur = nx; }
    return { i, start: e.start, len: end - e.start, midis: e.pitches.map(midiOf) };
  });
  return { ...pc, targets: targetsOf(evs, hand), other, hand };
}

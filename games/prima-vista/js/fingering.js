// Fingering: numbers 1-5 over the notes. The score's own fingering (from MusicXML) is kept; every other note gets one
// from a small dynamic programme per hand that prefers staying in position, passes the thumb under on scales, avoids
// the thumb on black keys and moves the hand on a leap. Treble staff = right hand, bass staff = left hand; the left
// hand is worked out as a mirror image of the right (pitches negated), so one set of rules serves both.
import { midiOf } from "./theory.js?v=15";

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = m => BLACK.has(((m % 12) + 12) % 12);
// comfortable reach in semitones between two fingers of the right hand, ascending (index = finger 1..5)
const REACH = [[0, 0, 0, 0, 0, 0], [0, 0, 4, 6, 8, 10], [0, 0, 0, 2, 4, 6], [0, 0, 0, 0, 2, 4], [0, 0, 0, 0, 0, 2], [0, 0, 0, 0, 0, 0]];
// same finger twice (or a stray value from a file) reaches nothing, never throws
const reach = (a, b) => { const lo = Math.max(0, Math.min(5, Math.min(a, b) | 0)), hi = Math.max(0, Math.min(5, Math.max(a, b) | 0)); return REACH[lo][hi]; };

// Cost of going from note m1 on finger a to note m2 on finger b (right-hand space).
function step(m1, a, m2, b, realBlack2) {
  const d = m2 - m1, fd = b - a, ad = Math.abs(d);
  let c = 0;
  if (d === 0) c = a === b ? 0 : 0.8;
  else if (a === b) c = 5 + ad * 0.3;
  else if (Math.sign(d) === Math.sign(fd)) {
    const r = reach(a, b), lo = Math.abs(fd);
    if (ad > r + 2) c = 3 + (ad - r) * 0.35;          // a jump: the hand moves
    else c = Math.max(0, ad - r) * 0.9 + Math.max(0, lo - ad) * 0.7 + (ad > r ? 0.4 : 0);
  } else if (d > 0 && b === 1 && a >= 2 && a <= 4 && ad <= 5) c = 1.3 + (a === 4 ? 0.6 : 0) + (ad > 3 ? 0.6 : 0);   // thumb under
  else if (d < 0 && a === 1 && b >= 2 && b <= 4 && ad <= 5) c = 1.3 + (b === 4 ? 0.6 : 0) + (ad > 3 ? 0.6 : 0);    // finger over the thumb
  else c = 8;
  if (b === 1 && realBlack2) c += 1.6;
  if (b === 5 && realBlack2) c += 0.4;
  if (b === 4 && ad <= 2 && (a === 3 || a === 5)) c += 0.2;
  return c;
}

// Every way of playing a chord (notes ascending) with rising fingers, cheapest first.
function chordOptions(ms, blacks) {
  const k = ms.length, out = [];
  const rec = (start, pick) => {
    if (pick.length === k) {
      let c = 0;
      for (let j = 1; j < k; j++) {
        const d = ms[j] - ms[j - 1], r = reach(pick[j - 1], pick[j]);
        c += Math.max(0, d - r) * 1.2 + Math.max(0, (pick[j] - pick[j - 1]) - d) * 0.5;
      }
      pick.forEach((f, j) => { if (f === 1 && blacks[j] && k < 3) c += 0.8; });
      // a wide chord wants the outer fingers
      if (ms[k - 1] - ms[0] >= 7 && (pick[0] !== 1 || pick[k - 1] !== 5)) c += 1.5;
      out.push({ f: pick.slice(), c });
      return;
    }
    for (let f = start; f <= 5 - (k - pick.length - 1); f++) { pick.push(f); rec(f + 1, pick); pick.pop(); }
  };
  if (k > 5) return [{ f: ms.map((_, j) => Math.min(5, j + 1)), c: 9 }];
  rec(1, []);
  return out.sort((a, b) => a.c - b.c).slice(0, 4);
}

// Fills p.f (1-5) on every struck pitch of the score that has none, and marks p.fs ("show") on the ones worth
// printing in "key moments" mode: the start of a phrase, a thumb passing under, a finger crossing over, a shift.
export function fingerScore(score) {
  if (!score || score._fingered) return score;
  score._fingered = true;
  for (let s = 0; s < score.staves.length; s++) {
    const lh = score.staves.length > 1 ? s === 1 : score.staves[s] === "bass";
    const sgn = lh ? -1 : 1;
    const evs = score.events.filter(e => e.staff === s && !e.rest && e.pitches.length && !e.tied).sort((a, b) => a.start - b.start);
    if (!evs.length) continue;
    // in right-hand space the notes of a chord run upward
    const nodes = evs.map(e => {
      const ps = e.pitches.map(p => ({ p, m: midiOf(p) })).map(x => ({ ...x, v: x.m * sgn })).sort((a, b) => a.v - b.v);
      const fixed = ps.every(x => x.p.f >= 1 && x.p.f <= 5 && !x.p.fa);
      let opts;
      if (fixed) opts = [{ f: ps.map(x => x.p.f), c: 0 }];
      else if (ps.length === 1) opts = [1, 2, 3, 4, 5].map(f => ({ f: [f], c: 0 }));
      else opts = chordOptions(ps.map(x => x.v), ps.map(x => isBlack(x.m)));
      return { e, ps, opts };
    });
    // Viterbi over the options; the link between two events uses the closest pair of notes
    const cost = nodes.map(n => n.opts.map(() => Infinity)), from = nodes.map(n => n.opts.map(() => -1));
    nodes[0].opts.forEach((o, j) => { cost[0][j] = o.c + (nodes[0].ps.length === 1 && isBlack(nodes[0].ps[0].m) && o.f[0] === 1 ? 1.6 : 0); });
    for (let i = 1; i < nodes.length; i++) {
      const A = nodes[i - 1], B = nodes[i];
      const gap = B.e.start - (A.e.start + A.e.dur);
      const restBefore = gap > 0.6;
      B.opts.forEach((ob, j) => {
        let best = Infinity, arg = 0;
        A.opts.forEach((oa, k) => {
          if (cost[i - 1][k] === Infinity) return;
          // pick the nearest pair of notes between the two chords
          let bestPair = Infinity;
          A.ps.forEach((xa, ka) => B.ps.forEach((xb, kb) => {
            const c = step(xa.v, oa.f[ka], xb.v, ob.f[kb], isBlack(xb.m));
            if (Math.abs(xb.v - xa.v) < 13) bestPair = Math.min(bestPair, c);
          }));
          if (bestPair === Infinity) bestPair = 3;
          const t = cost[i - 1][k] + (restBefore ? Math.min(bestPair, 2.5) : bestPair) + ob.c;
          if (t < best) { best = t; arg = k; }
        });
        cost[i][j] = best; from[i][j] = arg;
      });
    }
    let j = cost[nodes.length - 1].reduce((bi, c, k, a) => (c < a[bi] ? k : bi), 0);
    const pick = new Array(nodes.length);
    for (let i = nodes.length - 1; i >= 0; i--) { pick[i] = j; j = from[i][j]; }
    nodes.forEach((n, i) => n.ps.forEach((x, k) => { if (!(x.p.f >= 1)) { x.p.f = n.opts[pick[i]].f[k]; x.p.fa = 1; } }));
    // which numbers are worth printing when only the key moments are shown
    nodes.forEach((n, i) => {
      const prev = nodes[i - 1];
      const restBefore = !prev || n.e.start - (prev.e.start + prev.e.dur) > 0.6;
      if (restBefore || n.ps.length > 1 || !prev) { n.ps.forEach(x => (x.p.fs = 1)); return; }
      const a = prev.ps[prev.ps.length - 1], b = n.ps[0];
      const d = b.v - a.v, fd = b.p.f - a.p.f;
      const crossing = d !== 0 && Math.sign(d) !== Math.sign(fd);
      const shift = Math.abs(d) > reach(Math.min(a.p.f, b.p.f), Math.max(a.p.f, b.p.f)) + 1 || (d !== 0 && fd === 0);
      if (crossing || shift) b.p.fs = 1;
    });
  }
  return score;
}

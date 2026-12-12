// Accompaniment for Flow. One chord per bar (I, IV, V or vi), picked by which chord holds the most melody notes,
// with strong beats counting double. Treble pieces get a soft piano left hand; pieces with a bass staff get a
// quiet string pad instead, so it never sounds like notes the player should be playing.
import * as audio from "./audio.js?v=15";
import { tonicPc, isMinor } from "./theory.js?v=15";

const MAJOR = { I: [0, 4, 7], V: [7, 11, 2], IV: [5, 9, 0], vi: [9, 0, 4] };
// minor: i, V (with the raised seventh), iv and VI, under the same names
const MINOR = { I: [0, 3, 7], V: [7, 11, 2], IV: [5, 8, 0], vi: [8, 0, 3] };
const ORDER = ["I", "V", "IV", "vi"];          // the tie-break order

export function tonicMidi(key) { return 60 + tonicPc(key); }

export function plan(pc) {
  const beats = pc.barLen || pc.beats, bars = Math.ceil(pc.length / beats - 1e-6);
  const tonic = tonicPc(pc.key);
  const CHORDS = isMinor(pc.key) ? MINOR : MAJOR;
  const six8 = pc.score.beatType === 8;
  const chords = [];
  for (let b = 0; b < bars; b++) {
    const notes = pc.targets.filter(t => t.start >= b * beats - 1e-6 && t.start < (b + 1) * beats - 1e-6);
    const score = {};
    for (const name of ORDER) {
      score[name] = notes.reduce((a, t) => {
        const strong = Math.abs(t.start - b * beats) < 1e-6 || (beats === 4 && Math.abs(t.start - b * beats - 2) < 1e-6) || (six8 && Math.abs(t.start - b * beats - 1.5) < 1e-6);
        return a + t.midis.filter(m => CHORDS[name].includes(((m - tonic) % 12 + 12) % 12)).length * (strong ? 2 : 1);
      }, 0);
    }
    let pick = ORDER.reduce((best, n) => score[n] > score[best] ? n : best, "I");
    if (b === bars - 1) pick = "I";
    else if (b === bars - 2 && score.V >= score[pick] - 1) pick = "V";
    chords.push(pick);
  }
  const grand = pc.score.staves.includes("bass");
  const ev = [];
  chords.forEach((name, b) => {
    const pcs = CHORDS[name].map(i => (tonic + i) % 12);
    const root = 36 + pcs[0] + (pcs[0] > 7 ? -12 : 0) + 12;     // E2 .. D#3 region, kept out of the player's way
    const tri = pcs.map(p => 48 + ((p - 48) % 12 + 12) % 12).sort((a, b) => a - b);  // close voicing in C3..B3
    const at = b * beats;
    if (grand) ev.push({ beat: at, pad: tri.map(m => m - 12), len: beats });
    else if (six8) ev.push({ beat: at, ms: [root], len: 1 }, { beat: at + 1, ms: tri, len: 0.5 }, { beat: at + 1.5, ms: [root + 7 > 59 ? root - 5 : root + 7], len: 1 }, { beat: at + 2.5, ms: tri, len: 0.5 });
    else if (beats === 3) ev.push({ beat: at, ms: [root], len: 1 }, { beat: at + 1, ms: tri, len: 1 }, { beat: at + 2, ms: tri, len: 1 });
    else if (beats === 2) ev.push({ beat: at, ms: [root], len: 1 }, { beat: at + 1, ms: tri, len: 1 });
    else ev.push({ beat: at, ms: [root], len: 1 }, { beat: at + 1, ms: tri, len: 1 }, { beat: at + 2, ms: [root + 7 > 59 ? root - 5 : root + 7], len: 1 }, { beat: at + 3, ms: tri, len: 1 });
  });
  // the final bar: one held tonic chord instead of a pattern
  const lastBar = (bars - 1) * beats;
  const out = ev.filter(e => e.beat < lastBar || e.pad);
  if (!grand) out.push({ beat: lastBar, ms: [36 + tonic + (tonic > 7 ? -12 : 0) + 12, ...CHORDS.I.map(i => 48 + (tonic + i) % 12)], len: beats });
  return { chords, events: out };
}

export function create(pc) {
  const { events, chords } = plan(pc);
  let next = 0;
  const pads = [];
  return {
    chords,
    // Schedule what falls in the next beat and a bit; called every frame.
    tick(beatNow, t0, mspb, fever) {
      while (next < events.length && events[next].beat <= beatNow + 1.2) {
        const e = events[next++];
        const when = audio.perfToCtx(t0 + e.beat * mspb);
        const dur = e.len * mspb / 1000 * 0.95;
        if (e.pad) pads.push(pad(e.pad, when, dur));
        else e.ms.forEach((m, i) => {
          audio.playNote(m, i === 0 && e.ms.length === 1 ? 44 : 34, when, dur, audio.buses().acc);
          if (fever && e.ms.length === 1) audio.playNote(m - 12, 36, when, dur, audio.buses().acc);
          if (fever && e.ms.length > 1 && i === e.ms.length - 1) audio.playNote(m + 12, 28, when, dur, audio.buses().acc);
        });
      }
    },
    stop() { audio.stopFree(); pads.forEach(p => p()); pads.length = 0; },
  };
}

// A string pad: detuned saws through a dark filter, slow attack.
function pad(ms, when, dur) {
  const { ctx, acc } = audio.buses();
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(0.03, when + 0.3);
  g.gain.setValueAtTime(0.03, when + Math.max(0.3, dur - 0.15));
  g.gain.linearRampToValueAtTime(0.0001, when + dur + 0.25);
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.Q.value = 0.5;
  g.connect(lp).connect(acc);
  const oscs = [];
  ms.forEach(m => audio.logSelf(m, when, dur));
  ms.forEach(m => [-6, 6].forEach(cents => {
    const o = ctx.createOscillator(); o.type = "sawtooth";
    o.frequency.value = 440 * Math.pow(2, (m - 69) / 12); o.detune.value = cents;
    o.connect(g); o.start(when); o.stop(when + dur + 0.4); oscs.push(o);
  }));
  return () => { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0.0001, t + 0.15); oscs.forEach(o => { try { o.stop(t + 0.2); } catch (e) {} }); };
}

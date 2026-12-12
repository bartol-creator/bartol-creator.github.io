// Music theory: MIDI numbers, note spelling in a key, staff positions, scales and chords.
// A "pitch" here is a spelled note: { step: 0..6 (C..B), alter: -1|0|1, octave }. MIDI 60 = C4.

export const STEP_NAMES = ["C", "D", "E", "F", "G", "A", "B"];
const STEP_SEMI = [0, 2, 4, 5, 7, 9, 11];

export function midiOf(p) { return (p.octave + 1) * 12 + STEP_SEMI[p.step] + p.alter; }
export function diatonicIndex(p) { return p.octave * 7 + p.step; }           // C4 = 28
export function fromDiatonic(d, alter = 0) { return { step: ((d % 7) + 7) % 7, octave: Math.floor(d / 7), alter }; }
export function nameOf(p, withOctave = true) {
  return STEP_NAMES[p.step] + (p.alter === 1 ? "♯" : p.alter === -1 ? "♭" : "") + (withOctave ? p.octave : "");
}
export function midiName(m) {
  const n = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"][((m % 12) + 12) % 12];
  return n + (Math.floor(m / 12) - 1);
}
export function isBlack(m) { return [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12); }

// Key signatures: fifths -7..7. Order of sharps F C G D A E B; flats B E A D G C F.
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];
export const KEYS = {
  "C": 0, "G": 1, "D": 2, "A": 3, "E": 4, "B": 5, "F♯": 6,
  "F": -1, "B♭": -2, "E♭": -3, "A♭": -4, "D♭": -5, "G♭": -6,
};
export const KEY_TONIC_STEP = { "C": 0, "G": 4, "D": 1, "A": 5, "E": 2, "B": 6, "F♯": 3, "F": 3, "B♭": 6, "E♭": 2, "A♭": 5, "D♭": 1, "G♭": 4 };
// Minor keys share the signature of their relative major; the tonic sits a sixth above it ("Am" = A minor).
const MINORS = { "Am": "C", "Em": "G", "Bm": "D", "F♯m": "A", "C♯m": "E", "G♯m": "B", "Dm": "F", "Gm": "B♭", "Cm": "E♭", "Fm": "A♭", "B♭m": "D♭", "E♭m": "G♭" };
for (const [m, rel] of Object.entries(MINORS)) { KEYS[m] = KEYS[rel]; KEY_TONIC_STEP[m] = (KEY_TONIC_STEP[rel] + 5) % 7; }
export const isMinor = key => key in MINORS;
// "Am" reads "A minor", "G" reads "G major".
export function keyLabel(key) { return isMinor(key) ? key.slice(0, -1) + " minor" : key + " major"; }
// Semitone of the tonic above C.
export function tonicPc(key) { const st = KEY_TONIC_STEP[key] ?? 0; return ((STEP_SEMI[st] + keyAlters(KEYS[key] ?? 0)[st]) % 12 + 12) % 12; }

export function keyAlters(fifths) {               // per step, the alteration the key signature gives
  const a = [0, 0, 0, 0, 0, 0, 0];
  if (fifths > 0) for (let i = 0; i < fifths; i++) a[SHARP_ORDER[i]] = 1;
  if (fifths < 0) for (let i = 0; i < -fifths; i++) a[FLAT_ORDER[i]] = -1;
  return a;
}
export function keySigSteps(fifths) { return fifths > 0 ? SHARP_ORDER.slice(0, fifths) : FLAT_ORDER.slice(0, -fifths); }

// Diatonic scale degrees of a key, as pitches in a given octave range.
export function scalePitches(key, lowDia, highDia) {
  const alters = keyAlters(KEYS[key]);
  const out = [];
  for (let d = lowDia; d <= highDia; d++) { const p = fromDiatonic(d); p.alter = alters[p.step]; out.push(p); }
  return out;
}

// Staff position: 0 = bottom line, each step up = +1. Treble bottom line E4 (dia 30), bass G2 (dia 18).
export const CLEF_BOTTOM = { treble: 30, bass: 18 };
export function staffPos(p, clef) { return diatonicIndex(p) - CLEF_BOTTOM[clef]; }

// Which accidental must be printed, given the key and what earlier notes in this bar already printed.
export function accidentalFor(p, fifths, barState) {
  const keyAlt = keyAlters(fifths)[p.step];
  const k = p.step + ":" + p.octave;
  const current = k in barState ? barState[k] : keyAlt;
  if (current === p.alter) return null;
  barState[k] = p.alter;
  return p.alter === 2 ? "dsharp" : p.alter === 1 ? "sharp" : p.alter === -1 ? "flat" : "natural";
}

// Triad on a diatonic root, with the key's alterations.
export function triad(rootDia, key, inversion = 0) {
  const alters = keyAlters(KEYS[key]);
  let ds = [rootDia, rootDia + 2, rootDia + 4];
  for (let i = 0; i < inversion; i++) ds = [ds[1], ds[2], ds[0] + 7];
  return ds.map(d => { const p = fromDiatonic(d); p.alter = alters[p.step]; return p; });
}

export function samePitchClass(a, b) { return ((a - b) % 12 + 12) % 12 === 0; }

// Seeded RNG so a level's exercise can be replayed exactly.
export function rng(seed) {
  let s = seed >>> 0 || 1;
  const r = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
  r.pick = arr => arr[Math.floor(r() * arr.length)];
  r.weighted = (arr, w) => { const t = w.reduce((x, y) => x + y, 0); let v = r() * t; for (let i = 0; i < arr.length; i++) { v -= w[i]; if (v <= 0) return arr[i]; } return arr[arr.length - 1]; };
  return r;
}

// Spell a MIDI number for display in a key: diatonic notes of the key first, otherwise sharps in sharp keys
// and flats in flat keys.
export function spellMidi(m, fifths = 0) {
  const pc = ((m % 12) + 12) % 12, oct = Math.floor(m / 12) - 1;
  const alters = keyAlters(fifths);
  for (let s = 0; s < 7; s++) {
    const a = alters[s];
    const semi = STEP_SEMI[s] + a;
    if (((semi % 12) + 12) % 12 === pc) return { step: s, alter: a, octave: oct + (semi < 0 ? 1 : semi >= 12 ? -1 : 0) };
  }
  const sharp = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
  const flat = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];
  const [step, alter] = (fifths < 0 ? flat : sharp)[pc];
  return { step, alter, octave: oct };
}

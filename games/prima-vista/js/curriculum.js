// The path: eight chapters from the first notes to both hands in a key. Ranges are diatonic indices (C4 = 28).
// chords: 0 single notes, "int" harmonic intervals, "triad", "inv" (triads with inversions), "grand" (left-hand
// fifths under a right-hand note). lh: left-hand part in Flow/Practice ("whole", "half", "fifths", "quarters", "chords",
// "alberti", "contrary"). rhythm letters: q h e d t (triplets) s (sixteenths). ties/slurs/dynamics: engraving extras
// (dynamics are not judged). clefChange: the left hand reads treble for two bars. lookahead: "beat"|"bar" fixed in Flow.
const T = ["treble"], B = ["bass"], GS = ["treble", "bass"];

export const CHAPTERS = [
  { id: "c1", title: "First Notes", sub: "The treble clef", glyph: "", levels: [
    { id: "1-1", title: "Middle C to G", sub: "Five notes from middle C", staves: T, range: { treble: [28, 32] }, keys: ["C"], rhythm: "q", bpm: 60 },
    { id: "1-2", title: "The Treble Staff", sub: "Every line and space", staves: T, range: { treble: [30, 38] }, keys: ["C"], rhythm: "q", bpm: 64 },
    { id: "1-3", title: "Middle C to High A", sub: "Thirteen notes", staves: T, range: { treble: [28, 40] }, keys: ["C"], rhythm: "q", bpm: 66 },
    { id: "1-4", title: "Ledger Lines", sub: "Above and below the staff", staves: T, range: { treble: [25, 43] }, keys: ["C"], rhythm: "q", bpm: 66, edge: 0.45 },
  ] },
  { id: "c2", title: "Bass Clef", sub: "The left hand's staff", glyph: "", levels: [
    { id: "2-1", title: "F to Middle C", sub: "The top of the bass staff", staves: B, range: { bass: [24, 28] }, keys: ["C"], rhythm: "q", bpm: 60 },
    { id: "2-2", title: "The Bass Staff", sub: "Every line and space", staves: B, range: { bass: [18, 26] }, keys: ["C"], rhythm: "q", bpm: 64 },
    { id: "2-3", title: "Low Ledger Lines", sub: "Down to the low C", staves: B, range: { bass: [13, 30] }, keys: ["C"], rhythm: "q", bpm: 66, edge: 0.45 },
  ] },
  { id: "c3", title: "Grand Staff", sub: "Both clefs together", glyph: "", levels: [
    { id: "3-1", title: "Around Middle C", sub: "G below to G above", staves: GS, range: { treble: [28, 32], bass: [25, 28] }, keys: ["C"], rhythm: "q", bpm: 62 },
    { id: "3-2", title: "Both Clefs", sub: "Two octaves", staves: GS, range: { treble: [28, 37], bass: [19, 28] }, keys: ["C"], rhythm: "q", bpm: 66 },
    { id: "3-3", title: "The Whole Keyboard", sub: "Low C to high C", staves: GS, range: { treble: [28, 42], bass: [14, 28] }, keys: ["C"], rhythm: "q", bpm: 70 },
  ] },
  { id: "c4", title: "Keys & Accidentals", sub: "Sharps, flats and signatures", glyph: "", levels: [
    { id: "4-1", title: "Sharps & Flats", sub: "Accidentals in C major", staves: T, range: { treble: [28, 38] }, keys: ["C"], accidentals: 0.35, rhythm: "q", bpm: 62 },
    { id: "4-2", title: "G & F Major", sub: "One sharp, one flat", staves: GS, range: { treble: [28, 38], bass: [19, 28] }, keys: ["G", "F"], rhythm: "q", bpm: 66 },
    { id: "4-3", title: "D & B♭ Major", sub: "Two sharps, two flats", staves: GS, range: { treble: [28, 39], bass: [18, 28] }, keys: ["D", "B♭"], rhythm: "q", bpm: 68 },
    { id: "4-4", title: "Up to Four", sub: "A, E, E♭ and A♭ major", staves: GS, range: { treble: [28, 40], bass: [17, 28] }, keys: ["A", "E", "E♭", "A♭"], accidentals: 0.08, rhythm: "q", bpm: 70 },
  ] },
  { id: "c5", title: "Intervals & Chords", sub: "Reading notes in stacks", glyph: "", levels: [
    { id: "5-1", title: "Thirds & Fifths", sub: "Two notes at once", staves: T, range: { treble: [28, 38] }, keys: ["C"], chords: "int", intervals: [2, 4], rhythm: "h", bpm: 56 },
    { id: "5-2", title: "All Intervals", sub: "Seconds to octaves", staves: GS, range: { treble: [28, 38], bass: [18, 28] }, keys: ["C", "G", "F"], chords: "int", intervals: [1, 2, 3, 4, 5, 7], rhythm: "h", bpm: 56 },
    { id: "5-3", title: "Triads", sub: "Root position", staves: T, range: { treble: [28, 38] }, keys: ["C", "G", "F"], chords: "triad", rhythm: "h", bpm: 54 },
    { id: "5-4", title: "Inversions", sub: "Triads turned around", staves: GS, range: { treble: [28, 39], bass: [18, 28] }, keys: ["C", "G", "F", "D"], chords: "inv", rhythm: "h", bpm: 54 },
    { id: "5-5", title: "Hand Over Hand", sub: "Left-hand fifths, right-hand melody", staves: GS, range: { treble: [30, 39], bass: [16, 25] }, keys: ["C", "G", "F"], chords: "grand", rhythm: "h", bpm: 58 },
  ] },
  { id: "c6", title: "Two Hands & Rhythm", sub: "Real sight-reading", glyph: "", levels: [
    { id: "6-1", title: "Halves & Quarters", sub: "Read ahead in time", staves: T, range: { treble: [28, 37] }, keys: ["C", "G"], rhythm: "qh", bpm: 72 },
    { id: "6-2", title: "Eighth Notes", sub: "Two to a beat", staves: T, range: { treble: [28, 38] }, keys: ["C", "G", "F"], rhythm: "qe", bpm: 66 },
    { id: "6-3", title: "Left Hand Joins", sub: "Whole and half notes below", staves: GS, range: { treble: [28, 37], bass: [17, 24] }, keys: ["C", "G", "F"], rhythm: "qh", lh: "half", bpm: 64 },
    { id: "6-4", title: "Dots, Rests & Waltz", sub: "Dotted rhythms, rests and 3/4", staves: GS, range: { treble: [28, 38], bass: [17, 24] }, keys: ["C", "G", "F", "D"], rhythm: "qed", rests: true, time: [[4, 4], [3, 4]], lh: "half", bpm: 66 },
    { id: "6-5", title: "Hands Together", sub: "Quarters in both hands", staves: GS, range: { treble: [28, 39], bass: [16, 25] }, keys: ["C", "G", "F", "D", "B♭"], rhythm: "qe", lh: "quarters", bpm: 66 },
    { id: "6-6", title: "Concert Piece", sub: "Everything at once", staves: GS, range: { treble: [28, 41], bass: [14, 26] }, keys: ["C", "G", "F", "D", "B♭", "A", "E♭"], accidentals: 0.06, rhythm: "qed", rests: true, time: [[4, 4], [3, 4]], lh: "chords", bpm: 70 },
  ] },
  { id: "c7", title: "Minor & Lilt", sub: "Minor keys, six-eight, triplets", glyph: "\uE883", levels: [
    { id: "7-1", title: "Minor Keys", sub: "A, E and D minor · the raised seventh", staves: GS, range: { treble: [28, 38], bass: [17, 24] }, keys: ["Am", "Em", "Dm"], rhythm: "qe", lh: "half", slurs: true, dynamics: true, bpm: 64 },
    { id: "7-2", title: "Six-Eight", sub: "Two big beats, three eighths each", staves: GS, range: { treble: [28, 38], bass: [17, 24] }, keys: ["C", "G", "F", "Am"], rhythm: "qe", time: [[6, 8]], lh: "quarters", slurs: true, bpm: 60 },
    { id: "7-3", title: "Triplets", sub: "Three in the time of two", staves: GS, range: { treble: [28, 38], bass: [17, 24] }, keys: ["C", "G", "F", "Dm"], rhythm: "qt", lh: "half", dynamics: true, bpm: 60 },
    { id: "7-4", title: "Ties & Alberti", sub: "Held across the bar, broken-chord bass", staves: GS, range: { treble: [28, 39], bass: [16, 25] }, keys: ["Am", "Em", "Dm", "Gm", "Bm"], rhythm: "qed", ties: true, slurs: true, dynamics: true, time: [[4, 4], [3, 4]], lh: "alberti", lookahead: "beat", bpm: 62 },
  ] },
  { id: "c8", title: "Virtuoso", sub: "Fast notes, far keys, moving clefs", glyph: "\uE242", levels: [
    { id: "8-1", title: "Sixteenths", sub: "Four to a beat", staves: GS, range: { treble: [28, 38], bass: [17, 24] }, keys: ["C", "G", "F", "D"], rhythm: "qes", lh: "whole", slurs: true, bpm: 54 },
    { id: "8-2", title: "Five & More", sub: "B, D♭, F♯, G♭ major and B♭ minor", staves: GS, range: { treble: [28, 39], bass: [16, 25] }, keys: ["B", "D♭", "F♯", "G♭", "B♭m"], accidentals: 0.04, rhythm: "qe", lh: "half", bpm: 60 },
    { id: "8-3", title: "Clef Change", sub: "The left hand moves up to the treble", staves: GS, range: { treble: [28, 39], bass: [16, 25] }, keys: ["C", "G", "F", "D", "Am"], rhythm: "qe", lh: "quarters", clefChange: true, lookahead: "beat", bpm: 60 },
    { id: "8-4", title: "Contrary Motion", sub: "Hands mirror each other · read a bar ahead", staves: GS, range: { treble: [28, 39], bass: [15, 26] }, keys: ["C", "G", "F", "D", "Am", "Em"], rhythm: "qe", lh: "contrary", lookahead: "bar", bpm: 58 },
    { id: "8-5", title: "Recital", sub: "Everything, every key", staves: GS, range: { treble: [28, 41], bass: [14, 26] }, keys: ["E", "A♭", "B", "D♭", "Cm", "F♯m", "Gm", "C♯m"], accidentals: 0.05, rhythm: "qedts", rests: true, ties: true, slurs: true, dynamics: true, time: [[4, 4], [3, 4], [6, 8]], lh: "alberti", lookahead: "beat", bpm: 60 },
  ] },
];

export const LEVELS = CHAPTERS.flatMap((c, ci) => c.levels.map((l, li) => Object.assign(l, { chapter: c, ci, li })));
export function level(id) { return LEVELS.find(l => l.id === id); }
export function nextLevel(id) { const i = LEVELS.findIndex(l => l.id === id); return LEVELS[i + 1] || null; }

// Star thresholds per mode.
export function starsFor(mode, r) {
  if (mode === "rush") {
    const a = r.accuracy, s = r.avgMs / 1000;
    return a >= 0.96 && s <= 1.3 ? 3 : a >= 0.9 && s <= 2.0 ? 2 : a >= 0.8 && s <= 3.2 ? 1 : 0;
  }
  if (mode === "intervals" || mode === "keysig") {
    const a = r.accuracy, s = r.avgMs / 1000, k = mode === "keysig" ? 1.12 : 1;
    return a >= 0.95 && s <= 1.6 * k ? 3 : a >= 0.88 && s <= 2.4 * k ? 2 : a >= 0.75 && s <= 3.6 * k ? 1 : 0;
  }
  if (mode === "rhythm") return r.score >= 0.92 ? 3 : r.score >= 0.8 ? 2 : r.score >= 0.6 ? 1 : 0;
  if (mode === "flow") return r.score >= 0.92 ? 3 : r.score >= 0.8 ? 2 : r.score >= 0.6 ? 1 : 0;
  return r.accuracy >= 0.95 ? 3 : r.accuracy >= 0.85 ? 2 : r.accuracy >= 0.7 ? 1 : 0;
}

// Free practice turns its settings into a level.
export const FREE_RANGES = {
  "Middle C area": { treble: [28, 33], bass: [23, 28] },
  "Staff only": { treble: [30, 38], bass: [18, 26] },
  "With ledger lines": { treble: [25, 43], bass: [13, 30] },
};
export function freeLevel(f) {
  const staves = f.clef === "Treble" ? T : f.clef === "Bass" ? B : GS;
  return {
    id: "free", title: "Free Practice", sub: `${f.clef} · ${f.key.endsWith("m") ? f.key.slice(0, -1) + " minor" : f.key} · ${f.content}`, staves, range: FREE_RANGES[f.range],
    keys: f.key === "Mixed keys" ? ["C", "G", "F", "D", "B♭", "A", "E♭"] : [f.key],
    accidentals: f.accidentals ? 0.25 : 0,
    chords: { "Single notes": 0, "Intervals": "int", "Triads": "inv" }[f.content], intervals: [1, 2, 3, 4, 5, 7],
    rhythm: { "Simple": "qh", "Eighths": "qe", "Dotted & rests": "qed", "Triplets": "qt", "Sixteenths": "qes", "Six-eight": "qed" }[f.rhythm] || "qh", rests: f.rhythm === "Dotted & rests",
    time: f.rhythm === "Six-eight" ? [[6, 8]] : undefined,
    lh: staves.length > 1 && f.content === "Single notes" ? "half" : undefined, bpm: f.bpm, free: true,
    chapter: { title: "Free Practice" },
  };
}

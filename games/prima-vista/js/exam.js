// The weekly exam: about ten minutes at one of eight grades. Five parts in a row: a Note Rush, three short pieces
// read once in Flow, and a rhythm line. Each part gives 0-100; the weighted total earns a mark. A new exam opens
// seven days after the last one. Our own grades, built on the path's chapters: grade N reads like chapter N.
import { CHAPTERS } from "./curriculum.js?v=15";
import { DRILLS } from "./drills.js?v=15";
import { piece } from "./generator.js?v=15";
import * as store from "./store.js?v=15";

export const WEEK = 7 * 864e5;
export const GRADES = CHAPTERS.map((c, i) => ({ n: i + 1, title: c.title, sub: c.sub, level: c.levels[c.levels.length - 1] }));
export const MARKS = [[90, "Distinction"], [75, "Merit"], [60, "Pass"], [0, "Not yet"]];
export const markOf = total => MARKS.find(([t]) => total >= t)[1];
const WEIGHTS = [25, 20, 20, 20, 15];

export function list() { return store.data.exams || (store.data.exams = []); }
export function last() { const l = list(); return l[l.length - 1] || null; }
// ms until the next exam opens (0 = open now)
export function waitMs(dev = false) { const l = last(); return dev || !l ? 0 : Math.max(0, l.t + WEEK - Date.now()); }
// the grade to suggest: one above the last passed, or the chapter the path has reached
export function suggest(chapterReached) {
  const l = last();
  if (l) return Math.max(1, Math.min(8, l.total >= 60 ? l.grade + (l.grade < 8 ? 1 : 0) : l.grade));
  return Math.max(1, Math.min(8, chapterReached));
}

// The five parts of grade g, each ready for startSession: { kind, name, sub, level, mode, opts }.
export function parts(g) {
  const G = GRADES[g - 1], lv = G.level, seed = (Date.now() % 1e9) | 0;
  const rhy = DRILLS.find(d => d.id === "rhy").tiers[g <= 3 ? 0 : g <= 6 ? 1 : 2];
  const bpm = Math.max(50, Math.round(lv.bpm * 0.9));
  const pieces = [0, 1, 2].map(k => ({ kind: "piece", name: `Piece ${["one", "two", "three"][k]}`, sub: `Four bars, once, at ${bpm} BPM`, level: { ...lv, free: true, id: "exam" }, mode: "flow",
    opts: { piece: piece(lv, 4, seed + k * 7919 + 1), bpm, examPart: k + 1 } }));
  return [
    { kind: "rush", name: "Note Rush", sub: "Sixty seconds: every note you can", level: { ...lv, free: true, id: "exam" }, mode: "rush", opts: { examPart: 0 } },
    ...pieces,
    { kind: "rhythm", name: "Rhythm", sub: `${rhy.title} · tap in time`, level: { ...rhy, free: true, id: "exam-rhy" }, mode: "rhythm", opts: { examPart: 4 } },
  ];
}

// One part's result as 0-100. Rush counts accuracy, slowed down by time per note.
export function partScore(kind, r) {
  if (kind === "rush") {
    const s = (r.avgMs || 4000) / 1000, speed = s <= 1.3 ? 1 : s >= 3.5 ? 0.4 : 1 - (s - 1.3) / 2.2 * 0.6;
    return Math.round(100 * (r.accuracy || 0) * speed * Math.min(1, (r.correct || 0) / 12));
  }
  return Math.round(100 * Math.max(0, Math.min(1, r.score ?? r.accuracy ?? 0)));
}
export function total(scores) { return Math.round(scores.reduce((a, s, i) => a + s * WEIGHTS[i], 0) / 100); }
export function record(grade, scores) {
  const e = { t: Date.now(), grade, scores, total: total(scores) };
  e.mark = markOf(e.total);
  list().push(e); store.save();
  return e;
}
export const weights = WEIGHTS;

// Intervals drill: two notes, the first one named. Count the step from it and play the second, the gold one.
import { KEYS, keyAlters, midiOf, fromDiatonic, CLEF_BOTTOM } from "../theory.js?v=15";
import { drawHeader, drawEvents, headerWidth, scoreHeight, el } from "../engrave.js?v=15";
import { callout, sparkAt, stumble, ghost, nameHints, noteMatches, fmtMs } from "../play.js?v=15";
import { hud, sixty, caption } from "../drills.js?v=15";
import * as mic from "../mic.js?v=15";
import * as store from "../store.js?v=15";
import * as audio from "../audio.js?v=15";

export const NAMES = ["Unison", "2nd", "3rd", "4th", "5th", "6th", "7th", "Octave"];
const said = (n, dir) => (dir > 0 ? "Up " : "Down ") + (n === 7 ? "an octave" : "a " + NAMES[n]);

export function start(api) {
  const { level, sheet, kb, source } = api;
  const set = hud([{ id: "time", label: "Time", value: "60" }, { id: "streak", label: "Streak", value: "0" }, { id: "score", label: "Score", value: "0" }]);
  document.getElementById("hud-mode").textContent = "Intervals";

  const base = { fifths: 0, beats: 4, beatType: 4, staves: level.staves, hideTime: true, events: [{ staff: 0, start: 0, dur: 4, pitches: [] }] };
  const maxFifths = Math.max(...level.keys.map(k => Math.abs(KEYS[k])));
  const head = headerWidth({ ...base, fifths: maxFifths });
  const width = head + 230, xA = head + 46, xB = head + 150;
  const height = scoreHeight(base);
  sheet.innerHTML = "";
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, class: "score" });
  sheet.appendChild(svg);
  let headG = null;
  const cap = caption(api, "Play the gold note");
  const clock = sixty(api, finish);

  let q = null, group = null, shownAt = 0, missedThis = false, hintTimer = 0, waiting = false, keyNow = null;
  let correct = 0, attempts = 0, streak = 0, bestStreak = 0, points = 0, totalMs = 0;
  const missed = {};
  let running = false, ended = false;

  function header(key) {
    if (key === keyNow) return;
    keyNow = key;
    if (headG) headG.remove();
    const before = svg.childNodes.length;
    drawHeader(svg, { ...base, fifths: KEYS[key] }, width);
    headG = svg.childNodes[before];
    svg.insertBefore(headG, svg.firstChild);
  }

  function make() {
    const key = level.keys[Math.floor(Math.random() * level.keys.length)];
    const fifths = KEYS[key], alt = keyAlters(fifths);
    for (let tries = 0; tries < 60; tries++) {
      const s = Math.floor(Math.random() * level.staves.length), clef = level.staves[s];
      const [lo, hi] = level.range[clef];
      const n = 1 + Math.floor(Math.random() * level.maxStep);
      const dir = Math.random() < 0.5 ? 1 : -1;
      const d1 = lo + Math.floor(Math.random() * (hi - lo + 1)), d2 = d1 + dir * n;
      if (d2 < lo || d2 > hi) continue;
      const p1 = fromDiatonic(d1, 0), p2 = fromDiatonic(d2, 0);
      p1.alter = alt[p1.step]; p2.alter = alt[p2.step];
      const m1 = midiOf(p1), m2 = midiOf(p2);
      if (q && q.m2 === m2 && q.m1 === m1) continue;
      return { key, fifths, s, clef, n, dir, p1, p2, m1, m2 };
    }
    return make();
  }

  function next() {
    q = make();
    missedThis = false;
    header(q.key);
    if (group) { const old = group; old.classList.add("rush-leave"); setTimeout(() => old.remove(), 450); }
    const score = { ...base, fifths: q.fifths, events: [
      { staff: q.s, start: 0, dur: 4, pitches: [q.p1] }, { staff: q.s, start: 4, dur: 4, pitches: [q.p2] }] };
    const res = drawEvents(svg, score, b => (b < 2 ? xA : xB), { noBars: true });
    group = res.group;
    group.classList.add("rush-enter", "intervals");
    const [a, b] = res.items;
    a.g.classList.add("landmark"); b.g.classList.add("target");
    const names = nameHints(svg, a);
    if (names) group.appendChild(names);
    q.itemB = b;
    // the arc between them, drawn faintly now and filled in on a hint or an answer
    const ya = a.heads[0].y, yb = b.heads[0].y, top = Math.min(ya, yb) - 26;
    q.arc = el("path", { d: `M${xA + 12} ${ya - 9} C ${xA + 40} ${top}, ${xB - 30} ${top}, ${xB + 2} ${yb - 9}`, class: "int-arc", pathLength: 100 }, group);
    q.lbl = el("text", { x: (xA + xB) / 2 + 6, y: top - 2, class: "int-lbl", "text-anchor": "middle" }, group);
    q.lbl.textContent = (q.dir > 0 ? "↑ " : "↓ ") + NAMES[q.n];
    shownAt = performance.now();
    window.__pvTarget = [q.m2]; mic.setExpect([q.m2]);
    cap.ask(q.dir > 0 ? "Count up from the named note" : "Count down from the named note");
    clearTimeout(hintTimer); kb.hint([]);
    hintTimer = setTimeout(() => { group.classList.add("hinted"); kb.hint([q.m2]); }, store.data.settings.labels ? 2000 : 4500);
  }

  function success(t) {
    const ms = Math.max(120, t - shownAt);
    attempts++;
    if (!missedThis) { correct++; streak++; bestStreak = Math.max(bestStreak, streak); totalMs += ms; }
    store.noteResult(q.m2, !missedThis, ms);
    const mult = missedThis ? 1 : api.combo.hit(20);
    const gained = missedThis ? 25 : Math.round((100 + Math.max(0, 200 - ms / 10)) * mult);
    points += gained;
    set("score", points, true); set("streak", streak, !missedThis);
    if (!missedThis && streak > 0 && streak % 10 === 0) callout(streak + " in a row");
    else if (!missedThis && ms < 900) callout("Swift");
    cap.say(said(q.n, q.dir), missedThis);
    group.classList.add("hinted", "solved");
    q.itemB.g.classList.add("hit");
    (q.itemB.heads || []).forEach(h => sparkAt(h.el, streak % 10 === 0, [q.m2]));
    const old = group;
    requestAnimationFrame(() => old.classList.add("answered"));
    kb.flash(q.m2, "on", 300);
    waiting = true;
    setTimeout(() => { waiting = false; if (!ended) next(); }, 420);
  }
  function wrong(m) {
    if (!missedThis) {
      missedThis = true; streak = 0; set("streak", 0);
      api.combo.miss();
      const k = NAMES[q.n] + (q.dir > 0 ? " up" : " down");
      missed[k] = (missed[k] || 0) + 1;
    }
    kb.flash(m, "bad", 400);
    ghost(svg, xB, m, { ...base, fifths: q.fifths }, q.s);
    audio.ui("wrong");
    stumble();
  }

  const off = api.input(e => {
    if (!running || ended || waiting) return;
    if (e.type === "on") {
      if (noteMatches(e.midi, q.m2, e.source)) { kb.set(e.midi, "on"); success(e.t); }
      else if (e.midi === q.m1 || (e.source === "mic" && noteMatches(e.midi, q.m1, e.source))) kb.flash(e.midi, "on", 200);   // sounding the landmark is fine
      else wrong(e.midi);
    } else if (e.type === "off") kb.set(e.midi, null);
  });

  function finish() {
    mic.setExpect(null);
    ended = true; running = false;
    clearTimeout(hintTimer); off();
    store.addPractice(60000);
    const accuracy = attempts ? correct / attempts : 0;
    const avgMs = correct ? totalMs / correct : 0;
    const weak = Object.entries(missed).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
    api.onEnd({ mode: "intervals", accuracy, avgMs, points, count: attempts, correct, bestStreak, weak,
      lines: [[Math.round(accuracy * 100) + "%", "Accuracy"], [avgMs ? fmtMs(avgMs) : "–", "Avg. time"], [String(correct), "Intervals"]] });
  }

  next();
  running = true;
  clock.start(set);
  return { stop() {
    mic.setExpect(null);
    if (running && !ended) { store.addPractice(clock.elapsed()); store.save(); }
    ended = true; running = false; clearTimeout(hintTimer); off(); clock.stop(true); cap.remove();
  } };
}

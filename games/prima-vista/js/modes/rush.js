// Note Rush: sixty seconds of single prompts. Play each one as fast as you can.
import { rushPrompt } from "../generator.js?v=15";
import { KEYS, midiName, keyLabel } from "../theory.js?v=15";
import { LEVELS } from "../curriculum.js?v=15";
import { drawHeader, drawEvents, headerWidth, scoreHeight, el } from "../engrave.js?v=15";
import { hud, progress, callout, sparkAt, stumble, ghost, chordTracker, nameHints, fmtMs } from "../play.js?v=15";
import * as mic from "../mic.js?v=15";
import * as store from "../store.js?v=15";
import * as audio from "../audio.js?v=15";
import * as sfx from "../sfx.js?v=15";
import * as hall from "../hall.js?v=15";

// The placement test climbs this ladder: every single-note level of the first four chapters.
export const PLACE_LADDER = LEVELS.filter(l => l.ci < 4 && !l.chords);
const PLACE_CLEAR = 5;     // clean notes to pass a rung
const PLACE_FAILS = 3;     // wrong notes on one rung end the climb

export function start(api) {
  const { sheet, kb, source } = api;
  const place = !!api.opts?.place;
  const DURATION = place ? 120000 : 60000;
  let rung = 0, rungOk = 0, rungBad = 0, cleared = -1;
  let level = place ? PLACE_LADDER[0] : api.level;
  let key, fifths, base, head, width, height, svg, xNote, group = null;
  const weights = store.weights();
  const set = hud([{ id: "time", label: "Time", value: String(DURATION / 1000) }, { id: "streak", label: place ? "Level" : "Streak", value: place ? "1" : "0" }, { id: "score", label: "Score", value: "0" }]);
  // the staff: rebuilt when the placement test climbs to a level with other clefs or another key
  function setup() {
    key = level.keys[Math.floor(Math.random() * level.keys.length)];
    fifths = KEYS[key];
    document.getElementById("hud-mode").textContent = (place ? "Placement" : "Note Rush") + (level.keys.length > 1 || key !== "C" ? " · " + keyLabel(key) : "");
    base = { fifths, beats: 4, beatType: 4, staves: level.staves, hideTime: true, events: [{ staff: 0, start: 0, dur: 4, pitches: [] }] };
    head = headerWidth(base);
    width = head + 150;
    height = scoreHeight(base);
    const old = svg;
    svg = el("svg", { viewBox: `0 0 ${width} ${height}`, class: "score" + (old ? " rung-in" : "") });
    if (old) { old.classList.add("rung-out"); setTimeout(() => old.remove(), 420); group = null; }
    else sheet.innerHTML = "";
    sheet.appendChild(svg);
    drawHeader(svg, base, width);
    xNote = head + 62;
  }
  setup();
  // the fuse: a burning gold ring that counts the minute down
  const fuse = document.createElement("div");
  fuse.className = "fuse";
  fuse.innerHTML = `<svg viewBox="0 0 100 100"><circle class="fuse-track" cx="50" cy="50" r="44"/><circle class="fuse-burn" cx="50" cy="50" r="44" pathLength="1000"/></svg><i class="ember"></i><b>60</b>`;
  api.stage.appendChild(fuse);
  const fuseBurn = fuse.querySelector(".fuse-burn"), fuseNum = fuse.querySelector("b"), ember = fuse.querySelector(".ember");
  let lastSec = DURATION / 1000;

  let prompt = null, tracker = null, shownAt = 0, missedThis = false, item = null, hintTimer = 0, hintEl = null;
  let correct = 0, attempts = 0, streak = 0, bestStreak = 0, points = 0, totalMs = 0;
  const missed = {};
  let t0 = 0, raf = 0, running = false, ended = false, checking = false, waiting = false;

  function next() {
    const avoid = prompt ? prompt.midis.join(",") : "";
    prompt = rushPrompt(level, key, weights, avoid);
    tracker = chordTracker(prompt.midis, source());
    missedThis = false;
    if (group) { const old = group; old.classList.add("rush-leave"); setTimeout(() => old.remove(), 450); }
    const score = { ...base, events: prompt.parts.map(p => ({ staff: p.s, start: 0, dur: 4, pitches: p.ps })) };
    const res = drawEvents(svg, score, () => xNote, { noBars: true });
    group = res.group;
    group.classList.add("rush-enter");
    item = res.items[0];
    item.allHeads = res.items.flatMap(i => i.heads || []);
    shownAt = performance.now();
    window.__pvTarget = prompt.midis; mic.setExpect(prompt.midis);
    clearTimeout(hintTimer);
    if (hintEl) { hintEl.remove(); hintEl = null; }
    kb.hint([]);
    const hintAfter = store.data.settings.labels ? 1800 : 4500;
    hintTimer = setTimeout(() => { res.items.forEach(it => nameHints(svg, it)); kb.hint(prompt.midis); }, hintAfter);
  }

  function success(t) {
    const ms = Math.max(120, t - shownAt);
    attempts++;
    if (!missedThis) { correct++; streak++; bestStreak = Math.max(bestStreak, streak); totalMs += ms; }
    prompt.midis.forEach(m => store.noteResult(m, !missedThis, ms));
    const mult = missedThis ? 1 : api.combo.hit(20);
    const gained = missedThis ? 25 : Math.round((100 + Math.max(0, 200 - ms / 10)) * mult);
    points += gained;
    set("score", points, true); set("streak", streak, !missedThis);
    if (!missedThis && streak > 0 && streak % 10 === 0) callout(streak + " in a row");
    else if (!missedThis && ms < 700) callout("Swift");
    group.querySelectorAll(".ev").forEach(e => e.classList.add("hit"));
    const heads = item.allHeads || [];
    heads.forEach((h, i) => i < 3 && sparkAt(h.el, streak % 10 === 0, i === 0 ? prompt.midis : null));
    const old = group;
    requestAnimationFrame(() => old.classList.add("answered"));
    prompt.midis.forEach(m => kb.flash(m, "on", 300));
    waiting = true;
    if (place && !missedThis && ms < 4000 && ++rungOk >= PLACE_CLEAR) return climb();
    setTimeout(() => { waiting = false; if (!ended) next(); }, 140);
  }
  // placement: a rung passed, up to the next level (or done at the top)
  function climb() {
    cleared = rung;
    if (rung >= PLACE_LADDER.length - 1) return setTimeout(finish, 300);
    rung++; rungOk = 0; rungBad = 0;
    level = PLACE_LADDER[rung];
    set("streak", rung + 1, true);
    callout(level.title);
    sfx.chime(84 + (rung % 5));
    setTimeout(() => { waiting = false; if (ended) return; setup(); next(); }, 380);
  }
  function wrong(m) {
    if (!missedThis) {
      missedThis = true; streak = 0; set("streak", 0);
      api.combo.miss();
      prompt.midis.forEach(x => (missed[x] = (missed[x] || 0) + 1));
    }
    if (place && ++rungBad >= PLACE_FAILS) { setTimeout(() => !ended && finish(), 450); }
    kb.flash(m, "bad", 400);
    ghost(svg, xNote, m, { ...base }, prompt.parts[0].s);
    audio.ui("wrong");
    stumble();
  }

  const off = api.input(e => {
    if (!running || ended) return;
    if (waiting && e.type !== "off") return;
    if (e.type === "on") {
      const r = tracker.on(e.midi);
      // a chord rings with overtones the mic may name as other keys: don't punish those, just wait for all notes
      if (r.wrong) { if (!(e.source === "mic" && prompt.midis.length > 1)) wrong(e.midi); }
      else { kb.set(e.midi, "on"); if (r.done) success(e.t); }
    } else if (e.type === "off") {
      tracker.off(e.midi);
      if (!prompt.midis.includes(e.midi)) return;
      kb.set(e.midi, null);
    }
  });

  function frame() {
    if (ended) return;
    const el = performance.now() - t0;
    const left = Math.max(0, DURATION - el);
    const sec = Math.ceil(left / 1000);
    set("time", sec);
    const k = left / DURATION;
    fuseBurn.style.strokeDashoffset = String(1000 - k * 1000);
    const an = (-90 + k * 360) * Math.PI / 180;
    ember.style.left = (50 + 44 * Math.cos(an)).toFixed(2) + "%"; ember.style.top = (50 + 44 * Math.sin(an)).toFixed(2) + "%";
    if (sec !== lastSec) {
      lastSec = sec; fuseNum.textContent = sec;
      if (sec <= 10 && sec > 0) {
        fuse.classList.add("hurry"); fuse.classList.remove("beat"); void fuse.offsetWidth; fuse.classList.add("beat");
        sfx.tick(true); hall.narrow(1 - sec / 12);
      }
    }
    progress(el / DURATION);
    if (left <= 0) return finish();
    raf = requestAnimationFrame(frame);
  }
  function finish() { mic.setExpect(null);
    ended = true; running = false;
    clearTimeout(hintTimer); cancelAnimationFrame(raf); off();
    hall.narrow(0); fuse.classList.add("done");
    store.addPractice(Math.min(DURATION, performance.now() - t0));
    const accuracy = attempts ? correct / attempts : 0;
    const avgMs = correct ? totalMs / correct : 0;
    const weak = Object.entries(missed).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([m]) => midiName(+m));
    if (place) return api.onEnd({ mode: "rush", place: true, placed: cleared >= 0 ? PLACE_LADDER[cleared].id : null, rung: cleared, accuracy, avgMs, points, count: attempts, correct, bestStreak, weak,
      lines: [[String(cleared + 1), "Levels passed"], [Math.round(accuracy * 100) + "%", "Accuracy"], [avgMs ? fmtMs(avgMs) : "–", "Avg. time"]] });
    api.onEnd({ mode: "rush", accuracy, avgMs, points, count: attempts, correct, bestStreak, weak,
      lines: [[Math.round(accuracy * 100) + "%", "Accuracy"], [avgMs ? fmtMs(avgMs) : "–", "Avg. time"], [String(correct), "Notes"]] });
  }

  // start: a moment to breathe, then go
  next();
  running = true; t0 = performance.now();
  raf = requestAnimationFrame(frame);
  return { stop() { mic.setExpect(null); if (running && !ended) { store.addPractice(Math.min(DURATION, performance.now() - t0)); store.save(); }   // a round left early still counts as practice
    ended = true; running = false; cancelAnimationFrame(raf); clearTimeout(hintTimer); off(); hall.narrow(0); fuse.remove(); } };
}

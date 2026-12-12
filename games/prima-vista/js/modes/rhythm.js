// Rhythm drill: two bars on a one-line staff, a bar of count-in, then tap them in time. Six in a row, the metronome
// never stops. Any piano key taps; so do Space and a tap on the music.
import { drawHeader, drawEvents, headerWidth, el } from "../engrave.js?v=15";
import { callout, sparkAt, stumble } from "../play.js?v=15";
import { hud } from "../drills.js?v=15";
import * as mic from "../mic.js?v=15";
import * as store from "../store.js?v=15";
import * as audio from "../audio.js?v=15";
import * as sfx from "../sfx.js?v=15";

const ROUNDS = 6;
const B4 = { step: 6, octave: 4, alter: 0 };

// The rhythm units a tier may use: durations in quarter notes, negative = rest. `on` limits where a unit may start.
function unitsFor(vocab, beats) {
  const U = [
    { d: [1], w: 5 }, { d: [2], w: 3, on: "strong" }, { d: [4], w: 0.8, on: "bar" },
    { d: [-1], w: 1.3 }, { d: [-2], w: 0.35, on: "strong" },
  ];
  if (vocab >= 2) U.push({ d: [0.5, 0.5], w: 3.5 }, { d: [3], w: beats === 3 ? 1.2 : 0.7, on: "bar" });
  if (vocab >= 3) U.push({ d: [1.5, 0.5], w: 3 }, { d: [-0.5, 0.5], w: 1.6 }, { d: [0.5, 0.5, 0.5, 0.5], w: 1, on: "strong" });
  return U;
}
function makeBar(units, beats) {
  const out = [];
  let pos = 0;
  while (pos < beats - 1e-6) {
    const left = beats - pos;
    const ok = units.filter(u => {
      const len = u.d.reduce((a, x) => a + Math.abs(x), 0);
      if (len > left + 1e-6) return false;
      if (u.on === "bar" && pos !== 0) return false;
      if (u.on === "strong" && (beats === 4 ? pos % 2 !== 0 : pos > 1)) return false;
      return true;
    });
    let r = Math.random() * ok.reduce((a, u) => a + u.w, 0), pick = ok[0];
    for (const u of ok) { r -= u.w; if (r <= 0) { pick = u; break; } }
    pick.d.forEach(x => out.push(x));
    pos += pick.d.reduce((a, x) => a + Math.abs(x), 0);
  }
  return out;
}
export function exercise(vocab, beats, avoid) {
  const units = unitsFor(vocab, beats);
  for (let t = 0; t < 80; t++) {
    const ds = [...makeBar(units, beats), ...makeBar(units, beats)];
    const notes = ds.filter(x => x > 0).length, rests = ds.length - notes;
    if (notes < 3 || rests > notes / 2 || ds.join() === avoid) continue;
    if (ds[ds.length - 1] < 0 && t < 60) continue;      // end on a sound, mostly
    let at = 0;
    return ds.map(x => { const e = { start: at, dur: Math.abs(x), rest: x < 0 }; at += Math.abs(x); return e; });
  }
  return [{ start: 0, dur: 4, rest: false }];
}

export function start(api) {
  const { level, sheet, kb, source } = api;
  const beats = level.meters[Math.floor(Math.random() * level.meters.length)];
  const barLen = beats;
  let bpm = store.levelBpm(level);
  const set = hud([{ id: "acc", label: "Score", value: "–" }, { id: "streak", label: "Streak", value: "0" }, { id: "bpm", label: "Tempo", value: bpm }]);
  document.getElementById("hud-mode").textContent = `Rhythm · ${beats}/4`;
  const isMic = () => source() === "mic";
  const W = () => (isMic() ? 1.5 : 1);

  // six exercises, each two bars, with a bar of breath before each
  const exs = [];
  for (let k = 0; k < ROUNDS; k++) exs.push(exercise(level.vocab, beats, exs[k - 1]?.map(e => (e.rest ? -e.dur : e.dur)).join()));
  const S = k => k * 3 * barLen;                       // where exercise k starts, in beats
  const lengthBeats = S(ROUNDS - 1) + 2 * barLen;

  // drawing
  const base = { fifths: 0, beats, beatType: 4, staves: ["treble"], oneLine: true, stemUp: true, events: [] };
  const head = headerWidth(base);
  const unitW = level.vocab >= 2 ? 52 : 46, x0 = head + 22;
  // the second bar sits a little further right so a flagged note just before a bar line keeps clear of it
  const GAP = 20, endX = x0 + 2 * barLen * unitW + GAP + 26;
  const width = endX + 8;
  const xOf = (b, isBar) => isBar && b >= 2 * barLen - 1e-6 ? endX
    : x0 + b * unitW + (b >= barLen - 1e-6 ? GAP : 0) - (isBar ? 16 : 0);
  sheet.innerHTML = "";
  const svg = el("svg", { viewBox: `0 22 ${width} 92`, class: "score rhythm-score" });
  sheet.appendChild(svg);
  drawHeader(svg, base, width);
  const cursor = el("rect", { x: x0 - 6, y: 40, width: 3, height: 50, rx: 1.5, class: "rhy-cursor" }, svg);
  const big = document.createElement("div"); big.className = "count-big"; sheet.appendChild(big);
  const counter = document.createElement("div"); counter.className = "drill-cap rhy-count";
  counter.innerHTML = `<span>${Array.from({ length: beats }, (_, i) => `<i>${i + 1}</i>`).join("")}</span>`;
  api.stage.appendChild(counter);
  const countDots = [...counter.querySelectorAll("i")];
  const tapRing = document.createElement("div"); tapRing.className = "tap-ring"; api.stage.appendChild(tapRing);

  // judging
  const targets = [];
  const groups = [];
  let shown = -1;
  function show(k) {
    if (k === shown || k >= ROUNDS) return;
    shown = k;
    groups.forEach(g => { if (g && !g.classList.contains("rush-leave")) { g.classList.add("rush-leave"); setTimeout(() => g.remove(), 450); } });
    const score = { ...base, events: exs[k].map(e => ({ staff: 0, start: e.start, dur: e.dur, pitches: e.rest ? [] : [B4], rest: e.rest })) };
    const res = drawEvents(svg, score, xOf, {});
    res.group.classList.add("rush-enter");
    groups[k] = res.group;
    svg.appendChild(cursor);
    res.items.forEach(it => { const t = targets.find(x => x.k === k && x.i === it.i); if (t) t.item = it; });
  }
  exs.forEach((ex, k) => ex.forEach((e, i) => { if (!e.rest) targets.push({ k, i, T: S(k) + e.start, done: false, missed: false, item: null }); }));
  const total = targets.length;
  let earned = 0, extras = 0, judged = 0, streak = 0, bestStreak = 0, perfect = 0, misses = 0, clean = 0;
  const exRes = exs.map(() => ({ left: 0, ok: true }));
  targets.forEach(t => exRes[t.k].left++);

  let mspb = 60000 / bpm, t0 = 0, raf = 0, running = false, ended = false, nextClick = 0, startedAt = 0, lastBeat = -99;
  const beatAt = t => (t - t0) / mspb;
  const xPaper = it => { const r = it.g.getBoundingClientRect(), p = document.getElementById("paper").getBoundingClientRect(); return r.left - p.left + r.width / 2; };

  function updateScore() {
    const s = judged ? Math.max(0, (earned - extras * 0.25) / judged) : 0;
    set("acc", judged ? Math.round(s * 100) + "%" : "–");
  }
  function resolve(t, ok) {
    const r = exRes[t.k];
    r.left--; if (!ok) r.ok = false;
    if (r.left === 0 && r.ok) { clean++; setTimeout(() => !ended && callout(clean > 1 ? "Clean · " + clean : "Clean"), 160); }
  }
  function grade(dt) {
    const a = Math.abs(dt), w = W();
    return a <= 70 * w ? ["Perfect", 1] : a <= 140 * w ? ["Good", 0.8] : [dt < 0 ? "Early" : "Late", 0.5];
  }
  function tap(tt, midi = null) {
    if (!running || ended) return;
    tapRing.classList.remove("go"); void tapRing.offsetWidth; tapRing.classList.add("go");
    let best = null, bestDt = 1e9;
    for (const t of targets) {
      if (t.done || t.missed) continue;
      const dt = tt - (t0 + t.T * mspb);
      if (Math.abs(dt) > 220 * W()) continue;
      if (Math.abs(dt) < Math.abs(bestDt)) { best = t; bestDt = dt; }
    }
    if (best) {
      const [label, val] = grade(bestDt);
      best.done = true; judged++; earned += val;
      if (label === "Perfect") perfect++;
      const good = label === "Perfect" || label === "Good";
      if (best.item) {
        best.item.g.classList.add(good ? "hit" : "near");
        if (good) sparkAt(best.item.heads?.[0]?.el, false, midi != null ? [midi] : null);
        if (!good) callout(label, true, xPaper(best.item));
      }
      if (good) { streak++; bestStreak = Math.max(bestStreak, streak); set("streak", streak, true); api.combo.hit(10); }
      else { streak = 0; set("streak", 0); api.combo.miss(); }
      resolve(best, good);
      updateScore();
      return;
    }
    // a tap with nothing near it: only counts against you while an exercise is playing
    const b = beatAt(tt), k = Math.floor((b + barLen) / (3 * barLen));
    const into = b - S(k);
    if (k >= 0 && k < ROUNDS && into > -0.25 && into < 2 * barLen + 0.25) {
      extras++; streak = 0; set("streak", 0); api.combo.miss(); stumble();
      if (exRes[k]) exRes[k].ok = false;
      callout("Extra", true);
      updateScore();
    }
  }
  const tAdj = e => e.t - (e.source === "mic" ? 0 : audio.outputLatencyMs() * 0.5);
  const off = api.input(e => {
    if (e.type === "on") {
      if (!running && !ended) { begin(); return; }
      kb.flash(e.midi, "on", 140);
      tap(tAdj(e), e.midi);
    }
  });
  const onKey = e => {
    if (e.code !== "Space" || e.repeat || e.target.closest?.("input,textarea")) return;
    e.preventDefault();
    if (!running && !ended) { begin(); return; }
    sfx.tick(true);
    tap(performance.now() - audio.outputLatencyMs() * 0.5);
  };
  const onPointer = e => {
    if (!running || ended || e.target.closest("button")) return;
    sfx.tick(true);
    tap(performance.now() - audio.outputLatencyMs() * 0.5);
  };
  addEventListener("keydown", onKey, true);
  api.stage.addEventListener("pointerdown", onPointer);

  function frame() {
    if (ended) return;
    const now = performance.now(), beat = beatAt(now);
    progress(beat);
    while (nextClick <= beat + 0.5 && nextClick < lengthBeats) {
      const down = ((nextClick % barLen) + barLen) % barLen === 0;
      if (store.data.settings.metronome > 0) audio.click(audio.perfToCtx(t0 + nextClick * mspb), down);
      nextClick++;
    }
    // which exercise is on the page: the next one appears as its count-in bar begins
    const k = Math.max(0, Math.floor((beat + barLen + 0.0) / (3 * barLen)));
    if (beat > S(k) - barLen + 0.35 || k === 0) show(Math.min(k, ROUNDS - 1));
    // the cursor sweeps through the exercise; in the count-in bar it waits at the start, pulsing on the beat
    const into = beat - S(shown);
    const bi = Math.floor(beat + 0.02);
    if (into >= 0 && into <= 2 * barLen) { cursor.setAttribute("x", (xOf(into) + 4).toFixed(1)); cursor.classList.add("run"); }
    else { cursor.setAttribute("x", x0 - 6); cursor.classList.remove("run"); }
    if (bi !== lastBeat) {
      lastBeat = bi;
      const inBar = ((bi % barLen) + barLen) % barLen;
      const counting = into < 0 && into >= -barLen - 0.05;
      counter.classList.toggle("on", counting);
      countDots.forEach((d, i) => d.classList.toggle("lit", counting && i === inBar));
      if (counting && bi < 0) { big.textContent = inBar + 1; big.classList.remove("go"); void big.offsetWidth; big.classList.add("go"); }
      if (counting) { cursor.classList.remove("pulse"); void cursor.getBBox; requestAnimationFrame(() => cursor.classList.add("pulse")); }
    }
    // misses
    for (const t of targets) {
      if (t.done || t.missed) continue;
      if (now - (t0 + t.T * mspb) > 220 * W()) {
        t.missed = true; judged++; misses++;
        t.item?.g.classList.add("miss");
        streak = 0; set("streak", 0); api.combo.miss();
        if (t.item) callout("Miss", true, xPaper(t.item));
        resolve(t, false);
        updateScore();
      }
    }
    if (beat > lengthBeats + 0.8) return finish();
    raf = requestAnimationFrame(frame);
  }
  function progress(beat) { document.getElementById("progress").style.width = (Math.max(0, Math.min(1, beat / lengthBeats)) * 100).toFixed(2) + "%"; }

  function begin() {
    if (running || ended) return;
    api.pre(null);
    audio.context();
    mic.setExpect(null);
    mspb = 60000 / bpm;
    t0 = performance.now() + 500 + barLen * mspb;
    nextClick = -barLen;
    startedAt = performance.now();
    running = true;
    raf = requestAnimationFrame(frame);
    window.__pvRhythm = { targets, t0, mspb };
  }
  function cleanup() {
    cancelAnimationFrame(raf); off();
    removeEventListener("keydown", onKey, true);
    api.stage.removeEventListener("pointerdown", onPointer);
  }
  function finish() {
    ended = true; running = false; cleanup();
    counter.remove(); tapRing.remove();
    store.addPractice(performance.now() - startedAt);
    const s = total ? Math.max(0, (earned - extras * 0.25) / total) : 0;
    api.onEnd({ mode: "rhythm", score: s, accuracy: (total - misses) / total, avgMs: 0, points: Math.round(s * 1000) + api.combo.bonus, bestStreak, weak: [], bpm,
      lines: [[Math.round(s * 100) + "%", "Score"], [String(perfect), "Perfect"], [clean + "/" + ROUNDS, "Clean"]] });
  }

  show(0);
  api.pre(`<div class="pre-in"><h3>Rhythm · ${beats}/4</h3><p>${ROUNDS} short rhythms. After a bar of count-in, tap each note as the gold line reaches it.</p>
    <div class="tempo"><button class="icon-btn" data-t="-4" aria-label="Slower"><svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg></button>
    <b>${bpm}<small>BPM</small></b><button class="icon-btn" data-t="4" aria-label="Faster"><svg viewBox="0 0 24 24"><path d="M6 12h12M12 6v12"/></svg></button></div>
    <div class="res-btns"><button class="btn gold" data-go>Start</button></div>
    <p class="res-note" style="margin-top:14px">Tap any key${isMic() ? " (two keys in turn read best)" : ""}, press Space, or tap the music</p></div>`, root => {
    root.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
      bpm = Math.max(40, Math.min(180, bpm + +b.dataset.t));
      root.querySelector(".tempo b").innerHTML = bpm + "<small>BPM</small>";
      set("bpm", bpm);
      store.setLevelBpm(level, bpm); store.save(false);
    });
    root.querySelector("[data-go]").onclick = e => { e.currentTarget.blur(); begin(); };
  });

  return { stop() {
    if (running && !ended) { store.addPractice(performance.now() - startedAt); store.save(); }
    ended = true; running = false; cleanup(); counter.remove(); tapRing.remove();
  } };
}

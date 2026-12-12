// Practice: pages of four bars that wait for you. A cursor rests on each chord until you play it.
import { piece, slicePiece, handOnly } from "../generator.js?v=15";
import { fingerScore } from "../fingering.js?v=15";
import { renderScore, staffBottom } from "../engrave.js?v=15";
import { hud, progress, callout, sparkAt, stumble, ghost, chordTracker, nameHints, playScore, fmtMs } from "../play.js?v=15";
import { midiName, keyLabel } from "../theory.js?v=15";
import * as mic from "../mic.js?v=15";
import * as store from "../store.js?v=15";
import * as audio from "../audio.js?v=15";
import * as sfx from "../sfx.js?v=15";
import { pageTurn } from "../fx.js?v=15";

const NARROW = () => innerWidth < 640;

export function start(api) {
  const { level, sheet, kb, source } = api;
  const opts = api.opts || {};
  const BARS = NARROW() ? 2 : 4;
  // a library piece is cut into pages; otherwise fresh pages that lean toward weak keys and leaps
  let pages;
  if (opts.piece) {
    const pc = opts.piece, n = Math.max(1, Math.round(pc.length / pc.barLen));
    pages = [];
    if (store.data.settings.fingers !== "off") fingerScore(pc.score);
    for (let b = 0; b < n; b += BARS) { const p = handOnly(slicePiece(pc, b, Math.min(n, b + BARS) - 1), opts.hand); if (p.targets.length) pages.push(p); }
  } else {
    const seed = (Math.random() * 2 ** 31) | 0, bias = store.bias();
    pages = Array.from({ length: NARROW() ? 5 : 3 }, (_, i) => piece(level, BARS, seed + i * 7919, bias));
  }
  const PAGES = pages.length;
  const set = hud([{ id: "page", label: "Page", value: "1/" + PAGES }, { id: "acc", label: "First try", value: "–" }, { id: "streak", label: "Streak", value: "0" }]);
  const totalTargets = pages.reduce((a, p) => a + p.targets.length, 0);
  let prevTop = null, page = -1, idx = 0, view = null, cur = null, tracker = null, shownAt = 0, missedThis = false, hintTimer = 0, hints = [];
  let done = 0, firstTry = 0, streak = 0, bestStreak = 0, sumMs = 0, ended = false, checking = false;
  // practice time counts what you play, not a page left open: a pause over 30 s counts as 30 s
  let active = 0, lastAct = performance.now();
  const act = () => { const n = performance.now(); active += Math.min(n - lastAct, 30000); lastAct = n; };
  const missed = {};
  const cursor = document.createElement("div"); cursor.className = "cursor"; cursor.innerHTML = "<i></i>";
  const FING = store.data.settings.fingers === "off" ? null : store.data.settings.fingers || "key";
  // hands separately: the other hand's notes up to the next target play when you play this one, in time
  const spb = 60 / (opts.bpm || level.bpm || 80);
  function playOther(from, to) {
    const pc = pages[page];
    if (pc.hand == null || store.data.settings.otherHand === false) return;
    const c = audio.context().currentTime + 0.01;
    for (const o of pc.other) if (o.start >= from - 1e-6 && o.start < to - 1e-6) {
      const at = c + Math.min(2, Math.max(0, o.start - Math.max(0, from)) * spb);
      o.midis.forEach(m => audio.playNote(m, 50, at, Math.max(0.2, o.len * spb * 0.94), audio.buses().acc));
    }
  }

  function showPage(n) {
    page = n; idx = 0;
    const pc = pages[n];
    document.getElementById("hud-mode").textContent = (opts.lib ? opts.lib.label : "Practice") + " · " + keyLabel(pc.key);
    set("page", (n + 1) + "/" + PAGES);
    const unit = /s/.test(level.rhythm || "") ? 64 : /[et]/.test(level.rhythm || "") ? 50 : level.chords ? 44 : 40;
    sheet.classList.remove("rush-enter"); void sheet.offsetWidth;
    if (FING && !pc.score.showFingers) { fingerScore(pc.score); pc.score = { ...pc.score, showFingers: FING }; }
    view = renderScore(sheet, pc.score, { unit });
    if (pc.hand != null) view.items.forEach(it => { if (it.ev.staff !== pc.hand) it.g.classList.add("other"); });
    sheet.classList.add("rush-enter");
    sheet.appendChild(cursor);
    view.byEvent = new Map(view.items.map(it => [it.i, it]));
    target();
  }
  function target() {
    const pc = pages[page];
    if (idx >= pc.targets.length) {
      if (page + 1 >= PAGES) return finish();
      cur = null;
      setTimeout(() => {
        if (ended) return;
        sfx.pageFlip();
        pageTurn(view.svg, 600).then(() => !ended && showPage(page + 1));
      }, 260);
      return;
    }
    cur = pc.targets[idx];
    tracker = chordTracker(cur.midis, source());
    missedThis = false;
    shownAt = performance.now();
    window.__pvTarget = cur.midis; mic.setExpect(cur.midis);
    view.items.forEach(it => it.g.classList.toggle("now", cur.events.includes(it.i)));
    placeCursor();
    clearTimeout(hintTimer);
    hints.forEach(h => h.remove()); hints = [];
    kb.hint([]);
    const after = store.data.settings.labels ? 1200 : 4000;
    hintTimer = setTimeout(() => {
      cur.events.forEach(i => { const h = nameHints(view.svg, view.byEvent.get(i)); if (h) hints.push(h); });
      kb.hint(cur.midis);
    }, after);
  }
  function placeCursor() {
    const s = sheet.clientWidth / view.width;
    const x = view.xOf(cur.start);
    const top = staffBottom(0) - 40 - 22, bot = staffBottom(pages[page].score.staves.length - 1) + 22;
    cursor.style.left = (x - 9) * s + "px";
    cursor.style.width = 30 * s + "px";
    cursor.style.top = top * s + "px";
    cursor.style.height = (bot - top) * s + "px";
  }
  addEventListener("resize", onResize);
  function onResize() { if (cur && view) placeCursor(); }

  function success(t) {
    act();
    const ms = Math.max(100, t - shownAt);
    done++;
    if (!missedThis) { firstTry++; streak++; bestStreak = Math.max(bestStreak, streak); sumMs += ms; }
    cur.midis.forEach(m => store.noteResult(m, !missedThis, missedThis ? null : ms));
    store.targetResult(cur.midis, prevTop, pages[page].key, !missedThis, missedThis ? null : ms);
    prevTop = Math.max(...cur.midis);
    cur.events.forEach(i => { const it = view.byEvent.get(i); it.g.classList.remove("now"); it.g.classList.add("hit"); (it.heads || []).forEach((h, k) => sparkAt(h.el, false, k === 0 && i === cur.events[0] ? cur.midis : null)); });
    if (!missedThis) { api.combo.hit(10); store.stat("practiceFirst", 1); }
    cur.midis.forEach(m => kb.flash(m, "on", 260));
    set("acc", Math.round(firstTry / done * 100) + "%");
    set("streak", streak, !missedThis);
    if (!missedThis && streak > 0 && streak % 10 === 0) callout(streak + " in a row");
    progress(done / totalTargets);
    { const pts = pages[page].targets, nx = pts[idx + 1]; playOther(idx === 0 ? -1e9 : cur.start, nx ? nx.start : 1e9); }
    idx++;
    target();
  }
  function wrong(m) {
    act();
    if (!missedThis) { missedThis = true; streak = 0; set("streak", 0); api.combo.miss(); cur.midis.forEach(x => (missed[x] = (missed[x] || 0) + 1)); }
    stumble();
    kb.flash(m, "bad", 380);
    ghost(view.svg, view.xOf(cur.start), m, pages[page].score);
    audio.ui("wrong");
  }

  const off = api.input(e => {
    if (ended || !cur) return;
    if (e.type === "on") {
      const r = tracker.on(e.midi);
      if (r.wrong) { if (!(e.source === "mic" && cur.midis.length > 1)) wrong(e.midi); }   // chord overtones: just wait
      else { kb.set(e.midi, "on"); if (r.done) success(e.t); }
    } else if (e.type === "off") { tracker.off(e.midi); kb.set(e.midi, null); }
  });

  function finish() { mic.setExpect(null);
    ended = true; off(); clearTimeout(hintTimer); removeEventListener("resize", onResize);
    cursor.remove();
    act(); store.addPractice(active);
    const accuracy = done ? firstTry / done : 0;
    const avgMs = firstTry ? sumMs / firstTry : 0;
    const weak = Object.entries(missed).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([m]) => midiName(+m));
    api.onEnd({ mode: "practice", accuracy, avgMs, points: Math.round(accuracy * 1000 - avgMs / 100) + api.combo.bonus, bestStreak, weak,
      lines: [[Math.round(accuracy * 100) + "%", "First try"], [avgMs ? fmtMs(avgMs) : "–", "Avg. time"], [String(bestStreak), "Best streak"]],
      replay: { score: opts.piece ? opts.piece.score : pages[PAGES - 1].score, bpm: opts.bpm || level.bpm } });
  }

  showPage(0);
  return { stop() { mic.setExpect(null); if (!ended && active > 0) { act(); store.addPractice(active); store.save(); }   // a round left early still counts as practice
    ended = true; off(); clearTimeout(hintTimer); removeEventListener("resize", onResize); } };
}

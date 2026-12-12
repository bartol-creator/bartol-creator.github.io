// Key Signatures drill: a clef and a key signature, nothing else. Play the home note of that major key, any octave.
import { drawHeader, headerWidth, scoreHeight, el } from "../engrave.js?v=15";
import { callout, sparkAt, stumble, fmtMs } from "../play.js?v=15";
import { hud, sixty, caption } from "../drills.js?v=15";
import * as mic from "../mic.js?v=15";
import * as store from "../store.js?v=15";
import * as audio from "../audio.js?v=15";

// fifths -7..7 to the major key's name
export const KEY_NAME = { "-7": "C♭", "-6": "G♭", "-5": "D♭", "-4": "A♭", "-3": "E♭", "-2": "B♭", "-1": "F", "0": "C", "1": "G", "2": "D", "3": "A", "4": "E", "5": "B", "6": "F♯", "7": "C♯" };
const tonicPc = f => ((f * 7) % 12 + 12) % 12;

export function start(api) {
  const { level, sheet, kb, source } = api;
  const set = hud([{ id: "time", label: "Time", value: "60" }, { id: "streak", label: "Streak", value: "0" }, { id: "score", label: "Score", value: "0" }]);
  document.getElementById("hud-mode").textContent = "Key Signatures";
  const width = headerWidth({ fifths: 7, hideTime: true }) + 30;
  const height = scoreHeight({ staves: ["treble"] });
  sheet.innerHTML = "";
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, class: "score keysig-score" });
  sheet.appendChild(svg);
  const cap = caption(api, "Play the home note of this major key");
  const clock = sixty(api, finish);
  const isMic = () => source() === "mic";

  let q = null, g = null, shownAt = 0, missedThis = false, hintTimer = 0, waiting = false;
  let correct = 0, attempts = 0, streak = 0, bestStreak = 0, points = 0, totalMs = 0;
  const missed = {}, recent = [];
  let running = false, ended = false;

  function make() {
    const F = level.fifths;
    for (let t = 0; t < 40; t++) {
      const f = -F + Math.floor(Math.random() * (2 * F + 1));
      const clef = level.clefs[Math.floor(Math.random() * level.clefs.length)];
      if (recent.includes(f) && t < 30) continue;
      return { f, clef };
    }
    return { f: 0, clef: "treble" };
  }
  // the tonic keys on the play keyboard, to light up as a hint
  const tonicKeys = f => { const out = []; for (let m = 21; m <= 108; m++) if (m % 12 === tonicPc(f)) out.push(m); return out; };

  function next() {
    q = make();
    recent.push(q.f); if (recent.length > 3) recent.shift();
    missedThis = false;
    if (g) { const old = g; old.classList.add("rush-leave"); setTimeout(() => old.remove(), 450); }
    g = el("g", { class: "rush-enter" }, svg);
    drawHeader(g, { fifths: q.f, staves: [q.clef], hideTime: true }, width);
    shownAt = performance.now();
    window.__pvTarget = tonicKeys(q.f).filter(m => m >= 48 && m < 84);
    mic.setExpect(null);
    cap.ask(q.f === 0 ? "No sharps, no flats: which key?" : "Play the home note of this major key");
    clearTimeout(hintTimer); kb.hint([]);
    hintTimer = setTimeout(() => {
      kb.hint(tonicKeys(q.f));
      cap.ask(q.f > 0 ? "Hint: a half step above the last sharp" : q.f < -1 ? "Hint: the second-to-last flat" : q.f === -1 ? "Hint: one flat is F major" : "Hint: no sharps or flats is C major");
    }, store.data.settings.labels ? 2500 : 5000);
  }

  function success(t, m) {
    const ms = Math.max(150, t - shownAt);
    attempts++;
    if (!missedThis) { correct++; streak++; bestStreak = Math.max(bestStreak, streak); totalMs += ms; }
    const mult = missedThis ? 1 : api.combo.hit(20);
    points += missedThis ? 25 : Math.round((100 + Math.max(0, 250 - ms / 10)) * mult);
    set("score", points, true); set("streak", streak, !missedThis);
    if (!missedThis && streak > 0 && streak % 10 === 0) callout(streak + " in a row");
    else if (!missedThis && ms < 1000) callout("Swift");
    cap.say(KEY_NAME[q.f] + " major", missedThis);
    g.classList.add("solved");
    g.querySelectorAll(".keysig, .clef").forEach((x, i) => i < 4 && sparkAt(x, streak % 10 === 0, i ? null : [m]));
    requestAnimationFrame(() => g.classList.add("answered"));
    kb.flash(m, "on", 300);
    // the major triad answers back, softly (not on the microphone, it would hear itself)
    if (!isMic()) { const now = audio.perfToCtx(performance.now()); [4, 7, 12].forEach((d, i) => audio.playNote(m + d, 38, now + 0.11 * (i + 1), 0.5)); }
    waiting = true;
    setTimeout(() => { waiting = false; if (!ended) next(); }, 520);
  }
  function wrong(m) {
    if (!missedThis) {
      missedThis = true; streak = 0; set("streak", 0);
      api.combo.miss();
      missed[KEY_NAME[q.f]] = (missed[KEY_NAME[q.f]] || 0) + 1;
    }
    kb.flash(m, "bad", 400);
    audio.ui("wrong");
    stumble();
  }

  const off = api.input(e => {
    if (!running || ended || waiting) return;
    if (e.type === "on") {
      if (((e.midi % 12) + 12) % 12 === tonicPc(q.f)) { kb.set(e.midi, "on"); success(e.t, e.midi); }
      else wrong(e.midi);
    } else if (e.type === "off") kb.set(e.midi, null);
  });

  function finish() {
    ended = true; running = false;
    clearTimeout(hintTimer); off();
    store.addPractice(60000);
    const accuracy = attempts ? correct / attempts : 0;
    const avgMs = correct ? totalMs / correct : 0;
    const weak = Object.entries(missed).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k + " major");
    api.onEnd({ mode: "keysig", accuracy, avgMs, points, count: attempts, correct, bestStreak, weak,
      lines: [[Math.round(accuracy * 100) + "%", "Accuracy"], [avgMs ? fmtMs(avgMs) : "–", "Avg. time"], [String(correct), "Keys"]] });
  }

  next();
  running = true;
  clock.start(set);
  return { stop() {
    if (running && !ended) { store.addPractice(clock.elapsed()); store.save(); }
    ended = true; running = false; clearTimeout(hintTimer); off(); clock.stop(true); cap.remove();
  } };
}

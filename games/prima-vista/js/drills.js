// Drills: three short skill workouts beside the path. Intervals (read the step from a named note), Rhythm (tap
// what you see on a one-line staff) and Key Signatures (name the key by playing its home note). Each has three
// tiers; a tier is shaped like a level so the play screen, keyboard and combo work unchanged.
import * as store from "./store.js?v=15";
import { hud, progress } from "./play.js?v=15";
import * as sfx from "./sfx.js?v=15";
import * as hall from "./hall.js?v=15";

const T = ["treble"], GS = ["treble", "bass"];

export const DRILLS = [
  { id: "int", mode: "intervals", name: "Intervals", sub: "Read the step from a note you know", tiers: [
    { title: "Seconds & Thirds", sub: "Treble clef · steps and skips", staves: T, range: { treble: [29, 39] }, keys: ["C"], maxStep: 2 },
    { title: "Up to a Fifth", sub: "Both clefs", staves: GS, range: { treble: [28, 40], bass: [16, 28] }, keys: ["C"], maxStep: 4 },
    { title: "Up to an Octave", sub: "Both clefs · G, F, D and B♭ major", staves: GS, range: { treble: [28, 42], bass: [14, 28] }, keys: ["G", "F", "D", "B♭"], maxStep: 7 },
  ] },
  { id: "rhy", mode: "rhythm", name: "Rhythm", sub: "Tap what you see, in time", tiers: [
    { title: "Quarters & Halves", sub: "4/4 · whole, half, quarter, rests", bpm: 72, meters: [4], vocab: 1 },
    { title: "Eighths & Three-Four", sub: "Eighth pairs, dotted halves, 3/4", bpm: 76, meters: [4, 3], vocab: 2 },
    { title: "Dotted Rhythms", sub: "Dotted quarters, off-beat eighths", bpm: 80, meters: [4, 3], vocab: 3 },
  ] },
  { id: "key", mode: "keysig", name: "Key Signatures", sub: "Name the key at a glance", tiers: [
    { title: "Up to Two", sub: "Treble clef · C, G, D, F, B♭", fifths: 2, clefs: ["treble"] },
    { title: "Up to Four", sub: "Either clef · eight keys", fifths: 4, clefs: ["treble", "bass"] },
    { title: "All Fifteen", sub: "Either clef · up to seven sharps or flats", fifths: 7, clefs: ["treble", "bass"] },
  ] },
];
DRILLS.forEach(d => d.tiers = d.tiers.map((t, i) => Object.assign({
  id: `drill-${d.id}-${i + 1}`, drill: d.id, mode: d.mode, tier: i + 1, drillName: d.name,
  staves: T, range: { treble: [28, 40] }, keys: ["C"], bpm: 72,
}, t)));
export const DRILL_TIERS = DRILLS.flatMap(d => d.tiers);
export const drillTier = id => DRILL_TIERS.find(t => t.id === id);
export const drillOf = id => DRILLS.find(d => d.id === id);
export function nextTier(t) { const d = drillOf(t.drill); return d.tiers[t.tier] || null; }
export const drillStars = d => d.tiers.reduce((a, t) => a + store.drillStars(t.id), 0);


// The burning sixty-second fuse and clock shared by the timed drills. tick(left) each frame; done() when out.
export function sixty(api, onDone, ms = 60000) {
  const fuse = document.createElement("div");
  fuse.className = "fuse";
  fuse.innerHTML = `<svg viewBox="0 0 100 100"><circle class="fuse-track" cx="50" cy="50" r="44"/><circle class="fuse-burn" cx="50" cy="50" r="44" pathLength="1000"/></svg><i class="ember"></i><b>60</b>`;
  api.stage.appendChild(fuse);
  const burn = fuse.querySelector(".fuse-burn"), num = fuse.querySelector("b"), ember = fuse.querySelector(".ember");
  let lastSec = 60, t0 = performance.now(), raf = 0, live = true;
  return {
    get t0() { return t0; },
    elapsed: () => Math.min(ms, performance.now() - t0),
    start(set) {
      t0 = performance.now();
      const frame = () => {
        if (!live) return;
        const el = performance.now() - t0, left = Math.max(0, ms - el), sec = Math.ceil(left / 1000), k = left / ms;
        set("time", sec);
        burn.style.strokeDashoffset = String(1000 - k * 1000);
        const an = (-90 + k * 360) * Math.PI / 180;
        ember.style.left = (50 + 44 * Math.cos(an)).toFixed(2) + "%"; ember.style.top = (50 + 44 * Math.sin(an)).toFixed(2) + "%";
        if (sec !== lastSec) {
          lastSec = sec; num.textContent = sec;
          if (sec <= 10 && sec > 0) {
            fuse.classList.add("hurry"); fuse.classList.remove("beat"); void fuse.offsetWidth; fuse.classList.add("beat");
            sfx.tick(true); hall.narrow(1 - sec / 12);
          }
        }
        progress(el / ms);
        if (left <= 0) { live = false; hall.narrow(0); fuse.classList.add("done"); onDone(); return; }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    },
    stop(remove) { live = false; cancelAnimationFrame(raf); hall.narrow(0); if (remove) fuse.remove(); else fuse.classList.add("done"); },
  };
}

// The line of text under the music that asks the question and, on an answer, says it out loud.
export function caption(api, text) {
  const c = document.createElement("div");
  c.className = "drill-cap";
  c.innerHTML = `<span>${text}</span>`;
  api.stage.appendChild(c);
  return {
    el: c,
    ask(t) { c.classList.remove("said", "miss"); c.querySelector("span").textContent = t; },
    say(t, bad = false) {
      const s = c.querySelector("span"); s.textContent = t;
      c.classList.remove("said", "miss"); void c.offsetWidth; c.classList.add(bad ? "miss" : "said");
    },
    remove() { c.remove(); },
  };
}
export { hud };

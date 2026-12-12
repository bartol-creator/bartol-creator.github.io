// Shared pieces of the play screen: HUD numbers, callouts, sparks, ghost notes and chord matching.
import { spellMidi, staffPos, midiName } from "./theory.js?v=15";
import { staffBottom, G } from "./engrave.js?v=15";
import * as mic from "./mic.js?v=15";
import * as fx from "./fx.js?v=15";
import * as hall from "./hall.js?v=15";

const $ = id => document.getElementById(id);

export function hud(stats) {
  const box = $("hud-stats");
  box.innerHTML = stats.map(s => `<div class="stat"><small>${s.label}</small><b id="hud-${s.id}" data-v="${s.value}">${s.value}</b></div>`).join("");
  return (id, value, bump) => {
    const b = $("hud-" + id);
    if (!b) return;
    if (b.dataset.v !== String(value)) {
      if (/^[\d,.%×+-]*$/.test(String(value)) && b.dataset.v != null) fx.odometer(b, value); else { b.textContent = value; b.dataset.v = String(value); b.classList.remove("odo"); }
      if (bump) { b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump"); }
    }
  };
}
export function progress(f) { $("progress").style.width = (Math.max(0, Math.min(1, f)) * 100).toFixed(2) + "%"; }

let calloutTimer = 0;
export function callout(text, bad = false, at = null) {
  const c = $("callout");
  c.textContent = text;
  c.className = "callout" + (bad ? " bad" : "");
  if (at != null) {   // `at` is measured from the paper's left edge
    const p = $("paper").getBoundingClientRect(), s = $("stage").getBoundingClientRect();
    c.style.left = (p.left - s.left + at) + "px";
  } else c.style.left = "";
  void c.offsetWidth;
  c.classList.add("show");
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => c.classList.remove("show"), 900);
}

// A correct note: a burst in the player's trail style, a beam of light down to the key, and a ripple
// through the hall. Queued to the next frame so the input handler stays quick.
let playKb = null, comboRef = null;
export function setPlayContext(kb, combo) { playKb = kb; comboRef = combo; }
export function sparkAt(el, big = false, midis = null) {
  if (!el) return;
  requestAnimationFrame(() => {
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const power = comboRef?.fever ? 2 : 1;
    fx.burst(x, y, big ? Math.max(power, 1.5) : power);
    hall.ripple(x, y);
    if (playKb && midis) for (const m of midis) {
      const k = playKb.keyX(m);
      if (k && k.y > y) fx.beam(k.x, y + 8, k.bottom, power > 1 ? 22 : 14);
    }
  });
}
// A wrong note: the page flinches.
export function stumble() {
  requestAnimationFrame(() => fx.shake($("paper"), 4, 180, 3));
}

// A rose notehead showing what was played instead, on the staff it belongs to.
export function ghost(svg, x, midi, score, preferStaff = 0) {
  if (!svg) return;
  const p = spellMidi(midi, score.fifths);
  let s = preferStaff;
  if (score.staves.length > 1) s = midi >= 60 ? 0 : 1;
  const clef = score.staves[Math.min(s, score.staves.length - 1)];
  const pos = staffPos(p, clef);
  const bottom = staffBottom(Math.min(s, score.staves.length - 1));
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
  t.setAttribute("x", x + 2); t.setAttribute("y", bottom - pos * 5);
  t.setAttribute("class", "ghost");
  t.textContent = G.black;
  g.appendChild(t);
  if (p.alter) {
    const a = document.createElementNS("http://www.w3.org/2000/svg", "text");
    a.setAttribute("x", x - 11); a.setAttribute("y", bottom - pos * 5); a.setAttribute("class", "ghost");
    a.textContent = p.alter > 0 ? G.sharp : G.flat;
    g.appendChild(a);
  }
  // ledger lines for the ghost, faint
  const ledg = [];
  for (let q = -2; q >= pos; q -= 2) ledg.push(q);
  for (let q = 10; q <= pos; q += 2) ledg.push(q);
  ledg.forEach(q => {
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    r.setAttribute("x", x - 2); r.setAttribute("y", bottom - q * 5 - 0.8); r.setAttribute("width", 20); r.setAttribute("height", 1.6);
    r.setAttribute("class", "ghost"); g.appendChild(r);
  });
  svg.appendChild(g);
  setTimeout(() => g.remove(), 1150);
}

// Note names under noteheads (hints).
export function nameHints(svg, item) {
  if (!item || !item.heads) return;
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  g.setAttribute("class", "names");
  item.heads.forEach((h, i) => {
    const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
    t.setAttribute("x", item.x + 6);
    t.setAttribute("y", h.y + (h.pos < 4 ? 18 : -10) + (i % 2) * 0);
    t.setAttribute("class", "name");
    const p = h.midiPitch;
    t.textContent = "CDEFGAB"[p.step] + (p.alter === 1 ? "♯" : p.alter === -1 ? "♭" : "");
    g.appendChild(t);
  });
  svg.appendChild(g);
  return g;
}

// Does a played note count for an expected one? The microphone may hear the octave wrong; forgive that there.
export function noteMatches(played, expected, source) {
  if (played === expected) return true;
  return source === "mic" && (played === expected - 12 || played === expected + 12);
}

// Tracks one target chord: resolves "hit" when all notes are down together, "wrong" on a stray note.
// The microphone hears each chord note on its own (the verifier confirms every one), and a struck piano note has
// no clean "off", so there a note counts for 1.5 s after it was heard.
export function chordTracker(midis, source) {
  const got = new Map();
  const mic = source === "mic";
  const fresh = x => got.has(x) && (!mic || performance.now() - got.get(x) < 1500);
  return {
    on(m) {
      const exp = midis.find(x => noteMatches(m, x, source));
      if (exp == null) return { wrong: true };
      got.set(exp, performance.now());
      return { part: exp, done: midis.every(fresh) };
    },
    off(m) { if (!mic) for (const x of midis) if (noteMatches(m, x, source)) got.delete(x); },
    got,
  };
}

export function fmtMs(ms) { return ms >= 10000 ? Math.round(ms / 1000) + "s" : (ms / 1000).toFixed(2) + "s"; }
export { midiName };

// Plays a score on the sampler at a tempo. Returns a stop function.
import * as audio from "./audio.js?v=15";
import { midiOf } from "./theory.js?v=15";
export function playScore(score, bpm, onBeat) {
  // Every note is its own voice with its own length. (Held-key voices cut each other off when the same pitch was
  // scheduled twice ahead, which silenced most of a piece.)
  const spb = 60 / bpm, timers = [], srcs = [];
  let stopped = false;
  const byStaff = score.events.filter(e => !e.rest && e.pitches.length).sort((a, b) => a.start - b.start);
  // a tie holds the note on into the next one instead of striking it again
  const heldTo = ev => { let end = ev.start + ev.dur, cur = ev; while (cur.tieNext) { const nx = byStaff.find(o => o.staff === cur.staff && o.tied && Math.abs(o.start - end) < 1e-3); if (!nx) break; end = nx.start + nx.dur; cur = nx; } return end; };
  const total = Math.max(...score.events.map(e => e.start + e.dur));
  const midis = byStaff.flatMap(ev => ev.pitches.map(midiOf));
  const begin = () => {
    if (stopped) return;
    const c = audio.context(), t0 = c.currentTime + 0.12;
    ctl.startPerf = performance.now() + 120;   // when beat 0 sounds, for cursors
    byStaff.forEach(ev => {
      if (ev.tied) return;
      const len = (heldTo(ev) - ev.start) * spb;
      ev.pitches.forEach(p => { const s = audio.playNote(midiOf(p), 72, t0 + ev.start * spb, Math.max(0.12, len - 0.03)); if (s) srcs.push(s); });
    });
    if (onBeat) for (let b = 0; b <= total; b += 0.5) timers.push(setTimeout(() => onBeat(b), (0.12 + b * spb) * 1000));
  };
  audio.context();
  // samples not loaded yet would be skipped: wait for them (usually instant), but never more than 1.5 s
  Promise.race([audio.ensure(midis), new Promise(r => setTimeout(r, 1500))]).then(begin);
  const ctl = {
    startPerf: null,
    stop() { stopped = true; timers.forEach(clearTimeout); const c = audio.context(); srcs.forEach(s => { try { s.stop(c.currentTime + 0.05); } catch (e) {} }); },
    duration: (total * spb + 0.3) * 1000,
  };
  return ctl;
}

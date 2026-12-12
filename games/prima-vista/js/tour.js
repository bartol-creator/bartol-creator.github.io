// The tour: about a minute, one spotlight at a time. It shows how the staff maps to the keys (and waits for you to
// play Middle C), then points at the path, Flow, the library and the weekly exam. New players get it once after
// setup; Settings can run it again.
import { renderScore } from "./engrave.js?v=15";
import * as input from "./input.js?v=15";
import * as audio from "./audio.js?v=15";
import * as sfx from "./sfx.js?v=15";
import * as fx from "./fx.js?v=15";

const NAMES = ["C", "D", "E", "F", "G"];
const STEPS = [
  { title: "Prima Vista in a minute", body: "Sight-reading means playing music the first time you see it. A little every day is the whole secret. Here is how this place works." },
  { staff: true, title: "Lines and spaces", body: "Every line and every space of the staff is one white key. Step up a line or space, step up a key. <b>Middle C</b> sits on its own short line below the staff." },
  { target: "#cont-go", pad: 10, title: "The path", body: "Eight chapters, from your first five notes to both hands in any key. Each level has three ways to play, and stars open the next." },
  { target: '.mode[data-mode="flow"]', title: "Flow", body: "The music scrolls past a gold line at tempo with a metronome. Don't stop for mistakes; keep your eyes a little ahead. That is real sight-reading." },
  { target: '.mode[data-mode="practice"]', title: "Practice", body: "A page that waits for you. Find each note in your own time. Use it when Flow feels too fast." },
  { target: "#open-lib", title: "The library", body: "Real pieces by Bach, Mozart, Chopin and more, in short sections. Try one hand at a time, slow the tempo, and pieces come back to refresh before you forget them." },
  { target: "#open-exam", title: "The weekly exam", body: "Ten minutes, once a week, at a grade you choose. A seal for each result and a graph of how you grow." },
  { final: true, title: "Ready?", body: "Start with a short placement, or from the first note. Ten minutes a day goes a long way." },
];

let root = null;
export function running() { return !!root; }

export function run(done = () => {}) {
  if (root) return;
  let i = 0, off = null, timers = [];
  root = document.createElement("div");
  root.className = "tour";
  root.innerHTML = `<div class="tour-hole"></div><div class="tour-card" role="dialog" aria-live="polite"></div>`;
  document.body.appendChild(root);
  const hole = root.querySelector(".tour-hole"), card = root.querySelector(".tour-card");
  const clear = () => { timers.forEach(clearTimeout); timers = []; if (off) { off(); off = null; } };
  const end = () => {
    clear(); removeEventListener("resize", place);
    root.classList.add("out"); const r = root; root = null;
    setTimeout(() => r.remove(), 450);
    done();
  };
  function place() {
    const st = STEPS[i], t = st.target && document.querySelector(st.target);
    const vw = innerWidth, vh = innerHeight, cw = Math.min(380, vw - 32);
    card.style.width = cw + "px";
    if (!t) {
      hole.classList.add("none");
      Object.assign(hole.style, { left: vw / 2 + "px", top: vh / 2 + "px", width: "0px", height: "0px" });
      card.style.left = (vw - cw) / 2 + "px"; card.style.top = Math.max(16, (vh - card.offsetHeight) / 2) + "px";
      return;
    }
    hole.classList.remove("none");
    const r = t.getBoundingClientRect(), p = st.pad ?? 8;
    Object.assign(hole.style, { left: r.left - p + "px", top: r.top - p + "px", width: r.width + p * 2 + "px", height: r.height + p * 2 + "px" });
    const below = r.bottom + p + 14, ch = card.offsetHeight;
    const top = below + ch < vh - 12 ? below : Math.max(12, r.top - p - 14 - ch);
    card.style.top = top + "px";
    card.style.left = Math.max(16, Math.min(vw - cw - 16, r.left + r.width / 2 - cw / 2)) + "px";
  }
  function go(k) {
    clear();
    i = Math.max(0, Math.min(STEPS.length - 1, k));
    const st = STEPS[i];
    const t = st.target && document.querySelector(st.target);
    if (st.target && !t) return go(i + 1);   // something missing on this screen: skip it
    if (t) t.scrollIntoView({ block: "center", behavior: "instant" });
    card.classList.remove("in"); void card.offsetWidth;
    card.innerHTML = `<div class="tour-dots">${STEPS.map((_, j) => `<i class="${j === i ? "on" : j < i ? "done" : ""}"></i>`).join("")}</div>
      <h3>${st.title}</h3><p>${st.body}</p>
      ${st.staff ? `<div class="tour-staff"></div><p class="tour-try">Now play <b>Middle C</b> on your piano.</p>` : ""}
      <div class="tour-btns">${st.final ? "" : `<button class="tour-skip">Skip the tour</button>`}<span></span>${i > 0 ? `<button class="btn ghost tour-back">Back</button>` : ""}<button class="btn gold tour-next">${st.final ? "Begin" : st.staff ? "Next" : i === 0 ? "Show me" : "Next"}</button></div>`;
    card.classList.add("in");
    card.querySelector(".tour-next").onclick = () => { sfx.clack(); if (st.final) { fx.sparksFrom(card.querySelector(".tour-next"), 20); sfx.flourish(); end(); } else go(i + 1); };
    const bk = card.querySelector(".tour-back"); if (bk) bk.onclick = () => { sfx.clack(); go(i - 1); };
    const sk = card.querySelector(".tour-skip"); if (sk) sk.onclick = () => { sfx.clack(); end(); };
    if (st.staff) staffDemo(card.querySelector(".tour-staff"));
    place();
    requestAnimationFrame(place);
  }
  // C D E F G: each note lights up with its name and sound, then the tour waits for Middle C
  function staffDemo(box) {
    const score = { fifths: 0, beats: 5, beatType: 4, staves: ["treble"], key: "C", hideTime: true,
      events: NAMES.map((_, k) => ({ staff: 0, start: k, dur: 1, pitches: [{ step: k, alter: 0, octave: 4 }] })) };
    const view = renderScore(box, score, { unit: 46 });
    const lab = document.createElement("div"); lab.className = "tour-names";
    lab.innerHTML = NAMES.map(n => `<span>${n}</span>`).join(""); box.appendChild(lab);
    const spans = [...lab.children];
    // each name sits right under its note
    const align = () => { const b = lab.getBoundingClientRect(); view.items.forEach((it, k) => { const r = (it.g.querySelector(".head") || it.g).getBoundingClientRect(); spans[k].style.left = (r.left + r.width / 2 - b.left) / b.width * 100 + "%"; }); };
    align(); requestAnimationFrame(align);
    const ctx = audio.context();
    view.items.forEach((it, k) => timers.push(setTimeout(() => {
      view.items.forEach(x => x.g.classList.toggle("now", x === it));
      spans.forEach((s, j) => s.classList.toggle("on", j === k));
      audio.playNote([60, 62, 64, 65, 67][k], 62, ctx.currentTime + 0.02, 0.5);
    }, 500 + k * 520)));
    timers.push(setTimeout(() => { view.items.forEach(x => x.g.classList.remove("now")); view.items[0].g.classList.add("now"); spans.forEach((s, j) => s.classList.toggle("on", j === 0)); }, 500 + 5 * 520 + 200));
    off = input.on(e => {
      if (e.type !== "on") return;
      const ok = e.midi === 60, tr = card.querySelector(".tour-try");
      if (!tr) return;
      if (ok) {
        tr.innerHTML = "That's Middle C. <b>Well read.</b>"; tr.classList.add("ok");
        fx.sparksFrom(view.items[0].g, 16); sfx.chime(84);
        timers.push(setTimeout(() => go(i + 1), 1300));
      } else { tr.innerHTML = `Close. Middle C is the white key just left of the two black keys, nearest the middle.`; fx.shake(tr, 3, 160, 2); }
    });
  }
  addEventListener("resize", place);
  requestAnimationFrame(() => root.classList.add("in"));
  go(0);
}

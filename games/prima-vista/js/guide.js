// The note guide: every note of the treble and bass staves with its name underneath. Tap a note or a key (or play
// one on the piano) to hear it, light its key and read where it sits. The rhymes light their notes in turn, and
// "Hide names" turns the page into a quick self-test.
import { renderScore } from "./engrave.js?v=15";
import { keyboard } from "./kb.js?v=15";
import { STEP_NAMES, midiOf, diatonicIndex, fromDiatonic, CLEF_BOTTOM, isBlack } from "./theory.js?v=15";
import * as input from "./input.js?v=15";
import * as audio from "./audio.js?v=15";
import * as sfx from "./sfx.js?v=15";
import * as fx from "./fx.js?v=15";

const ORD = ["first", "second", "third", "fourth", "fifth"];
const LANDMARK = {
  60: ["Middle C", "the centre of the piano, and of the grand staff"],
  67: ["Treble G", "the treble clef curls around this line: it is a G clef"],
  53: ["Bass F", "the two dots of the bass clef sit either side of this line: it is an F clef"],
  72: ["Treble C", "one octave above Middle C"],
  48: ["Bass C", "one octave below Middle C"],
};
const RHYMES = {
  treble: [
    { title: "Lines", rhyme: "<b>E</b>very <b>G</b>ood <b>B</b>oy <b>D</b>oes <b>F</b>ine", dia: [30, 32, 34, 36, 38] },
    { title: "Spaces", rhyme: "<b>F A C E</b>: the spaces spell face", dia: [31, 33, 35, 37] },
  ],
  bass: [
    { title: "Lines", rhyme: "<b>G</b>ood <b>B</b>oys <b>D</b>o <b>F</b>ine <b>A</b>lways", dia: [18, 20, 22, 24, 26] },
    { title: "Spaces", rhyme: "<b>A</b>ll <b>C</b>ows <b>E</b>at <b>G</b>rass", dia: [19, 21, 23, 25] },
  ],
};
const RANGE = { treble: [28, 42], bass: [14, 28] };    // diatonic: C4-C6 and C2-C4

// Where a note sits on its staff, in words.
function whereOn(d, clef) {
  const pos = d - CLEF_BOTTOM[clef], staff = clef === "treble" ? "treble" : "bass";
  if (d === 28) return clef === "treble" ? "on its own short line just below the treble staff" : "on its own short line just above the bass staff";
  if (pos >= 0 && pos <= 8) return pos % 2 === 0 ? `on the ${ORD[pos / 2]} line of the ${staff} staff (counting up)` : `in the ${ORD[(pos - 1) / 2]} space of the ${staff} staff`;
  if (pos === -1) return `hanging just below the ${staff} staff`;
  if (pos === 9) return `sitting just above the ${staff} staff`;
  const n = pos < 0 ? Math.floor(-pos / 2) : Math.floor((pos - 8) / 2), lw = n === 1 ? "one short line" : `${n} short lines`;
  return `${(pos % 2 === 0 ? "on " : "next to ") + lw} ${pos < 0 ? "below" : "above"} the ${staff} staff`;
}

export function mount(root) {
  let clef = "both", hide = false, view = null, cols = [], kb = null, timers = [];
  const box = root.querySelector(".g-sheet"), now = root.querySelector(".g-now"), mn = root.querySelector(".g-mnem");
  const clear = () => { timers.forEach(clearTimeout); timers = []; };

  function build() {
    clear();
    const parts = clef === "both" ? [["bass", 1, 14, 27], ["treble", 0, 28, 42]] : [[clef, 0, ...RANGE[clef]]];
    const staves = clef === "both" ? ["treble", "bass"] : [clef];
    const events = [];
    cols = [];
    parts.forEach(([c, s, a, b]) => { for (let d = a; d <= b; d++) { const p = fromDiatonic(d); cols.push({ d, clef: c, m: midiOf(p), ev: null }); events.push({ staff: s, start: events.length, dur: 1, pitches: [p] }); } });
    cols.forEach((c, k) => (c.ev = events[k]));
    const score = { fifths: 0, beats: events.length, beatType: 4, staves, key: "C", hideTime: true, events };
    const inner = box.querySelector(".g-scroll");
    view = renderScore(inner.querySelector(".g-score"), score, { unit: 44 });
    // fill the card; on a narrow screen keep each note at least ~32 px apart and scroll sideways
    const scale = Math.max((inner.clientWidth - 28) / view.width, (cols.length * (innerWidth > 700 ? 24 : 32) + 80) / view.width);
    view.svg.style.width = Math.round(view.width * Math.min(scale, 1.25)) + "px";
    cols.forEach(c => (c.it = view.items.find(it => it.ev === c.ev || (it.ev.start === c.ev.start && it.ev.staff === c.ev.staff))));
    const row = inner.querySelector(".g-names");
    row.innerHTML = cols.map((c, k) => `<button style="--i:${k}" class="${c.m === 60 ? "mc" : ""}${LANDMARK[c.m] ? " lm" : ""}" data-k="${k}"><b>${STEP_NAMES[c.d % 7]}</b><small>${Math.floor(c.d / 7)}</small></button>`).join("");
    const align = () => { const r0 = row.getBoundingClientRect(); [...row.children].forEach((sp, k) => { const it = cols[k].it; if (!it) return; const r = (it.g.querySelector(".head") || it.g).getBoundingClientRect(); sp.style.left = r.left + r.width / 2 - r0.left + "px"; }); };
    align(); requestAnimationFrame(align);
    row.querySelectorAll("[data-k]").forEach(b => b.onclick = () => pick(cols[+b.dataset.k], true));
    // the middle of the page in view: Middle C, or the middle of one staff
    requestAnimationFrame(() => { const mid = cols.find(c => c.m === 60) || cols[Math.floor(cols.length / 2)]; const r = mid.it?.g.getBoundingClientRect(), w = inner.getBoundingClientRect(); if (r && inner.scrollWidth > inner.clientWidth + 4) inner.scrollLeft += r.left - w.left - w.width / 2; });
    // the rhymes for what is on screen
    const rh = clef === "both" ? [...RHYMES.treble, ...RHYMES.bass].map((r, k) => ({ ...r, c: k < 2 ? "Treble" : "Bass" })) : RHYMES[clef].map(r => ({ ...r, c: clef === "treble" ? "Treble" : "Bass" }));
    mn.innerHTML = rh.map((r, k) => `<button class="g-rhyme" style="--i:${k}" data-r="${k}"><small>${r.c} · ${r.title}</small><span>${r.rhyme}</span></button>`).join("");
    mn.querySelectorAll("[data-r]").forEach(b => b.onclick = () => rhyme(rh[+b.dataset.r], b));
    box.classList.toggle("hide", hide);
  }

  function light(c) {
    cols.forEach(x => { x.it?.g.classList.toggle("now", x === c); });
    box.querySelectorAll(".g-names button").forEach((b, k) => b.classList.toggle("on", cols[k] === c));
  }
  function sound(m) { const ctx = audio.context(); audio.playNote(m, 70, ctx.currentTime + 0.02, 0.9); kb.flash(m, "on", 650); }
  function tell(m, c) {
    const lm = LANDMARK[m];
    const name = c ? STEP_NAMES[c.d % 7] : null;
    let big, line, sub;
    if (c) {
      big = name; line = `${lm ? lm[0] + " · " : ""}${name}${Math.floor(c.d / 7)}`;
      sub = `Sits ${whereOn(c.d, c.clef)}.${lm ? " " + lm[1][0].toUpperCase() + lm[1].slice(1) + "." : ""}`;
    } else {
      const lo = STEP_NAMES[[0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][(m % 12 + 12) % 12]], hi = STEP_NAMES[([0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][(m % 12 + 12) % 12] + 1) % 7];
      big = `${lo}♯`; line = `${lo}♯ or ${hi}♭`;
      sub = `A black key has two names: one key up from ${lo} is ${lo} sharp (♯), one key down from ${hi} is ${hi} flat (♭).`;
    }
    now.innerHTML = `<div class="g-big">${big}</div><div class="g-txt"><b>${line}</b><span>${sub}</span></div>`;
    now.classList.remove("pop"); void now.offsetWidth; now.classList.add("pop");
  }
  function pick(c, tap) {
    clear();
    light(c); tell(c.m, c); sound(c.m);
    const b = box.querySelectorAll(".g-names button")[cols.indexOf(c)];
    if (b) { b.classList.add("seen"); if (tap) b.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }); }
    if (LANDMARK[c.m] && c.it) fx.burstAt(c.it.g, 0.5);
  }
  function byMidi(m) {
    // a note played on the piano: the column for it (the treble one when Middle C is on both staves)
    return cols.filter(c => c.m === m).sort((a, b) => (a.clef === "treble" ? -1 : 1))[0] || null;
  }
  function rhyme(r, btn) {
    clear(); sfx.clack();
    btn.classList.remove("go"); void btn.offsetWidth; btn.classList.add("go");
    r.dia.forEach((d, k) => timers.push(setTimeout(() => {
      const c = cols.find(x => x.d === d && x.clef === (r.dia[0] >= 28 ? "treble" : "bass")) || cols.find(x => x.d === d);
      if (!c) return;
      light(c); tell(c.m, c); sound(c.m);
      const b = box.querySelectorAll(".g-names button")[cols.indexOf(c)]; if (b) b.classList.add("seen");
    }, k * 420)));
  }

  // the keyboard: every white key wears its letter
  const svg = root.querySelector(".g-kb");
  kb = keyboard(svg, 36, 84);
  svg.querySelectorAll("rect.w[data-m]").forEach(r => {
    const m = +r.dataset.m; if (m % 12 === 0) return;     // C already has its label
    const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
    t.setAttribute("x", +r.getAttribute("x") + +r.getAttribute("width") / 2); t.setAttribute("y", 100); t.setAttribute("class", "lbl g-lbl");
    t.textContent = STEP_NAMES[[0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][m % 12]];
    svg.appendChild(t);
  });
  svg.addEventListener("pointerdown", e => {
    const m = +e.target.closest?.("[data-m]")?.dataset.m;
    if (!m) return;
    const c = byMidi(m);
    if (c) pick(c); else { clear(); light(null); tell(m, null); sound(m); }
  });

  root.querySelectorAll("#g-clef button").forEach(b => b.onclick = () => {
    clef = b.dataset.v; sfx.clack();
    root.querySelectorAll("#g-clef button").forEach(x => x.classList.toggle("on", x === b));
    box.classList.remove("swap"); void box.offsetWidth; box.classList.add("swap");
    build();
  });
  root.querySelector("#g-hide").onclick = e => {
    hide = !hide; sfx.clack();
    e.currentTarget.classList.toggle("on", hide);
    e.currentTarget.textContent = hide ? "Show names" : "Hide names";
    box.classList.toggle("hide", hide);
    box.querySelectorAll(".g-names button").forEach(b => b.classList.remove("seen"));
  };
  // a key played on the piano names itself
  const off = input.on(e => {
    if (e.type !== "on") return;
    const c = byMidi(e.midi);
    if (c) { clear(); light(c); tell(c.m, c); kb.flash(c.m, "on", 650); const b = box.querySelectorAll(".g-names button")[cols.indexOf(c)]; if (b) { b.classList.add("seen"); b.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }); } }
    else if (isBlack(e.midi)) { light(null); tell(e.midi, null); kb.flash(e.midi, "on", 650); }
  });
  addEventListener("resize", build);
  build();
  tell(60, cols.find(c => c.m === 60));
  light(cols.find(c => c.m === 60 && c.clef === "treble") || cols.find(c => c.m === 60));
  return () => { clear(); off(); removeEventListener("resize", build); };
}

export const HTML = `<p class="eyebrow">Note guide</p><h2>What every note is called</h2>
  <p class="sub">Tap a note, a name or a key to hear it. Or play one on your piano and it names itself.</p>
  <div class="g-bar"><div class="seg" id="g-clef"><button class="on" data-v="both">Both staves</button><button data-v="treble">Treble</button><button data-v="bass">Bass</button></div>
    <button class="pill-btn" id="g-hide">Hide names</button></div>
  <div class="g-now"></div>
  <div class="g-sheet"><div class="g-scroll"><div class="g-score"></div><div class="g-names"></div></div></div>
  <div class="g-mnem"></div>
  <div class="kb-wrap g-kbw"><svg class="kb g-kb"></svg></div>
  <p class="g-foot">The same letters repeat up the piano: A B C D E F G, then A again. The number is the octave; Middle C is C4.</p>`;

// Prima Vista: screens, setup, the path, statistics and the glue between input, sound and the three modes.
import * as input from "./input.js?v=15";
import * as midi from "./midi.js?v=15";
import * as mic from "./mic.js?v=15";
import * as audio from "./audio.js?v=15";
import * as store from "./store.js?v=15";
import { CHAPTERS, LEVELS, level as levelById, nextLevel, starsFor, freeLevel, FREE_RANGES } from "./curriculum.js?v=15";
import { piece, slicePiece } from "./generator.js?v=15";
import { renderScore, staffBottom, clefAt, G } from "./engrave.js?v=15";
import { keyboard, injectDefs, starSvg } from "./kb.js?v=15";
import { fromDiatonic, midiOf, midiName, isBlack, keyLabel, spellMidi, staffPos } from "./theory.js?v=15";
import { playScore, setPlayContext, fmtMs } from "./play.js?v=15";
import * as guide from "./guide.js?v=15";
import * as fx from "./fx.js?v=15";
import * as hall from "./hall.js?v=15";
import * as materials from "./materials.js?v=15";
import * as sfx from "./sfx.js?v=15";
import * as cosmetics from "./cosmetics.js?v=15";
import { createCombo } from "./combo.js?v=15";
import { tonicMidi } from "./accomp.js?v=15";
import * as rush from "./modes/rush.js?v=15";
import * as flow from "./modes/flow.js?v=15";
import * as practice from "./modes/practice.js?v=15";
import * as intervals from "./modes/intervals.js?v=15";
import * as rhythm from "./modes/rhythm.js?v=15";
import * as keysig from "./modes/keysig.js?v=15";
import { DRILLS, drillOf, nextTier, drillStars } from "./drills.js?v=15";
import * as lib from "./library.js?v=15";
import * as exam from "./exam.js?v=15";
import * as tour from "./tour.js?v=15";

const $ = id => document.getElementById(id);
const MODES = { rush, flow, practice, intervals, rhythm, keysig };
const MODE_NAMES = { rush: "Note Rush", flow: "Flow", practice: "Practice", intervals: "Intervals", rhythm: "Rhythm", keysig: "Key Signatures" };
const SCORED = m => m === "flow" || m === "rhythm";   // judged on a score, not accuracy
// A drill tier opens once the one before it has a star.
const tierOpen = t => DEV || t.tier === 1 || store.drillStars(drillOf(t.drill).tiers[t.tier - 2].id) > 0;
const UNLOCK_KEY = "baki.unlock.prima-vista";
const DEV = new URLSearchParams(location.search).has("dev");
const S = () => store.data.settings;

/* ---------- screens ---------- */
let current = null;
const history = [];
const SKIP_CURTAIN = new Set(["s-gate", "s-intro"]);
function show(id, opts = {}) {
  const next = $("s-" + id);
  if (current === next) return Promise.resolve();
  hall.setMode(id === "play" ? "play" : "menu");
  if (id !== "play") hall.focus(null);
  if (current && !opts.instant && !SKIP_CURTAIN.has(current.id) && !SKIP_CURTAIN.has(next.id))
    return fx.curtainSwap(() => swap(id, next, opts), sfx.whoosh);
  swap(id, next, opts);
  return Promise.resolve();
}
function swap(id, next, { back = false } = {}) {
  if (current) {
    if (!back && current.id !== "s-play" && current.id !== "s-gate" && current.id !== "s-intro") history.push(current.id.slice(2));
    const old = current;
    old.classList.add("out");
    setTimeout(() => { old.hidden = true; old.classList.remove("out"); }, 340);
  }
  next.hidden = false;
  next.scrollTop = 0;
  current = next;
  if (id === "home") renderHome();
  if (id === "intro") runIntro();
  if (id === "path") renderPath();
  if (id === "wardrobe") renderWardrobe();
  if (id === "lib") renderLib();
  if (id !== "play" && audioStarted) sfx.ambience(!!S().ambience);
}
function back() { show(history.pop() || "home", { back: true }); }
document.querySelectorAll("[data-back]").forEach(b => b.addEventListener("click", () => { audio.ui("tap"); back(); }));

let audioStarted = false;
function startAudio() {
  if (audioStarted) return;
  audioStarted = true;
  audio.context();
  if (current?.id !== "s-play") sfx.ambience(!!S().ambience);
}
let toastTimer = 0;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}
function modal(id, html, init) {
  const d = $(id);
  $(id + "-in").innerHTML = `<button class="icon-btn x" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` + html;
  $(id + "-in").querySelectorAll("[data-close]").forEach(b => b.onclick = () => d.close());
  // reopened while the close animation runs (one sheet straight after another): cancel that close
  if (d.classList.contains("closing")) { clearTimeout(d._closeT); d.classList.remove("closing"); }
  if (!d.open) d.showModal();
  // the particle canvas rides along into the top layer so bursts show over the sheet
  const c = document.getElementById("fxc"); if (c) d.appendChild(c);
  if (init) init($(id + "-in"));
  return d;
}
document.querySelectorAll("dialog.modal").forEach(d => {
  // closing plays the opening in reverse
  const close = d.close.bind(d);
  d.close = () => {
    if (!d.open || d.classList.contains("closing")) return;
    if (fx.reduced.matches) return close();
    d.classList.add("closing");
    d._closeT = setTimeout(() => { d.classList.remove("closing"); close(); }, 190);
  };
  d.addEventListener("click", e => { if (e.target === d && d.id !== "m-results") d.close(); });
  d.addEventListener("close", () => { const c = document.getElementById("fxc"); if (c && c.parentNode === d) document.body.appendChild(c); });
});
const stars = (n, of = 3) => Array.from({ length: of }, (_, i) => starSvg(i < n)).join("");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- levels and unlocking ---------- */
function unlocked(lv) {
  if (DEV) return true;
  const i = LEVELS.indexOf(lv);
  if (i <= 0) return true;
  if (i <= placedIndex() + 1) return true;           // the placement test opened everything up to here
  if (store.levelStars(LEVELS[i - 1].id) > 0) return true;
  return LEVELS.slice(i).some(l => store.levelStars(l.id) > 0);
}
const placedIndex = () => store.data.placed ? LEVELS.findIndex(l => l.id === store.data.placed) : -1;
function currentLevel() {
  const last = store.data.last && levelById(store.data.last);
  if (!last) return LEVELS[Math.min(LEVELS.length - 1, placedIndex() + 1)];
  if (store.levelStars(last.id) >= 2) { const n = nextLevel(last.id); if (n && store.levelStars(n.id) < 2) return n; }
  return last;
}
function levelRange(lv) {
  if (lv.midiRange) { let [lo, hi] = lv.midiRange; lo -= 2; hi += 2; if (hi - lo < 36) { const mid = (lo + hi) / 2; lo = Math.round(mid - 18); hi = Math.round(mid + 18); } return [Math.max(21, lo), Math.min(108, hi)]; }
  let lo = 127, hi = 0;
  for (const clef of lv.staves) {
    const r = lv.range[clef]; if (!r) continue;
    lo = Math.min(lo, midiOf(fromDiatonic(r[0])) - 2);
    hi = Math.max(hi, midiOf(fromDiatonic(r[1])) + 2);
  }
  if (lv.chords) hi += 7;
  if (hi - lo < 36) { const mid = (lo + hi) / 2; lo = Math.round(mid - 18); hi = Math.round(mid + 18); }
  return [lo, hi];
}
function miniSheet(container, lv, bars = 2) {
  try {
    const pc = piece(lv, bars, 1234 + LEVELS.indexOf(lv) * 31);
    renderScore(container, pc.score, { unit: lv.chords ? 40 : 34 });
  } catch (e) { console.error(e); container.innerHTML = ""; }
}

/* ---------- input: sound and the keyboard strips ---------- */
let testKb = null, playKb = null;
input.on(e => {
  if (e.type === "on") {
    if (e.source !== "mic") audio.noteOn(e.midi, e.velocity);
    if (testKb) testKb.set(e.midi, "on");
  } else if (e.type === "off") {
    if (e.source !== "mic") audio.noteOff(e.midi);
    if (testKb) testKb.set(e.midi, null);
  }
});
addEventListener("pointerdown", startAudio, { once: true });
addEventListener("keydown", startAudio, { once: true });

function sourceName() { return input.state.source || S().input; }
async function connect(quiet = true) {
  const want = S().input;
  if (want === "midi" && midi.supported) {
    try { await midi.start(); input.state.source = "midi"; } catch (e) { if (!quiet) toast("MIDI access was blocked."); }
  }
  renderPill();
}
function renderPill() {
  const pill = $("input-pill");
  const want = S().input;
  let txt = "Connect", cls = "";
  if (want === "midi") {
    const d = midi.devices().filter(d => d.state !== "disconnected");
    if (d.length) { txt = d[0].name; cls = "live"; } else { txt = "No keyboard"; cls = "warn"; }
  } else if (want === "mic") { txt = "Microphone"; cls = mic.active() ? "live" : ""; }
  else if (DEV) { txt = "Computer keys"; cls = "live"; }
  pill.className = "pill-btn " + cls;
  pill.querySelector("span").textContent = txt;
}
midi.onDevicesChange(list => {
  renderPill();
  if (current?.id === "s-setup" && setupMode === "midi") setupMidiStatus(list);
});

/* ---------- gate ---------- */
function isUnlocked() {
  try { if (localStorage.getItem(UNLOCK_KEY) === "1") return true; } catch (e) {}
  return store.hasProgress();
}
$("gate-form").addEventListener("submit", e => {
  e.preventDefault();
  const code = $("gate-code").value.replace(/\s+/g, "").toLowerCase();
  if (code === "primavista") {
    try { localStorage.setItem(UNLOCK_KEY, "1"); } catch (err) {}
    $("s-gate").classList.add("open");
    $("gate-msg").textContent = "";
    startAudio(); audio.preload(60, 84);
    sfx.clack();
    const r = $("s-gate").querySelector(".plaque").getBoundingClientRect();
    fx.dust(r.left + r.width / 2, r.top + r.height / 2, 40);
    setTimeout(() => sfx.roll([60, 64, 67, 72, 76, 79, 84], 0.05, 56), 220);
    setTimeout(() => show("intro"), 1100);
  } else {
    $("gate-msg").textContent = code ? "That code doesn't open this door." : "Enter your code.";
    fx.shake($("s-gate").querySelector(".plaque"), 9, 260, 3);
    startAudio(); sfx.thunk();
  }
});

/* ---------- intro ---------- */
function runIntro() {
  const scr = $("s-intro");
  let seen = false;
  try { seen = localStorage.getItem("primavista.intro") === "1"; localStorage.setItem("primavista.intro", "1"); } catch (e) {}
  scr.classList.remove("play", "short", "skip");
  void scr.offsetWidth;
  scr.classList.add("play");
  if (seen || fx.reduced.matches) scr.classList.add("short");
  hall.light(0, 0);
  setTimeout(() => hall.light(1, seen ? 0.5 : 1.2), seen ? 0 : 200);
  if (!seen && audioStarted) setTimeout(() => sfx.tuningA(), 500);
  const skip = e => { if (e.target.closest("#begin")) return; scr.classList.add("skip"); hall.light(1, 0.2); };
  scr.addEventListener("pointerdown", skip, { once: true });
}
$("begin").addEventListener("click", () => {
  startAudio(); sfx.roll([60, 64, 67, 72], 0.06, 64);
  audio.preload(48, 84);
  if (!midi.supported) $("intro-fine").textContent = "";
  setTimeout(() => { show(S().input ? "home" : "setup"); if (S().input) connect(); }, 280);
});

/* ---------- setup ---------- */
let setupMode = null, setupOff = null, meterRaf = 0;
function openSetup() {
  if (learnRun) learnDone("", false);
  setupMode = null;
  $("pick-midi").classList.remove("on"); $("pick-mic").classList.remove("on");
  $("tester").hidden = true;
  $("midi-status").textContent = midi.supported ? "" : "Not supported in this browser. Try Chrome or Edge.";
  $("midi-status").classList.toggle("bad", !midi.supported);
  $("mic-status").textContent = ""; $("mic-status").classList.remove("bad");
  show("setup");
}
function setupMidiStatus(list) {
  const live = list.filter(d => d.state !== "disconnected");
  $("midi-status").textContent = live.length ? "Connected: " + live.map(d => d.name).join(", ") : "No keyboard found. Plug it in, it will appear here.";
  $("midi-status").classList.toggle("bad", !live.length);
  // in the iPad app a Bluetooth keyboard pairs through iOS's own sheet
  if (midi.nativeApp) {
    const b = document.createElement("button"); b.className = "btn ghost bt-pair"; b.textContent = "Pair a Bluetooth keyboard";
    b.onclick = () => { audio.ui("tap"); midi.pairBluetooth(); };
    $("midi-status").append(" ", b);
  }
}
function startTester(kind) {
  setupMode = kind;
  $("tester").hidden = false; $("tester").classList.remove("sealed");
  $("setup-done").disabled = !DEV;
  $("tester-msg").textContent = kind === "mic" ? "Play a single note on your piano" : "Play any key";
  $("learn").hidden = true; $("ln-skip").hidden = true; $("ln-again").hidden = kind !== "mic" || !mic.hasProfile();
  $("tester-msg").classList.remove("ok");
  testKb = keyboard($("kb-test"), 36, 96);
  $("mic-meter").hidden = kind !== "mic";
  $("mic-tips").hidden = kind !== "mic";
  if (kind === "mic") earMap();
  if (setupOff) setupOff();
  setupOff = input.on(e => {
    if (e.type !== "on" || e.source !== kind && !(DEV && e.source === "keys") || learnRun) return;
    $("tester-msg").textContent = midiName(e.midi) + (kind === "mic" ? " · heard clearly" : " · perfect");
    $("tester-msg").classList.add("ok");
    if ($("setup-done").disabled) { sfx.roll([72, 76, 79], 0.05, 56); $("tester").classList.add("sealed"); fx.sparksFrom($("tester-msg"), 16); }
    $("setup-done").disabled = false;
  });
  cancelAnimationFrame(meterRaf);
  if (kind === "mic") {
    const bar = $("mic-meter").querySelector("i"), needle = $("mic-meter").querySelector(".needle");
    let ang = -50, vel = 0;
    const tick = () => {
      const lvl = Math.min(1, Math.sqrt(mic.meter.rms) * 2.6);
      bar.style.width = lvl * 100 + "%";
      // a VU needle on a spring
      vel += ((-50 + lvl * 100) - ang) * 0.18; vel *= 0.72; ang += vel;
      if (needle) needle.style.transform = `rotate(${ang.toFixed(1)}deg)`;
      meterRaf = requestAnimationFrame(tick);
    };
    tick();
  }
  setTimeout(() => $("tester").scrollIntoView({ behavior: "smooth", block: "center" }), 80);
}
// The setup's programme note: the keyboard in 15 regions, lit as the ear learns how strongly this setup hears each.
let earMapT = 0;
function earMap() {
  const el = $("prog-ear"); if (!el) return;
  if (!el.children.length) el.innerHTML = "<i></i>".repeat(15);
  const prof = mic.keyProfile(), bars = [...el.children];
  let learned = 0;
  prof.forEach((g, i) => {
    const on = g && g.n >= 5; if (on) learned++;
    bars[i].classList.toggle("on", !!on);
    bars[i].style.height = on ? Math.round(8 + 18 * Math.min(1.1, g.r)) + "px" : g ? Math.round(3 + g.n) + "px" : "3px";
  });
  $("prog-cap").textContent = !learned ? "Nothing learned yet: it starts with your first piece." : learned >= 12 ? "Your whole keyboard is learned." : `${learned} of 15 regions of your keyboard learned`;
  clearTimeout(earMapT);
  if (!$("mic-tips").hidden) earMapT = setTimeout(earMap, 2500);
}
$("pick-midi").addEventListener("click", async () => {
  audio.ui("tap");
  if (!midi.supported) { toast("This browser has no Web MIDI. Use Chrome or Edge, or the microphone."); return; }
  $("pick-midi").classList.add("on"); $("pick-mic").classList.remove("on");
  if (learnRun) learnDone("", false);
  mic.stop();
  $("midi-status").textContent = "Asking for permission…";
  try { setupMidiStatus(await midi.start()); input.state.source = "midi"; startTester("midi"); }
  catch (e) { $("midi-status").textContent = "MIDI access was blocked. Allow it in the address bar."; $("midi-status").classList.add("bad"); }
});
$("pick-mic").addEventListener("click", async () => {
  audio.ui("tap");
  if (!mic.supported) { $("mic-status").textContent = "No microphone access in this browser."; $("mic-status").classList.add("bad"); return; }
  $("pick-mic").classList.add("on"); $("pick-midi").classList.remove("on");
  $("mic-status").textContent = "Allow the microphone in your browser's prompt.";
  try {
    await mic.start();
    $("mic-status").textContent = "Listening to the room… stay quiet for a second.";
    await mic.calibrateNoise(1000);
    if (mic.earStatus() === "loading") { $("mic-status").textContent = "Tuning the piano ear…"; await mic.earReady(15000); }
    const ear = mic.earStatus() === "on";
    $("mic-status").textContent = "Ready. " + (input.state.device || "") + (ear ? " · piano ear on" : "");
    startTester("mic");
    // the ear already knows what a piano sounds like; the classic listener has to learn this one first
    if ((!ear && !mic.hasProfile()) || forceLearn) learnPiano();
    forceLearn = false;
  } catch (e) { $("mic-status").textContent = "Microphone access was blocked."; $("mic-status").classList.add("bad"); }
});
// Learning the player's piano: a handful of notes across the keyboard, each struck once, teach the detector how
// this instrument and this room sound. Takes about a minute and can be skipped.
const LEARN = [45, 48, 52, 55, 60, 64, 67, 72, 76, 79, 84];
let learnRun = null, forceLearn = false;
async function learnPiano() {
  const run = learnRun = {};
  const live = () => learnRun === run;
  mic.resetProfile();
  $("learn").hidden = false; $("ln-skip").hidden = false; $("ln-again").hidden = true;
  $("tester").classList.remove("sealed"); $("tester-msg").classList.remove("ok");
  $("tester-msg").textContent = "Teach Prima Vista your piano";
  $("setup-done").disabled = !DEV;
  $("ln-dots").innerHTML = LEARN.map(() => "<i></i>").join("");
  const dots = [...$("ln-dots").children], note = $("ln-note"), msg = $("ln-msg");
  let badT = 0;
  mic.heardDuringLearn(m => {
    if (!live()) return;
    msg.textContent = `That was ${midiName(m)}. Play ${midiName(LEARN[run.i])}.`;
    msg.classList.remove("bad"); void msg.offsetWidth; msg.classList.add("bad");
    if (testKb) testKb.flash(m, "bad", 400);
    clearTimeout(badT); badT = setTimeout(() => { if (live()) { msg.classList.remove("bad"); msg.textContent = "Strike it clearly, then let it ring."; } }, 2200);
  });
  for (run.i = 0; run.i < LEARN.length; run.i++) {
    const m = LEARN[run.i];
    dots.forEach((d, k) => d.className = k < run.i ? "done" : k === run.i ? "cur" : "");
    note.textContent = midiName(m); note.className = ""; void note.offsetWidth; note.className = "in";
    if (testKb) testKb.hint([m]);
    mic.setExpect([m]);
    const r = await mic.learn(m);
    if (!live()) return;
    if (!r.ok) return;
    if (testKb) { testKb.hint([]); testKb.flash(m, "on", 500); }
    note.className = "got";
    sfx.roll([m + 12], 0.01, 60);
    fx.sparksFrom(note, 8);
    msg.classList.remove("bad"); msg.textContent = run.i < LEARN.length - 1 ? "Got it." : "That's everything.";
    await new Promise(res => setTimeout(res, 650));
    if (!live()) return;
    msg.textContent = "Strike it clearly, then let it ring.";
  }
  dots.forEach(d => d.className = "done");
  learnDone("Your piano is learned");
}
function learnDone(text, sealed = true) {
  learnRun = null;
  mic.cancelLearn(); mic.setExpect(null); mic.heardDuringLearn(null);
  if (testKb) testKb.hint([]);
  $("learn").hidden = true; $("ln-skip").hidden = true; $("ln-again").hidden = !mic.hasProfile();
  $("tester-msg").textContent = text;
  $("setup-done").disabled = false;
  if (sealed) { $("tester-msg").classList.add("ok"); sfx.roll([72, 76, 79, 84], 0.06, 60); $("tester").classList.add("sealed"); fx.sparksFrom($("tester-msg"), 20); }
}
$("ln-skip").addEventListener("click", () => { audio.ui("tap"); learnDone("Skipped. Learn it any time in Settings.", false); });
$("ln-again").addEventListener("click", () => { audio.ui("tap"); learnPiano(); });
$("setup-done").addEventListener("click", () => {
  if (learnRun) learnDone("", false);
  S().input = setupMode || (DEV ? "keys" : null);
  audio.settings.piano = S().piano;
  store.save();
  if (setupOff) { setupOff(); setupOff = null; }
  cancelAnimationFrame(meterRaf);
  testKb = null;
  if (setupMode !== "mic") mic.stop();
  audio.ui("open");
  history.length = 0;
  show("home");
  renderPill();
  if (!store.data.placeAsked && !store.hasProgress()) setTimeout(() => S().toured ? offerPlacement() : runTour(offerPlacement), 700);
});
// First time in: two minutes of notes find the right level, or start at the beginning.
function offerPlacement() {
  store.data.placeAsked = true; store.save();
  modal("m-level", `<p class="eyebrow">Before you start</p><h2>Where do you read?</h2>
    <p class="sub">Two minutes of single notes, climbing from Middle C through the bass clef and the first key signatures. Five clean notes pass a level; three slips end the climb. Levels you pass open on the path.</p>
    <div class="place-ladder">${rush.PLACE_LADDER.map((l, i) => `<i style="--i:${i}" title="${esc(l.title)}"></i>`).join("")}</div>
    <div class="res-btns"><button class="btn ghost" data-skip>Start at the beginning</button><button class="btn gold" data-place>Place me</button></div>`, root => {
    root.querySelector("[data-skip]").onclick = () => { audio.ui("tap"); $("m-level").close(); };
    root.querySelector("[data-place]").onclick = e => { $("m-level").close(); startPlacement(e.currentTarget); };
  });
}
function startPlacement(fromEl) {
  store.data.placeAsked = true;
  // the keyboard has to reach every rung of the ladder, both clefs
  const range = {};
  for (const l of rush.PLACE_LADDER) for (const c of l.staves) { const r = l.range[c]; if (!r) continue; range[c] = range[c] ? [Math.min(range[c][0], r[0]), Math.max(range[c][1], r[1])] : [...r]; }
  startSession({ ...rush.PLACE_LADDER[0], id: "placement", title: "Placement", staves: Object.keys(range), range, free: true }, "rush", fromEl, { place: true });
}
$("input-pill").addEventListener("click", () => { audio.ui("tap"); openSetup(); });

/* ---------- home ---------- */
function renderHome() {
  const h = new Date().getHours();
  const u = window.Baki && Baki.user();
  $("greet").textContent = (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening") + (u ? ", " + u.username : "");
  const me = $("me");
  me.classList.toggle("out", !u);
  me.querySelector("span").textContent = u ? u.username[0].toUpperCase() : "";
  me.title = u ? "Signed in as " + u.username : "Sign in to save your progress";
  if (!u) me.querySelector("span").innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`;

  const lv = currentLevel();
  $("cont-ch").textContent = `Chapter ${lv.ci + 1} · Level ${lv.li + 1}`;
  $("cont-title").textContent = lv.title;
  $("cont-sub").textContent = lv.sub;
  $("cont-stars").innerHTML = stars(store.levelStars(lv.id));
  $("cont-go").textContent = store.data.last ? "Continue" : "Start";
  miniSheet($("cont-sheet"), lv);
  $("mode-level").textContent = lv.title;
  document.querySelectorAll("[data-best]").forEach(b => {
    const r = store.data.levels[lv.id]?.[b.dataset.best];
    b.innerHTML = r ? "★".repeat(r.stars) + "☆".repeat(3 - r.stars) + (b.dataset.best === "rush" && r.points ? " · best " + r.points : "") : "";
  });

  DRILLS.forEach(dr => {
    const b = document.querySelector(`[data-dbest="${dr.id}"]`); if (!b) return;
    const n = drillStars(dr), top = dr.tiers.filter(tierOpen).length;
    b.innerHTML = n ? `★ ${n}/9 · Tier ${ROMAN[top - 1]}` : "";
  });
  renderDaily();
  renderRefresh();
  renderExamCard();
  const d = store.data.days[store.today()];
  const min = Math.floor((d?.ms || 0) / 60000), goal = S().goal || 10;
  fx.countUp($("ring-min"), min, 600);
  $("ring-goal").textContent = `of ${goal} min today`;
  $("ring-fill").style.strokeDashoffset = 314.16;
  setTimeout(() => { $("ring-fill").style.strokeDashoffset = 314.16 * (1 - Math.min(1, min / goal)); }, 120);
  const met = min >= goal, card = document.querySelector(".ring-card");
  if (met && !card.classList.contains("met")) setTimeout(() => fx.sparksFrom(card.querySelector(".ring"), 22), 900);
  card.classList.toggle("met", met);
  const sk = store.streak();
  fx.countUp($("streak"), sk, 600);
  document.querySelector(".streak").dataset.tier = sk >= 30 ? 4 : sk >= 7 ? 3 : sk >= 3 ? 2 : sk >= 1 ? 1 : 0;
  const fresh = cosmetics.unseen().length;
  $("ward-new").hidden = !fresh;
  $("ward-new").textContent = fresh > 1 ? fresh + " new" : "New";
  const e = cosmetics.equipped(), sw = k => cosmetics.ITEMS.find(i => i.cat === k && i.id === e[k])?.sw || ["#000", "#000"];
  $("ward-sw").innerHTML = ["hall", "paper", "ink", "trail", "keys"].map(k => `<i style="background:linear-gradient(135deg,${sw(k)[0]} 50%,${sw(k)[1]} 50%)"></i>`).join("");
  $("ward-sum").textContent = `${cosmetics.ownedAll().length} of ${cosmetics.ITEMS.length} pieces`;
  const allN = Object.values(store.data.notes).reduce((a, n) => a + n.n, 0);
  const allOk = Object.values(store.data.notes).reduce((a, n) => a + n.ok, 0);
  $("stats-sum").textContent = allN ? `${Math.round(allOk / allN * 100)}% accuracy over ${allN} notes · ${store.countStars()} stars` : "Accuracy, speed and your weakest notes.";
  renderPill();
}
$("cont-go").addEventListener("click", () => { audio.ui("tap"); openLevel(currentLevel()); });
// Today's piece: the furthest level you have reached, eight bars from a seed that only changes at midnight.
function dailyLevel() {
  let lv = currentLevel();
  if (lv.ci === 0 && lv.li === 0 && !store.data.last) return lv;
  const done = LEVELS.filter(l => store.levelStars(l.id) > 0 || LEVELS.indexOf(l) <= placedIndex());
  return done.length ? done[done.length - 1] : lv;
}
function renderDaily() {
  const now = new Date(), rec = store.data.daily[store.today()], lv = dailyLevel();
  $("daily-mon").textContent = now.toLocaleString("en", { month: "short" }).toUpperCase();
  $("daily-day").textContent = now.getDate();
  $("daily-title").textContent = rec ? `${Math.round(rec.score * 100)}% today` : "Eight bars, read once";
  $("daily-sub").textContent = rec ? "Played. A new piece arrives at midnight; you can still try for more." : `${lv.title} · a fresh piece every day keeps your streak alive.`;
  $("daily-st").innerHTML = rec ? `<span class="stars" style="display:inline-flex">${stars(rec.stars)}</span>` : `<span class="daily-go">Play →</span>`;
  $("daily").classList.toggle("done", !!rec);
}
$("daily").addEventListener("click", e => { audio.ui("tap"); startSession(dailyLevel(), "flow", e.currentTarget, { seed: store.dailySeed(), daily: true }); });
$("place-me").addEventListener("click", e => { audio.ui("tap"); startPlacement(e.currentTarget); });
$("open-wardrobe").addEventListener("click", () => { audio.ui("tap"); show("wardrobe"); });
// hover: a soft tick and the spotlight drifts to what you point at
let lastHover = null;
document.addEventListener("pointerover", e => {
  if (!matchMedia("(pointer: fine)").matches) return;
  const b = e.target.closest?.(".mode, .cont, .link, .lvl:not(.locked), .tile");
  if (b === lastHover) return;
  lastHover = b;
  if (!b) { if (current?.id !== "s-play") hall.focus(null); return; }
  if (audioStarted) sfx.hover();
  hall.focus(b);
});
// the continue card tilts toward the pointer
document.addEventListener("pointermove", e => {
  const c = e.target.closest?.(".cont");
  if (!c || fx.reduced.matches) return;
  const r = c.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
  c.style.transform = `perspective(900px) rotateY(${(x * 6).toFixed(2)}deg) rotateX(${(-y * 5).toFixed(2)}deg)`;
  c.style.setProperty("--gx", (x * 100 + 50).toFixed(1) + "%"); c.style.setProperty("--gy", (y * 100 + 50).toFixed(1) + "%");
}, { passive: true });
document.addEventListener("pointerout", e => { const c = e.target.closest?.(".cont"); if (c && !c.contains(e.relatedTarget)) c.style.transform = ""; });
$("open-path").addEventListener("click", () => { audio.ui("tap"); show("path"); });
document.querySelectorAll(".mode[data-mode]").forEach(b => b.addEventListener("click", () => { audio.ui("tap"); startSession(currentLevel(), b.dataset.mode, b); }));
$("open-stats").addEventListener("click", () => { audio.ui("open"); openStats(); });
$("open-stats2").addEventListener("click", () => { audio.ui("open"); openStats(); });
$("open-settings").addEventListener("click", () => { audio.ui("open"); openSettings(); });
$("open-free").addEventListener("click", () => { audio.ui("open"); openFree(); });
document.querySelectorAll(".mode[data-drill]").forEach(b => b.addEventListener("click", () => { audio.ui("open"); openDrill(drillOf(b.dataset.drill)); }));
$("me").addEventListener("click", () => { audio.ui("tap"); if (window.Baki) Baki.open(); });

/* ---------- path ---------- */
const CH_GLYPH = ["", "", "", "", "", "", "\uE883", "\uE242"];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
const MOVEMENT = ["Overture", "Andante", "Scherzo", "Intermezzo", "Allegro", "Presto", "Nocturne", "Finale"];
let pendingUnlock = null;
function renderPath() {
  $("stars-total").textContent = `★ ${store.countStars()} / ${LEVELS.length * 3}`;
  const cur = currentLevel();
  $("path-in").innerHTML = CHAPTERS.map((c, ci) => `
    <section class="chapter" style="animation-delay:${ci * 70}ms">
      <div class="ch-head"><div class="ch-glyph" style="--gy:${([".1em", "-.15em"][ci] || "0")}"><span>${CH_GLYPH[ci]}</span></div>
        <div><small>${ROMAN[ci]}. ${MOVEMENT[ci]}</small><h3>${esc(c.title)}</h3><p>${esc(c.sub)}</p></div></div>
      <div class="lvls"><svg class="thread" aria-hidden="true"><path class="th-dim"/><path class="th-lit"/></svg>${c.levels.map((l, li) => {
        const st = store.levelStars(l.id), ok = unlocked(l), placed = !st && LEVELS.indexOf(l) <= placedIndex();
        return `<button class="lvl${ok ? "" : " locked"}${l === cur ? " current" : ""}${st || placed ? " done" : ""}${placed ? " placed" : ""}" data-l="${l.id}" style="--d:${ci * 70 + li * 40}ms">
          <span class="medal"><svg class="rim" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20"/></svg><span class="no">${li + 1}</span><svg viewBox="0 0 24 24" class="lk"><rect x="6" y="11" width="12" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg></span>
          <b>${esc(l.title)}</b><span>${esc(l.sub)}</span><div class="stars">${stars(st)}</div></button>`;
      }).join("")}</div>
    </section>`).join("");
  $("path-in").querySelectorAll("[data-l]").forEach(b => b.addEventListener("click", () => { audio.ui("tap"); openLevel(levelById(b.dataset.l)); }));
  requestAnimationFrame(drawThreads);
  if (pendingUnlock) {
    const id = pendingUnlock; pendingUnlock = null;
    const b = $("path-in").querySelector(`[data-l="${id}"]`);
    if (b) {
      b.classList.add("locked", "unlocking");
      setTimeout(() => b.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
      setTimeout(() => { b.classList.remove("locked"); b.classList.add("opened"); fx.sparksFrom(b.querySelector(".medal"), 24); sfx.unlock(); }, 1100);
      return;
    }
  }
  setTimeout(() => $("path-in").querySelector(".current")?.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
}
// The gold thread that winds through each chapter's levels: bright where you have been, dim ahead.
function drawThreads() {
  $("path-in").querySelectorAll(".lvls").forEach(box => {
    const svg = box.querySelector(".thread"), br = box.getBoundingClientRect();
    const pts = [...box.querySelectorAll(".medal")].map(m => { const r = m.getBoundingClientRect(); return [r.left + r.width / 2 - br.left, r.top + r.height / 2 - br.top]; });
    if (pts.length < 2 || !br.width) return;
    svg.setAttribute("viewBox", `0 0 ${br.width} ${br.height}`);
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const my = (y0 + y1) / 2;
      d += Math.abs(y1 - y0) < 4 ? ` C${(x0 + x1) / 2},${y0 - 16} ${(x0 + x1) / 2},${y1 + 16} ${x1},${y1}` : ` C${x0},${my} ${x1},${my} ${x1},${y1}`;
    }
    const lit = [...box.querySelectorAll(".lvl")].filter(b => b.classList.contains("done")).length;
    const [dim, glow] = svg.querySelectorAll("path");
    dim.setAttribute("d", d); glow.setAttribute("d", d);
    const len = glow.getTotalLength();
    let upto = 0;
    if (lit >= pts.length) upto = len;
    else if (lit > 0) {
      const target = pts[lit - 1];
      let best = 1e9;
      for (let t = 0; t <= len; t += 4) { const p = glow.getPointAtLength(t); const dd = Math.hypot(p.x - target[0], p.y - target[1]); if (dd < best) { best = dd; upto = t; } }
    }
    glow.style.strokeDasharray = `${len} ${len}`;
    glow.style.transition = "none";
    glow.style.strokeDashoffset = `${len}`;
    void glow.getBoundingClientRect();
    glow.style.transition = "";
    requestAnimationFrame(() => { glow.style.strokeDashoffset = `${len - upto}`; });
  });
}
addEventListener("resize", () => { if (current?.id === "s-path") drawThreads(); });

function openLevel(lv) {
  const rec = store.data.levels[lv.id] || {};
  const row = m => {
    const r = rec[m];
    const best = r ? `<span class="stars" style="display:inline-flex">${stars(r.stars)}</span>` : "";
    const desc = { rush: "60 seconds of single notes", flow: `Scrolling at ${lv.bpm} BPM`, practice: "Pages that wait for you" }[m];
    return `<button class="mode-row" data-m="${m}"><b>${MODE_NAMES[m]}<small>${desc}</small></b>${best}<span class="go">→</span></button>`;
  };
  modal("m-level", `<p class="eyebrow">${lv.free ? "Free practice" : `Chapter ${lv.ci + 1} · ${esc(lv.chapter.title)}`}</p>
    <h2>${esc(lv.title)}</h2><p class="sub">${esc(lv.sub)}${lv.keys.length > 1 ? " · keys: " + lv.keys.join(", ") : lv.keys[0] !== "C" ? " · " + keyLabel(lv.keys[0]) : ""}${lv.lookahead ? " · look-ahead " + (lv.lookahead === "bar" ? "1 bar" : "1 beat") : ""}</p>
    <div class="mini-sheet" id="lv-sheet"></div>
    <div class="mode-rows">${row("rush")}${row("flow")}${row("practice")}</div>`, root => {
    miniSheet(root.querySelector("#lv-sheet"), lv, 2);
    root.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { $("m-level").close(); startSession(lv, b.dataset.m, b); });
  });
}

function openDrill(dr) {
  const row = t => {
    const r = store.data.drills[t.id], open = tierOpen(t);
    const best = r ? `<span class="stars" style="display:inline-flex">${stars(r.stars)}</span>` : "";
    const extra = t.mode === "rhythm" ? ` · ${store.levelBpm(t)} BPM` : "";
    return `<button class="mode-row tier-row${open ? "" : " locked"}" data-t="${t.tier}"${open ? "" : " disabled"}><i class="tier-num">${ROMAN[t.tier - 1]}</i><b>${esc(t.title)}<small>${open ? esc(t.sub) + extra : "Earn a star in tier " + ROMAN[t.tier - 2] + " to open"}</small></b>${best}<span class="go">${open ? "→" : "🔒"}</span></button>`;
  };
  modal("m-level", `<p class="eyebrow">Drill</p>
    <h2>${esc(dr.name)}</h2><p class="sub">${esc(dr.sub)}</p>
    <div class="drill-hero">${document.querySelector(`.mode[data-drill="${dr.id}"] .mode-art`)?.outerHTML || ""}</div>
    <div class="mode-rows">${dr.tiers.map(row).join("")}</div>`, root => {
    root.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { $("m-level").close(); startSession(dr.tiers[b.dataset.t - 1], dr.mode, b); });
  });
}

/* ---------- play ---------- */
let session = null, sessionLevel = null, sessionMode = null, preOff = null, combo = null;
let sessionExam = null;
async function startSession(lv, mode, fromEl = null, opts = {}) {
  if (!S().input && !DEV) { openSetup(); toast("First choose how you will play."); return; }
  stopSession();
  sessionLevel = lv; sessionMode = mode; sessionExam = opts.exam || null;
  $("report-miss").hidden = S().input !== "mic";
  audio.context();
  audio.settings.piano = S().piano;
  const [lo, hi] = levelRange(lv);
  audio.preload(lo, hi);
  if (S().input === "mic") {
    try { await mic.start(); audio.settings.piano = false; } catch (e) { toast("Microphone access was blocked."); return; }
  } else if (S().input === "midi") connect();
  const play = $("s-play");
  play.className = "screen play " + mode;
  $("hud-level").textContent = lv.drill ? `Tier ${ROMAN[lv.tier - 1]} · ${lv.title}` : lv.title;
  $("stage").querySelectorAll(".fuse, .drill-cap, .tap-ring").forEach(x => x.remove());
  $("fx").innerHTML = ""; $("progress").style.width = "0";
  $("pre").hidden = true; $("pre").innerHTML = "";
  $("callout").className = "callout"; $("callout").textContent = "";
  playKb = keyboard($("kb"), lo, hi);
  sfx.ambience(false);
  sfx.state.micPlay = S().input === "mic";
  if (fromEl && current?.id !== "s-play") { sfx.whoosh(); await fx.grow(fromEl); await show("play", { instant: true }); }
  else await show("play");
  await new Promise(r => setTimeout(r, 60));
  hall.focus($("paper"));
  const paper = $("paper");
  paper.classList.remove("fever", "fever2", "ink-in"); void paper.offsetWidth; paper.classList.add("ink-in");
  combo = createCombo($("stage"), { tonic: tonicMidi(lv.keys[0]) });
  setPlayContext(playKb, combo);
  wake(true);
  const api = {
    level: lv, opts, sheet: $("sheet"), kb: playKb, source: sourceName, combo, stage: $("stage"),
    input: fn => input.on(fn),
    pre(html, init) {
      const p = $("pre");
      if (!html) { p.hidden = true; p.innerHTML = ""; return; }
      p.innerHTML = html; p.hidden = false;
      if (init) init(p);
    },
    onEnd: r => setTimeout(() => { wake(false); if (opts.exam) examNext(opts.exam, r); else results(lv, mode, r, opts); }, 500),
    // the panel before a round changed something drawn (fingering) or scheduled (count-in, clicks): build it again
    restart: () => { if (session) session.stop(); $("sheet").innerHTML = ""; session = MODES[mode].start(api); },
  };
  session = MODES[mode].start(api);
}
// Screen stays awake while a round runs: hands are on the keys, not the screen.
let wakeLock = null, wantWake = false;
async function wake(on) {
  wantWake = on;
  if (!("wakeLock" in navigator)) return;
  try {
    if (on && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); if (!wantWake) wake(false); }
    else if (!on && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch (e) { wakeLock = null; }
}
function stopSession() {
  wake(false);
  if (session) { session.stop(); session = null; }
  if (combo) { combo.end(); combo = null; }
  sfx.state.micPlay = false;
  audio.allOff();
  input.releaseAll("midi");
}
$("quit").addEventListener("click", () => {
  audio.ui("tap");
  if (session?.finishNow?.()) return;   // a loop ends with its results
  stopSession();
  if (S().input === "mic") mic.stop();
  if (sessionExam) { sessionExam = null; setTimeout(() => toast("Exam stopped. It stays open until you finish one."), 400); }
  const to = history[history.length - 1];
  show(to === "path" || to === "lib" ? to : "home", { back: true });
  if (to === "path" || to === "lib") history.pop();
});
// Mic only: saves the last 10 seconds of audio and what the detector made of it, to send in and study.
$("report-miss").addEventListener("click", e => {
  const b = e.currentTarget;
  const blob = mic.canReport() && mic.reportMiss({ level: sessionLevel?.id || sessionLevel?.name || null, mode: sessionMode });
  if (!blob) { toast("Nothing recorded yet."); return; }
  const a = document.createElement("a"), d = new Date(), p = n => String(n).padStart(2, "0");
  a.href = URL.createObjectURL(blob);
  a.download = `prima-vista-miss-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  b.classList.remove("sent"); void b.offsetWidth; b.classList.add("sent");
  sfx.clack();
  toast("Saved the last 10 seconds. Send the file over and the listening gets better.");
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && wantWake && session) wake(true);   // the browser drops the lock when hidden
  if (document.visibilityState !== "hidden" || !session || current?.id !== "s-play") return;
  if (sessionMode === "practice") return;   // Practice waits for you anyway
  $("quit").click();
  setTimeout(() => toast("The round stopped while you were away."), 400);
});
addEventListener("keydown", e => {
  if (e.key === "Escape" && current?.id === "s-play" && !document.querySelector("dialog[open]")) $("quit").click();
});

/* ---------- results ---------- */
const VERDICTS = ["Keep going", "Well read", "Beautiful", "Bravissimo"];
let replay = null;
function fmtFever(ms) { const s = Math.round(ms / 1000); return s < 60 ? s + " s" : Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
function results(lv, mode, r, opts = {}) {
  if (r.place) return placeResults(r);
  session = null;
  const cb = combo; combo = null;
  if (cb) {
    cb.end();
    store.stat("maxCombo", cb.max, "max");
    store.stat("feverMs", Math.round(cb.feverMs));
    store.stat("feverCount", cb.feverCount);
  }
  sfx.state.micPlay = false;
  const st = lv.free ? Math.max(0, starsFor(mode, r)) : starsFor(mode, r);
  // a library piece keeps its own stars per section; a star in every section opens the whole piece
  let libNote = "", libNext = null, libWhole = false;
  if (opts.lib && !r.partial) {
    const L = opts.lib, meta = lib.cached(L.id);
    const before = meta ? pieceProgress(meta) : null;
    const rv = store.recordPiece(L.id, L.sec, st, r.bpm || opts.bpm, L.hand ?? null, L.title);
    if (L.hand != null) libNote = st ? `<p class="res-note">${L.hand === 0 ? "Right" : "Left"} hand alone · now try it with both hands for the section's star</p>` : "";
    else if (meta) {
      const after = pieceProgress(meta);
      if (L.sec != null && st && L.sec + 1 < meta.sections.length) libNext = L.sec + 1;
      if (before && !before.wholeOpen && after.wholeOpen && meta.sections.length > 1) { libWhole = true; libNote = `<p class="res-note lib-open">Every section has a star. <b>The whole piece is open.</b></p>`; }
      else if (L.sec != null && meta.sections.length > 1 && !after.wholeOpen) libNote = `<p class="res-note">${after.got} of ${after.n} sections with a star · the whole piece opens at ${after.n}</p>`;
      if (L.sec == null && st) libNote = `<p class="res-note lib-open">The whole of ${esc(meta.title)}, start to finish.</p>`;
      if (rv && rv.days) libNote += `<p class="res-note rev-note"><i>↻</i> Comes back to refresh in <b>${rv.days === 1 ? "a day" : rv.days + " days"}</b></p>`;
    }
  }
  // a few bars again is practice: it never moves stars, tempo or unlocks
  if (r.partial) lv = { ...lv, free: true, partOf: lv };
  if (r.daily) {
    const was = store.data.daily[store.today()];
    if (!was || r.score > was.score) store.data.daily[store.today()] = { score: r.score, stars: st, level: lv.id };
  }
  const prev = lv.drill ? store.data.drills[lv.id] : store.data.levels[lv.id]?.[mode];
  const isBest = !lv.free && (!prev || st > prev.stars || (st === prev.stars && r.points > (prev.points || 0)));
  const nxt = lv.free ? null : lv.drill ? nextTier(lv) : nextLevel(lv.id);
  const isOpen = x => (x.drill ? tierOpen(x) : unlocked(x));
  const wasLocked = nxt ? !isOpen(nxt) : false;
  // adaptive tempo: three stars earn a little speed, no stars give a little back
  let tempoNote = "";
  if (SCORED(mode) && !lv.free && S().adaptive !== false && r.bpm) {
    const lo = Math.max(30, Math.round(lv.bpm * 0.6)), hi = Math.min(200, Math.round(lv.bpm * 1.5));
    const nb = st === 3 ? Math.min(hi, r.bpm + 4) : st === 0 ? Math.max(lo, r.bpm - 4) : r.bpm;
    if (nb !== r.bpm) {
      store.setLevelBpm(lv, nb);
      const up = nb > r.bpm;
      tempoNote = `<p class="res-note tempo-note ${up ? "up" : "down"}"><span class="tn-arrow">${up ? "↑" : "↓"}</span> Next time <b>${nb} BPM</b> · ${up ? "you earned a faster tempo" : "a little slower to settle in"}</p>`;
    } else if (st === 3 && r.bpm >= hi) tempoNote = `<p class="res-note tempo-note up">Top tempo for this ${lv.drill ? "tier" : "level"}: ${r.bpm} BPM</p>`;
  }
  store.recordSession({ t: Date.now(), level: lv.free ? "free" : lv.id, title: lv.drill ? `${lv.drillName} ${ROMAN[lv.tier - 1]}` : lv.title, mode, stars: st, accuracy: r.accuracy, avgMs: r.avgMs, score: r.score, points: r.points, drill: !!lv.drill });
  const opened = wasLocked && nxt && isOpen(nxt);
  if (opened && !lv.drill) pendingUnlock = nxt.id;
  const won = cosmetics.newlyOwned();
  const extra = cb ? [...(r.lines.some(([, k]) => /streak/i.test(k)) ? [] : [[String(cb.max), "Max combo"]]), ...(cb.feverMs > 500 ? [[fmtFever(cb.feverMs), "Fever"]] : [])] : [];
  $("m-results").classList.toggle("lit", st > 0);
  const an = r.analysis ? analysisHtml(r.analysis) : null;
  modal("m-results", `<div class="review"><p class="eyebrow">${r.daily ? "Today's Piece" : MODE_NAMES[mode]} · ${esc(lv.title)}${opts.lib && !r.partial ? " · " + esc(opts.lib.label) : ""}${r.partial ? ` · bars ${(r.analysis.bar0 ?? r.analysis.range[0]) + 1}–${(r.analysis.bar0 ?? r.analysis.range[0]) + r.analysis.range[1] - r.analysis.range[0] + 1}` : ""}${r.passes > 1 ? ` · ${r.passes} passes` : ""}</p>
    <h2 class="verdict">${VERDICTS[st]}</h2>
    <div class="big-stars">${[0, 1, 2].map(() => starSvg(false)).join("")}</div>
    ${isBest && prev ? `<span class="newbest"><svg viewBox="0 0 100 100"><path d="M50 4l9 8 12-3 4 11 11 5-2 12 8 9-8 9 2 12-11 5-4 11-12-3-9 8-9-8-12 3-4-11-11-5 2-12-8-9 8-9-2-12 11-5 4-11 12 3z"/></svg><span>New<br>best</span></span>` : ""}</div>
    <div class="nums">${[...r.lines, ...extra].map(([v, k]) => `<div><b data-n="${esc(v)}">${esc(v)}</b><small>${esc(k)}</small></div>`).join("")}</div>
    ${cb && cb.max >= 10 ? `<p class="res-note mult">Combo multiplier added ${cb.bonus.toLocaleString("en")} points</p>` : ""}
    ${won.length ? `<div class="won">${won.map(it => `<div class="won-card"><i class="sw" style="background:linear-gradient(135deg,${it.sw[0]} 50%,${it.sw[1]} 50%)"></i><div><small>New in your dressing room</small><b>${esc(it.name)}</b></div><button class="btn gold" data-try="${it.cat}:${it.id}">Try it on</button></div>`).join("")}</div>` : ""}
    ${r.weak?.length ? `<p class="res-note">${r.mode === "intervals" ? "Intervals" : r.mode === "keysig" ? "Keys" : "Notes"} to look at again</p><div class="weak">${r.weak.map(w => `<span class="chip">${esc(w)}</span>`).join("")}</div>` : ""}
    ${an ? an.html : ""}
    ${r.daily ? `<p class="res-note daily-note">Today's piece played${store.streak() > 1 ? ` · <b>${store.streak()} day streak</b>` : ""}. A new one arrives at midnight.</p>` : ""}
    ${tempoNote}${libNote}
    ${opened ? `<p class="res-note" style="color:var(--gold-hi)">Unlocked: ${lv.drill ? "Tier " + ROMAN[nxt.tier - 1] + " · " : ""}${esc(nxt.title)}</p>` : ""}
    ${!st && !lv.free ? `<p class="res-note">One star unlocks the next ${lv.drill ? "tier" : "level"}. ${{ rush: "Accuracy above 80% and under 3.2 s per note.", flow: "Score 60% or more; try a slower tempo.", practice: "70% right on the first try.", intervals: "Accuracy above 75% and under 3.6 s each.", keysig: "Accuracy above 75% and under 4 s each.", rhythm: "Score 60% or more; tap with the metronome." }[mode]}</p>` : ""}
    <div class="res-btns">${r.replay ? `<button class="btn ghost" data-r="listen">Listen</button>` : ""}
      <button class="btn ghost" data-r="${opts.lib ? "library" : "home"}">${opts.lib ? "Library" : "Home"}</button>
      <button class="btn ${(nxt && st) || libNext != null || libWhole ? "ghost" : "gold"}" data-r="again">Again</button>
      ${nxt && st ? `<button class="btn gold" data-r="next">Next ${lv.drill ? "tier" : "level"}</button>` : ""}
      ${libWhole ? `<button class="btn gold" data-r="whole">Whole piece</button>` : libNext != null ? `<button class="btn gold" data-r="nextsec">Section ${libNext + 1}</button>` : ""}</div>`, root => {
    const card = root, els = root.querySelectorAll(".big-stars .star");
    if (an) an.init(root);
    // numbers count up
    root.querySelectorAll(".nums b").forEach(b => {
      const m = b.dataset.n.match(/^([\d.,]+)(.*)$/);
      if (!m) return;
      const n = parseFloat(m[1].replace(/,/g, "")), dec = (m[1].split(".")[1] || "").length;
      fx.countUp(b, n, 800, v => (dec ? v.toFixed(dec) : Math.round(v).toLocaleString("en")) + m[2]);
    });
    els.forEach((s, i) => setTimeout(() => {
      if (i < st) {
        s.classList.add("on"); sfx.starDrop(i);
        const rr = s.getBoundingClientRect();
        fx.ring(rr.left + rr.width / 2, rr.top + rr.height / 2, 60, [245, 222, 170], 0.6, 3);
        fx.sparksFrom(s, 12);
        fx.shake(card, 3, 160, 2);
      } else s.classList.add("dim");
    }, 520 + i * 350));
    const after = 520 + 3 * 350;
    setTimeout(() => sfx.applause(st), after - 200);
    if (isBest && prev) setTimeout(() => { root.querySelector(".newbest")?.classList.add("stamp"); sfx.thunk(); sfx.flourish(); }, after + 150);
    if (st === 3) setTimeout(() => {
      fx.petals(60, 2500);
      const rr = root.getBoundingClientRect();
      fx.word("Bravo!", rr.left + rr.width / 2, rr.top + 70, { size: 72, life: 1.8, rise: 40 });
    }, after);
    if (opened || libWhole) setTimeout(() => { sfx.unlock(); if (libWhole) fx.sparksFrom(root.querySelector(".lib-open"), 24); }, after + 500);
    root.querySelectorAll(".won-card").forEach((c, i) => setTimeout(() => { c.classList.add("flip"); sfx.chime(91); fx.sparksFrom(c, 14); }, after + 700 + i * 300));
    root.querySelectorAll("[data-try]").forEach(b => b.onclick = () => {
      const [cat, id] = b.dataset.try.split(":");
      cosmetics.equip(cat, id); applyTheme();
      stopReplay(); $("m-results").close();
      wardTab = cat; history.length = 0; show("wardrobe");
    });
    root.querySelector("[data-close]").onclick = () => { stopReplay(); $("m-results").close(); if (opts.lib) root.querySelector('[data-r="library"]').click(); else goHome(); };
    root.querySelectorAll("[data-r]").forEach(b => b.onclick = () => {
      const k = b.dataset.r;
      if (k === "listen") { if (replay) { stopReplay(); b.textContent = "Listen"; } else { const me = replay = playScore(r.replay.score, r.replay.bpm); b.textContent = "Stop"; const done = () => { if (replay !== me) return; if (me.startPerf == null || performance.now() < me.startPerf + me.duration) return setTimeout(done, 200); replay = null; b.textContent = "Listen"; }; setTimeout(done, me.duration); } return; }
      stopReplay();
      $("m-results").close();
      if (k === "home") goHome();
      if (k === "library") { if (S().input === "mic") mic.stop(); history.length = 0; history.push("home"); show("lib", { back: true }); }
      if (opts.lib && (k === "nextsec" || k === "whole")) { const doc = lib.cached(opts.lib.id); if (doc) startPiece(doc, k === "whole" ? null : libNext, mode, opts.bpm, opts.loop, null, opts.hand ?? null); return; }
      if (k === "again") startSession(lv.partOf || lv, mode, null, opts.lib ? { ...opts, range: null } : r.daily ? opts : {});
      if (k === "same") startSession(lv.partOf || lv, mode, null, opts.lib ? { ...opts, range: null } : { seed: r.analysis.seed, daily: r.daily });
      if (k === "bars") startSession(lv.partOf || lv, mode, null, opts.lib ? { ...opts, range: an.weak } : { seed: r.analysis.seed, range: an.weak });
      if (k === "next") startSession(nxt, lv.drill ? nxt.mode : mode);
    });
  });
}
function stopReplay() { if (replay) { replay.stop(); replay = null; } if (takeStop) { takeStop(); takeStop = null; } }
let takeStop = null;
// A Standard MIDI File of the take (format 0, 480 ticks a beat), one beat of lead-in before the first bar.
function takeToMidi(take) {
  const tpq = 480, ev = [];
  const tick = t => Math.max(0, Math.round((t + take.mspb) / take.mspb * tpq));
  take.events.forEach(e => {
    ev.push({ k: tick(e.t), d: [e.on ? 0x90 : 0x80, e.m, e.on ? Math.max(1, Math.min(127, e.v | 0)) : 64] });
    if (e.on && !take.events.some(o => !o.on && o.m === e.m && o.t > e.t)) ev.push({ k: tick(e.t + take.mspb * 0.45), d: [0x80, e.m, 64] });
  });
  ev.sort((a, b) => a.k - b.k || (a.d[0] === 0x80 ? -1 : 1));
  const vlq = n => { const out = [n & 0x7f]; while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80); return out; };
  const us = Math.round(take.mspb * 1000), body = [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255];
  let last = 0;
  ev.forEach(e => { body.push(...vlq(e.k - last), ...e.d); last = e.k; });
  body.push(0, 0xff, 0x2f, 0);
  const n = body.length, head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, tpq >> 8, tpq & 255, 0x4d, 0x54, 0x72, 0x6b, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  return new Blob([new Uint8Array([...head, ...body])], { type: "audio/midi" });
}
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// The marked-up page after Flow: every note coloured by what happened, small arrows for early and late,
// and the two bars that went worst, ready to play again.
function analysisHtml(a) {
  const hits = a.notes.filter(n => n.dt != null);
  const avg = hits.length ? hits.reduce((x, n) => x + n.dt, 0) / hits.length : 0;
  const bars = a.bars, trouble = new Array(bars).fill(0);
  const barOf = b => Math.max(0, Math.min(bars - 1, Math.floor(b / a.barLen + 1e-6)));
  a.notes.forEach(n => { if (n.label === "Miss") trouble[barOf(n.start)] += 2; else if (Math.abs(n.dt) > 120) trouble[barOf(n.start)] += 1; });
  a.wrongs.forEach(w => trouble[barOf(w.beat)] += 1);
  let weak = null, worst = 0;
  if (bars > 2) for (let b = 0; b < bars - 1; b++) { const t = trouble[b] + trouble[b + 1]; if (t > worst) { worst = t; weak = [b, b + 1]; } }
  const off = Math.round(avg), lean = hits.length < 4 || Math.abs(off) < 18 ? "Right on the beat" : off < 0 ? `Rushing · ${-off} ms early` : `Dragging · ${off} ms late`;
  const counts = { hit: hits.length, miss: a.notes.length - hits.length, wrong: a.wrongs.length };
  const base = a.range ? a.range[0] : 0, lab = a.bar0 != null ? a.bar0 : base;
  const hasTake = !!(a.take && (a.take.events.length || a.take.audio));
  const html = `<div class="analysis">
      <div class="an-head"><b class="an-lean ${Math.abs(off) < 18 || hits.length < 4 ? "on" : off < 0 ? "early" : "late"}">${lean}</b>
        <span class="an-key"><i class="k-hit"></i>${counts.hit} on time<i class="k-wrong"></i>${counts.wrong} wrong<i class="k-miss"></i>${counts.miss} missed</span></div>
      <div class="an-sheet" id="an-sheet"></div>
      ${hasTake ? `<div class="take" id="take"><span class="take-lbl"><i class="rec-dot"></i>Your take</span>
        <button class="pill-btn" data-tk="mine"><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>Play mine</button>
        <button class="pill-btn" data-tk="written"><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>As written</button>
        <button class="pill-btn" data-tk="ab">Mine, then written</button>
        <button class="pill-btn ghost-pill" data-tk="dl" title="Download"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 19h14"/></svg><span>${a.take.source === "mic" ? "Recording" : "MIDI"}</span></button></div>` : ""}
      <div class="an-btns"><button class="btn ghost" data-r="same">${a.lib ? "Play it again" : "Replay same piece"}</button>${weak && worst > 0 ? `<button class="btn ghost" data-r="bars">Replay bars ${lab + weak[0] + 1}–${lab + weak[1] + 1}</button>` : ""}</div>
    </div>`;
  function init(root) {
    const box = root.querySelector("#an-sheet");
    let view;
    try { view = renderScore(box, a.score, { unit: 30 }); } catch (e) { console.error(e); return; }
    const byEvent = new Map();
    a.notes.forEach(n => n.events.forEach(i => byEvent.set(i + ":" + n.midi, n)));
    const svg = view.svg, NS = "http://www.w3.org/2000/svg";
    // long pieces stay readable: the sheet keeps a real note size and scrolls sideways to the weakest bars
    const fit = box.clientWidth - 12, want = view.width * 0.62;
    if (want > fit + 40) {
      svg.style.width = want + "px"; box.classList.add("an-wide");
      if (weak) requestAnimationFrame(() => { box.scrollLeft = Math.max(0, view.xOf(weak[0] * a.barLen) * 0.62 - 60); });
    }
    let k = 0;
    for (const it of view.items) {
      if (!it.heads) continue;
      for (const h of it.heads) {
        const n = byEvent.get(it.i + ":" + midiOf(h.midiPitch));
        if (!n) { h.el.classList.add("an-tie"); continue; }
        const cls = n.label === "Miss" ? "an-miss" : "an-hit";
        h.el.classList.add(cls);
        h.el.style.animationDelay = (k++ * 22) + "ms";
        if (n.dt != null && Math.abs(n.dt) > 45) {
          const t = document.createElementNS(NS, "text");
          const bx = +h.el.getAttribute("x");
          t.setAttribute("x", n.dt < 0 ? bx - 9 : bx + 15); t.setAttribute("y", h.y - 9);
          t.setAttribute("class", "an-arrow " + (n.dt < 0 ? "early" : "late"));
          t.textContent = n.dt < 0 ? "‹" : "›";
          t.appendChild(Object.assign(document.createElementNS(NS, "title"), { textContent: `${n.dt < 0 ? "Early" : "Late"} by ${Math.abs(Math.round(n.dt))} ms` }));
          h.el.parentNode.appendChild(t);
        }
      }
    }
    // wrong notes: red ghost heads where they were played
    for (const w of a.wrongs) {
      const p = spellMidi(w.midi, a.score.fifths);
      let s = a.score.staves.length > 1 && w.midi < 60 ? 1 : 0;
      const clef = clefAt(a.score, s, w.beat), pos = staffPos(p, clef), y = staffBottom(s) - pos * 5;
      const t = document.createElementNS(NS, "text");
      t.setAttribute("x", view.xOf(w.beat) + 4); t.setAttribute("y", y);
      t.setAttribute("class", "an-wrong"); t.textContent = G.black;
      svg.appendChild(t);
    }
    box.querySelectorAll(".an-hit,.an-miss,.an-wrong").forEach(e => e.classList.add("an-in"));
    if (hasTake) takePlayer(root, box, view, a);
  }
  return { html, init, weak: weak && [base + weak[0], base + weak[1]] };
}

// Playback of the take with a cursor over the marked-up page: the keys you pressed (MIDI) or the recording
// (microphone), the page as written, or one after the other.
function takePlayer(root, box, view, a) {
  const tk = a.take, mspb = tk.mspb, end = a.bars * a.barLen;
  const bar = root.querySelector("#take");
  let blob = null, url = null;
  const cur = document.createElement("div"); cur.className = "take-cursor"; box.appendChild(cur);
  const place = beat => {
    const sr = view.svg.getBoundingClientRect(), br = box.getBoundingClientRect(), sc = sr.width / view.width;
    const x = sr.left - br.left + box.scrollLeft + view.xOf(Math.max(0, Math.min(end, beat))) * sc;
    cur.style.transform = `translateX(${x}px)`;
    cur.classList.toggle("pre", beat < 0);
    if (box.scrollWidth > box.clientWidth + 4 && (x > box.scrollLeft + box.clientWidth * 0.72 || x < box.scrollLeft + 20)) box.scrollLeft = Math.max(0, x - box.clientWidth * 0.3);
  };
  // the recording is decoded into Web Audio: an <audio> element started after a wait is blocked on iPad
  let decoded = null;
  const decode = b => b.arrayBuffer().then(ab => audio.context().decodeAudioData(ab)).then(d => (decoded = d)).catch(() => null);
  if (tk.audio) tk.audio.then(b => { blob = b; if (b) decoded = decode(b); if (!b && !tk.events.length) bar.classList.add("empty"); });
  const btns = bar.querySelectorAll("[data-tk]");
  const label = k => btns.forEach(b => b.classList.toggle("on", b.dataset.tk === k));
  function stopAll() { takeStop && takeStop(); takeStop = null; }
  // each run returns a promise that resolves when it finishes on its own
  function runMine() {
    return new Promise(done => {
      let raf = 0, stopped = false, el = null;
      const fin = () => { if (stopped) return; stopped = true; cancelAnimationFrame(raf); if (el) { el.pause(); } audio.stopFree(); cur.classList.remove("on"); done(); };
      takeStop = fin;
      cur.classList.add("on", "mine"); cur.classList.remove("written");
      if (decoded && !(decoded instanceof Promise)) {
        const c = audio.context(), src = c.createBufferSource(), from = Math.max(0, (-mspb - tk.recOffset) / 1000), t0 = c.currentTime + 0.05;
        src.buffer = decoded; src.connect(audio.buses().master); src.start(t0, from);
        el = { pause: () => { try { src.stop(); } catch (e) {} } };
        src.onended = fin;
        const tickB = () => { const b = ((c.currentTime - t0 + from) * 1000 + tk.recOffset) / mspb; place(b); if (b > end + 0.5) return fin(); raf = requestAnimationFrame(tickB); };
        raf = requestAnimationFrame(tickB);
      } else if (blob) {
        url = url || URL.createObjectURL(blob);
        el = new Audio(url);
        const from = Math.max(0, (-mspb - tk.recOffset) / 1000);
        const go = () => { try { el.currentTime = from; } catch (e) {} el.play().catch(fin); };
        el.addEventListener("loadedmetadata", go, { once: true });
        el.onended = fin;
        const tickA = () => { const b = (el.currentTime * 1000 + tk.recOffset) / mspb; place(b); if (b > end + 0.5) return fin(); raf = requestAnimationFrame(tickA); };
        raf = requestAnimationFrame(tickA);
      } else {
        const c = audio.context(), t0 = c.currentTime + 0.15 + mspb / 1000;   // beat -1 is now
        tk.events.forEach(e => {
          if (!e.on || e.t < -mspb) return;
          const off = tk.events.find(o => !o.on && o.m === e.m && o.t > e.t);
          audio.playNote(e.m, e.v, t0 + e.t / 1000, off ? Math.max(0.08, (off.t - e.t) / 1000) : mspb * 0.45 / 1000);
        });
        const last = Math.max(end * mspb, ...tk.events.map(e => e.t));
        const tickM = () => { const ms = (c.currentTime - t0) * 1000; place(ms / mspb); if (ms > last + 400) return fin(); raf = requestAnimationFrame(tickM); };
        raf = requestAnimationFrame(tickM);
      }
    });
  }
  function runWritten() {
    return new Promise(done => {
      let raf = 0, stopped = false;
      const p = playScore(a.score, a.bpm);
      const fin = () => { if (stopped) return; stopped = true; cancelAnimationFrame(raf); p.stop(); cur.classList.remove("on"); done(); };
      takeStop = fin;
      cur.classList.add("on", "written"); cur.classList.remove("mine");
      const tick = () => { if (p.startPerf == null) { raf = requestAnimationFrame(tick); return; } const b = (performance.now() - p.startPerf) / mspb; place(b); if (b > end + 0.3) return fin(); raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick);
    });
  }
  btns.forEach(b => b.onclick = async () => {
    const k = b.dataset.tk;
    if (k === "dl") {
      const t = (a.lib ? a.lib : "prima-vista-take").replace(/[^\w-]+/g, "-").toLowerCase();
      if (blob) saveBlob(blob, `${t}.${/mp4/.test(blob.type) ? "m4a" : "webm"}`);
      else if (tk.events.length) saveBlob(takeToMidi(tk), `${t}.mid`);
      else toast("Nothing was recorded.");
      sfx.clack(); return;
    }
    const was = b.classList.contains("on");
    takePlayer.run = null;
    stopReplay(); stopAll(); label(null);
    if (was) return;
    audio.context();   // wake the sound inside the tap itself
    if (tk.audio && !blob) blob = await tk.audio;
    if (decoded instanceof Promise) await decoded;
    label(k);
    const runId = (takePlayer.run = Symbol());
    if (k === "mine" || k === "ab") await runMine();
    if (takePlayer.run !== runId) return;
    if (k === "written" || k === "ab") { if (k === "ab") await new Promise(r => setTimeout(r, 500)); if (takePlayer.run !== runId) return; await runWritten(); }
    if (takePlayer.run === runId) label(null);
  });
}

// After the placement climb: where it landed, and the path opening up to it.
function placeResults(r) {
  session = null;
  if (combo) { combo.end(); combo = null; }
  sfx.state.micPlay = false;
  const before = placedIndex();
  if (r.placed && LEVELS.findIndex(l => l.id === r.placed) > before) store.data.placed = r.placed;
  store.data.placeAsked = true;
  store.save();
  const lad = rush.PLACE_LADDER, at = r.rung;
  const startAt = at >= 0 ? (nextLevel(lad[at].id) || lad[at]) : LEVELS[0];
  if (at >= 0 && placedIndex() > before) pendingUnlock = startAt.id;
  modal("m-results", `<p class="eyebrow">Placement</p>
    <h2 class="verdict">${at < 0 ? "From the top" : at >= lad.length - 1 ? "Fluent reader" : "Placed"}</h2>
    <div class="place-ladder big">${lad.map((l, i) => `<i class="${i <= at ? "on" : ""}" style="--i:${i}" title="${esc(l.title)}"></i>`).join("")}</div>
    <div class="nums">${r.lines.map(([v, k]) => `<div><b>${esc(v)}</b><small>${esc(k)}</small></div>`).join("")}</div>
    <p class="res-note">${at < 0 ? "No harm done: the first levels go quickly. Start with Middle C." : `Everything up to <b>${esc(lad[at].title)}</b> is open. Your path starts at <b>${esc(startAt.title)}</b>.`}</p>
    <div class="res-btns"><button class="btn ghost" data-r="again">Try again</button><button class="btn gold" data-r="path">${at < 0 ? "Begin" : "See the path"}</button></div>`, root => {
    root.querySelectorAll(".place-ladder i.on").forEach((e, i) => setTimeout(() => { e.classList.add("lit"); sfx.chime(72 + i % 12); if (i === at) fx.sparksFrom(e, 16); }, 400 + i * 120));
    root.querySelector("[data-close]").onclick = () => { $("m-results").close(); goHome(); };
    root.querySelector('[data-r="again"]').onclick = () => { $("m-results").close(); startPlacement(); };
    root.querySelector('[data-r="path"]').onclick = () => { $("m-results").close(); if (S().input === "mic") mic.stop(); history.length = 0; show(at < 0 ? "home" : "path", { back: true }); };
  });
}
function goHome() { if (S().input === "mic") mic.stop(); history.length = 0; show(pendingUnlock ? "path" : "home", { back: true }); }
$("m-results").addEventListener("cancel", e => { e.preventDefault(); stopReplay(); $("m-results").close(); goHome(); });

/* ---------- settings ---------- */
function openSettings() {
  const s = S();
  const u = window.Baki && Baki.user();
  const range = (id, v) => `<input type="range" id="${id}" min="0" max="1" step="0.01" value="${v}" style="--p:${v * 100}%">`;
  modal("m-settings", `<h2>Settings</h2><p class="sub">Saved on this device${u ? " and in your Baki account" : ""}.</p>
    <div class="rows">
      <div class="row"><div class="lbl">Input<small>${S().input === "midi" ? "MIDI keyboard" : S().input === "mic" ? "Acoustic piano (microphone)" : "Not chosen"}</small></div><button class="btn ghost" id="st-input" style="height:36px;padding:0 16px">Change</button></div>
      ${S().input === "mic" ? `<div class="row"><div class="lbl">Learn your piano<small>${mic.hasProfile() ? "Learned, and it keeps learning each key as you play. Do it again after moving the piano or the microphone." : "Not learned yet. Takes a minute and makes listening more reliable."}</small></div><button class="btn ghost" id="st-learn" style="height:36px;padding:0 16px">${mic.hasProfile() ? "Again" : "Learn"}</button></div>` : ""}
      <div class="row"><div class="lbl">Piano sound<small>Hear the sampled grand when you play MIDI. Always off with the microphone.</small></div><button class="toggle${s.piano ? " on" : ""}" id="st-piano" aria-label="Piano sound"></button></div>
      <div class="row"><div class="lbl">Piano volume</div>${range("st-vol", s.volume)}</div>
      <div class="row"><div class="lbl">Metronome<small>Flow mode</small></div>${range("st-met", s.metronome)}</div>
      <div class="row"><div class="lbl">Count-in<small>Bars of clicks before Flow starts.</small></div><div class="seg" id="st-ci">${[[1, "1 bar"], [2, "2 bars"]].map(([k, n]) => `<button class="${(s.countIn === 2 ? 2 : 1) === k ? "on" : ""}" data-c="${k}">${n}</button>`).join("")}</div></div>
      <div class="row"><div class="lbl">Metronome clicks<small>Soft extra ticks between the beats.</small></div><div class="seg" id="st-sub">${[["beat", "Beats"], ["eighth", "Eighths"], ["triplet", "Triplets"]].map(([k, n]) => `<button class="${(s.subdiv || "beat") === k ? "on" : ""}" data-u="${k}">${n}</button>`).join("")}</div></div>
      <div class="row"><div class="lbl">Fingering<small>Numbers over the notes: only where the hand moves, or on every note.</small></div><div class="seg" id="st-fing">${[["off", "Off"], ["key", "Key notes"], ["all", "Every note"]].map(([k, n]) => `<button class="${(s.fingers || "key") === k ? "on" : ""}" data-f="${k}">${n}</button>`).join("")}</div></div>
      <div class="row"><div class="lbl">Room<small>How much the hall rings after each note.</small></div><div class="seg" id="st-room">${[["dry", "Dry"], ["studio", "Studio"], ["hall", "Hall"], ["cathedral", "Cathedral"]].map(([k, n]) => `<button class="${(s.room || "hall") === k ? "on" : ""}" data-r="${k}">${n}</button>`).join("")}</div></div>
      <div class="row"><div class="lbl">Hall ambience<small>A quiet room tone between pieces. Never while you play.</small></div><button class="toggle${s.ambience ? " on" : ""}" id="st-amb" aria-label="Hall ambience"></button></div>
      <div class="row"><div class="lbl">Accompaniment<small>Soft chords under Flow. Off by default with the microphone.</small></div><div class="seg" id="st-acc2">${[[null, "Auto"], [true, "On"], [false, "Off"]].map(([v, n]) => `<button class="${s.accomp === v ? "on" : ""}" data-a="${v}">${n}</button>`).join("")}</div></div>
      <div class="row"><div class="lbl">Effects<small>Auto lowers detail if your device struggles.</small></div><div class="seg" id="st-q">${[["auto", "Auto"], ["high", "High"], ["low", "Low"]].map(([k, n]) => `<button class="${(s.quality || "auto") === k ? "on" : ""}" data-q="${k}">${n}</button>`).join("")}</div></div>
      <div class="row"><div class="lbl">Adaptive tempo<small>Three stars in Flow or Rhythm speed the next round up by 4 BPM; no stars slow it down.</small></div><button class="toggle${s.adaptive !== false ? " on" : ""}" id="st-adapt" aria-label="Adaptive tempo"></button></div>
      <div class="row"><div class="lbl">Quick hints<small>Show note names sooner when you hesitate.</small></div><button class="toggle${s.labels ? " on" : ""}" id="st-labels" aria-label="Quick hints"></button></div>
      <div class="row"><div class="lbl">Daily goal</div><div class="seg" id="st-goal">${[5, 10, 15, 20, 30].map(g => `<button class="${g === (s.goal || 10) ? "on" : ""}" data-g="${g}">${g} min</button>`).join("")}</div></div>
      <div class="row"><div class="lbl">The tour<small>A minute on reading the staff, Flow and the library.</small></div><button class="btn ghost" id="st-tour" style="height:36px;padding:0 16px">Take the tour</button></div>
      <div class="row"><div class="lbl">Account<small>${u ? "Signed in as " + esc(u.username) + ". Progress syncs automatically." : "Sign in to keep your progress on every device."}</small></div><button class="btn ghost" id="st-acc" style="height:36px;padding:0 16px">${u ? "Account" : "Sign in"}</button></div>
      <div class="row"><div class="lbl">Reset progress<small>Deletes stars, statistics and sessions.</small></div><button class="danger" id="st-reset">Reset…</button></div>
    </div>
    <p class="res-note" style="margin-top:18px;font-size:11.5px;line-height:1.6">Piano: Salamander Grand Piano by Alexander Holm (CC BY 3.0). Music font: Bravura by Steinberg (SIL OFL). Type: Cormorant and Inter (SIL OFL). Library scores: PDMX (Long et al., 2024, CC BY 4.0), public-domain music.</p>`, root => {
    const tog = (id, key, after) => root.querySelector(id).onclick = e => { s[key] = !s[key]; e.currentTarget.classList.toggle("on", s[key]); sfx.lever(s[key]); after && after(); store.save(); };
    tog("#st-amb", "ambience", () => sfx.ambience(s.ambience));
    const segp = (id, attr, fn) => root.querySelectorAll(`${id} [data-${attr}]`).forEach(b => b.onclick = () => {
      root.querySelectorAll(`${id} [data-${attr}]`).forEach(x => x.classList.toggle("on", x === b)); fn(b.dataset[attr]); store.save();
    });
    segp("#st-room", "r", v => { s.room = v; audio.setRoom(v); sfx.roll([60, 64, 67, 72], 0.05, 70); });
    segp("#st-acc2", "a", v => { s.accomp = v === "null" ? null : v === "true"; sfx.clack(); });
    segp("#st-q", "q", v => { s.quality = v; fx.setQuality(v); sfx.clack(); });
    segp("#st-ci", "c", v => { s.countIn = +v; sfx.clack(); });
    segp("#st-sub", "u", v => { s.subdiv = v; const c = audio.context().currentTime + 0.05; audio.click(c, true); (v === "eighth" ? [0.5] : v === "triplet" ? [1 / 3, 2 / 3] : []).forEach(o => audio.click(c + o * 0.6, false, true)); audio.click(c + 0.6, false); });
    segp("#st-fing", "f", v => { s.fingers = v; sfx.clack(); });
    root.querySelector("#st-tour").onclick = () => { $("m-settings").close(); runTour(); };
    tog("#st-piano", "piano", () => { audio.settings.piano = s.piano && S().input !== "mic"; });
    tog("#st-labels", "labels");
    tog("#st-adapt", "adaptive");
    const rng = (id, key, fn) => { const r = root.querySelector(id); r.oninput = () => { s[key] = +r.value; r.style.setProperty("--p", r.value * 100 + "%"); fn(+r.value); }; r.onchange = () => store.save(); };
    rng("#st-vol", "volume", v => audio.setVolume(v));
    rng("#st-met", "metronome", v => { audio.setMetronomeVolume(v); audio.click(audio.context().currentTime + 0.02, true); });
    root.querySelectorAll("[data-g]").forEach(b => b.onclick = () => { s.goal = +b.dataset.g; root.querySelectorAll("[data-g]").forEach(x => x.classList.toggle("on", x === b)); store.save(); renderHome(); });
    root.querySelector("#st-input").onclick = () => { $("m-settings").close(); openSetup(); };
    const lb = root.querySelector("#st-learn");
    if (lb) lb.onclick = () => { $("m-settings").close(); openSetup(); forceLearn = true; $("pick-mic").click(); };
    root.querySelector("#st-acc").onclick = () => { $("m-settings").close(); window.Baki && Baki.open(); };
    root.querySelector("#st-reset").onclick = e => {
      const b = e.currentTarget;
      if (b.dataset.sure) {
        const keep = { ...S() };
        localStorage.removeItem("primavista.v1");
        Object.assign(store.data, { levels: {}, notes: {}, days: {}, sessions: [], last: null, daily: {}, placed: null, tempo: {}, pieces: {}, skills: { ivs: {}, zones: {}, keys: {} },
          stats: { maxCombo: 0, feverMs: 0, feverCount: 0, notesOk: 0, practiceFirst: 0, sessions: 0 },
          cosmetics: { equipped: { hall: "black", paper: "ivory", ink: "gold", trail: "sparks", keys: "lacquer" }, seen: [], known: null } });
        cosmetics.newlyOwned(); applyTheme();
        Object.assign(store.data.settings, keep);
        store.save(); $("m-settings").close(); renderHome(); toast("Progress reset.");
      } else { b.dataset.sure = "1"; b.textContent = "Tap again to confirm"; }
    };
  });
}

/* ---------- the library ---------- */
let libIndex = null, libObs = null;
const libTime = p => p.time || (p.score ? p.score.beats + "/" + p.score.beatType : "");
const libSecLabel = (doc, sec) => sec == null ? "Whole piece" : doc.sections.length === 1 ? "The piece" : `Section ${sec + 1} of ${doc.sections.length}`;
// Stars per section; the whole piece opens once every section has one (a one-section piece is whole already).
function pieceProgress(meta) {
  const rec = store.pieceRec(meta.id), n = meta.sections.length;
  const got = meta.sections.filter((_, i) => (rec.s[i] || 0) > 0).length;
  return { rec, n, got, wholeOpen: DEV || n === 1 || got === n };
}
async function renderLib() {
  const box = $("lib-in");
  if (!libIndex) box.innerHTML = `<p class="empty lib-wait">Opening the library…</p>`;
  try { libIndex = await lib.loadIndex(); } catch (e) { if (!libIndex) box.innerHTML = `<p class="empty">The library needs a connection the first time you open it.</p>`; }
  const mine = await lib.listImports();
  const all = [...mine, ...(libIndex?.pieces || [])];
  const secTot = all.reduce((a, p) => a + p.sections.length, 0), secGot = all.reduce((a, p) => a + pieceProgress(p).got, 0);
  $("lib-total").innerHTML = `${starSvg(true)} ${secGot}<span>/${secTot}</span>`;
  $("lib-total").title = "Sections with a star";
  const card = (p, i) => {
    const pr = pieceProgress(p);
    return `<button class="pc-card${pr.got === pr.n ? " done" : ""}" data-id="${esc(p.id)}" style="--i:${i}">
      <div class="pc-sheet" data-sheet="${esc(p.id)}"></div>
      <b>${esc(p.title)}</b><span>${esc(p.composer || "Composer unknown")}</span>
      <small>${keyLabel(p.key)} · ${libTime(p)} · ${p.bars} bars${p.hands > 1 || p.score?.staves.length > 1 ? " · both hands" : ""}</small>
      <div class="pc-prog" title="${pr.got} of ${pr.n} sections">${p.sections.map((_, k) => `<i class="${(pr.rec.s[k] || 0) ? "on" : ""}"></i>`).join("")}${pr.rec.whole ? `<em>${stars(pr.rec.whole)}</em>` : ""}</div></button>`;
  };
  const shelves = [];
  shelves.push({ name: "Your pieces", sub: mine.length ? "Imported from MusicXML" : "", items: mine, mine: true });
  for (let L = 1; L <= 5; L++) shelves.push({ no: L, name: lib.LEVEL_NAMES[L - 1], sub: ["One hand, simple rhythms", "Melodies with a little more going on", "Both hands together", "Pieces people ask for", "Real concert repertoire"][L - 1], items: (libIndex?.pieces || []).filter(p => p.level === L) });
  box.innerHTML = shelves.map((sh, si) => sh.mine && !sh.items.length
    ? `<section class="shelf" style="--d:0ms"><button class="lib-import-card" id="lib-import2"><b>Bring your own music</b><span>Import a MusicXML file (.mxl or .musicxml) from MuseScore, Sibelius, Finale or IMSLP. It is read here and cut into eight-bar sections${window.Baki && Baki.user() ? ", and kept on your account" : ""}.</span></button></section>`
    : `<section class="shelf" style="--d:${si * 70}ms"><h3 class="sec">${sh.no ? `<em class="shelf-no">${ROMAN[sh.no - 1]}</em>` : ""}${esc(sh.name)} <span class="sec-sub">${esc(sh.sub)}</span></h3>
      <div class="pc-row">${sh.items.map(card).join("")}</div></section>`).join("")
    + `<p class="res-note lib-credit">Scores from PDMX (Long et al., 2024, CC BY 4.0). All music in the library is in the public domain.</p>`;
  const b2 = $("lib-import2"); if (b2) b2.onclick = () => { audio.ui("tap"); $("lib-file").click(); };
  box.querySelectorAll(".pc-card").forEach(c => c.onclick = () => { audio.ui("tap"); openPiece(c.dataset.id); });
  // the first bars of each card are drawn as they scroll into view
  if (libObs) libObs.disconnect();
  libObs = new IntersectionObserver(ents => ents.forEach(en => {
    if (!en.isIntersecting) return;
    const el = en.target; libObs.unobserve(el);
    lib.load(el.dataset.sheet).then(doc => {
      const two = slicePiece(doc.piece, 0, Math.min(doc.bars, 2) - 1);
      renderScore(el, two.score, { unit: 30 }); el.classList.add("in");
    }).catch(() => {});
  }), { rootMargin: "200px" });
  box.querySelectorAll("[data-sheet]").forEach(el => libObs.observe(el));
}
$("open-lib").addEventListener("click", () => { audio.ui("tap"); show("lib"); });
$("lib-import").addEventListener("click", () => { audio.ui("tap"); $("lib-file").click(); });
$("lib-file").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  let res;
  try { res = await lib.readImport(f); } catch (err) { importError(f.name, err); return; }
  previewImport(res);
});
function importError(name, err) {
  modal("m-level", `<p class="eyebrow">Import</p><h2>That one didn't read</h2><p class="sub">${esc(name)}</p>
    <p class="res-note" style="text-align:left">${esc(err.message || String(err))}</p>
    <p class="res-note" style="text-align:left">Prima Vista reads piano music in one or two staves, in a time signature that stays the same, up to 400 bars. Export from MuseScore with File → Export → MusicXML.</p>
    <div class="res-btns"><button class="btn gold" data-close>OK</button></div>`);
  sfx.clack();
}
function previewImport({ doc, warnings }) {
  const u = window.Baki && Baki.user();
  modal("m-level", `<p class="eyebrow">Import · preview</p>
    <input class="imp-title" id="imp-title" value="${esc(doc.title)}" maxlength="80" aria-label="Title">
    <input class="imp-comp" id="imp-comp" value="${esc(doc.composer)}" placeholder="Composer" maxlength="60" aria-label="Composer">
    <p class="sub">${keyLabel(doc.key)} · ${libTime(doc)} · ${doc.bars} bars · ${doc.sections.length} section${doc.sections.length > 1 ? "s" : ""} · ${doc.score.staves.length > 1 ? "both hands" : doc.score.staves[0] + " clef"} · about level ${ROMAN[doc.level - 1]}</p>
    <div class="mini-sheet" id="imp-sheet"></div>
    ${warnings.length ? `<div class="imp-warn"><b>Read with changes</b>${warnings.map(w => `<span>${esc(w)}</span>`).join("")}</div>` : ""}
    <p class="res-note">Saved on this device${u ? " and on your account" : ". Sign in to keep it on every device"}.</p>
    <div class="res-btns"><button class="btn ghost" data-close>Cancel</button><button class="btn gold" id="imp-save">Save to library</button></div>`, root => {
    try { renderScore(root.querySelector("#imp-sheet"), slicePiece(lib.build(doc.score), 0, Math.min(doc.bars, 4) - 1).score, { unit: 30 }); } catch (e) { console.error(e); }
    root.querySelector("#imp-save").onclick = async ev => {
      ev.currentTarget.disabled = true;
      doc.title = root.querySelector("#imp-title").value.trim() || doc.title;
      doc.composer = root.querySelector("#imp-comp").value.trim();
      let where;
      try { where = await lib.saveImport(doc); } catch (e) { toast("Could not save here: " + (e.message || e)); ev.currentTarget.disabled = false; return; }
      $("m-level").close();
      sfx.chime(84); sfx.flourish && sfx.flourish();
      toast(where === "cloud" ? "Saved to your library and your account." : where === "too-big" ? "Saved on this device. Your imports are too large to keep on the account." : where === "error" ? "Saved on this device. The account didn't answer; it will try again." : "Saved to your library on this device.");
      if (current?.id === "s-lib") await renderLib(); else show("lib");
      const c = document.querySelector(`.pc-card[data-id="${doc.id}"]`);
      if (c) { c.scrollIntoView({ block: "center", behavior: "smooth" }); c.classList.add("fresh"); setTimeout(() => fx.sparksFrom(c, 18), 300); }
    };
  });
}
async function openPiece(id) {
  let doc;
  try { doc = await lib.load(id); } catch (e) { toast(e.message || "Could not open the piece."); return; }
  const pr = pieceProgress(doc), rec = pr.rec, sugg = doc.bpm || 80;
  const lo = Math.round(sugg * 0.4), hi = Math.round(sugg * 1.6);
  let bpm = Math.max(lo, Math.min(hi, rec.bpm || sugg)), mode = S().libMode || "flow", loop = !!S().libLoop;
  const two = doc.score.staves.length > 1;
  let hand = two && S().libHand != null ? S().libHand : null;      // null = both, 0 = right (treble), 1 = left (bass)
  const chips = k => { const h = rec.h || {}; return two ? `<span class="hand-chips">${[["R", 0], ["L", 1]].map(([n, i]) => `<em class="${h[k + ":" + i] ? "got" : ""}" title="${i ? "Left" : "Right"} hand alone">${n}</em>`).join("")}</span>` : ""; };
  const due = k => { const x = store.reviewOf(doc.id, k); return x && x.due <= Date.now() ? `<span class="rev-badge">refresh</span>` : ""; };
  const row = k => {
    const [a, b] = doc.sections[k], st = rec.s[k] || 0;
    return `<button class="mode-row sec-row${st ? " got" : ""}" data-sec="${k}" style="--i:${k}"><i class="tier-num">${k + 1}</i><b>${doc.sections.length === 1 ? "The piece" : "Section " + (k + 1)}<small>bars ${a + 1}–${b + 1} ${due(k)}</small></b>${chips(k)}<span class="stars" style="display:inline-flex">${stars(st)}</span><span class="go">→</span></button>`;
  };
  const whole = doc.sections.length > 1 ? `<button class="mode-row sec-row whole${pr.wholeOpen ? "" : " locked"}" data-sec="whole"${pr.wholeOpen ? "" : " disabled"}><i class="tier-num">${pr.wholeOpen ? "∞" : "🔒"}</i><b>Whole piece<small>${pr.wholeOpen ? `all ${doc.bars} bars` : `a star in every section opens it · ${pr.got} of ${pr.n}`}</small></b><span class="stars" style="display:inline-flex">${stars(rec.whole || 0)}</span><span class="go">${pr.wholeOpen ? "→" : ""}</span></button>` : "";
  const pct = () => Math.round(bpm / sugg * 100);
  modal("m-level", `<p class="eyebrow">${doc.imported ? "Your pieces" : `Level ${ROMAN[doc.level - 1]} · ${lib.LEVEL_NAMES[doc.level - 1]}`}</p>
    <h2>${esc(doc.title)}</h2><p class="sub">${esc(doc.composer || "Composer unknown")} · ${keyLabel(doc.key)} · ${libTime(doc)} · ${doc.bars} bars</p>
    <div class="mini-sheet" id="pc-sheet"></div>
    <div class="pc-ctl">
      <div class="seg" data-pm>${[["flow", "Flow"], ["practice", "Practice"]].map(([k, n]) => `<button class="${mode === k ? "on" : ""}" data-v="${k}">${n}</button>`).join("")}</div>
      ${two ? `<div class="seg pc-hand" data-hand>${[["b", "Both hands"], [0, "Right"], [1, "Left"]].map(([k, n]) => `<button class="${String(hand ?? "b") === String(k) ? "on" : ""}" data-v="${k}">${n}</button>`).join("")}</div>
      <button class="acc-toggle pc-other${S().otherHand !== false ? " on" : ""}" data-oh${hand == null ? " hidden" : ""}><span class="lever"><i></i></span><span><b>Other hand plays along</b><small>Quietly, in time · the notes stay greyed</small></span></button>` : ""}
      <label class="pc-tempo"><span>Tempo <b id="pc-bpm">${bpm}</b> BPM <small id="pc-pct">${pct()}%</small></span><input type="range" id="pc-rng" min="${lo}" max="${hi}" step="1" value="${bpm}" style="--p:${(bpm - lo) / (hi - lo) * 100}%"></label>
      <button class="acc-toggle pc-loop${loop ? " on" : ""}" data-loop${mode === "practice" ? " hidden" : ""}><span class="lever"><i></i></span><span><b>Loop</b><small>Round and round until you stop</small></span></button>
    </div>
    <div class="mode-rows pc-secs">${doc.sections.map((_, k) => row(k)).join("")}${whole}</div>
    ${doc.imported ? `<div class="pc-del"><button class="danger" data-del>Delete this piece…</button></div>` : `<p class="res-note">Score: PDMX · CC BY 4.0 · public domain</p>`}`, root => {
    try { renderScore(root.querySelector("#pc-sheet"), slicePiece(doc.piece, 0, Math.min(doc.bars, 4) - 1).score, { unit: 30 }); } catch (e) { console.error(e); }
    root.querySelectorAll("[data-pm] button").forEach(b => b.onclick = () => {
      mode = b.dataset.v; S().libMode = mode; store.save(false); sfx.clack();
      root.querySelectorAll("[data-pm] button").forEach(x => x.classList.toggle("on", x === b));
      root.querySelector("[data-loop]").hidden = mode === "practice";
    });
    root.querySelectorAll("[data-hand] button").forEach(b => b.onclick = () => {
      hand = b.dataset.v === "b" ? null : +b.dataset.v; S().libHand = hand; store.save(false); sfx.clack();
      root.querySelectorAll("[data-hand] button").forEach(x => x.classList.toggle("on", x === b));
      root.querySelector("[data-oh]").hidden = hand == null;
      root.querySelector("#pc-sheet").classList.toggle("hand-r", hand === 0); root.querySelector("#pc-sheet").classList.toggle("hand-l", hand === 1);
    });
    const oh = root.querySelector("[data-oh]");
    if (oh) oh.onclick = ev => { const on = S().otherHand === false; S().otherHand = on; store.save(false); ev.currentTarget.classList.toggle("on", on); sfx.lever(on); };
    root.querySelector("#pc-sheet").classList.toggle("hand-r", hand === 0); root.querySelector("#pc-sheet").classList.toggle("hand-l", hand === 1);
    const rng = root.querySelector("#pc-rng");
    rng.oninput = () => {
      bpm = +rng.value; rng.style.setProperty("--p", (bpm - lo) / (hi - lo) * 100 + "%");
      root.querySelector("#pc-bpm").textContent = bpm; root.querySelector("#pc-pct").textContent = pct() + "%";
    };
    rng.onchange = () => { const p = store.data.pieces[doc.id] || (store.data.pieces[doc.id] = { s: {}, whole: 0 }); p.bpm = bpm; store.save(); audio.click(audio.context().currentTime + 0.02, true); };
    root.querySelector("[data-loop]").onclick = ev => { loop = !loop; S().libLoop = loop; store.save(false); ev.currentTarget.classList.toggle("on", loop); sfx.lever(loop); };
    root.querySelectorAll("[data-sec]").forEach(b => b.onclick = () => {
      if (b.disabled) return;
      $("m-level").close();
      startPiece(doc, b.dataset.sec === "whole" ? null : +b.dataset.sec, mode, bpm, loop, b, hand);
    });
    const del = root.querySelector("[data-del]");
    if (del) del.onclick = async () => {
      if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = "Tap again to delete"; return; }
      await lib.deleteImport(doc.id).catch(() => {});
      delete store.data.pieces[doc.id]; store.save();
      $("m-level").close(); toast("Deleted."); renderLib();
    };
  });
}
// A library piece played through the normal modes, as a level of its own that never touches the path.
function startPiece(doc, sec, mode, bpm, loop, fromEl, hand = null) {
  const pc = lib.section(doc, sec);
  const notes = pc.score.events.filter(e => !e.rest && e.pitches.length);
  const ms = notes.flatMap(e => e.pitches.map(midiOf));
  const minDur = Math.min(...notes.map(e => e.dur));
  const lv = { id: "lib:" + doc.id, title: doc.title, sub: doc.composer, free: true, lib: true, keys: [doc.key], staves: pc.score.staves, range: {},
    bpm: doc.bpm || 80, rhythm: minDur < 0.5 - 1e-3 ? "s" : minDur < 1 - 1e-3 ? "e" : "q", chords: notes.some(e => e.pitches.length > 1),
    midiRange: [Math.min(...ms), Math.max(...ms)] };
  if (hand != null && pc.score.staves.length < 2) hand = null;
  startSession(lv, mode, fromEl, { piece: pc, bpm, loop: mode === "flow" && loop, hand,
    lib: { id: doc.id, sec, title: doc.title, hand, label: libSecLabel(doc, sec) + (hand == null ? "" : hand === 0 ? " · right hand" : " · left hand"), bar0: sec == null ? 0 : doc.sections[sec][0] } });
}

/* ---------- pieces to refresh ---------- */
// Library sections whose review day has come: up to three on the home screen, one tap to play.
async function renderRefresh() {
  const box = $("refresh"); if (!box) return;
  const due = store.dueReviews();
  if (!due.length) { box.hidden = true; box.innerHTML = ""; return; }
  let idx = null; try { idx = await lib.loadIndex(); } catch (e) {}
  const name = d => d.title !== d.id ? d.title : idx?.pieces.find(p => p.id === d.id)?.title || "Your piece";
  const secOf = (d) => { const p = idx?.pieces.find(x => x.id === d.id); return d.sec == null ? "whole piece" : p && p.sections.length === 1 ? "the piece" : "section " + (d.sec + 1); };
  const days = d => { const n = Math.floor((Date.now() - d.due) / 864e5); return n <= 0 ? "today" : n === 1 ? "since yesterday" : n + " days"; };
  box.hidden = false;
  box.innerHTML = `<h3 class="sec">Pieces to refresh <span class="sec-sub">Play them again before they fade</span></h3>
    <div class="ref-row">${due.slice(0, 3).map((d, k) => `<button class="ref-card" data-id="${esc(d.id)}" data-sec="${d.sec ?? "w"}" style="--i:${k}"><i class="ref-ic">↻</i><span><b>${esc(name(d))}</b><small>${secOf(d)} · due ${days(d)}</small></span><em>${"●".repeat(Math.min(6, d.n + 1))}<u>${"●".repeat(Math.max(0, 5 - d.n))}</u></em></button>`).join("")}</div>
    ${due.length > 3 ? `<p class="ref-more">and ${due.length - 3} more in the library</p>` : ""}`;
  box.querySelectorAll(".ref-card").forEach(b => b.onclick = async () => {
    audio.ui("tap");
    let doc; try { doc = await lib.load(b.dataset.id); } catch (e) { toast(e.message || "Could not open the piece."); return; }
    const sec = b.dataset.sec === "w" ? null : +b.dataset.sec, rec = store.pieceRec(doc.id);
    startPiece(doc, sec, S().libMode || "flow", rec.bpm || doc.bpm || 80, false, b);
  });
}

/* ---------- the weekly exam ---------- */
const MARK_CLS = { Distinction: "dist", Merit: "merit", Pass: "pass", "Not yet": "notyet" };
const sealSvg = (txt, sub, cls) => {
  const pts = Array.from({ length: 36 }, (_, k) => { const a = k / 36 * Math.PI * 2, r = 47 + (k % 2 ? 2.6 : -0.6) + Math.sin(k * 1.7) * 1.2; return `${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`; }).join(" ");
  return `<div class="seal ${cls}"><svg viewBox="0 0 100 100"><defs><radialGradient id="sealhl" cx=".38" cy=".32" r=".72"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></radialGradient></defs><polygon class="wax" points="${pts}"/><polygon points="${pts}" fill="url(#sealhl)"/><circle class="rim" cx="50" cy="50" r="38"/><circle class="rim2" cx="50" cy="50" r="33"/></svg><b>${txt}</b><small>${sub}</small></div>`;
};
function examGraph(list) {
  if (!list.length) return `<p class="empty">Your first result will start the graph.</p>`;
  const L = list.slice(-12), W = 320, H = 120, x = k => 22 + (L.length === 1 ? (W - 44) / 2 : k * (W - 44) / (L.length - 1)), lo = Math.min(40, ...L.map(e => e.total)), y = v => H - 18 - (v - lo) / (100 - lo) * (H - 34);
  const lines = [[60, "Pass"], [75, "Merit"], [90, "Dist."]].map(([v, n]) => `<line x1="14" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" class="g-th"/><text x="${W - 8}" y="${y(v) - 3}" class="g-tl">${n}</text>`).join("");
  const path = L.map((e, k) => `${k ? "L" : "M"}${x(k).toFixed(1)} ${y(e.total).toFixed(1)}`).join(" ");
  return `<svg class="exam-graph" viewBox="0 0 ${W} ${H}">${lines}<path class="g-line" d="${path}" pathLength="100"/>${L.map((e, k) => `<g class="g-pt ${MARK_CLS[e.mark]}" style="--i:${k}"><circle cx="${x(k)}" cy="${y(e.total)}" r="5"/><text x="${x(k)}" y="${y(e.total) - 9}">${e.total}</text><text class="g-gr" x="${x(k)}" y="${H - 3}">G${e.grade}</text></g>`).join("")}</svg>`;
}
function renderExamCard() {
  const c = $("open-exam"); if (!c) return;
  const l = exam.last(), wait = exam.waitMs(DEV);
  $("exam-title").textContent = wait ? `Next exam in ${Math.ceil(wait / 864e5)} day${Math.ceil(wait / 864e5) > 1 ? "s" : ""}` : l ? "A new exam is open" : "Ten minutes, once a week";
  $("exam-sub").textContent = l ? `Last: Grade ${l.grade} · ${l.total} · ${l.mark}` : "Notes, three short pieces and rhythm, at a grade you choose.";
  $("exam-mini").innerHTML = l ? sealSvg(l.grade, "", MARK_CLS[l.mark]) : sealSvg("?", "", "blank");
  c.classList.toggle("open", !wait);
}
function chapterReached() { const lv = currentLevel(); return lv.ci + 1; }
function openExam() {
  const wait = exam.waitMs(DEV), list = exam.list();
  let g = exam.suggest(chapterReached());
  const desc = () => { const G = exam.GRADES[g - 1]; return `<b>Grade ${g} · ${esc(G.title)}</b><small>${esc(G.sub)} · reads like the end of chapter ${g}</small>`; };
  modal("m-level", `<p class="eyebrow">Weekly exam</p><h2>Sight-reading exam</h2>
    <p class="sub">About ten minutes. Five parts in a row, each read once. Our own grades, one per chapter of the path.</p>
    <div class="grade-pick" id="ex-grades">${exam.GRADES.map(G => `<button class="${G.n === g ? "on" : ""}${list.some(e => e.grade === G.n && e.total >= 60) ? " passed" : ""}" data-g="${G.n}" style="--i:${G.n}">${G.n}</button>`).join("")}</div>
    <div class="grade-desc" id="ex-desc">${desc()}</div>
    <ol class="exam-plan">${["Note Rush · 60 s", "Piece one · four bars", "Piece two · four bars", "Piece three · four bars", "Rhythm line"].map((t, k) => `<li style="--i:${k}"><i>${k + 1}</i>${t}<em>${exam.weights[k]}%</em></li>`).join("")}</ol>
    <h3 class="st-h">Your results</h3>${examGraph(list)}
    <div class="res-btns"><button class="btn ghost" data-close>Not now</button><button class="btn gold" id="ex-go"${wait ? " disabled" : ""}>${wait ? `Opens in ${Math.ceil(wait / 864e5)} day${Math.ceil(wait / 864e5) > 1 ? "s" : ""}` : "Begin the exam"}</button></div>`, root => {
    root.querySelectorAll("[data-g]").forEach(b => b.onclick = () => {
      g = +b.dataset.g; sfx.clack(); audio.click(audio.context().currentTime + 0.01, g === 1);
      root.querySelectorAll("[data-g]").forEach(x => x.classList.toggle("on", x === b));
      const d = root.querySelector("#ex-desc"); d.innerHTML = desc(); d.classList.remove("swap"); void d.offsetWidth; d.classList.add("swap");
    });
    const go = root.querySelector("#ex-go");
    go.onclick = () => { if (go.disabled) return; $("m-level").close(); sfx.whoosh(); examStep({ grade: g, parts: exam.parts(g), scores: [], i: 0 }, go); };
  });
}
function examStep(st, fromEl) {
  const p = st.parts[st.i];
  modal("m-level", `<p class="eyebrow">Grade ${st.grade} exam · part ${st.i + 1} of ${st.parts.length}</p>
    <div class="exam-steps">${st.parts.map((_, k) => `<i class="${k < st.i ? "done" : k === st.i ? "on" : ""}">${k < st.i ? st.scores[k] : k + 1}</i>`).join("")}</div>
    <h2>${p.name}</h2><p class="sub">${p.sub}</p>
    <div class="res-btns"><button class="btn ghost" data-quit>Stop the exam</button><button class="btn gold" data-go>${st.i ? "Next part" : "Begin"}</button></div>`, root => {
    root.querySelector("[data-quit]").onclick = () => { $("m-level").close(); if (current?.id === "s-play") { stopSession(); goHome(); } toast("Exam stopped. It stays open until you finish one."); };
    root.querySelector("[data-go]").onclick = e => { $("m-level").close(); startSession(p.level, p.mode, st.i ? null : fromEl, { ...p.opts, exam: st }); };
  });
}
function examNext(st, r) {
  session = null;
  if (combo) { combo.end(); combo = null; }
  sfx.state.micPlay = false;
  st.scores[st.i] = exam.partScore(st.parts[st.i].kind, r);
  st.i++;
  if (st.i < st.parts.length) { sfx.chime(76 + st.i); examStep(st); return; }
  const e = exam.record(st.grade, st.scores), cls = MARK_CLS[e.mark], list = exam.list();
  const best = list.filter(x => x.grade === e.grade).reduce((a, x) => Math.max(a, x.total), 0);
  modal("m-results", `<div class="exam-res"><p class="eyebrow">Weekly exam · Grade ${e.grade}</p>
    <div class="seal-wrap">${sealSvg(e.total, "Grade " + e.grade, cls)}</div>
    <h2 class="exam-mark ${cls}">${e.mark}</h2>
    <p class="sub">${e.total >= 60 ? (best === e.total && list.filter(x => x.grade === e.grade).length > 1 ? "Your best at this grade." : "Passed.") : "Sixty passes. Another go next week."} Next exam ${new Date(e.t + exam.WEEK).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })}.</p>
    <div class="exam-parts">${st.parts.map((p, k) => `<div style="--i:${k}"><span>${p.name}</span><i><u style="--w:${st.scores[k]}%"></u></i><b>${st.scores[k]}</b></div>`).join("")}</div>
    ${examGraph(list)}
    <div class="res-btns"><button class="btn gold" data-home>Home</button></div></div>`, root => {
    const seal = root.querySelector(".seal");
    setTimeout(() => { sfx.thunk(); fx.shake(root.querySelector(".exam-res"), 3, 140, 2); }, 620);
    setTimeout(() => { if (e.total >= 60) { fx.sparksFrom(seal, e.total >= 90 ? 40 : 24); sfx.flourish(); if (e.total >= 75) sfx.applause(e.total >= 90 ? 3 : 2); } }, 900);
    root.querySelector("[data-home]").onclick = () => { $("m-results").close(); goHome(); };
  });
}

/* ---------- the tour ---------- */
function runTour(after) {
  S().toured = true; store.save(false);
  const go = () => { audio.context(); audio.preload(60, 67); tour.run(() => { renderHome(); after && setTimeout(after, 400); }); };
  if (current?.id !== "s-home") { history.length = 0; show("home"); setTimeout(go, 500); } else go();
}
$("open-exam")?.addEventListener("click", () => { audio.ui("tap"); openExam(); });
// The note guide: every note with its name, its sound and its key
$("open-guide")?.addEventListener("click", () => {
  audio.ui("open");
  modal("m-guide", guide.HTML, root => { const stop = guide.mount(root); d0.addEventListener("close", stop, { once: true }); });
});
const d0 = $("m-guide");

/* ---------- free practice ---------- */
const free = { clef: "Treble", key: "C", range: "Staff only", content: "Single notes", accidentals: false, rhythm: "Simple", bpm: 70 };
function openFree() {
  try { Object.assign(free, JSON.parse(localStorage.getItem("primavista.free") || "{}")); } catch (e) {}
  const seg = (k, opts) => `<div class="seg" data-k="${k}">${opts.map(o => `<button class="${free[k] === o ? "on" : ""}" data-v="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
  modal("m-free", `<h2>Free practice</h2><p class="sub">Shape the music yourself. No stars, all statistics.</p>
    <div class="mini-sheet" id="fr-sheet"></div>
    <div class="free-grid">
      <div class="f"><span>Clef</span>${seg("clef", ["Treble", "Bass", "Grand staff"])}</div>
      <div class="f"><span>Key</span>${seg("key", ["C", "G", "F", "D", "B♭", "A", "E♭", "E", "A♭", "Am", "Em", "Dm", "Gm", "Mixed keys"])}</div>
      <div class="f"><span>Range</span>${seg("range", Object.keys(FREE_RANGES))}</div>
      <div class="f"><span>Content</span>${seg("content", ["Single notes", "Intervals", "Triads"])}</div>
      <div class="f"><span>Rhythm (Flow and Practice)</span>${seg("rhythm", ["Simple", "Eighths", "Dotted & rests", "Triplets", "Sixteenths", "Six-eight"])}</div>
      <div class="f"><span>Look-ahead (Flow)</span><div class="seg" data-la>${[["off", "Off"], ["beat", "1 beat"], ["bar", "1 bar"]].map(([k, n]) => `<button class="${(S().lookahead || "off") === k ? "on" : ""}" data-v="${k}">${n}</button>`).join("")}</div></div>
      <div class="row" style="padding:0;border:0"><div class="lbl">Extra accidentals</div><button class="toggle${free.accidentals ? " on" : ""}" id="fr-acc" aria-label="Accidentals"></button></div>
      <div class="row" style="padding:0;border:0"><div class="lbl">Tempo <small id="fr-bpm-v">${free.bpm} BPM</small></div><input type="range" id="fr-bpm" min="40" max="140" step="2" value="${free.bpm}" style="--p:${(free.bpm - 40)}%"></div>
    </div>
    <div class="mode-rows">${["rush", "flow", "practice"].map(m => `<button class="mode-row" data-m="${m}"><b>${MODE_NAMES[m]}</b><span class="go">→</span></button>`).join("")}</div>`, root => {
    const lv = () => freeLevel({ ...free, clef: free.clef === "Grand staff" ? "Grand" : free.clef });
    const redraw = () => { try { localStorage.setItem("primavista.free", JSON.stringify(free)); } catch (e) {} miniSheet(root.querySelector("#fr-sheet"), lv(), 2); };
    root.querySelectorAll(".seg[data-k]").forEach(sg => sg.querySelectorAll("button").forEach(b => b.onclick = () => {
      free[sg.dataset.k] = b.dataset.v; sg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); audio.ui("tap"); redraw();
    }));
    root.querySelectorAll("[data-la] button").forEach(b => b.onclick = () => {
      S().lookahead = b.dataset.v; store.save(false); audio.ui("tap");
      root.querySelectorAll("[data-la] button").forEach(x => x.classList.toggle("on", x === b));
    });
    root.querySelector("#fr-acc").onclick = e => { free.accidentals = !free.accidentals; e.currentTarget.classList.toggle("on", free.accidentals); redraw(); };
    const bpm = root.querySelector("#fr-bpm");
    bpm.oninput = () => { free.bpm = +bpm.value; bpm.style.setProperty("--p", (free.bpm - 40) + "%"); root.querySelector("#fr-bpm-v").textContent = free.bpm + " BPM"; };
    bpm.onchange = redraw;
    root.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { $("m-free").close(); startSession(lv(), b.dataset.m); });
    redraw();
  });
}

/* ---------- statistics ---------- */
function openStats() {
  const d = store.data;
  const notes = Object.entries(d.notes).map(([m, n]) => ({ m: +m, ...n })).filter(n => n.n > 0);
  const totN = notes.reduce((a, n) => a + n.n, 0), totOk = notes.reduce((a, n) => a + n.ok, 0);
  const totMs = Object.values(d.days).reduce((a, x) => a + (x.ms || 0), 0);
  const timed = notes.filter(n => n.tc), avgMs = timed.length ? timed.reduce((a, n) => a + n.ms, 0) / timed.reduce((a, n) => a + n.tc, 0) : 0;

  // 30 days of minutes
  const days = Array.from({ length: 30 }, (_, i) => { const k = store.dayKey(29 - i); return { k, min: (d.days[k]?.ms || 0) / 60000 }; });
  const maxMin = Math.max(S().goal || 10, ...days.map(x => x.min));
  const CW = 600, CH = 150, bw = CW / 30;
  const chart = `<svg class="chart" viewBox="0 0 ${CW} ${CH + 18}" preserveAspectRatio="none">
    ${[0.5, 1].map(f => `<line class="gl" x1="0" x2="${CW}" y1="${CH - CH * f * 0.92}" y2="${CH - CH * f * 0.92}"/>`).join("")}
    ${days.map((x, i) => { const h = Math.max(x.min > 0 ? 3 : 1, x.min / maxMin * CH * 0.92); return `<rect class="barr${i === 29 ? " today" : ""}" x="${i * bw + 2}" y="${CH - h}" width="${bw - 4}" height="${h}" rx="2" opacity="${x.min > 0 ? 1 : 0.25}"><title>${x.k}: ${Math.round(x.min)} min</title></rect>`; }).join("")}
    <text class="axis" x="0" y="${CH + 14}">30 days ago</text><text class="axis" x="${CW}" y="${CH + 14}" text-anchor="end">Today</text></svg>`;

  // heat keyboard: C2 to C7
  const lo = 36, hi = 96;
  const whites = []; for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
  const W = 16, H = 90, byM = Object.fromEntries(notes.map(n => [n.m, n]));
  const mix = t => { const a = [216, 96, 82], b = [232, 196, 120]; t = Math.max(0, Math.min(1, t)); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`; };
  const colour = (m, how) => {
    const n = byM[m]; if (!n) return null;
    if (how === "speed") return n.tc ? mix((3000 - n.ms / n.tc) / 2200) : null;
    const recent = n.r.length ? n.r.filter(x => x >= 0).length / n.r.length : n.ok / n.n;
    return mix((recent - 0.55) / 0.45);
  };
  const tip = (m, how) => midiName(m) + (byM[m] ? how === "speed" ? (byM[m].tc ? `: ${(byM[m].ms / byM[m].tc / 1000).toFixed(2)} s on average` : "") : `: ${byM[m].ok}/${byM[m].n} right` : "");
  const heatSvg = how => {
    let h = `<svg class="heat" viewBox="0 0 ${whites.length * W} ${H + 14}">`;
    whites.forEach((m, i) => { const c = colour(m, how); h += `<rect x="${i * W + .5}" y="0" width="${W - 1}" height="${H}" rx="2" fill="${c || "#2a262d"}" stroke="#0c0a0e"><title>${tip(m, how)}</title></rect>`; if (m % 12 === 0) h += `<text class="axis" x="${i * W + W / 2}" y="${H + 11}" text-anchor="middle" style="font:8px Inter;fill:#6e665b">C${m / 12 - 1}</text>`; });
    whites.forEach((m, i) => { if (m + 1 <= hi && isBlack(m + 1)) { const c = colour(m + 1, how); h += `<rect x="${(i + 1) * W - 5}" y="0" width="10" height="${H * 0.6}" rx="1.5" fill="${c || "#141216"}" stroke="#0c0a0e"><title>${tip(m + 1, how)}</title></rect>`; } });
    return h + "</svg>";
  };
  const legend = how => how === "speed"
    ? `<span><i style="background:rgb(216,96,82)"></i>3 s or more</span><span><i style="background:rgb(232,196,120)"></i>Under a second</span><span><i style="background:#2a262d"></i>Not timed yet</span>`
    : `<span><i style="background:rgb(216,96,82)"></i>Often missed</span><span><i style="background:rgb(232,196,120)"></i>Reliable</span><span><i style="background:#2a262d"></i>Not played yet</span>`;
  let heatHow = S().heatHow || "acc";
  const heat = heatSvg(heatHow);
  // weak spots: intervals, places on the staff and keys that go wrong or slow; new pieces lean towards them
  const sk = d.skills || {}, spots = [];
  const look = (kind, name) => Object.entries(sk[kind] || {}).forEach(([k, n]) => {
    if (!n.r || n.r.length < 6) return;
    const acc = n.r.filter(x => x >= 0).length / n.r.length, sp = n.tc ? n.ms / n.tc : 0;
    const bad = (0.95 - acc) * 4 + Math.max(0, sp - 1500) / 1500;
    if (bad > 0.12) spots.push({ name: name(k), acc, sp, bad, kind });
  });
  look("ivs", k => store.IV_NAMES[k] || k); look("zones", k => store.ZONE_NAMES[k] || k); look("keys", k => keyLabel(k));
  spots.sort((a, b) => b.bad - a.bad);
  const spotHtml = spots.slice(0, 6).map((x, i) => `<div class="spot" style="--i:${i}"><i class="spot-k">${{ ivs: "Interval", zones: "Staff", keys: "Key" }[x.kind]}</i><b>${esc(x.name)}</b><span>${Math.round(x.acc * 100)}% right${x.sp ? ` · ${(x.sp / 1000).toFixed(1)} s` : ""}</span><em style="--w:${Math.min(100, x.bad * 80)}%"></em></div>`).join("");

  const weakest = notes.filter(n => n.n >= 3).map(n => ({ ...n, acc: n.r.filter(x => x >= 0).length / n.r.length, avg: n.tc ? n.ms / n.tc : 0 }))
    .filter(n => n.acc < 0.95 || n.avg > 1800).sort((a, b) => a.acc - b.acc || b.avg - a.avg).slice(0, 6);
  const fmtDate = t => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + ", " + new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const sess = d.sessions.slice(0, 12).map(s => `<div><span><b>${esc(s.title || s.level)}</b><small>${MODE_NAMES[s.mode]}</small></span><span>${Math.round((SCORED(s.mode) ? s.score : s.accuracy) * 100)}%${s.avgMs ? " · " + (s.avgMs / 1000).toFixed(2) + " s" : ""}</span><span><small>${fmtDate(s.t)}</small></span><span class="stars">${stars(s.stars)}</span></div>`).join("");

  modal("m-stats", `<p class="eyebrow">Statistics</p><h2>Your progress</h2>
    <div class="st-top">
      <div><b>${Math.round(totMs / 60000)}</b><small>Minutes</small></div>
      <div><b>${totN ? Math.round(totOk / totN * 100) + "%" : "–"}</b><small>Accuracy</small></div>
      <div><b>${avgMs ? (avgMs / 1000).toFixed(2) + "s" : "–"}</b><small>Avg. to find a note</small></div>
      <div><b>${store.countStars()}<span style="font-size:18px;color:var(--mute)">/${LEVELS.length * 3}</span></b><small>Stars</small></div>
      <div><b>${d.stats.maxCombo}</b><small>Best combo</small></div>
      <div><b>${fmtFever(d.stats.feverMs)}</b><small>Time in Fever</small></div>
      <div><b>${d.stats.feverCount}</b><small>Fevers reached</small></div>
      <div><b>${cosmetics.ownedAll().length}<span style="font-size:18px;color:var(--mute)">/${cosmetics.ITEMS.length}</span></b><small>Dressing room</small></div>
    </div>
    <h3 class="st-h">Practice time<span>minutes per day · ${store.streak()} day streak</span></h3>${chart}
    <h3 class="st-h">Every note<span id="heat-sub">${heatHow === "speed" ? "how fast you find each one" : "recent accuracy, from rose to gold"}</span><div class="seg heat-seg" id="heat-how"><button class="${heatHow === "acc" ? "on" : ""}" data-h="acc">Accuracy</button><button class="${heatHow === "speed" ? "on" : ""}" data-h="speed">Speed</button></div></h3>${totN ? `<div id="heat-box">${heat}</div><div class="legend" id="heat-leg">${legend(heatHow)}</div>` : `<p class="empty">Play a round and your notes will light up here.</p>`}
    <h3 class="st-h">Weak spots<span>new pieces lean towards these until they settle</span></h3>${spotHtml ? `<div class="spots">${spotHtml}</div>` : `<p class="empty">Nothing stands out yet. After a few rounds the intervals, staff areas and keys that trip you up show here.</p>`}
    ${weakest.length ? `<h3 class="st-h">Notes to work on</h3><div class="weak" style="justify-content:flex-start">${weakest.map(n => `<span class="chip">${midiName(n.m)} · ${Math.round(n.acc * 100)}%${n.avg ? " · " + (n.avg / 1000).toFixed(1) + " s" : ""}</span>`).join("")}</div>` : ""}
    <h3 class="st-h">Recent sessions</h3>${sess ? `<div class="sess">${sess}</div>` : `<p class="empty">No sessions yet.</p>`}`, root => {
    root.querySelectorAll(".st-top b").forEach(b => {
      const t = b.firstChild; if (!t || t.nodeType !== 3) return;
      const m = t.textContent.match(/^(\d+)(%?)$/); if (!m) return;
      const span = document.createElement("span"); b.replaceChild(span, t);
      fx.countUp(span, +m[1], 700, v => Math.round(v).toLocaleString("en") + m[2]);
    });
    root.querySelectorAll(".chart .barr").forEach((r, i) => { r.style.animationDelay = i * 18 + "ms"; r.classList.add("grow"); });
    root.querySelectorAll(".heat rect").forEach((r, i) => { r.style.animationDelay = 200 + i * 6 + "ms"; r.classList.add("lite"); });
    root.querySelectorAll("#heat-how button").forEach(b => b.onclick = () => {
      heatHow = S().heatHow = b.dataset.h; store.save(false); sfx.clack();
      root.querySelectorAll("#heat-how button").forEach(x => x.classList.toggle("on", x === b));
      const box = root.querySelector("#heat-box"); if (!box) return;
      box.innerHTML = heatSvg(heatHow); root.querySelector("#heat-leg").innerHTML = legend(heatHow);
      root.querySelector("#heat-sub").textContent = heatHow === "speed" ? "how fast you find each one" : "recent accuracy, from rose to gold";
      box.querySelectorAll("rect").forEach((r, i) => { r.style.animationDelay = i * 4 + "ms"; r.classList.add("lite"); });
    });
  });
}

/* ---------- dressing room ---------- */
let wardTab = "hall", wardDemo = 0;
function applyTheme() {
  cosmetics.apply();
  requestAnimationFrame(() => { hall.refreshTheme(); fx.readTheme(); });
}
function renderWardrobe() {
  const tabs = $("ward-tabs"), grid = $("ward-grid"), e = cosmetics.equipped(), fresh = new Set(cosmetics.unseen().map(cosmetics.key));
  tabs.innerHTML = cosmetics.CATS.map(c => {
    const n = cosmetics.ITEMS.filter(i => i.cat === c.id && fresh.has(cosmetics.key(i))).length;
    return `<button class="${c.id === wardTab ? "on" : ""}" data-c="${c.id}">${c.name}${n ? `<i class="dot"></i>` : ""}</button>`;
  }).join("");
  tabs.querySelectorAll("button").forEach(b => b.onclick = () => { wardTab = b.dataset.c; sfx.pageFlip(); renderWardrobe(); });
  grid.innerHTML = cosmetics.ITEMS.filter(i => i.cat === wardTab).map((it, i) => {
    const own = cosmetics.owned(it), on = e[it.cat] === it.id, isNew = fresh.has(cosmetics.key(it));
    let prog = "";
    if (!own) { const [a, b] = it.progress(); prog = `<div class="prog"><i style="width:${Math.min(100, a / b * 100)}%"></i></div><small class="pg">${Math.min(a, b).toLocaleString("en")} / ${b.toLocaleString("en")}</small>`; }
    return `<button class="tile${own ? "" : " locked"}${on ? " on" : ""}${isNew ? " new" : ""}" data-i="${it.id}" style="--d:${i * 60}ms">
      <span class="sw" style="background:linear-gradient(135deg,${it.sw[0]} 50%,${it.sw[1]} 50%)">${own ? "" : `<svg viewBox="0 0 24 24" class="lk"><rect x="6" y="11" width="12" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>`}</span>
      <b>${esc(it.name)}</b><small>${esc(own ? it.desc : it.cond)}</small>${prog}
      ${on ? `<em class="worn">Wearing</em>` : isNew ? `<em class="nw">New</em>` : ""}</button>`;
  }).join("");
  grid.querySelectorAll(".tile").forEach(t => t.onclick = () => {
    const it = cosmetics.ITEMS.find(i => i.cat === wardTab && i.id === t.dataset.i);
    if (!cosmetics.owned(it)) { fx.shake(t, 5, 200, 2); sfx.thunk(); return; }
    cosmetics.markSeen(it);
    if (cosmetics.equipped()[it.cat] === it.id) return;
    const r = t.querySelector(".sw").getBoundingClientRect();
    const splash = document.createElement("div");
    splash.className = "splash";
    splash.style.setProperty("--x", r.left + r.width / 2 + "px"); splash.style.setProperty("--y", r.top + r.height / 2 + "px");
    splash.style.background = `radial-gradient(circle, ${it.sw[1]}55, ${it.sw[0]}cc 60%, transparent 72%)`;
    document.body.appendChild(splash);
    sfx.chime(88 + (cosmetics.ITEMS.indexOf(it) % 5)); sfx.shimmer();
    setTimeout(() => { cosmetics.equip(it.cat, it.id); applyTheme(); renderWardrobe(); wardPreview(); fx.sparksFrom($("ward-stage"), 20); }, 260);
    setTimeout(() => splash.remove(), 900);
  });
  // seeing a tab clears its NEW marks the next time round
  cosmetics.ITEMS.filter(i => i.cat === wardTab && cosmetics.owned(i)).forEach(i => setTimeout(() => cosmetics.markSeen(i), 1500));
  const own = cosmetics.ownedAll().length;
  $("ward-count").textContent = `${own} of ${cosmetics.ITEMS.length} pieces collected`;
  if (!$("ward-sheet").firstChild) wardPreview();
  startWardDemo();
}
let wardKb = null, wardView = null;
function wardPreview() {
  const lv = LEVELS[0];
  try {
    const pc = piece(lv, 1, 77);
    wardView = renderScore($("ward-sheet"), pc.score, { unit: 34 });
  } catch (err) { console.error(err); wardView = null; }
  wardKb = keyboard($("ward-kb"), 57, 74);
}
function startWardDemo() {
  clearInterval(wardDemo);
  let i = 0;
  wardDemo = setInterval(() => {
    if (current?.id !== "s-wardrobe") { clearInterval(wardDemo); return; }
    const items = (wardView?.items || []).filter(x => x.heads?.length);
    if (!items.length) return;
    items.forEach(x => x.g.classList.remove("hit"));
    const it = items[i % items.length]; i++;
    if (i % items.length === 0) setTimeout(() => items.forEach(x => x.g.classList.remove("hit")), 700);
    it.g.classList.add("hit");
    const h = it.heads[0], m = h.midiPitch ? midiOf(h.midiPitch) : 60;
    const r = h.el.getBoundingClientRect();
    fx.burst(r.left + r.width / 2, r.top + r.height / 2, 1);
    wardKb?.set(m, "on"); setTimeout(() => wardKb?.set(m, null), 380);
    if (audioStarted && !sfx.state.micPlay) audio.playNote(m, 52, audio.context().currentTime + 0.01, 0.5);
  }, 720);
}
$("ward-back").addEventListener("click", () => { audio.ui("tap"); clearInterval(wardDemo); show("home", { back: true }); });

/* ---------- account ---------- */
async function syncNow() {
  const r = await store.sync();
  lib.syncCloud().then(n => { if (n > 0 && current?.id === "s-lib") renderLib(); }).catch(() => {});
  if (r === "pulled") { applySettings(); toast("Progress loaded from your account."); }
  if (current?.id === "s-home") renderHome();
  if (current?.id === "s-path") renderPath();
}
if (window.Baki) Baki.on(() => { syncNow(); if (current?.id === "s-home") renderHome(); });
addEventListener("online", () => { if (window.Baki && Baki.user()) syncNow(); });
// sound, effects and the dressing room follow the save (on start, and after taking the account's copy)
function applySettings() {
  audio.settings.piano = S().piano && S().input !== "mic"; audio.setVolume(S().volume); audio.setMetronomeVolume(S().metronome);
  audio.setRoom(S().room || "hall");
  fx.setQuality(S().quality || "auto");
  cosmetics.newlyOwned();
  applyTheme();
}

/* ---------- boot ---------- */
(async function boot() {
  materials.init();
  injectDefs();
  if (DEV) input.enableDevKeys();
  audio.settings.piano = S().piano; audio.settings.volume = S().volume; audio.settings.metronome = S().metronome;
  audio.settings.room = S().room || "hall";
  fx.setQuality(S().quality || "auto");
  cosmetics.newlyOwned();
  cosmetics.apply();
  hall.init();
  fx.readTheme();
  fx.magnetic();
  try { await Promise.race([document.fonts.load("40px Bravura", ""), new Promise(r => setTimeout(r, 2500))]); } catch (e) {}
  if (!isUnlocked()) { show("gate"); setTimeout(() => $("gate-code").focus(), 400); return; }
  syncNow();
  if (S().input) { show("home"); connect(); }
  else show("intro");
})();

// Offline: a service worker keeps the app and the piano samples it has used. The gate still applies offline.
if ("serviceWorker" in navigator && !window.Capacitor && !new URLSearchParams(location.search).has("nosw"))
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));

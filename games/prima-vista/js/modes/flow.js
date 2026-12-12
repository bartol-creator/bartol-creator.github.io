// Flow: the music scrolls right to left past a gold playhead at tempo, with a metronome and a count-in.
import { piece, slicePiece, handOnly } from "../generator.js?v=15";
import { fingerScore } from "../fingering.js?v=15";
import { renderStrip, drawHeader, headerWidth, scoreHeight, el } from "../engrave.js?v=15";
import { hud, progress, callout, sparkAt, stumble, ghost, noteMatches, playScore } from "../play.js?v=15";
import { midiName, keyLabel } from "../theory.js?v=15";
import * as mic from "../mic.js?v=15";
import * as store from "../store.js?v=15";
import * as audio from "../audio.js?v=15";
import * as accomp from "../accomp.js?v=15";
import * as sfx from "../sfx.js?v=15";

export function start(api) {
  const { level, sheet, kb, source } = api;
  const opts = api.opts || {};
  // a library piece comes ready made; otherwise a fresh one, leaning toward weak keys and leaps unless it must
  // come back the same from its seed
  const full = opts.piece || piece(level, 8, opts.seed, opts.seed ? null : store.bias());
  const pc = handOnly(opts.range ? slicePiece(full, opts.range[0], opts.range[1]) : full, opts.hand);
  const bars = Math.round(pc.length / pc.barLen);
  const SET = store.data.settings;
  // fingering numbers ride on a copy of the score, so the library's own copy stays clean for its previews
  const score = { ...pc.score, showFingers: SET.fingers === "off" ? null : SET.fingers || "key" };
  if (score.showFingers) fingerScore(pc.score);
  const CI = SET.countIn === 2 ? 2 : 1;                                  // count-in bars
  const SUB = score.beatType === 8 ? [] : SET.subdiv === "eighth" ? [0.5] : SET.subdiv === "triplet" ? [1 / 3, 2 / 3] : [];
  const barLen = pc.barLen, CLICK = score.beatType === 8 ? 0.5 : 1;   // six-eight clicks every eighth
  const isDown = b => { const x = ((b % barLen) + barLen) % barLen; return x < 1e-6 || barLen - x < 1e-6; };
  // look-ahead: notes vanish this many beats before the line, so the eye has to stay ahead
  const LA_OPTS = { off: 0, beat: score.beatType === 8 ? 1.5 : 1, bar: barLen };
  let laMode = level.lookahead || store.data.settings.lookahead || "off";
  let bpm = opts.bpm || (level.free ? Math.round(level.bpm * (store.data.settings.tempo || 1)) : store.levelBpm(level));
  const set = hud([{ id: "acc", label: "Score", value: "–" }, { id: "streak", label: "Streak", value: "0" }, { id: "bpm", label: "Tempo", value: bpm }]);
  const bar0 = (opts.lib?.bar0 || 0) + (opts.range ? opts.range[0] : 0);
  document.getElementById("hud-mode").textContent = (opts.daily ? "Today's Piece · " : opts.lib ? opts.lib.label + " · " : "Flow · ") + keyLabel(pc.key)
    + (opts.range ? ` · bars ${bar0 + 1}–${bar0 + opts.range[1] - opts.range[0] + 1}` : "") + (opts.loop ? " · loop" : "");

  // drawing: header fixed on the left, the strip slides beneath it
  const unit = /s/.test(level.rhythm || "") ? 86 : /[et]/.test(level.rhythm || "") ? 64 : 50;
  sheet.innerHTML = "";
  const wrap = document.createElement("div"); wrap.className = "strip-wrap"; sheet.appendChild(wrap);
  const strip = renderStrip(wrap, score, unit);
  if (pc.hand != null) strip.items.forEach(it => { if (it.ev.staff !== pc.hand) it.g.classList.add("other"); });
  let veilDirty = false, beamCache = null;
  const beamGs = () => beamCache || (beamCache = [...wrap.querySelectorAll(".beamg")]);
  const H = scoreHeight(score), HW = headerWidth(score) + 14;
  const head = el("svg", { viewBox: `0 0 ${HW + 30} ${H}`, class: "score head" });
  el("defs", {}, head).innerHTML = `<linearGradient id="hfade" x1="0" x2="1"><stop offset="0" style="stop-color:var(--paper-top)"/><stop offset=".78" style="stop-color:var(--paper-top)"/><stop offset="1" style="stop-color:var(--paper-top)" stop-opacity="0"/></linearGradient>`;
  el("rect", { x: 0, y: 0, width: HW + 30, height: H, fill: "url(#hfade)" }, head);
  drawHeader(head, score, HW);
  sheet.appendChild(head);
  const ph = document.createElement("div"); ph.className = "playhead"; ph.innerHTML = "<i></i>"; sheet.appendChild(ph);
  const big = document.createElement("div"); big.className = "count-big"; sheet.appendChild(big);
  let acc = accomp.create(pc);
  const accOn = () => { if (pc.hand != null) return false; const a = store.data.settings.accomp; return a == null ? source() !== "mic" : a; };
  // hands separately: the other hand is greyed and (unless muted) the piano plays it quietly on the beat
  const other = pc.other || [];
  let otherNext = 0;
  const otherOn = () => pc.hand != null && store.data.settings.otherHand !== false;
  let lastBeatInt = -99;

  let scale = 1, playX = 0;
  function measure() {
    const sh = sheet.clientHeight || 300, sw = sheet.clientWidth || 800;
    scale = Math.min(sh / H, Math.max(1.2, sw / 260));   // phones: keep several beats in view
    const h = H * scale, sy = (sh - h) / 2;
    sheet.style.setProperty("--sy", sy + "px");
    sheet.style.setProperty("--pt", Math.max(0, sy - 10) + "px");
    Object.assign(strip.svg.style, { width: strip.width * scale + "px", height: h + "px" });
    Object.assign(head.style, { width: (HW + 30) * scale + "px", height: h + "px" });
    playX = Math.max(HW * scale + 60, sheet.clientWidth * 0.28);
    ph.style.left = playX + "px";
  }
  measure();
  addEventListener("resize", measure);

  // judging data
  const isMic = () => source() === "mic";
  const W = () => (isMic() ? 1.7 : 1);
  const targets = pc.targets.map((t, k) => ({ ...t, prevTop: k ? Math.max(...pc.targets[k - 1].midis) : null, notes: new Map(t.midis.map(m => [m, null])), dts: new Map(), done: false, missed: false }));
  let wrongList = [];
  const itemsByEvent = new Map(strip.items.map(it => [it.i, it]));
  const totalNotes = targets.reduce((a, t) => a + t.midis.length, 0);
  let earned = 0, judged = 0, wrongs = 0, streak = 0, bestStreak = 0;
  let grades = { Perfect: 0, Good: 0, Early: 0, Late: 0, Miss: 0 };
  let missedNotes = {};
  // the take: every key you pressed, relative to beat 0, and with the microphone the sound itself
  let take = [], rec = null, recChunks = [], recStart = 0, pass = 1, lastPass = null;

  let mspb = 60000 / bpm, t0 = 0, raf = 0, running = false, ended = false, nextClick = 0, startedAt = 0, preview = null;
  const lengthBeats = pc.length;
  const beatAt = t => (t - t0) / mspb;
  const xPx = beat => playX - strip.xOf(beat) * scale;

  function place(beat) { strip.svg.style.transform = `translate3d(${xPx(beat).toFixed(1)}px,0,0)`; }
  place(-barLen * CI - 0.5);

  function grade(dt) {
    const a = Math.abs(dt), w = W();
    return a <= 55 * w ? ["Perfect", 1] : a <= 120 * w ? ["Good", 0.8] : [dt < 0 ? "Early" : "Late", 0.5];
  }
  function finishTarget(t, label) {
    t.done = true;
    let first = true;
    t.events.forEach(i => { const it = itemsByEvent.get(i); if (!it) return; it.g.classList.add("hit"); (it.heads || []).slice(0, 2).forEach(h => { sparkAt(h.el, false, first ? t.midis : null); first = false; }); });
    if (label === "Perfect" || label === "Good") api.combo.hit(10); else api.combo.miss();
    store.targetResult(t.midis, t.prevTop, pc.key, true, null);
    streak++; bestStreak = Math.max(bestStreak, streak);
    set("streak", streak, true);
    callout(label, false, playX);
  }
  function noteHit(t, m, dt) {
    const [label, val] = grade(dt);
    t.notes.set(m, label);
    t.dts.set(m, dt);
    earned += val; judged++; grades[label]++;
    store.noteResult(m, true, null);
    if ([...t.notes.values()].every(v => v)) finishTarget(t, label);
    updateScore();
  }
  function updateScore() {
    const s = judged ? Math.max(0, (earned - wrongs * 0.25) / judged) : 0;
    set("acc", judged ? Math.round(s * 100) + "%" : "–");
  }
  const tAdj = e => e.t - (e.source === "mic" ? 0 : audio.outputLatencyMs() * 0.5);

  const off = api.input(e => {
    if (!running || ended) return;
    if ((e.type === "on" || e.type === "off") && e.source !== "mic") take.push({ t: Math.round(tAdj(e) - t0), on: e.type === "on", m: e.midi, v: e.velocity || 80 });
    else if (e.type === "on") take.push({ t: Math.round(tAdj(e) - t0), on: true, m: e.midi, v: 80 });
    if (e.type === "on") {
      const t = tAdj(e);
      let best = null, bestDt = 1e9;
      for (const tg of targets) {
        if (tg.done || tg.missed) continue;
        const T = t0 + tg.start * mspb;
        const dt = t - T;
        if (Math.abs(dt) > 260 * W()) continue;
        const m = tg.midis.find(x => noteMatches(e.midi, x, e.source) && !tg.notes.get(x));
        if (m == null) continue;
        if (Math.abs(dt) < Math.abs(bestDt)) { best = { tg, m }; bestDt = dt; }
      }
      if (best) { kb.set(e.midi, "on"); noteHit(best.tg, best.m, bestDt); }
      // a chord's overtones can sound like other keys to the mic: no penalty near a chord
      else if (isMic() && targets.some(x => !x.missed && x.midis.length > 1 && Math.abs(t - (t0 + x.start * mspb)) < 350 * W())) {}
      else {
        wrongs++; streak = 0; set("streak", 0);
        if (beatAt(t) > -0.5 && beatAt(t) < lengthBeats) wrongList.push({ beat: beatAt(t), midi: e.midi });
        api.combo.miss(); stumble();
        kb.flash(e.midi, "bad", 350);
        ghost(strip.svg, strip.xOf(beatAt(t)), e.midi, score);
        updateScore();
      }
    } else if (e.type === "off") kb.set(e.midi, null);
  });

  function frame() {
    if (ended) return;
    const now = performance.now();
    const beat = beatAt(now);
    place(beat);
    progress(beat / lengthBeats);
    // metronome, scheduled slightly ahead
    while (nextClick <= beat + 0.5 && nextClick < lengthBeats - 1e-6) {
      if (store.data.settings.metronome > 0) {
        audio.click(audio.perfToCtx(t0 + nextClick * mspb), isDown(nextClick));
        for (const o of SUB) if (nextClick + o < lengthBeats - 1e-6) audio.click(audio.perfToCtx(t0 + (nextClick + o) * mspb), false, true);
      }
      if (nextClick < 0) countIn(nextClick);
      nextClick += CLICK;
    }
    // the playhead flares on each click, more on the downbeat
    const bi = Math.floor((beat + 0.02) / CLICK);
    if (bi !== lastBeatInt) {
      lastBeatInt = bi;
      if (bi >= 0 && bi * CLICK < lengthBeats) {
        const down = isDown(bi * CLICK);
        ph.animate([{ transform: `scaleX(${down ? 1.9 : 1.4})`, filter: `brightness(${down ? 1.6 : 1.3})` }, { transform: "scaleX(1)", filter: "brightness(1)" }], { duration: mspb * 0.7, easing: "cubic-bezier(.2,.8,.3,1)" });
      }
    }
    if (accOn() && beat > -0.6) acc.tick(beat, t0, mspb, api.combo.fever);
    if (beat > -0.6) while (otherNext < other.length && other[otherNext].start <= beat + 1.2) {
      const o = other[otherNext++];
      if (!otherOn()) continue;
      const when = audio.perfToCtx(t0 + o.start * mspb), dur = Math.max(0.15, o.len * mspb / 1000 * 0.94);
      o.midis.forEach(m => audio.playNote(m, 50, when, dur, audio.buses().acc));
    }
    // notes glow as they near the line; with look-ahead they fade out before they get there
    const LA = LA_OPTS[laMode] || 0;
    for (const it of strip.items) {
      const d = it.ev.start - beat;
      const near = !LA && d > -0.3 && d < 1.2 && !it.ev.rest;
      if (near !== !!it.near) { it.near = near; it.g.classList.toggle("near", near); }
      const veil = LA > 0 && d < LA && !it.ev.rest && !it.g.classList.contains("hit") && !it.g.classList.contains("miss");
      if (veil !== !!it.veil) { it.veil = veil; it.g.classList.toggle("veil", veil); veilDirty = true; }
    }
    // beams and a triplet's 3 live outside the notes: they go when any of their notes is veiled
    if (veilDirty) {
      veilDirty = false;
      const veiled = new Set(strip.items.filter(it => it.veil).map(it => it.i));
      for (const b of beamGs()) b.classList.toggle("veil", b.dataset.evs.split(",").some(i => veiled.has(+i)));
    }
    // the microphone gets told which notes are due around now, so it can settle unclear readings
    const due = [];
    for (const tg of targets) { if (tg.done || tg.missed) continue; const d = (t0 + tg.start * mspb) - now; if (d < 400 && d > -300 * W()) due.push(...tg.midis); }
    mic.setExpect(due);
    // misses
    const late = 260 * W();
    for (const tg of targets) {
      if (tg.done || tg.missed) continue;
      if (now - (t0 + tg.start * mspb) > late) {
        tg.missed = true;
        store.targetResult(tg.midis, tg.prevTop, pc.key, false, null);
        tg.midis.forEach(m => { if (!tg.notes.get(m)) { judged++; grades.Miss++; store.noteResult(m, false); missedNotes[m] = (missedNotes[m] || 0) + 1; } });
        tg.events.forEach(i => itemsByEvent.get(i)?.g.classList.add("miss"));
        streak = 0; set("streak", 0);
        api.combo.miss();
        callout("Miss", true, playX);
        updateScore();
      }
    }
    for (const it of strip.items) if (!it.past && it.ev.start + it.ev.dur < beat - 1) { it.past = true; it.g.classList.add("past"); }
    if (beat > lengthBeats + 0.6) { if (opts.loop) nextPass(); else return finish(); }
    raf = requestAnimationFrame(frame);
  }
  // Loop: the pass just played is kept for the results; the page clears and counts in again.
  function nextPass() {
    lastPass = report();
    acc.stop(); acc = accomp.create(pc); otherNext = 0;
    targets.forEach(t => { t.notes = new Map(t.midis.map(m => [m, null])); t.dts = new Map(); t.done = t.missed = false; });
    strip.items.forEach(it => { it.past = it.near = it.veil = false; it.g.classList.remove("hit", "miss", "past", "near", "veil"); });
    beamGs().forEach(b => b.classList.remove("veil"));
    earned = judged = wrongs = 0; grades = { Perfect: 0, Good: 0, Early: 0, Late: 0, Miss: 0 }; missedNotes = {}; wrongList = []; take = [];
    updateScore();
    t0 += (lengthBeats + barLen) * mspb;
    nextClick = -barLen; lastBeatInt = -99;
    pass++;
    callout(`Pass ${pass} · ${Math.round(lastPass.score * 100)}%`, false, playX);
    window.__pvFlow = { targets: pc.targets, t0, mspb };
  }
  const countEl = document.getElementById("callout");
  function countIn(b) {
    const n = Math.round((((b % barLen) + barLen) % barLen) / CLICK) + 1;
    setTimeout(() => {
      if (ended) return;
      big.textContent = n;
      big.classList.remove("go"); void big.offsetWidth; big.classList.add("go");
      if (n === Math.round(barLen / CLICK)) setTimeout(() => big.classList.remove("go"), mspb * 0.9);
    }, Math.max(0, t0 + b * mspb - performance.now()));
  }

  function begin() {
    if (preview) { preview.stop(); preview = null; }
    api.pre(null);
    audio.context();
    mspb = 60000 / bpm;
    t0 = performance.now() + 500 + barLen * CI * mspb;
    nextClick = -barLen * CI;
    startedAt = performance.now();
    running = true;
    raf = requestAnimationFrame(frame);
    window.__pvFlow = { targets: pc.targets, t0, mspb };
    startRecorder();
  }
  // With the microphone the take is real sound: MediaRecorder on the same stream the listener uses.
  function startRecorder() {
    const st = isMic() && mic.getStream && mic.getStream();
    if (!st || typeof MediaRecorder === "undefined") return;
    try {
      const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(t => MediaRecorder.isTypeSupported?.(t)) || "";
      rec = new MediaRecorder(st, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = e => { if (e.data && e.data.size) recChunks.push(e.data); };
      rec.start(1000);
      recStart = performance.now();
    } catch (e) { rec = null; }
  }
  function stopRecorder() {
    if (!rec) return null;
    const r = rec; rec = null;
    return new Promise(res => {
      r.onstop = () => res(recChunks.length ? new Blob(recChunks, { type: r.mimeType || "audio/webm" }) : null);
      try { r.stop(); } catch (e) { res(null); }
    });
  }
  // The result of the pass being played (or just played).
  function report() {
    const s = totalNotes ? Math.max(0, (earned - wrongs * 0.25) / totalNotes) : 0;
    const weak = Object.entries(missedNotes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([m]) => midiName(+m));
    const hitNotes = totalNotes - grades.Miss;
    // what happened to every note, for the marked-up page in the results
    const analysis = {
      score, bpm, barLen, bars, seed: full.seed, range: opts.range || null, bar0, lib: opts.lib ? opts.lib.title : null, wrongs: wrongList.slice(),
      notes: targets.flatMap(t => t.midis.map(m => ({ start: t.start, midi: m, events: t.events, label: t.notes.get(m) || "Miss", dt: t.dts.has(m) ? t.dts.get(m) : null }))),
      take: { events: take.slice(), mspb, recOffset: recStart ? recStart - t0 : 0, source: source() },
    };
    return { mode: "flow", score: s, accuracy: hitNotes / totalNotes, avgMs: 0, points: Math.round(s * 1000) + api.combo.bonus, bestStreak, weak, bpm,
      partial: !!opts.range, daily: !!opts.daily, passes: pass,
      lines: [[Math.round(s * 100) + "%", "Score"], [String(grades.Perfect), "Perfect"], [String(grades.Miss + wrongs), "Misses"]],
      replay: { score, bpm }, analysis };
  }
  function finish(early) { mic.setExpect(null);
    ended = true; running = false;
    cancelAnimationFrame(raf); off(); removeEventListener("resize", measure); acc.stop();
    store.addPractice(performance.now() - startedAt);
    // a loop stopped halfway shows the last full pass; the take audio covers every pass, so its offset follows that pass
    const r = early && lastPass && judged < totalNotes * 0.6 ? lastPass : report();
    r.passes = pass;
    r.analysis.take.audio = stopRecorder();
    api.onEnd(r);
  }

  // the panel before starting: tempo, listen, start (or press any key)
  function panel() {
    const laSeg = level.lookahead
      ? `<div class="la-row"><span>Look-ahead</span><em class="la-fixed">${level.lookahead === "bar" ? "1 bar" : "1 beat"} · set by this level</em></div>`
      : `<div class="la-row"><span>Look-ahead</span><div class="seg" data-la>${[["off", "Off"], ["beat", "1 beat"], ["bar", "1 bar"]].map(([k, n]) => `<button class="${laMode === k ? "on" : ""}" data-v="${k}">${n}</button>`).join("")}</div></div>`;
    const optRow = (name, k, list, cur) => `<div class="la-row"><span>${name}</span><div class="seg" data-opt="${k}">${list.map(([v, n]) => `<button class="${String(cur) === String(v) ? "on" : ""}" data-v="${v}">${n}</button>`).join("")}</div></div>`;
    const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    api.pre(`<div class="pre-in"><h3>${opts.daily ? "Today's Piece" : opts.lib && !opts.range ? esc(opts.lib.title) : opts.range ? "Again, slower in the mind" : "Flow"}</h3><p>${opts.lib && !opts.range ? esc(opts.lib.label) + " · " : ""}${bars} bar${bars > 1 ? "s" : ""} in ${keyLabel(pc.key)}${score.beatType === 8 ? ", six-eight" : ""}. Play each note as it reaches the gold line.${opts.loop ? " It loops until you stop." : ""}</p>
      <div class="tempo"><button class="icon-btn" data-t="-4" aria-label="Slower"><svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg></button>
      <b>${bpm}<small>BPM</small></b><button class="icon-btn" data-t="4" aria-label="Faster"><svg viewBox="0 0 24 24"><path d="M6 12h12M12 6v12"/></svg></button></div>
      ${pc.hand != null
        ? `<button class="acc-toggle${otherOn() ? " on" : ""}" data-other><span class="lever"><i></i></span><span><b>${pc.hand === 0 ? "Left" : "Right"} hand plays along</b><small>${source() === "mic" ? "Quietly, and the microphone ignores it" : "Quietly, in time, while you play the " + (pc.hand === 0 ? "right" : "left")}</small></span></button>`
        : `<button class="acc-toggle${accOn() ? " on" : ""}" data-acc><span class="lever"><i></i></span><span><b>Accompaniment</b><small>${source() === "mic" ? "Use headphones with the microphone" : "A soft left hand plays along"}</small></span></button>`}
      <div class="pre-opts">${laSeg}
      ${optRow("Count-in", "ci", [[1, "1 bar"], [2, "2 bars"]], CI)}
      ${score.beatType === 8 ? "" : optRow("Clicks", "sub", [["beat", "Beats"], ["eighth", "Eighths"], ["triplet", "Triplets"]], SET.subdiv || "beat")}
      ${optRow("Fingering", "fg", [["off", "Off"], ["key", "Key notes"], ["all", "Every note"]], SET.fingers || "key")}</div>
      <div class="res-btns"><button class="btn ghost" data-listen>Listen first</button><button class="btn gold" data-go>Start</button></div>
      <p class="res-note" style="margin-top:14px">or play any key to start</p></div>`, root => {
      const stepT = d => {
        const nb = Math.max(30, Math.min(200, bpm + d)); if (nb === bpm) return; bpm = nb;
        const el = root.querySelector(".tempo b");
        el.innerHTML = bpm + "<small>BPM</small>";
        el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump");
        set("bpm", bpm);
        if (opts.lib) opts.bpm = bpm;
        else { if (level.free) store.data.settings.tempo = bpm / level.bpm; else store.setLevelBpm(level, bpm); store.save(false); }
      };
      // tap = one step; hold = keeps going, faster the longer you hold
      root.querySelectorAll("[data-t]").forEach(b => {
        let hold = null, rep = null, held = false;
        const end = () => { clearTimeout(hold); clearInterval(rep); hold = rep = null; };
        b.addEventListener("pointerdown", () => { held = false; end(); hold = setTimeout(() => { held = true; let n = 0; rep = setInterval(() => stepT(+b.dataset.t * (++n > 8 ? 2 : 1) / 2), 110); }, 380); });
        ["pointerup", "pointerleave", "pointercancel"].forEach(t => b.addEventListener(t, end));
        b.onclick = () => { if (held) { held = false; return; } stepT(+b.dataset.t); };
      });
      root.querySelector("[data-listen]").onclick = () => {
        if (preview) { preview.stop(); preview = null; return; }
        const me = preview = playScore(score, bpm, b => place(b));
        const done = () => { if (preview !== me) return; if (me.startPerf == null || performance.now() < me.startPerf + me.duration) return setTimeout(done, 200); preview = null; if (!running) place(-barLen * CI - 0.5); };
        setTimeout(done, me.duration);
      };
      root.querySelector("[data-go]").onclick = begin;
      root.querySelectorAll("[data-la] button").forEach(b => b.onclick = () => {
        laMode = b.dataset.v; store.data.settings.lookahead = laMode; store.save(false);
        root.querySelectorAll("[data-la] button").forEach(x => x.classList.toggle("on", x === b)); sfx.clack();
      });
      // count-in, clicks and fingering change what is drawn and scheduled: the round restarts with them
      root.querySelectorAll("[data-opt] button").forEach(b => b.onclick = () => {
        const k = b.parentNode.dataset.opt, v = b.dataset.v;
        if (k === "ci") SET.countIn = +v; else if (k === "sub") SET.subdiv = v; else SET.fingers = v;
        store.save(false); sfx.clack();
        if (k === "sub" && v !== "beat") { const c = audio.context().currentTime + 0.05, sp = 60 / bpm; for (let j = 0; j < 2; j++) { audio.click(c + j * sp, j === 0); (v === "eighth" ? [0.5] : [1 / 3, 2 / 3]).forEach(o => audio.click(c + (j + o) * sp, false, true)); } }
        api.restart();
      });
      const ot = root.querySelector("[data-other]");
      if (ot) ot.onclick = ev => { const on = !otherOn(); store.data.settings.otherHand = on; store.save(false); ev.currentTarget.classList.toggle("on", on); sfx.lever(on); };
      const ac = root.querySelector("[data-acc]");
      if (ac) ac.onclick = ev => {
        const on = !accOn();
        store.data.settings.accomp = on; store.save(false);
        ev.currentTarget.classList.toggle("on", on); sfx.lever(on);
      };
    });
  }
  const offStart = api.input(e => { if (e.type === "on" && !running && !ended) { offStart(); begin(); } });
  panel();

  return {
    // a loop has no end of its own: stopping it shows the results
    finishNow() { if (!opts.loop || !running || ended) return false; offStart(); finish(true); return true; },
    stop() { mic.setExpect(null); if (running && !ended) { store.addPractice(performance.now() - startedAt); store.save(); }   // a round left early still counts as practice
    ended = true; running = false; cancelAnimationFrame(raf); off(); offStart(); acc.stop(); if (preview) preview.stop(); removeEventListener("resize", measure); if (rec) { try { rec.stop(); } catch (e) {} rec = null; } } };
}

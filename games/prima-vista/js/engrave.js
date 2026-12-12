// A small music engraver drawing SVG with the Bravura (SMuFL) font.
// Units: 1 staff space = 10 user units. Font size 40 = one em = four staff spaces (SMuFL rule).
//
// score = { fifths, beats, beatType, staves: ["treble"] | ["treble","bass"],
//           events: [{ staff, start, dur, pitches: [pitch...] | [], rest?: true }] }   (start/dur in quarter notes)
import { staffPos, accidentalFor, keySigSteps, diatonicIndex } from "./theory.js?v=15";

const NS = "http://www.w3.org/2000/svg";
const G = {
  gClef: "", fClef: "", brace: "",
  whole: "", half: "", black: "", dot: "",
  flagUp: "", flagDown: "", flat: "", natural: "", sharp: "",
  restWhole: "", restHalf: "", restQuarter: "", rest8th: "",
  digit: d => String.fromCharCode(0xE080 + d), common: "",
  flag16Up: "\uE242", flag16Down: "\uE243", rest16th: "\uE4E7",
  gClefChange: "\uE07A", fClefChange: "\uE07C", tuplet: d => String.fromCharCode(0xE880 + d),
  dyn: { p: "\uE520", m: "\uE521", f: "\uE522", pp: "\uE52B", mp: "\uE52C", mf: "\uE52D", ff: "\uE52F" },
};
const TRIP = 1 / 3;
const near = (a, b) => Math.abs(a - b) < 1e-3;
const SP = 10, HALF = 5;
const STAFF_H = 4 * SP;
const HEAD_W = 11.8, WHOLE_W = 16.88;
const STEM_W = 1.2, LINE_W = 1.3, LEDGER_W = 1.6;

function el(name, attrs, parent) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function glyph(parent, ch, x, y, cls) {
  const t = el("text", { x: x.toFixed(2), y: y.toFixed(2), class: "g" + (cls ? " " + cls : "") }, parent);
  t.textContent = ch;
  return t;
}

// Layout constants
export const LAYOUT = { staffGap: 90, top: 50 };
const SHARP_POS = [8, 5, 9, 6, 3, 7, 4], FLAT_POS = [4, 7, 3, 6, 2, 5, 1];

export function headerWidth(score) {
  const n = Math.abs(score.fifths);
  return 12 + 30 + (n ? n * 10 + 6 : 0) + (score.hideTime ? 0 : 26) + 10;
}

// Draws staff lines, clefs, key and time signature. Returns header width.
export function drawHeader(svg, score, width, opts = {}) {
  const g = el("g", { class: "header" }, svg);
  const n = score.staves.length;
  for (let s = 0; s < n; s++) {
    const bottom = staffBottom(s);
    if (opts.lines !== false) drawLines(g, 0, width, bottom, score.oneLine);
    const clef = score.staves[s];
    let x = 12;
    if (score.oneLine) {
      // a rhythm staff: one line, the two-bar percussion clef, no key
      el("rect", { x: 16, y: bottom - 30, width: 3.2, height: 20, class: "bar" }, g);
      el("rect", { x: 23, y: bottom - 30, width: 3.2, height: 20, class: "bar" }, g);
      x += 32;
      if (!score.hideTime) {
        glyph(g, G.digit(score.beats), x, bottom - 6 * HALF, "timesig");
        glyph(g, G.digit(score.beatType), x, bottom - 2 * HALF, "timesig");
      }
      continue;
    }
    if (clef === "treble") glyph(g, G.gClef, x, bottom - 2 * HALF, "clef");
    else glyph(g, G.fClef, x, bottom - 6 * HALF, "clef");
    x += 32;
    const shift = clef === "bass" ? -2 : 0;
    const steps = keySigSteps(score.fifths);
    steps.forEach((st, i) => {
      const pos = (score.fifths > 0 ? SHARP_POS[i] : FLAT_POS[i]) + shift;
      glyph(g, score.fifths > 0 ? G.sharp : G.flat, x + i * 10, bottom - pos * HALF, "keysig");
    });
    if (steps.length) x += steps.length * 10 + 6;
    if (!score.hideTime) {
      glyph(g, G.digit(score.beats), x, bottom - 6 * HALF, "timesig");
      glyph(g, G.digit(score.beatType), x, bottom - 2 * HALF, "timesig");
    }
  }
  if (n > 1) {
    const top = staffBottom(0) - STAFF_H, bot = staffBottom(n - 1);
    const t = glyph(g, G.brace, 0, bot, "brace");
    t.setAttribute("transform", `translate(-2 0) scale(1 ${((bot - top) / STAFF_H).toFixed(3)})`);
    t.setAttribute("transform-origin", `0 ${bot}`);
    el("rect", { x: 3.5, y: top, width: 1.6, height: bot - top, class: "bar" }, g);
  }
  return headerWidth(score);
}

export function staffBottom(s) { return LAYOUT.top + STAFF_H + s * LAYOUT.staffGap; }
export function scoreHeight(score) { return staffBottom(score.staves.length - 1) + 50; }

function drawLines(g, x0, x1, bottom, one = false) {
  if (one) { el("rect", { x: x0, y: bottom - 2 * SP - LINE_W / 2, width: x1 - x0, height: LINE_W, class: "line" }, g); return; }
  for (let i = 0; i < 5; i++) el("rect", { x: x0, y: bottom - i * SP - LINE_W / 2, width: x1 - x0, height: LINE_W, class: "line" }, g);
}

// Engraves the events. xOf(start) gives each beat position. Returns { group, items: [{ev, g, x}] }.
export function drawEvents(svg, score, xOf, opts = {}) {
  const root = el("g", { class: "music" }, svg);
  const barLen = score.beats * 4 / score.beatType;
  const items = [];
  // bar lines
  const total = Math.max(...score.events.map(e => e.start + e.dur));
  const bars = Math.ceil(total / barLen - 1e-6);
  const n = score.staves.length;
  const top = staffBottom(0) - (score.oneLine ? 30 : STAFF_H), bot = staffBottom(n - 1) - (score.oneLine ? 10 : 0);
  for (let b = 1; b <= (opts.noBars ? 0 : bars); b++) {
    const x = xOf(b * barLen, true);
    if (b === bars && opts.finalBar !== false) {
      el("rect", { x: x - 7, y: top, width: 1.6, height: bot - top, class: "bar" }, root);
      el("rect", { x: x - 3, y: top, width: 5, height: bot - top, class: "bar" }, root);
    } else el("rect", { x: x - 0.8, y: top, width: 1.6, height: bot - top, class: "bar" }, root);
  }
  if (opts.lines) for (let s = 0; s < n; s++) drawLines(root, opts.lines[0], opts.lines[1], staffBottom(s), score.oneLine);

  // accidental state per bar per staff
  const barStates = {};
  const byStaff = [[], []];
  score.events.forEach((ev, i) => byStaff[ev.staff].push(i));

  for (let s = 0; s < n; s++) {
    const bottom = staffBottom(s);
    const clefOf = ev => clefAt(score, s, ev.start);
    const idxs = byStaff[s].sort((a, b) => score.events[a].start - score.events[b].start);
    // a clef change sits just before the bar line it follows
    (score.clefs || []).filter(c => c.staff === s && c.at > 0).forEach(c => {
      const x = xOf(c.at, true);
      glyph(root, c.clef === "treble" ? G.gClefChange : G.fClefChange, x - 21, bottom - (c.clef === "treble" ? 2 : 6) * HALF, "clef change");
    });
    // beam groups: consecutive eighths inside the same beat (pairs) or same half bar in 4/4 (fours)
    const groups = beamGroups(score, idxs, barLen);
    const stemDirOverride = {};
    groups.forEach(gr => {
      let sum = 0, cnt = 0;
      gr.forEach(i => score.events[i].pitches.forEach(p => { sum += staffPos(p, clefOf(score.events[i])); cnt++; }));
      const dir = score.stemUp ? 1 : sum / cnt >= 4 ? -1 : 1;    // -1 = stem down
      gr.forEach(i => (stemDirOverride[i] = dir));
    });
    const stemTips = {};
    for (const i of idxs) {
      const ev = score.events[i];
      const x = xOf(ev.start);
      const g = el("g", { class: "ev", "data-i": i, "data-staff": ev.staff }, root);
      const bar = Math.floor(ev.start / barLen + 1e-6);
      const bsKey = s + ":" + bar;
      barStates[bsKey] = barStates[bsKey] || {};
      if (ev.rest || !ev.pitches.length) {
        if (ev.wholeBar) glyph(g, G.restWhole, (xOf(ev.start) + xOf(ev.start + ev.dur, true)) / 2 - 8, bottom - 6 * HALF, "rest");
        else drawRest(g, ev.dur, x, bottom);
        items.push({ ev, i, g, x });
        continue;
      }
      const info = drawChord(g, ev, x, clefOf(ev), bottom, score.fifths, barStates[bsKey], score.stemUp ? 1 : stemDirOverride[i], i in stemDirOverride);
      stemTips[i] = info;
      if (score.showFingers && !ev.tied) fingers(g, ev, info, x, s, n, bottom, score.showFingers === "all");
      items.push({ ev, i, g, x, heads: info.heads, dir: info.dir });
      // dynamics sit under the staff, and under low notes, down-stems and a triplet's 3 when those reach further
      let dy = bottom + 30;
      for (const h of info.heads) dy = Math.max(dy, h.y + 22);
      if (info.dir === -1 && info.yTip != null) dy = Math.max(dy, info.yTip + (ev.tuplet ? 32 : 18));
      dy = Math.min(dy, bottom + 62);
      if (ev.dyn && G.dyn[ev.dyn]) glyph(g, G.dyn[ev.dyn], x - 2, dy, "dyn");
      if (ev.hairpin) hairpin(g, x + (ev.dyn ? 26 : 0), xOf(ev.hairpin.end, true) - 6, dy - 4, ev.hairpin.type);
    }
    groups.forEach(gr => drawBeam(el("g", { class: "beamg", "data-evs": gr.join(",") }, root), gr.map(i => ({ ...stemTips[i], dur: score.events[i].dur, tuplet: score.events[i].tuplet })).filter(t => t.stem)));
    // ties and slurs, once every head on this staff has its place
    const its = items.filter(it => it.ev.staff === s && it.heads);
    its.forEach((it, k) => {
      if (it.ev.tieNext) {
        const end = it.ev.start + it.ev.dur;
        const nx = its.slice(k + 1).find(o => near(o.ev.start, end));
        if (nx) it.heads.forEach(h => { const h2 = nx.heads.find(o => o.pos === h.pos); if (h2) tie(root, it, h, nx, h2); });
      }
      if (it.ev.slurStart) {
        const endK = its.findIndex((o, j) => j > k && o.ev.slurEnd);
        if (endK > k) slur(root, its.slice(k, endK + 1));
      }
    });
  }
  return { group: root, items };
}

// Fingering numbers: above the upper staff, below the lower one, stacked for a chord, clear of stems and heads.
function fingers(g, ev, info, x, s, n, bottom, all) {
  const ps = ev.pitches.filter(p => p.f >= 1 && (all || p.fs));
  if (!ps.length) return;
  const below = n > 1 && s === n - 1;
  const ys = info.heads.map(h => h.y);
  const tip = info.yTip;
  const sorted = ps.slice().sort((a, b) => (below ? 1 : -1) * (diatonicIndex(a) - diatonicIndex(b)));
  let y = below ? Math.max(bottom + 18, Math.max(...ys) + 20, info.dir === -1 && tip != null ? tip + 14 : 0)
                : Math.min(bottom - STAFF_H - 8, Math.min(...ys) - 12, info.dir === 1 && tip != null ? tip - 6 : 1e9);
  // the top number of a stack is the highest note: draw outward from the staff
  sorted.slice().reverse().forEach((p, k) => {
    const t = el("text", { x: (x + HEAD_W / 2).toFixed(1), y: (below ? y + k * 13 : y - k * 13).toFixed(1), class: "fing" + (p.fa ? " auto" : "") }, g);
    t.textContent = p.f;
  });
}

// The clef in force on a staff at a beat.
export function clefAt(score, s, beat) {
  let c = score.staves[s];
  for (const ch of score.clefs || []) if (ch.staff === s && ch.at <= beat + 1e-6) c = ch.clef;
  return c;
}

function headW(ev) { return ev.dur >= 4 ? WHOLE_W : HEAD_W; }
// A tie: a thin crescent from one head to the same pitch in the next chord, on the side away from the stem.
function tie(root, a, ha, b, hb) {
  const below = (a.dir ?? 1) === 1 ? 1 : -1;
  const x1 = a.x + headW(a.ev) + 1.5, x2 = b.x - 1.5, y = ha.y + below * 6;
  const h = Math.min(8, 3 + (x2 - x1) * 0.05) * below;
  const mx = (x1 + x2) / 2;
  el("path", { d: `M${x1},${y} Q${mx},${y + h * 2} ${x2},${y} Q${mx},${y + h * 2 - below * 2.2} ${x1},${y}Z`, class: "tie" }, root);
}
// A slur over a phrase: above when stems go down (or the line sits high), below otherwise, clearing every head.
function slur(root, its) {
  const a = its[0], b = its[its.length - 1];
  const above = (a.dir ?? 1) === -1 || its.some(it => it.heads.some(h => h.pos >= 6));
  const sgn = above ? -1 : 1;
  const edge = it => above ? Math.min(...it.heads.map(h => h.y)) : Math.max(...it.heads.map(h => h.y));
  const x1 = a.x + HEAD_W / 2, x2 = b.x + HEAD_W / 2;
  const y1 = edge(a) + sgn * 9, y2 = edge(b) + sgn * 9;
  let peak = above ? Math.min(y1, y2) : Math.max(y1, y2);
  its.slice(1, -1).forEach(it => { const e = edge(it) + sgn * 11; peak = above ? Math.min(peak, e) : Math.max(peak, e); });
  const lift = Math.min(14, 5 + (x2 - x1) * 0.04) * sgn;
  const cy = peak + lift;
  const c1x = x1 + (x2 - x1) * 0.25, c2x = x1 + (x2 - x1) * 0.75;
  el("path", { d: `M${x1},${y1} C${c1x},${cy} ${c2x},${cy} ${x2},${y2} C${c2x},${cy - sgn * 2.4} ${c1x},${cy - sgn * 2.4} ${x1},${y1}Z`, class: "slur" }, root);
}
function hairpin(g, x0, x1, y, type) {
  if (x1 - x0 < 16) return;
  const o = 4.5, [a, b] = type === "<" ? [x0, x1] : [x1, x0];
  el("path", { d: `M${b},${y - o} L${a},${y} L${b},${y + o}`, class: "hairpin" }, g);
}

function beamGroups(score, idxs, barLen) {
  const groups = [];
  let cur = [];
  const plain = !idxs.some(i => { const d = score.events[i].dur; return d < 0.5 - 1e-6 || near(d, 0.75); });
  const span = score.beatType === 8 ? 1.5 : (score.beats === 4 && score.beatType === 4 && plain) ? 2 : 1;
  const flush = () => { if (cur.length > 1) groups.push(cur); cur = []; };
  const beamable = ev => !ev.rest && ev.pitches.length && (near(ev.dur, 0.5) || near(ev.dur, 0.25) || near(ev.dur, 0.75) || near(ev.dur, TRIP));
  for (const i of idxs) {
    const ev = score.events[i];
    if (!beamable(ev)) { flush(); continue; }
    const seg = Math.floor((ev.start % barLen) / span + 1e-6) + Math.floor(ev.start / barLen + 1e-6) * 100;
    if (cur.length) {
      const prev = score.events[cur[cur.length - 1]];
      const pseg = Math.floor((prev.start % barLen) / span + 1e-6) + Math.floor(prev.start / barLen + 1e-6) * 100;
      if (pseg !== seg || Math.abs(prev.start + prev.dur - ev.start) > 1e-6) flush();
    }
    cur.push(i);
  }
  flush();
  return groups;
}

function drawRest(g, dur, x, bottom) {
  const ch = dur >= 4 ? G.restWhole : dur >= 2 ? G.restHalf : dur >= 1 ? G.restQuarter : dur >= 0.5 - 1e-6 ? G.rest8th : G.rest16th;
  const pos = dur >= 4 ? 6 : 4;
  glyph(g, ch, x + (dur >= 2 ? 0 : 1), bottom - pos * HALF, "rest");
  if (dur === 3 || dur === 1.5 || dur === 0.75) glyph(g, G.dot, x + 16, bottom - 5 * HALF, "dot");
}

function drawChord(g, ev, x, clef, bottom, fifths, barState, forcedDir, beamed) {
  const notes = ev.pitches.map(p => ({ p, pos: staffPos(p, clef) })).sort((a, b) => a.pos - b.pos);
  const lo = notes[0].pos, hi = notes[notes.length - 1].pos;
  const dir = forcedDir || ((Math.abs(hi - 4) > Math.abs(lo - 4) ? hi : lo) >= 4 ? -1 : 1);
  const dur = ev.dur;
  const head = dur >= 4 ? G.whole : dur >= 2 ? G.half : G.black;
  const hw = dur >= 4 ? WHOLE_W : HEAD_W;
  const dotted = [3, 1.5, 0.75, 6].some(d => near(d, dur));

  // ledger lines
  const ledgerX0 = x - 4, ledgerX1 = x + hw + 4;
  let maxL = 0;
  notes.forEach(n => { if (n.pos < -1) maxL = Math.min(maxL, n.pos); });
  for (let p = -2; p >= maxL; p -= 2) el("rect", { x: ledgerX0, y: bottom - p * HALF - LEDGER_W / 2, width: ledgerX1 - ledgerX0 + (notes.length > 1 ? 4 : 0), height: LEDGER_W, class: "ledger" }, g);
  let maxH = 0;
  notes.forEach(n => { if (n.pos > 9) maxH = Math.max(maxH, n.pos); });
  for (let p = 10; p <= maxH; p += 2) el("rect", { x: ledgerX0, y: bottom - p * HALF - LEDGER_W / 2, width: ledgerX1 - ledgerX0 + (notes.length > 1 ? 4 : 0), height: LEDGER_W, class: "ledger" }, g);

  // seconds: displace the upper (stem up) or lower (stem down) note of a second to the other side
  const offsets = notes.map(() => 0);
  if (dir === 1) { for (let k = 1; k < notes.length; k++) if (notes[k].pos - notes[k - 1].pos === 1 && offsets[k - 1] === 0) offsets[k] = hw - 1; }
  else { for (let k = notes.length - 2; k >= 0; k--) if (notes[k + 1].pos - notes[k].pos === 1 && offsets[k + 1] === 0) offsets[k] = -(hw - 1); }

  // accidentals, columns from the top down
  const accs = notes.map(n => accidentalFor(n.p, fifths, barState));
  let col = 0, lastAccPos = 99;
  const heads = [];
  for (let k = notes.length - 1; k >= 0; k--) {
    if (!accs[k]) continue;
    if (lastAccPos - notes[k].pos < 6) col++; else col = 0;
    lastAccPos = notes[k].pos;
    const ax = x - 13 - col * 11 + Math.min(0, Math.min(...offsets));
    glyph(g, G[accs[k]], ax, bottom - notes[k].pos * HALF, "acc");
  }
  notes.forEach((n, k) => {
    const t = glyph(g, head, x + offsets[k], bottom - n.pos * HALF, "head");
    heads.push({ el: t, midiPitch: n.p, pos: n.pos, y: bottom - n.pos * HALF });
    if (dotted) glyph(g, G.dot, x + hw + 3 + Math.max(0, ...offsets), bottom - (n.pos % 2 === 0 ? n.pos + 1 : n.pos) * HALF, "dot");
  });

  if (dur >= 4) return { heads, dir, stemX: null };
  // stem
  const far = dir === 1 ? hi : lo, nearP = dir === 1 ? lo : hi;
  let tip = far + dir * 7;
  if (dir === 1 && tip < 4) tip = 4;
  if (dir === -1 && tip > 4) tip = 4;
  const stemX = dir === 1 ? x + HEAD_W - STEM_W / 2 : x + STEM_W / 2;
  const yNear = bottom - nearP * HALF - dir * 1.7, yTip = bottom - tip * HALF;
  const stem = el("rect", { x: stemX - STEM_W / 2, y: Math.min(yNear, yTip), width: STEM_W, height: Math.abs(yTip - yNear), class: "stem" }, g);
  if (dur < 1 && !beamed) {
    const six = dur < 0.5 - 1e-6;
    glyph(g, six ? (dir === 1 ? G.flag16Up : G.flag16Down) : (dir === 1 ? G.flagUp : G.flagDown), stemX - STEM_W / 2, yTip, "flag");
  }
  return { heads, dir, stemX, yTip, yNear, stem, bottom };
}

function drawBeam(root, tips) {
  if (tips.length < 2) return;
  const dir = tips[0].dir;
  const first = tips[0], last = tips[tips.length - 1];
  let slope = (last.yTip - first.yTip) / (last.stemX - first.stemX);
  slope = Math.max(-0.18, Math.min(0.18, slope));
  // beam must clear every stem's minimum length
  let y0 = first.yTip;
  for (const t of tips) {
    const yOnBeam = y0 + slope * (t.stemX - first.stemX);
    if (dir === 1 && yOnBeam > t.yTip) y0 -= yOnBeam - t.yTip;
    if (dir === -1 && yOnBeam < t.yTip) y0 += t.yTip - yOnBeam;
  }
  for (const t of tips) {
    const y = y0 + slope * (t.stemX - first.stemX);
    t.stem.setAttribute("y", Math.min(t.yNear, y));
    t.stem.setAttribute("height", Math.abs(y - t.yNear));
  }
  const x0 = first.stemX - STEM_W / 2, x1 = last.stemX + STEM_W / 2;
  const th = 5 * (dir === 1 ? 1 : -1);
  const ya = y0, yb = y0 + slope * (x1 - x0);
  el("polygon", { points: `${x0},${ya} ${x1},${yb} ${x1},${yb + th} ${x0},${ya + th}`, class: "beam" }, root);
  // second beam for sixteenths: joined between neighbours, a short hook when alone
  const yAt = x => y0 + slope * (x - first.stemX);
  const off = 7.5 * (dir === 1 ? 1 : -1);
  const seg = (xa, xb) => { const a = yAt(xa) + off, b = yAt(xb) + off; el("polygon", { points: `${xa},${a} ${xb},${b} ${xb},${b + th} ${xa},${a + th}`, class: "beam" }, root); };
  const six = t => t.dur < 0.5 - 1e-6 && !near(t.dur, TRIP);
  tips.forEach((t, k) => {
    if (!six(t)) return;
    const nx = tips[k + 1];
    if (nx && six(nx)) seg(t.stemX - STEM_W / 2, nx.stemX + STEM_W / 2);
    else if (!(k > 0 && six(tips[k - 1]))) {
      if (k > 0) seg(t.stemX - 9, t.stemX + STEM_W / 2); else seg(t.stemX - STEM_W / 2, t.stemX + 9);
    }
  });
  // a triplet's 3, over the middle of the beam
  if (tips[0].tuplet) {
    const mx = (x0 + x1) / 2, my = yAt(mx) + (dir === 1 ? -7 : 15);
    glyph(root, G.tuplet(tips[0].tuplet), mx - 4, my, "tuplet");
  }
}

// A complete static score (Practice and Rush). Spacing is proportional with a minimum per event.
export function renderScore(container, score, opts = {}) {
  container.innerHTML = "";
  const head = headerWidth(score);
  const total = Math.max(...score.events.map(e => e.start + e.dur));
  const unit = opts.unit || 34;                        // user units per quarter
  const lead = opts.lead ?? 18;
  const width = opts.width || head + lead + total * unit + 20;
  const height = scoreHeight(score);
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, class: "score", preserveAspectRatio: "xMidYMid meet" });
  container.appendChild(svg);
  const u = (width - head - lead - 20) / total;
  drawHeader(svg, score, width);
  const xOf = (beat, isBar) => head + lead + beat * u - (isBar ? lead * 0.55 : 0);
  const res = drawEvents(svg, score, xOf, opts);
  return { svg, ...res, xOf, width, height, unit: u };
}

// A long strip for Flow mode: header drawn separately (fixed), the music group can be translated.
export function renderStrip(container, score, unit) {
  container.innerHTML = "";
  const total = Math.max(...score.events.map(e => e.start + e.dur));
  const height = scoreHeight(score);
  const width = total * unit + 400;
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, class: "score strip", height: "100%" });
  container.appendChild(svg);
  const xOf = (beat, isBar) => beat * unit - (isBar ? unit * 0.35 : 0);
  const res = drawEvents(svg, score, xOf, { lines: [-2000, width] });
  return { svg, ...res, xOf, width, height };
}

export { G, el, diatonicIndex };

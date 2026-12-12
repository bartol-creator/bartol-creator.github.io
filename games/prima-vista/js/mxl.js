// MusicXML in, a Prima Vista score out. Reads .mxl (zipped) and plain .musicxml/.xml, keeps up to two staves, merges the
// voices of each staff into one line of chords, writes long or odd notes as tied pieces the engraver can draw, and plays
// out repeats and first and second endings. Used at build time for the library and in the browser for your own imports.
import { KEYS, midiOf, spellMidi } from "./theory.js?v=15";
import { targetsOf } from "./generator.js?v=15";

export const LIMITS = { bars: 400, events: 8000, bytes: 4e6 };

/* ---------- unzip (.mxl) ---------- */
async function inflate(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This .mxl file is not a readable zip.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {}, td = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
    files[name] = { method, csize, local };
    p += 46 + nlen + xlen + clen;
  }
  const read = async name => {
    const f = files[name]; if (!f) return null;
    const lp = f.local, start = lp + 30 + dv.getUint16(lp + 26, true) + dv.getUint16(lp + 28, true);
    const data = u8.subarray(start, start + f.csize);
    return td.decode(f.method === 0 ? data : await inflate(data));
  };
  let root = null;
  const cont = await read("META-INF/container.xml");
  if (cont) root = (cont.match(/full-path="([^"]+)"/) || [])[1];
  if (!root || !files[root]) root = Object.keys(files).find(n => !n.startsWith("META-INF") && /\.(xml|musicxml)$/i.test(n));
  if (!root) throw new Error("No music found inside this .mxl file.");
  return read(root);
}

// File or ArrayBuffer to MusicXML text.
export async function readFile(file) {
  const buf = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  if (buf.byteLength > LIMITS.bytes) throw new Error("This file is too big (over 4 MB).");
  const u8 = new Uint8Array(buf, 0, 4);
  if (u8[0] === 0x50 && u8[1] === 0x4b) return unzip(buf);
  let text = new TextDecoder().decode(buf);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

/* ---------- parse ---------- */
const STEPS = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const kids = (el, tag) => el ? [...el.children].filter(c => c.localName === tag) : [];
const kid = (el, tag) => el ? [...el.children].find(c => c.localName === tag) || null : null;
const txt = (el, tag) => { const k = kid(el, tag); return k ? k.textContent.trim() : null; };
const num = (el, tag, d = 0) => { const t = txt(el, tag); return t == null || t === "" || isNaN(+t) ? d : +t; };

export function keyName(fifths, minor) {
  const want = Math.max(-6, Math.min(6, fifths));
  const names = Object.keys(KEYS).filter(k => KEYS[k] === want);
  return names.find(n => n.endsWith("m") === !!minor) || names[0] || "C";
}

// MusicXML text to { title, composer, piece, sections, warnings, bpm }. Throws an Error with a readable message.
export function parse(text, fallbackTitle = "Untitled") {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("This file is not valid MusicXML.");
  const root = doc.documentElement;
  if (root.localName === "score-timewise") throw new Error("Timewise MusicXML is not supported. Export as MusicXML from MuseScore instead.");
  if (root.localName !== "score-partwise") throw new Error("This file is not MusicXML.");
  const warnings = new Set();
  const title = (txt(kid(root, "work"), "work-title") || txt(root, "movement-title") || [...root.querySelectorAll("credit-words")].map(c => c.textContent.trim()).find(Boolean) || fallbackTitle).replace(/\s+/g, " ").slice(0, 80);
  const composer = ([...root.querySelectorAll("identification > creator")].find(c => c.getAttribute("type") === "composer")?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);

  // parts that have pitched notes
  const parts = kids(root, "part").filter(p => p.querySelector("note pitch"));
  if (!parts.length) throw new Error("No notes found in this file.");
  const stavesOf = p => Math.max(1, ...[...p.querySelectorAll("attributes > staves")].map(s => +s.textContent || 1));
  let use;
  if (stavesOf(parts[0]) >= 2) use = [{ part: parts[0], map: { 1: 0, 2: 1 } }];
  else if (parts[1] && stavesOf(parts[1]) === 1) use = [{ part: parts[0], map: { 1: 0 } }, { part: parts[1], map: { 1: 1 } }];
  else use = [{ part: parts[0], map: { 1: 0 } }];
  if (parts.length > use.length && !(use.length === 1 && stavesOf(parts[0]) >= 2 && parts.length === 1)) warnings.add(`Only the first ${use.length === 2 ? "two parts" : "part"} (piano) was kept.`);
  const nStaves = Math.max(...use.flatMap(u => Object.values(u.map))) + 1;

  // measures of each part, read into notes with times in quarters relative to the measure start
  let fifths = null, minor = false, modeGiven = false, beats = null, beatType = null, bpm = null, timeChangeAt = null;
  const startClef = [null, null];
  const measures = [];   // index -> { len, notes:[], clefs:[], fwd, back, times, ending }
  use.forEach(({ part, map }, ui) => {
    let div = 1;
    kids(part, "measure").forEach((m, mi) => {
      const M = measures[mi] || (measures[mi] = { len: 0, notes: [], clefs: [], fwd: false, back: false, times: 2, ending: null, implicit: m.getAttribute("implicit") === "yes" });
      let cur = 0, max = 0, lastStart = 0;
      for (const c of m.children) {
        const tag = c.localName;
        if (tag === "attributes") {
          if (kid(c, "divisions")) div = num(c, "divisions", 1) || 1;
          const k = kid(c, "key");
          if (k && kid(k, "fifths")) {
            if (fifths == null) { fifths = num(k, "fifths"); minor = txt(k, "mode") === "minor"; modeGiven = !!txt(k, "mode") && txt(k, "mode") !== "none"; }
            else if (num(k, "fifths") !== fifths) warnings.add("The key changes later on; those bars are written with accidentals.");
          }
          const t = kid(c, "time");
          if (t && kid(t, "beats")) {
            const b = +String(txt(t, "beats")).split("+")[0], bt = num(t, "beat-type", 4);
            if (beats == null) { beats = b; beatType = bt; }
            else if ((b !== beats || bt !== beatType) && timeChangeAt == null) timeChangeAt = mi;
          }
          kids(c, "clef").forEach(cl => {
            const sn = +(cl.getAttribute("number") || 1), s = map[sn];
            if (s == null) return;
            const sign = txt(cl, "sign"), clef = sign === "F" ? "bass" : "treble";
            if (sign !== "G" && sign !== "F") warnings.add("A C or percussion clef was read as treble.");
            if (startClef[s] == null && mi === 0) startClef[s] = clef;
            else M.clefs.push({ staff: s, at: cur / div, clef });
          });
        } else if (tag === "backup") { cur -= num(c, "duration"); }
        else if (tag === "forward") { cur += num(c, "duration"); max = Math.max(max, cur); }
        else if (tag === "direction" || tag === "sound") {
          const snd = tag === "sound" ? c : kid(c, "sound");
          if (bpm == null && snd?.getAttribute("tempo")) bpm = +snd.getAttribute("tempo");
          const pm = c.querySelector?.("metronome per-minute");
          if (bpm == null && pm && +pm.textContent) bpm = +pm.textContent;
        } else if (tag === "barline") {
          const rep = kid(c, "repeat"), end = kid(c, "ending");
          if (rep?.getAttribute("direction") === "forward") M.fwd = true;
          if (rep?.getAttribute("direction") === "backward") { M.back = true; M.times = +(rep.getAttribute("times") || 2); }
          if (end) {
            const nums = String(end.getAttribute("number") || "1").split(/[,\s]+/).map(Number).filter(Boolean);
            const ty = end.getAttribute("type");
            if (ty === "start") M.ending = { nums, start: true };
            else if (M.ending) M.ending.stop = true;
            else M.ending = { nums, stop: true };
          }
        } else if (tag === "note") {
          const dur = num(c, "duration");
          if (kid(c, "grace") || kid(c, "cue")) continue;
          const isChord = !!kid(c, "chord");
          const start = isChord ? lastStart : cur;
          if (!isChord) { lastStart = cur; cur += dur; max = Math.max(max, cur); }
          const p = kid(c, "pitch");
          const s = map[num(c, "staff", 1)];
          if (!p || s == null || !dur) continue;
          const ties = [...kids(c, "tie"), ...[...c.querySelectorAll("notations > tied")]].map(t => t.getAttribute("type"));
          M.notes.push({ staff: s, start: start / div, dur: dur / div, step: STEPS[txt(p, "step")] ?? 0, alter: Math.round(num(p, "alter")), octave: num(p, "octave", 4),
            tieStart: ties.includes("start"), tieStop: ties.includes("stop"), part: ui, f: +(c.querySelector("notations technical fingering")?.textContent || 0) || 0 });
        }
      }
      M.len = Math.max(M.len, max / div);
    });
  });
  if (fifths == null) fifths = 0;
  if (beats == null) { beats = 4; beatType = 4; }
  if (!(beats >= 1 && beats <= 9 && [2, 4, 8].includes(beatType))) throw new Error(`The time signature ${beats}/${beatType} cannot be shown here yet.`);
  const barLen = beats * 4 / beatType;
  let ms = measures;
  if (timeChangeAt != null) { ms = measures.slice(0, timeChangeAt); warnings.add(`The time signature changes at bar ${timeChangeAt + 1}; only the bars before it were kept.`); }
  if (!ms.length) throw new Error("The time signature changes right away; this piece cannot be read yet.");

  // endings span from their start measure to their stop measure
  let open = null;
  ms.forEach(M => {
    if (M.ending?.start) open = M.ending.nums;
    if (open) M.inEnding = open;
    if (M.ending?.stop) open = null;
  });
  // play out the repeats
  const order = [];
  let i = 0, from = 0, pass = 1;
  const done = {};
  while (i < ms.length && order.length < 2000) {
    const M = ms[i];
    if (M.fwd && from !== i) { from = i; pass = 1; }
    if (M.inEnding && !M.inEnding.includes(pass)) { i++; continue; }
    order.push(i);
    if (M.back && (done[i] || 0) < M.times - 1) { done[i] = (done[i] || 0) + 1; pass++; i = from; continue; }
    if (M.back) { from = i + 1; pass = 1; }
    i++;
  }
  if (order.length < ms.length && order.length >= 2000) warnings.add("The repeats were too long to play out in full.");

  // lay the measures end to end; a short first bar (an upbeat) is padded so later bar lines land on the beat
  const raw = [], clefs = [];
  let pos = 0;
  order.forEach((mi, k) => {
    const M = ms[mi];
    const len = M.len > 1e-6 ? M.len : barLen;
    if (k === 0 && len < barLen - 1e-6) pos = barLen - len;
    else {
      const off = pos % barLen;
      // a full-length bar that would start in the middle of a bar: start it at the next bar line instead
      if (off > 1e-3 && barLen - off > 1e-3 && len >= barLen - 1e-6) pos += barLen - off;
    }
    M.notes.forEach(n => raw.push({ ...n, start: pos + n.start }));
    M.clefs.forEach(c => clefs.push({ ...c, at: pos + c.at }));
    pos += Math.min(len, barLen * 2);
  });
  const total = Math.ceil(pos / barLen - 1e-3) * barLen;
  const bars = Math.round(total / barLen);
  if (bars > LIMITS.bars) throw new Error(`This piece is ${bars} bars long; up to ${LIMITS.bars} can be read.`);

  // per staff: snap to a grid (sixteenths, or triplet eighths inside a beat that uses them), merge voices into chords
  const events = [];
  for (let s = 0; s < nStaves; s++) {
    const ns = raw.filter(n => n.staff === s);
    const tripBeat = new Set();
    ns.forEach(n => { const f = n.start % 1; if ((Math.abs(f - 1 / 3) < 0.03 || Math.abs(f - 2 / 3) < 0.03)) tripBeat.add(Math.floor(n.start + 1e-6)); });
    const snap = t => {
      const b = Math.floor(t + 1e-6);
      const g = tripBeat.has(b) || tripBeat.has(Math.floor(t - 1e-6)) && Math.abs(t - Math.round(t)) > 1e-3 ? 3 : 4;
      return Math.round(t * g) / g;
    };
    ns.forEach(n => { const a = snap(n.start), z = snap(n.start + n.dur); n.s = a; n.e = Math.max(z, a + (tripBeat.has(Math.floor(a + 1e-6)) ? 1 / 3 : 0.25)); });
    if (ns.some(n => Math.abs(n.s - n.start) > 0.02)) warnings.add("Some very fast notes were simplified.");
    const onsets = [...new Set(ns.map(n => Math.round(n.s * 1200)))].sort((a, b) => a - b).map(x => x / 1200);
    const line = [];
    onsets.forEach((t, k) => {
      const at = ns.filter(n => Math.abs(n.s - t) < 1e-4);
      const next = k + 1 < onsets.length ? onsets[k + 1] : total;
      const end = Math.min(next, Math.max(...at.map(n => n.e)));
      const held = at.filter(n => n.tieStop), struck = at.filter(n => !n.tieStop);
      const keep = struck.length ? struck : at;
      const seen = new Set(), pitches = [];
      keep.forEach(n => {
        let p = { step: n.step, alter: n.alter, octave: n.octave };
        if (Math.abs(p.alter) > 1) p = spellMidi(midiOf(p), fifths);
        if (n.f >= 1 && n.f <= 5) p.f = n.f;
        const m = midiOf(p); if (seen.has(m)) return; seen.add(m); pitches.push(p);
      });
      pitches.sort((a, b) => midiOf(a) - midiOf(b));
      line.push({ staff: s, start: t, dur: end - t, pitches, tied: !struck.length && held.length > 0, tieStart: keep.every(n => n.tieStart) });
    });
    // a held chord continues into the next one with the same pitches: link them with a tie
    for (let k = 0; k < line.length; k++) {
      const a = line[k], b = line[k + 1];
      if (b && b.tied) {
        const same = b.pitches.length === a.pitches.length && b.pitches.every((p, j) => midiOf(p) === midiOf(a.pitches[j])) && Math.abs(a.start + a.dur - b.start) < 1e-4;
        if (same) a.tieNext = true; else b.tied = false;
      }
    }
    // fill gaps with rests, then cut everything into pieces the engraver can draw
    let t = 0;
    const out = [];
    line.forEach(ev => {
      if (ev.start > t + 1e-4) out.push({ staff: s, start: t, dur: ev.start - t, pitches: [], rest: true });
      out.push(ev); t = ev.start + ev.dur;
    });
    if (t < total - 1e-4) out.push({ staff: s, start: t, dur: total - t, pitches: [], rest: true });
    out.forEach(ev => chop(ev, barLen, tripBeat).forEach(e => events.push(e)));
  }
  // an empty bar on a staff shows one whole-bar rest
  for (let s = 0; s < nStaves; s++) for (let b = 0; b < bars; b++) {
    const inBar = events.filter(e => e.staff === s && e.start >= b * barLen - 1e-6 && e.start < (b + 1) * barLen - 1e-6);
    if (inBar.length && inBar.every(e => e.rest)) {
      inBar.forEach(e => events.splice(events.indexOf(e), 1));
      events.push({ staff: s, start: b * barLen, dur: barLen, pitches: [], rest: true, wholeBar: true });
    }
  }
  if (events.length > LIMITS.events) throw new Error("This piece has too many notes to read here.");
  events.sort((a, b) => a.start - b.start || a.staff - b.staff);
  events.forEach(e => { delete e.tieStart; if (!e.tied) delete e.tied; if (!e.tieNext) delete e.tieNext; });
  const staves = Array.from({ length: nStaves }, (_, s) => startClef[s] || (s === 1 || (nStaves === 1 && avgMidi(events, s) < 55) ? "bass" : "treble"));
  // no mode written (common): a piece whose lowest last note is the relative minor's tonic is taken as minor
  if (!modeGiven) {
    const last = events.filter(e => !e.rest && e.pitches.length).sort((a, b) => b.start - a.start || b.staff - a.staff)[0];
    if (last) minor = ((midiOf(last.pitches[0]) - (((fifths * 7) % 12 + 12) % 12) - 9) % 12 + 12) % 12 === 0;
  }
  const key = keyName(fifths, minor);
  const score = { fifths: Math.max(-6, Math.min(6, fifths)), beats, beatType, staves, events, key, clefs: clefs.filter(c => c.at > 1e-6 && c.clef !== undefined).filter((c, k, a) => !a.slice(0, k).some(o => o.staff === c.staff && Math.abs(o.at - c.at) < 1e-6)) };
  // drop clef "changes" that change nothing
  score.clefs = score.clefs.filter(c => { let cur = staves[c.staff]; score.clefs.forEach(o => { if (o.staff === c.staff && o.at < c.at - 1e-6) cur = o.clef; }); return cur !== c.clef; });
  const piece = { score, key, targets: targetsOf(events), beats, barLen, length: total, bars, seed: 0 };
  if (!piece.targets.length) throw new Error("No playable notes found in this file.");
  return { title, composer, piece, sections: sections(bars), warnings: [...warnings], bpm: bpm && bpm > 20 && bpm < 260 ? Math.round(bpm) : null };
}
function avgMidi(events, s) { const ms = events.filter(e => e.staff === s).flatMap(e => e.pitches.map(midiOf)); return ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 60; }

// Splits an event at bar lines and into written lengths; the pieces of a note are tied, the pieces of a rest are not.
const PLAIN = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25];
function chop(ev, barLen, tripBeat) {
  const out = [];
  let t = ev.start, end = ev.start + ev.dur;
  while (end - t > 1e-4) {
    const barEnd = (Math.floor(t / barLen + 1e-6) + 1) * barLen;
    const lim = Math.min(end, barEnd) - t;
    let d;
    const inTrip = tripBeat.has(Math.floor(t + 1e-6)) && Math.abs(t * 3 - Math.round(t * 3)) < 1e-3 && Math.abs(t - Math.round(t)) > 1e-3;
    const tripStart = tripBeat.has(Math.floor(t + 1e-6)) && (inTrip || lim < 1 - 1e-4 && Math.abs((lim * 3) - Math.round(lim * 3)) < 1e-3 && Math.abs(lim * 4 - Math.round(lim * 4)) > 1e-3);
    if (inTrip || tripStart) d = Math.min(1 / 3, lim);
    else {
      // the longest written length that fits, without a dotted or long note starting off the beat
      const off = t % 1;
      d = PLAIN.find(x => x <= lim + 1e-4 && (off < 1e-4 || x <= 1 - off + 1e-4 || x <= 0.5)) || lim;
    }
    const piece = { ...ev, start: t, dur: d };
    if (Math.abs(d - 1 / 3) < 1e-3) piece.tuplet = 3;
    out.push(piece);
    t += d;
  }
  if (out.length > 1 && !ev.rest) out.forEach((p, k) => {
    if (k < out.length - 1) p.tieNext = true;
    if (k > 0) p.tied = true;
  });
  if (out.length > 1 && !ev.rest) { out[0].tied = ev.tied; out[out.length - 1].tieNext = ev.tieNext; }
  return out;
}

// Practice-sized chunks: 8 bars each, a short tail joins the chunk before it.
export function sections(bars) {
  const out = [];
  for (let b = 0; b < bars; b += 8) out.push([b, Math.min(bars, b + 8) - 1]);
  if (out.length > 1) { const last = out[out.length - 1]; if (last[1] - last[0] + 1 < 4) { out.pop(); out[out.length - 1][1] = last[1]; } }
  return out;
}

// What makes a piece hard to read, for levelling the library and labelling imports.
export function measure(piece) {
  const ev = piece.score.events.filter(e => !e.rest && e.pitches.length);
  const notes = ev.reduce((a, e) => a + e.pitches.length, 0);
  const bars = piece.bars;
  const ks = piece.score.fifths;
  const keyAlt = step => { const sh = [3, 0, 4, 1, 5, 2, 6], fl = [6, 2, 5, 1, 4, 0, 3]; return ks > 0 ? (sh.slice(0, ks).includes(step) ? 1 : 0) : ks < 0 ? (fl.slice(0, -ks).includes(step) ? -1 : 0) : 0; };
  const chrom = ev.reduce((a, e) => a + e.pitches.filter(p => p.alter !== keyAlt(p.step)).length, 0);
  const sixteenths = ev.filter(e => e.dur < 0.5 - 1e-3).length;
  const ledgers = ev.reduce((a, e) => a + e.pitches.filter(p => { const d = p.octave * 7 + p.step; const cl = piece.score.staves[e.staff] || "treble"; const pos = d - (cl === "treble" ? 30 : 18); return pos < -2 || pos > 10; }).length, 0);
  const maxChord = Math.max(0, ...ev.map(e => e.pitches.length));
  const onsetsPerBar = piece.targets.length / bars;
  return { bars, notesPerBar: +(notes / bars).toFixed(2), onsetsPerBar: +onsetsPerBar.toFixed(2), chromatic: +(chrom / Math.max(1, notes)).toFixed(3),
    sixteenths: +(sixteenths / Math.max(1, ev.length)).toFixed(3), ledgers: +(ledgers / Math.max(1, notes)).toFixed(3), maxChord, fifths: ks, staves: piece.score.staves.length };
}

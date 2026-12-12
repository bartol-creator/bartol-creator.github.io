// The library: real pieces shipped as pre-parsed JSON, and the player's own MusicXML imports.
// Imports live in IndexedDB on this device and, when signed in and small enough, in the Baki cloud.
import { targetsOf, slicePiece } from "./generator.js?v=15";
import * as mxl from "./mxl.js?v=15";
import { fingerScore } from "./fingering.js?v=15";

export const CLOUD_KEY = "primavista-imports";
export const CLOUD_MAX = 900 * 1024;
export const LEVEL_NAMES = ["First pieces", "Easy classics", "Two hands", "Concert favourites", "The big ones"];

let indexP = null;
export function loadIndex() {
  return indexP || (indexP = fetch("library/index.json?v=15").then(r => { if (!r.ok) throw new Error("Library unavailable offline"); return r.json(); }).catch(e => { indexP = null; throw e; }));
}

// A stored score back into a playable piece.
export function build(score) {
  const barLen = score.beats * 4 / score.beatType;
  const length = score.events.reduce((a, e) => Math.max(a, e.start + e.dur), 0);
  const bars = Math.max(1, Math.round(length / barLen));
  fingerScore(score);
  return { score, key: score.key, targets: targetsOf(score.events), beats: score.beats, barLen, length: bars * barLen, bars, seed: 0 };
}

const cache = new Map();
// A library piece or an import, by id ("imp:" prefix for imports). Resolves to { id, title, composer, level, key, bars, sections, bpm, piece }.
export async function load(id) {
  if (cache.has(id)) return cache.get(id);
  let doc;
  if (id.startsWith("imp:")) { doc = (await listImports()).find(x => x.id === id); if (!doc) throw new Error("This piece is no longer saved here."); }
  else { const r = await fetch(`library/${id}.json?v=15`); if (!r.ok) throw new Error("Could not load the piece"); doc = await r.json(); }
  const out = { ...doc, piece: build(doc.score) };
  // a section with nothing to play (trailing empty bars in a file) is dropped, never offered
  if (out.sections?.length) {
    const ok = out.sections.filter(([a, b]) => { const L = out.piece.barLen; return doc.score.events.some(e => !e.rest && e.pitches?.length && e.start >= a * L - 1e-6 && e.start < (b + 1) * L - 1e-6); });
    if (ok.length) out.sections = ok;
  }
  cache.set(id, out);
  return out;
}
export function cached(id) { return cache.get(id) || null; }
// The bars of one section (or the whole piece when sec is null), ready for Flow or Practice.
export function section(doc, sec) {
  if (sec == null) return doc.piece;
  const [a, b] = doc.sections[sec];
  return slicePiece(doc.piece, a, b);
}

/* ---------- imports: IndexedDB ---------- */
let dbP = null;
function db() {
  return dbP || (dbP = new Promise((res, rej) => {
    const q = indexedDB.open("pv-imports", 1);
    q.onupgradeneeded = () => q.result.createObjectStore("pieces", { keyPath: "id" });
    q.onsuccess = () => res(q.result);
    q.onerror = () => { dbP = null; rej(q.error); };
  }));
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction("pieces", mode), st = t.objectStore("pieces");
    const r = fn(st);
    t.oncomplete = () => res(r && "result" in r ? r.result : undefined);
    t.onerror = () => rej(t.error);
  });
}
export async function listImports() {
  try { return ((await tx("readonly", st => st.getAll())) || []).sort((a, b) => (b.added || 0) - (a.added || 0)); }
  catch (e) { return []; }
}

// Reads a file into a preview: { doc, warnings } where doc is ready to save.
export async function readImport(file) {
  if (file.size > mxl.LIMITS.bytes) throw new Error("That file is too large (over 4 MB).");
  const text = await mxl.readFile(file);
  const r = mxl.parse(text, file.name.replace(/\.(mxl|musicxml|xml)$/i, ""));
  const m = mxl.measure(r.piece);
  const level = Math.max(1, Math.min(5, 1 + (m.notesPerBar > 4) + (r.piece.score.staves.length > 1) + (m.notesPerBar > 8 || m.sixteenths > 0.15) + (m.notesPerBar > 12 || m.maxChord > 3)));
  const doc = { id: "imp:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: r.title, composer: r.composer || "", level, key: r.piece.key,
    bars: r.piece.bars, sections: r.sections, bpm: r.bpm || [72, 80, 88, 96, 104][level - 1], score: r.piece.score, added: Date.now(), imported: true };
  return { doc, warnings: r.warnings, measure: m };
}
export async function saveImport(doc) {
  await tx("readwrite", st => st.put(doc));
  cache.delete(doc.id);
  return pushCloud();
}
export async function deleteImport(id) {
  await tx("readwrite", st => st.delete(id));
  cache.delete(id);
  removed.add(id);
  return pushCloud();
}

/* ---------- imports: the Baki cloud ---------- */
// The cloud keeps the whole list under one key. Deleted ids are remembered so a merge doesn't bring them back.
const removed = new Set(JSON.parse(localStorage.getItem("pv-imports-removed") || "[]"));
const keepRemoved = () => { try { localStorage.setItem("pv-imports-removed", JSON.stringify([...removed].slice(-200))); } catch (e) {} };
export const cloudState = { size: 0, synced: false, tooBig: false };
const user = () => window.Baki && Baki.user();
async function pushCloud() {
  keepRemoved();
  const list = await listImports();
  const body = { v: 1, pieces: list, removed: [...removed] };
  const size = new Blob([JSON.stringify(body)]).size;
  cloudState.size = size; cloudState.tooBig = size > CLOUD_MAX;
  if (!user()) return "local";
  if (cloudState.tooBig) return "too-big";
  try { await Baki.save(CLOUD_KEY, body); cloudState.synced = true; return "cloud"; } catch (e) { return "error"; }
}
// On start and after signing in: pieces saved on another device arrive here, and this device's go up.
export async function syncCloud() {
  if (!user()) return "local";
  let remote;
  try { remote = await Baki.load(CLOUD_KEY); } catch (e) { return "error"; }
  const r = remote && remote.value && remote.value.v === 1 ? remote.value : null;
  const mine = await listImports();
  let added = 0;
  if (r) {
    (r.removed || []).forEach(id => removed.add(id));
    for (const id of removed) if (mine.some(p => p.id === id)) await tx("readwrite", st => st.delete(id));
    for (const p of r.pieces || []) if (!removed.has(p.id) && !mine.some(x => x.id === p.id)) { await tx("readwrite", st => st.put(p)); added++; }
  }
  const now = await listImports();
  const needPush = !r || now.length !== (r.pieces || []).length || now.some(p => !(r.pieces || []).some(x => x.id === p.id));
  if (needPush) await pushCloud(); else { cloudState.synced = true; keepRemoved(); }
  return added;
}

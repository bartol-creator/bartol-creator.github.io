// Progress: kept in localStorage and, when signed in to a Baki account, in Cloud Save under "primavista".
const KEY = "primavista.v1", CLOUD = "primavista";

function blank() {
  return {
    v: 1, updated: 0, levels: {}, notes: {}, days: {}, sessions: [], last: null, drills: {}, tempo: {}, daily: {}, pieces: {}, skills: { ivs: {}, zones: {}, keys: {} }, placed: null, placeAsked: false,
    settings: { input: null, piano: true, volume: 0.8, metronome: 0.7, micLatency: 70, labels: false, countIn: true, goal: 10,
      room: "hall", ambience: true, quality: "auto", accomp: null, adaptive: true, lookahead: "off" },
    stats: { maxCombo: 0, feverMs: 0, feverCount: 0, notesOk: -1, practiceFirst: 0, sessions: -1 },
    cosmetics: { equipped: { hall: "black", paper: "ivory", ink: "gold", trail: "sparks", keys: "lacquer" }, seen: [], known: null },
  };
}
export let data = read();
// sections starred before reviews existed get one, a day after they were last played
for (const p of Object.values(data.pieces || {})) for (const [k, st] of Object.entries(p.s || {})) {
  if (st > 0 && !(p.r && p.r[k])) (p.r || (p.r = {}))[k] = { n: 0, due: new Date(new Date((p.t || Date.now()) + 864e5).setHours(4, 0, 0, 0)).getTime() };
}
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }

function read() {
  try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); if (d && d.v === 1) return fill(merge(blank(), d)); } catch (e) {}
  return fill(blank());
}
// Saves from before the stats block existed: derive what can be derived.
function fill(d) {
  if (d.stats.notesOk < 0) d.stats.notesOk = Object.values(d.notes).reduce((a, n) => a + (n.ok || 0), 0);
  if (d.stats.sessions < 0) d.stats.sessions = d.sessions.length;
  return d;
}
export function stat(k, v, how = "add") {
  const s = data.stats;
  s[k] = how === "max" ? Math.max(s[k] || 0, v) : (s[k] || 0) + v;
}
export function practiceDays(d = data) { return Object.values(d.days).filter(x => x.ms > 60000).length; }
export function bestStreak(d = data) {
  const keys = [...new Set([...Object.keys(d.days).filter(k => d.days[k].ms > 60000), ...Object.keys(d.daily || {})])].sort();
  let best = 0, run = 0, prev = null;
  for (const k of keys) {
    const t = new Date(k + "T12:00:00").getTime();
    run = prev != null && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1;
    best = Math.max(best, run); prev = t;
  }
  return best;
}
function merge(a, b) { for (const k in b) a[k] = (b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) && a[k] && typeof a[k] === "object") ? merge(a[k], b[k]) : b[k]; return a; }

let cloudTimer = null, cloudReady = false;
// The version this device and the account last agreed on: { user, updated }. Lets a sync tell "only this device
// moved on" (push quietly) from "only the account moved on" (pull quietly) from "both did" (ask).
const BASE = "primavista.synced";
function base() { try { return JSON.parse(localStorage.getItem(BASE) || "null") || {}; } catch (e) { return {}; } }
function setBase(user, updated) { try { localStorage.setItem(BASE, JSON.stringify({ user, updated })); } catch (e) {} }
function push() {
  clearTimeout(cloudTimer); cloudTimer = null;
  const u = window.Baki && Baki.user();
  if (!u || !cloudReady) return Promise.resolve(false);
  const at = data.updated;
  return Baki.save(CLOUD, data).then(() => { setBase(u.username, at); return true; }, () => false);
}
export function save(cloud = true) {
  data.updated = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {}
  listeners.forEach(fn => fn(data));
  // never send anything up before this device has compared notes with the account, or a fresh device would
  // overwrite the account's progress with its empty one
  if (cloud && cloudReady && window.Baki && Baki.user()) {
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(push, 2500);
  }
}
// a save still waiting to go up leaves now when the tab is hidden or closed
const flush = () => { if (cloudTimer) push(); };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
addEventListener("pagehide", flush);

export function hasProgress(d = data) { return Object.keys(d.levels).length > 0 || d.sessions.length > 0; }

// On start and after signing in: bring the cloud copy and this device together.
let syncing = null;
export function sync() { return syncing || (syncing = doSync().finally(() => { syncing = null; })); }
async function doSync() {
  cloudReady = false;
  const u = window.Baki && Baki.user();
  if (!u) return "local";
  let remote = null;
  try { remote = await Baki.load(CLOUD); } catch (e) { return "error"; }
  if ((Baki.user() || {}).username !== u.username) return "error";
  cloudReady = true;
  const r = remote && remote.value && remote.value.v === 1 ? remote.value : null;
  const b = base(), mine = b.user === u.username;
  if (!r) { if (hasProgress()) await push(); else setBase(u.username, data.updated); return "pushed"; }
  if (!hasProgress()) { take(r); setBase(u.username, data.updated); return "pulled"; }
  if (r.updated === data.updated) { setBase(u.username, data.updated); return "same"; }
  if (mine && r.updated === b.updated) { await push(); return "pushed"; }          // only this device moved on
  if (mine && data.updated === b.updated) { take(r); setBase(u.username, data.updated); return "pulled"; }   // only the account did
  const lines = d => [`${countStars(d)} stars`, `${d.sessions.length} sessions`, `${Math.round(totalMs(d) / 60000)} min practised`];
  const pick = await Baki.choose({ lines: lines(data), when: data.updated }, { lines: lines(r), when: r.updated || remote.modified });
  if (pick === "cloud") { take(r); setBase(u.username, data.updated); return "pulled"; }
  await push();
  return "pushed";
}
// Replaces this device's progress with the account's, keeping its own timestamp so both sides agree.
function take(r) {
  const fresh = fill(merge(blank(), JSON.parse(JSON.stringify(r))));
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, fresh);
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {}
  listeners.forEach(fn => fn(data));
}

export function countStars(d = data) {
  let n = 0;
  for (const id in d.levels) n += levelStars(id, d);
  return n;
}
export function drillStars(id, d = data) { return d.drills?.[id]?.stars || 0; }
// Flow tempo is kept per level; old saves only had one global ratio, which stays the fallback.
export function levelBpm(lv) {
  const t = data.tempo?.[lv.id];
  return t ? t : Math.round(lv.bpm * (data.settings.tempo || 1));
}
export function setLevelBpm(lv, bpm) { (data.tempo || (data.tempo = {}))[lv.id] = bpm; }
export function levelStars(id, d = data) {
  const l = d.levels[id];
  if (!l) return 0;
  return Math.max(l.rush?.stars || 0, l.flow?.stars || 0, l.practice?.stars || 0);
}
function totalMs(d) { let t = 0; for (const k in d.days) t += d.days[k].ms || 0; return t; }

export function today() { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
export function dayKey(offset) { const d = new Date(); d.setDate(d.getDate() - offset); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
export function streak() {
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const d = data.days[dayKey(i)];
    if ((d && d.ms > 60000) || data.daily?.[dayKey(i)]) n++;   // today's piece keeps the streak alive on its own
    else if (i === 0) continue;   // today not yet practised doesn't break the streak
    else break;
  }
  return n;
}

// Called for every judged note.
export function noteResult(midi, ok, ms) {
  const n = data.notes[midi] || (data.notes[midi] = { n: 0, ok: 0, ms: 0, r: [] });
  n.n++;
  const timed = ms != null;
  if (ok) { n.ok++; data.stats.notesOk++; }
  if (ok && timed) { n.ms += Math.min(9999, ms); n.tc = (n.tc || 0) + 1; }
  n.r.push(ok ? (timed ? Math.min(9999, Math.round(ms)) : 1500) : -1);
  if (n.r.length > 20) n.r.shift();
  const d = data.days[today()] || (data.days[today()] = { ms: 0, notes: 0, ok: 0 });
  d.notes++; if (ok) d.ok++;
}
// Skills beside single notes: the leap into a note, where it sits on the staves, and the key. Same shape as notes.
export const IV_NAMES = { 0: "Repeated notes", 2: "Steps (2nds)", 3: "3rds", 4: "4ths", 5: "5ths", 6: "6ths", 7: "7ths", 8: "Octaves", 9: "Wide leaps" };
export const ZONE_NAMES = { lo: "Ledger lines below the bass", bass: "Bass staff", mid: "Around middle C", treb: "Treble staff", hi: "Ledger lines above the treble" };
export function ivClass(semi) { const a = Math.abs(semi); return a === 0 ? 0 : a <= 2 ? 2 : a <= 4 ? 3 : a <= 6 ? 4 : a === 7 ? 5 : a <= 9 ? 6 : a <= 11 ? 7 : a === 12 ? 8 : 9; }
export function zoneOf(m) { return m < 43 ? "lo" : m <= 57 ? "bass" : m <= 63 ? "mid" : m <= 77 ? "treb" : "hi"; }
function skillHit(kind, k, ok, ms) {
  const box = data.skills[kind] || (data.skills[kind] = {});
  const n = box[k] || (box[k] = { n: 0, ok: 0, ms: 0, tc: 0, r: [] });
  n.n++; if (ok) n.ok++;
  if (ok && ms != null) { n.ms += Math.min(9999, ms); n.tc++; }
  n.r.push(ok ? (ms != null ? Math.min(9999, Math.round(ms)) : 1500) : -1);
  if (n.r.length > 30) n.r.shift();
}
// One target (a note or chord) judged: prevTop is the top note of the target before it, for the leap.
export function targetResult(midis, prevTop, key, ok, ms) {
  const top = Math.max(...midis);
  if (prevTop != null) skillHit("ivs", ivClass(top - prevTop), ok, ms);
  new Set(midis.map(zoneOf)).forEach(z => skillHit("zones", z, ok, ms));
  if (key) skillHit("keys", key, ok, ms);
}
const recentAcc = n => n.r.length ? n.r.filter(x => x >= 0).length / n.r.length : 1;
// How much each interval class, zone and key should come up: 1 for solid, up to 3 for shaky (needs 6+ tries).
export function bias() {
  const w = kind => { const o = {}; for (const k in data.skills[kind] || {}) { const n = data.skills[kind][k]; if (n.r.length >= 6) o[k] = 1 + Math.max(0, Math.min(2, (0.97 - recentAcc(n)) * 6)); } return o; };
  return { ivs: w("ivs"), zones: w("zones"), keys: w("keys") };
}
// The library: best stars per section and for the whole piece, and the tempo last used.
export function pieceRec(id) { return data.pieces[id] || { s: {}, whole: 0 }; }
export function recordPiece(id, sec, stars, bpm, hand = null, title = "") {
  const p = data.pieces[id] || (data.pieces[id] = { s: {}, whole: 0 });
  if (bpm) p.bpm = bpm;
  if (title) p.title = title;
  p.t = Date.now();
  // one hand alone keeps its own stars; the section's star (and the whole piece) need both hands
  if (hand != null) { const h = p.h || (p.h = {}), k = (sec == null ? "w" : sec) + ":" + hand; h[k] = Math.max(h[k] || 0, stars); return null; }
  if (sec == null) p.whole = Math.max(p.whole || 0, stars); else p.s[sec] = Math.max(p.s[sec] || 0, stars);
  return scheduleReview(p, sec, stars);
}
// Spaced review: a section played well comes back after 1, 3, 7, 14, 30, then 60 days; a weak round brings it
// back tomorrow. Returns { days } until the next time.
const GAPS = [1, 3, 7, 14, 30, 60];
function scheduleReview(p, sec, stars) {
  if (!stars) return null;
  const r = p.r || (p.r = {}), k = sec == null ? "w" : String(sec), x = r[k] || { n: 0 };
  const wasDue = x.due && x.due <= Date.now() + 36e5 * 6;
  if (stars >= 2 && (wasDue || !x.due)) x.n = Math.min(GAPS.length - 1, (x.due ? x.n + 1 : 0));
  else if (stars < 2) x.n = 0;
  const days = GAPS[x.n] * (stars === 3 && x.n > 0 ? 1.25 : 1);
  x.due = startOfDay(Date.now() + days * 864e5); x.last = Date.now();
  r[k] = x;
  return { days: Math.round(days) };
}
const startOfDay = ms => { const d = new Date(ms); d.setHours(4, 0, 0, 0); return d.getTime(); };
// Sections whose review day has come, the longest overdue first: [{ id, sec, title, due, n }].
export function dueReviews(d = data) {
  const now = Date.now(), out = [];
  for (const [id, p] of Object.entries(d.pieces || {})) for (const [k, x] of Object.entries(p.r || {})) {
    if (x.due && x.due <= now) out.push({ id, sec: k === "w" ? null : +k, title: p.title || id, due: x.due, n: x.n });
  }
  return out.sort((a, b) => a.due - b.due);
}
export function reviewOf(id, sec, d = data) { return d.pieces?.[id]?.r?.[sec == null ? "w" : String(sec)] || null; }
export function addPractice(ms) {
  const d = data.days[today()] || (data.days[today()] = { ms: 0, notes: 0, ok: 0 });
  d.ms += ms;
}
// Weight per midi for picking notes: weak and slow notes come up more often.
export function weights() {
  const w = {};
  for (const m in data.notes) {
    const r = data.notes[m].r;
    if (!r.length) continue;
    const errs = r.filter(x => x < 0).length / r.length;
    const oks = r.filter(x => x >= 0);
    const avg = oks.length ? oks.reduce((a, b) => a + b, 0) / oks.length : 3000;
    w[m] = 1 + errs * 3 + Math.min(2, Math.max(0, (avg - 900) / 1200));
  }
  // shaky regions of the staff pull their notes up too, played or not
  const zb = bias().zones;
  if (Object.keys(zb).length) for (let m = 21; m <= 108; m++) { const z = zb[zoneOf(m)]; if (z && z > 1) w[m] = (w[m] || 1) * (1 + (z - 1) * 0.5); }
  return w;
}

export function recordSession(s) {
  data.sessions.unshift(s);
  data.stats.sessions++;
  if (data.sessions.length > 60) data.sessions.length = 60;
  if (s.drill) {
    // drills keep their own best, apart from the path: they never move "last" or count toward path stars
    const prev = data.drills[s.level];
    if (!prev || s.stars > prev.stars || (s.stars === prev.stars && (s.points || 0) > (prev.points || 0)))
      data.drills[s.level] = { stars: s.stars, accuracy: s.accuracy, avgMs: s.avgMs, score: s.score, points: s.points, t: s.t };
  } else if (s.level !== "free") {
    const l = data.levels[s.level] || (data.levels[s.level] = {});
    const prev = l[s.mode];
    const better = !prev || s.stars > prev.stars || (s.stars === prev.stars && (s.points || 0) > (prev.points || 0));
    if (better) l[s.mode] = { stars: s.stars, accuracy: s.accuracy, avgMs: s.avgMs, score: s.score, points: s.points, t: s.t };
    data.last = s.level;
  }
  save();
}

// Today's piece: one seed per calendar day, the same for everyone on this device that day.
export function dailySeed(key = today()) { let h = 2166136261; for (const c of "pv-daily-" + key) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

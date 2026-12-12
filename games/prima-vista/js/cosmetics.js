// The dressing room: halls, papers, inks, trails and keyboards, each won by a milestone. Ownership is never
// stored, only worked out from progress, so it can't drift out of sync with the save.
import * as store from "./store.js?v=15";
import { CHAPTERS, LEVELS } from "./curriculum.js?v=15";

export const CATS = [
  { id: "hall", name: "Hall" }, { id: "paper", name: "Paper" }, { id: "ink", name: "Ink" },
  { id: "trail", name: "Trail" }, { id: "keys", name: "Keys" },
];

const chapterDone = ci => CHAPTERS[ci].levels.every(l => store.levelStars(l.id) > 0);
const chapterCount = ci => CHAPTERS[ci].levels.filter(l => store.levelStars(l.id) > 0).length;
const threeStar = () => LEVELS.filter(l => store.levelStars(l.id) >= 3).length;
const flowThree = () => LEVELS.some(l => (store.data.levels[l.id]?.flow?.stars || 0) >= 3) ? 1 : 0;
const S = () => store.data.stats;

// Each item: progress() returns [have, need].
export const ITEMS = [
  { cat: "hall", id: "black", name: "Concert Black", desc: "Lacquer, gold and a single light", sw: ["#08070a", "#d8b26a"] },
  { cat: "hall", id: "velvet", name: "Velvet Opera", desc: "Deep red boxes and warm light", sw: ["#1a060b", "#e2a36c"], cond: "Earn 15 stars", progress: () => [store.countStars(), 15] },
  { cat: "hall", id: "moonlight", name: "Moonlight Sonata", desc: "Midnight blue, silver light", sw: ["#060a16", "#c9d4ea"], cond: "Finish Chapter III", progress: () => [chapterCount(2), CHAPTERS[2].levels.length] },
  { cat: "hall", id: "emerald", name: "Emerald Salon", desc: "Green silk and candlelight", sw: ["#04110c", "#d9c48a"], cond: "Reach a 7-day streak", progress: () => [store.bestStreak(), 7] },
  { cat: "hall", id: "golden", name: "Golden Age", desc: "A gilded hall in full light", sw: ["#120d05", "#f3cf7a"], cond: "Earn 60 stars", progress: () => [store.countStars(), 60] },

  { cat: "paper", id: "ivory", name: "Ivory", desc: "Clean engraved ivory", sw: ["#f3ead8", "#1d1813"] },
  { cat: "paper", id: "parchment", name: "Parchment", desc: "Aged paper, darkened edges", sw: ["#e6d1a6", "#2b1e10"], cond: "Play 25 sessions", progress: () => [S().sessions, 25] },
  { cat: "paper", id: "manuscript", name: "Manuscript", desc: "Hand-ruled lines, brown ink", sw: ["#eee0c2", "#4a2e17"], cond: "100 first-try notes in Practice", progress: () => [S().practiceFirst, 100] },
  { cat: "paper", id: "noir", name: "Noir", desc: "A black page in gold ink", sw: ["#151217", "#e6c77a"], cond: "Reach Fever 10 times", progress: () => [S().feverCount, 10] },

  { cat: "ink", id: "gold", name: "Gold", desc: "Notes you play turn gold", sw: ["#b8862f", "#f5deaa"] },
  { cat: "ink", id: "rose", name: "Rose Gold", desc: "A warm pink glow", sw: ["#c26a5c", "#f6c4b4"], cond: "Reach a combo of 50", progress: () => [S().maxCombo, 50] },
  { cat: "ink", id: "platinum", name: "Platinum", desc: "Cool, bright silver", sw: ["#7f8ba0", "#eef2f8"], cond: "3 stars on a Flow level", progress: () => [flowThree(), 1] },
  { cat: "ink", id: "sapphire", name: "Sapphire", desc: "Deep blue fire", sw: ["#2c5bb5", "#a9c4ff"], cond: "Play 500 correct notes", progress: () => [S().notesOk, 500] },

  { cat: "trail", id: "sparks", name: "Gold Sparks", desc: "Bright sparks fly from each note", sw: ["#d8b26a", "#fff3d6"] },
  { cat: "trail", id: "petals", name: "Rose Petals", desc: "Petals drift off the page", sw: ["#de707c", "#f4d6a0"], cond: "3 stars on 5 levels", progress: () => [threeStar(), 5] },
  { cat: "trail", id: "starlight", name: "Starlight", desc: "Twinkling silver stars", sw: ["#c8dcff", "#ffffff"], cond: "Play 2,000 correct notes", progress: () => [S().notesOk, 2000] },
  { cat: "trail", id: "embers", name: "Embers", desc: "Rising embers from the fire", sw: ["#ff8a28", "#ffd27a"], cond: "Spend 5 minutes in Fever", progress: () => [Math.floor(S().feverMs / 60000), 5] },

  { cat: "keys", id: "lacquer", name: "Black Lacquer", desc: "The classic concert grand", sw: ["#111", "#f4ecdc"] },
  { cat: "keys", id: "walnut", name: "Walnut", desc: "A warm wooden upright", sw: ["#5a3720", "#f1e6cf"], cond: "Practise on 10 days", progress: () => [store.practiceDays(), 10] },
  { cat: "keys", id: "white", name: "White Grand", desc: "A white piano under the lights", sw: ["#f4f1ea", "#1b1b1f"], cond: "Finish Chapter VI", progress: () => [chapterCount(5), CHAPTERS[5].levels.length] },
  { cat: "keys", id: "goldleaf", name: "Gold Leaf", desc: "Sharps and flats in gold", sw: ["#c99a3c", "#fff2cf"], cond: "3 stars on every level", progress: () => [threeStar(), LEVELS.length] },
];
export const key = it => it.cat + ":" + it.id;
export function owned(it) { if (!it.progress) return true; const [a, b] = it.progress(); return a >= b; }
export function ownedAll() { return ITEMS.filter(owned); }
export function equipped() { return store.data.cosmetics.equipped; }

export function apply() {
  const e = equipped(), html = document.documentElement;
  for (const c of CATS) {
    const it = ITEMS.find(i => i.cat === c.id && i.id === e[c.id]);
    const ok = it && owned(it);
    html.dataset[c.id === "keys" ? "keys" : c.id] = ok ? it.id : ITEMS.find(i => i.cat === c.id).id;
  }
}
export function equip(cat, id) {
  store.data.cosmetics.equipped[cat] = id;
  store.save();
  apply();
}

// Items that became owned since the last check. The first check only records what is already owned.
export function newlyOwned() {
  const cos = store.data.cosmetics;
  const now = ownedAll().map(key);
  if (!cos.known) { cos.known = now; cos.seen = [...now]; store.save(); return []; }
  const fresh = now.filter(k => !cos.known.includes(k));
  if (fresh.length) { cos.known = [...cos.known, ...fresh]; store.save(); }
  return fresh.map(k => ITEMS.find(i => key(i) === k));
}
export function unseen() { const s = store.data.cosmetics.seen; return ownedAll().filter(i => !s.includes(key(i))); }
export function markSeen(it) { const s = store.data.cosmetics.seen; if (!s.includes(key(it))) { s.push(key(it)); store.save(); } }

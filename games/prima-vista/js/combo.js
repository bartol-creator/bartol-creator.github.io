// Combo and fever. Every correct note in a row adds one; a slip breaks it. Tiers multiply points only,
// never stars. Tier 3 and up is fever: the hall turns amber, the paper gets a gold edge, sparks double.
import * as fx from "./fx.js?v=15";
import * as hall from "./hall.js?v=15";
import * as sfx from "./sfx.js?v=15";
import * as audio from "./audio.js?v=15";

export const TIERS = [0, 10, 25, 50];   // ×1 from 0, ×2 from 10, ×3 (fever) from 25, ×4 from 50
const CHIMES = [null, 88, 91, 96];       // E6, G6, C7

export function createCombo(stage, { tonic = 60 } = {}) {
  const el = document.createElement("div");
  el.className = "combo";
  el.innerHTML = `<b class="combo-n">0</b><span class="combo-x"></span><small>combo</small>`;
  stage.appendChild(el);
  const n = el.querySelector(".combo-n"), x = el.querySelector(".combo-x");
  const paper = stage.querySelector(".paper");

  const c = {
    count: 0, max: 0, tier: 0, mult: 1, bonus: 0,
    feverMs: 0, feverCount: 0, feverSince: 0,
    hit(base = 10) {
      c.count++;
      c.max = Math.max(c.max, c.count);
      c.bonus += base * (c.mult - 1);
      const tier = TIERS.filter(v => c.count >= v).length - 1;
      requestAnimationFrame(() => {
        n.textContent = c.count;
        el.classList.toggle("on", c.count >= 3);
        fx.bump(n, tier >= 2 ? 1.18 : 1.12);
      });
      if (tier !== c.tier) setTier(tier);
      return c.mult;
    },
    miss() {
      const was = c.count;
      c.count = 0;
      if (c.tier) setTier(0);
      requestAnimationFrame(() => {
        if (was >= 10) {
          const r = n.getBoundingClientRect();
          fx.shards(r.left + r.width / 2, r.top + r.height / 2, 14, [216, 178, 106]);
          el.classList.add("broke");
          setTimeout(() => el.classList.remove("broke"), 520);
          sfx.dun();
        }
        n.textContent = "0";
        el.classList.remove("on");
      });
    },
    end() {
      if (c.feverSince) { c.feverMs += performance.now() - c.feverSince; c.feverSince = 0; }
      hall.fever(0); hall.narrow(0);
      audio.setWetBoost(0);
      sfx.padStop();
      paper?.classList.remove("fever", "fever2");
      document.documentElement.classList.remove("in-fever");
      el.remove();
    },
    get fever() { return c.tier >= 2; },
  };

  function setTier(tier) {
    const up = tier > c.tier, wasFever = c.tier >= 2;
    c.tier = tier; c.mult = tier + 1;
    const fever = tier >= 2;
    requestAnimationFrame(() => {
      x.textContent = tier ? "×" + c.mult : "";
      el.dataset.tier = tier;
      if (up && tier) { x.classList.remove("flip"); void x.offsetWidth; x.classList.add("flip"); }
      paper?.classList.toggle("fever", fever);
      paper?.classList.toggle("fever2", tier >= 3);
      document.documentElement.classList.toggle("in-fever", fever);
    });
    if (up && CHIMES[tier]) sfx.chime(CHIMES[tier]);
    hall.fever(fever ? (tier >= 3 ? 2 : 1) : 0);
    if (fever && !wasFever) {
      c.feverCount++; c.feverSince = performance.now();
      audio.setWetBoost(0.1);
      sfx.feverStart();
      sfx.padStart(tonic - 12);
      requestAnimationFrame(() => {
        const r = stage.getBoundingClientRect();
        fx.word("Fever", r.left + r.width / 2, r.top + r.height * 0.42, { size: Math.min(110, r.width / 6), life: 0.9, rise: 20 });
      });
    } else if (!fever && wasFever) {
      c.feverMs += performance.now() - c.feverSince; c.feverSince = 0;
      audio.setWetBoost(0);
      sfx.padStop();
      requestAnimationFrame(() => {
        if (!paper) return;
        const r = paper.getBoundingClientRect();
        for (let i = 0; i < 4; i++) fx.shards(r.left + Math.random() * r.width, r.top, 4);
      });
    }
  }
  return c;
}

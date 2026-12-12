// The keyboard strip: shows what you play (gold = right, rose = wrong) and hints. Not an input.
import { isBlack } from "./theory.js?v=15";
const NS = "http://www.w3.org/2000/svg";

export function keyboard(svg, lo = 36, hi = 96) {
  // widen to whole octaves from C to C
  lo = Math.max(21, lo - ((lo % 12) + 12) % 12);
  hi = Math.min(108, hi + (12 - ((hi % 12) + 12) % 12) % 12);
  svg.innerHTML = "";
  const whites = [];
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
  const W = 20, H = 110, BW = 12, BH = 68;
  const width = whites.length * W;
  svg.setAttribute("viewBox", `0 -6 ${width} ${H + 8}`);
  svg.setAttribute("preserveAspectRatio", "none");
  const keys = new Map();
  const add = (tag, a, cls) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (cls) e.setAttribute("class", cls); svg.appendChild(e); return e; };
  add("rect", { x: 0, y: -6, width, height: 6 }, "felt");
  add("rect", { x: 0, y: -1.2, width, height: 1.2 }, "felt-lip");
  whites.forEach((m, i) => {
    keys.set(m, add("rect", { x: i * W + 0.5, y: 0, width: W - 1, height: H, rx: 2.5, "data-m": m }, "w"));
    add("rect", { x: i * W + 0.5, y: H - 5, width: W - 1, height: 5, rx: 2 }, "w-edge");
    if (m % 12 === 0) { const t = add("text", { x: i * W + W / 2, y: H - 10 }, "lbl"); t.textContent = "C" + (Math.floor(m / 12) - 1); }
  });
  add("rect", { x: 0, y: 0, width, height: 16 }, "w-shade");
  whites.forEach((m, i) => {
    if (m + 1 <= hi && isBlack(m + 1)) {
      const off = { 1: -1.5, 3: 1.5, 6: -2, 8: 0, 10: 2 }[(m + 1) % 12] || 0;
      keys.set(m + 1, add("rect", { x: (i + 1) * W - BW / 2 + off, y: 0, width: BW, height: BH, rx: 1.8, "data-m": m + 1 }, "b"));
      add("rect", { x: (i + 1) * W - BW / 2 + off + 2, y: BH - 9, width: BW - 4, height: 7, rx: 1.2 }, "b-bevel");
      add("rect", { x: (i + 1) * W - BW / 2 + off + 1.6, y: 1, width: 3, height: BH - 12, rx: 1.2 }, "b-gloss");
    }
  });
  const marks = new Map();
  return {
    lo, hi, svg,
    // Where a key is on screen: its centre and the top of the keys, for beams from the staff.
    keyX(m) {
      const k = keys.get(m);
      if (!k) return null;
      const r = k.getBoundingClientRect(), s = svg.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: s.top + 4, bottom: r.bottom };
    },
    set(m, cls) {
      const k = keys.get(m);
      if (!k) return;
      const base = isBlack(m) ? "b" : "w";
      if (cls) { marks.set(m, cls); k.setAttribute("class", base + " " + cls); }
      else { marks.delete(m); k.setAttribute("class", base); }
    },
    hint(ms) {
      for (const [m, c] of marks) if (c === "hint") this.set(m, null);
      (ms || []).forEach(m => { if (!marks.has(m)) this.set(m, "hint"); });
    },
    clear() { for (const m of [...marks.keys()]) this.set(m, null); },
    flash(m, cls, ms = 260) { this.set(m, cls); setTimeout(() => { if (marks.get(m) === cls) this.set(m, null); }, ms); },
  };
}

// The shared gradients used by every keyboard, star and chart on the page.
export function injectDefs() {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("width", "0"); s.setAttribute("height", "0"); s.setAttribute("aria-hidden", "true");
  s.style.position = "absolute";
  s.innerHTML = `<defs>
    <linearGradient id="ivory" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ded5c2"/><stop offset=".18" stop-color="#f1eadb"/><stop offset=".86" stop-color="#fcf9f1"/><stop offset=".9" stop-color="#e8dfcd"/><stop offset="1" stop-color="#c9bea7"/></linearGradient>
    <linearGradient id="keyshade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".42"/><stop offset=".35" stop-color="#000" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
    <linearGradient id="bgloss" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".55" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
    <linearGradient id="ebony" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#1a171c"/><stop offset=".8" stop-color="#2c2830"/><stop offset=".92" stop-color="#3e3943"/><stop offset="1" stop-color="#121014"/></linearGradient>
    <linearGradient id="walnut" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#3b2414"/><stop offset=".5" stop-color="#6a4227"/><stop offset=".85" stop-color="#8a5a36"/><stop offset="1" stop-color="#2a170b"/></linearGradient>
    <linearGradient id="pearl" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#1b1b1f"/><stop offset=".85" stop-color="#2e2e34"/><stop offset="1" stop-color="#0c0c0e"/></linearGradient>
    <linearGradient id="goldleaf" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#8f6a26"/><stop offset=".35" stop-color="#e9c776"/><stop offset=".55" stop-color="#fff0c2"/><stop offset=".8" stop-color="#c99a3c"/><stop offset="1" stop-color="#7a571c"/></linearGradient>
    <filter id="wobble"><feTurbulence type="fractalNoise" baseFrequency=".02 .4" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="2.2"/></filter>
    <filter id="fibre" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9 .06" numOctaves="2" seed="9"/><feColorMatrix values="0 0 0 0 .4  0 0 0 0 .32  0 0 0 0 .2  0 0 0 .06 0"/></filter>
    <linearGradient id="goldkey" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#c79a4a"/><stop offset=".7" stop-color="#f3d996"/><stop offset="1" stop-color="#b38438"/></linearGradient>
    <linearGradient id="stargrad" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fbe9b9"/><stop offset=".5" stop-color="#ddb66b"/><stop offset="1" stop-color="#a17a3a"/></linearGradient>
    <linearGradient id="ringgrad" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#f7e3b2"/><stop offset="1" stop-color="#b08540"/></linearGradient>
    <linearGradient id="bargrad" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#e7c57f"/><stop offset="1" stop-color="#6e5328"/></linearGradient>
  </defs>`;
  document.body.prepend(s);
}

export function starSvg(on) {
  return `<svg class="star${on ? " on" : ""}" viewBox="0 0 24 24"><path d="M12 2.6l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.9l-5.8 3.2 1.4-6.4L2.7 9.3l6.5-.7z"/></svg>`;
}

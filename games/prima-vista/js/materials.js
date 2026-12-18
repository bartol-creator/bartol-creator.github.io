// Materials: small texture tiles drawn once at boot and handed to CSS as custom properties, so lacquer, paper,
// velvet and brass get a real surface without downloading a single image. Every tile is a few KB and repeats.
// stage.css gives each variable a transparent default, so the page still renders if this never runs.

function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function tile(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  paint(c.getContext("2d"), w, h);
  return `url(${c.toDataURL("image/png")})`;
}

export function init() {
  const r = rng(20261212), set = (k, v) => document.documentElement.style.setProperty(k, v);
  try {
    // grain: fine luminance noise for lacquer and brass, never more than a whisper
    set("--tex-grain", tile(128, 128, (g, w, h) => {
      const d = g.createImageData(w, h);
      for (let i = 0; i < d.data.length; i += 4) {
        const v = r() < 0.5 ? 0 : 255;
        d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 4 + r() * 9;
      }
      g.putImageData(d, 0, 0);
    }));
    // paper: long pale fibres and a faint cloudy formation, multiplied over the ivory gradient
    set("--tex-paper", tile(256, 256, (g, w, h) => {
      for (let i = 0; i < 26; i++) {
        const x = r() * w, y = r() * h, rad = 20 + r() * 60;
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, `rgba(120, 88, 40, ${0.018 + r() * 0.02})`); gr.addColorStop(1, "rgba(120, 88, 40, 0)");
        g.fillStyle = gr;
        for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.save(); g.translate(ox, oy); g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore(); }
      }
      g.lineCap = "round";
      for (let i = 0; i < 520; i++) {
        const x = r() * w, y = r() * h, len = 3 + r() * 14, a = (r() - 0.5) * 0.9 + (r() < 0.5 ? 0 : Math.PI);
        g.strokeStyle = r() < 0.7 ? `rgba(110, 80, 40, ${0.03 + r() * 0.05})` : `rgba(255, 252, 240, ${0.12 + r() * 0.12})`;
        g.lineWidth = 0.4 + r() * 0.6;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + (r() - 0.5) * 3, y + Math.sin(a) * len * 0.5 + (r() - 0.5) * 3, x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
      }
      const d = g.getImageData(0, 0, w, h);
      for (let i = 0; i < d.data.length; i += 4) if (r() < 0.25) { d.data[i] = 120; d.data[i + 1] = 90; d.data[i + 2] = 50; d.data[i + 3] = Math.max(d.data[i + 3], 6 * r()); }
      g.putImageData(d, 0, 0);
    }));
    // velvet: a vertical nap with crushed patches, laid as a dark veil over the hall's curtain colour
    set("--tex-velvet", tile(96, 96, (g, w, h) => {
      const col = Array.from({ length: w }, () => r());
      const d = g.createImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, crush = 0.5 + 0.5 * Math.sin((x * 0.21 + y * 0.07) + Math.sin(y * 0.09) * 2);
        const v = col[x] * 0.55 + crush * 0.3 + r() * 0.15;
        d.data[i] = d.data[i + 1] = d.data[i + 2] = 0; d.data[i + 3] = 40 + v * 110;
      }
      g.putImageData(d, 0, 0);
    }));
    // brushed brass: horizontal streaks, light and dark, laid over the gold gradients
    set("--tex-brass", tile(256, 64, (g, w, h) => {
      for (let y = 0; y < h; y++) {
        let x = 0;
        while (x < w) {
          const len = 8 + r() * 90, lite = r() < 0.5;
          g.fillStyle = lite ? `rgba(255, 250, 230, ${r() * 0.16})` : `rgba(60, 36, 8, ${r() * 0.14})`;
          g.fillRect(x, y, len, 1); x += len;
        }
      }
    }));
  } catch (e) { /* a locked-down canvas just means plain surfaces */ }
}

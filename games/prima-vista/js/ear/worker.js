// The ear: resamples the microphone to 16 kHz, cuts it into the log-mel frames the piano model was trained on and
// runs the model frame by frame. Posts each frame's 88 key-onset probabilities with the audio-clock time it shows.
import { melFrame, SR, NFFT, HOP, NMEL } from "./mel.js?v=15";
import { Ear, parseWeights, LOOK } from "./ear.js?v=15";

let yOut = 0, paused = true, ear = null, srIn = 0, step = 0, first = -1, xin = new Float32Array(0), x0 = 0, pos = 0;
let y = new Float32Array(SR * 4), yN = 0, nextFrame = 0, mel = new Float32Array(NMEL), spent = 0, frames = 0;
const HALF = 24, FC = 7600;
function reset() { yOut = 0; first = -1; xin = new Float32Array(0); x0 = 0; pos = 0; yN = 0; nextFrame = 0; ear && ear.reset(); spent = 0; frames = 0; }
const kernel = d => { if (Math.abs(d) >= HALF) return 0; const w = 0.42 + 0.5 * Math.cos(Math.PI * d / HALF) + 0.08 * Math.cos(2 * Math.PI * d / HALF), a = 2 * FC / srIn, u = Math.PI * a * d; return a * (d === 0 ? 1 : Math.sin(u) / u) * w; };

function feed(x, at, sr) {
  if (sr !== srIn) { srIn = sr; step = sr / SR; reset(); }
  if (first < 0) first = at;
  // append raw input (absolute index x0 is xin[0])
  const nx = new Float32Array(xin.length + x.length); nx.set(xin); nx.set(x, xin.length); xin = nx;
  // resample everything we can (needs HALF samples after the output position)
  while (pos + HALF < x0 + xin.length) {
    const c = Math.floor(pos); let s = 0;
    for (let k = c - HALF + 1; k <= c + HALF; k++) { const i = k - x0; if (i >= 0) s += xin[i] * kernel(pos - k); }
    if (yN >= y.length) { y.copyWithin(0, y.length - NFFT * 2); yN = NFFT * 2; }
    y[yN++] = s; yOut++; pos += step;
  }
  const keep = Math.floor(pos) - HALF - x0; if (keep > 0) { xin = xin.slice(keep); x0 += keep; }
  // a mel frame t is centred on 16 kHz sample t*HOP
  while (nextFrame * HOP + NFFT / 2 <= yOut) {
    const start = nextFrame * HOP - NFFT / 2, off = start - (yOut - yN);
    if (start >= 0 && off >= 0) {
      const t0 = performance.now();
      melFrame(y, off, mel);
      const p = ear.push(mel);
      spent += performance.now() - t0; frames++;
      if (p) { const f = nextFrame - LOOK; postMessage({ p: p.slice(), t: (first + f * HOP * step) / srIn, ms: spent / frames }); }
    }
    nextFrame++;
  }
}
onmessage = async e => {
  const d = e.data;
  if (d.load) {
    try {
      const [hdr, bin] = await Promise.all([fetch(d.load + ".json").then(r => r.json()), fetch(d.load + ".bin").then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })]);
      ear = new Ear(parseWeights(hdr, bin)); postMessage({ ready: true });
    } catch (err) { postMessage({ error: String(err) }); }
  } else if (d.port) d.port.onmessage = m => { if (ear && !paused) feed(m.data.x, m.data.at, m.data.sr); };
  else if ("run" in d) { paused = !d.run; reset(); }
};

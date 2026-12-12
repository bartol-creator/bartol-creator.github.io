// Log-mel frames exactly as Magenta's Onsets & Frames expects: 16 kHz, 2048 FFT, hop 512, 229 HTK mel bands from 30 Hz, power dB, top 80 dB per frame.
export const SR = 16000, NFFT = 2048, HOP = 512, NMEL = 229;
const hz2mel = h => 1125 * Math.log(1 + h / 700), mel2hz = m => 700 * (Math.exp(m / 1125) - 1);
export const WIN = Float32Array.from({ length: NFFT }, (_, i) => 0.5 * (1 - Math.cos(2 * Math.PI * i / (NFFT - 1))));
// sparse filterbank: for each band, first bin and weights
export const BANK = (() => {
  const nb = NFFT / 2 + 1, ff = Array.from({ length: nb }, (_, i) => i * (SR / 2) / (nb - 1));
  const lo = hz2mel(30), hi = hz2mel(SR / 2), mf = Array.from({ length: NMEL + 2 }, (_, i) => mel2hz(lo + (hi - lo) * i / (NMEL + 1)));
  const out = [];
  for (let i = 0; i < NMEL; i++) {
    const w = [], en = 2 / (mf[i + 2] - mf[i]); let first = -1;
    for (let j = 0; j < nb; j++) { const v = Math.max(0, Math.min((ff[j] - mf[i]) / (mf[i + 1] - mf[i]), (mf[i + 2] - ff[j]) / (mf[i + 2] - mf[i + 1]))); if (v > 0) { if (first < 0) first = j; w[j - first] = v * en; } else if (first >= 0) break; }
    out.push({ first: Math.max(0, first), w: Float32Array.from(w.map(x => x || 0)) });
  }
  return out;
})();
// in-place radix-2 FFT
const N = NFFT, LOG = Math.log2(N), REV = new Uint32Array(N), COS = new Float32Array(N / 2), SIN = new Float32Array(N / 2);
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < LOG; b++) r |= ((i >> b) & 1) << (LOG - 1 - b); REV[i] = r; }
for (let i = 0; i < N / 2; i++) { COS[i] = Math.cos(-2 * Math.PI * i / N); SIN[i] = Math.sin(-2 * Math.PI * i / N); }
const re = new Float32Array(N), im = new Float32Array(N), pw = new Float32Array(N / 2 + 1);
// one frame of N samples (already centred on the frame time) -> Float32Array(229) dB
export function melFrame(x, off, out = new Float32Array(NMEL)) {
  for (let i = 0; i < N; i++) { const j = REV[i]; re[j] = x[off + i] * WIN[i]; im[j] = 0; }
  for (let s = 2; s <= N; s <<= 1) { const h = s >> 1, st = N / s;
    for (let k = 0; k < N; k += s) for (let j = 0; j < h; j++) { const c = COS[j * st], sn = SIN[j * st], a = k + j, b = a + h;
      const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } }
  for (let i = 0; i <= N / 2; i++) pw[i] = re[i] * re[i] + im[i] * im[i];
  let mx = -1e9;
  for (let i = 0; i < NMEL; i++) { const { first, w } = BANK[i]; let s = 0; for (let j = 0; j < w.length; j++) s += w[j] * pw[first + j]; out[i] = 10 * Math.log10(Math.max(1e-10, s)); if (out[i] > mx) mx = out[i]; }
  for (let i = 0; i < NMEL; i++) if (out[i] < mx - 80) out[i] = mx - 80;
  return out;
}
// whole clip (reflect-padded like librosa center=True)
export function melClip(y) {
  const p = NFFT / 2, x = new Float32Array(y.length + 2 * p); x.set(y, p);
  for (let i = 0; i < p; i++) { x[i] = x[2 * p - i]; x[x.length - i - 1] = x[x.length - 2 * p + i - 1]; }
  const T = Math.floor((x.length - NFFT) / HOP) + 1, out = [];
  for (let t = 0; t < T; t++) out.push(melFrame(x, t * HOP));
  return out;
}

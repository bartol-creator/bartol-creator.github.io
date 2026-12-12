// Streaming Onsets & Frames onset head (Magenta, piano). Feed one 229-band log-mel frame at a time; get 88 onset probabilities
// for the frame LOOK frames earlier (the three 3x3 convolutions each need one frame of future context).
export const LOOK = 3, KEYS = 88, LOWEST = 21;
const F0 = 229, F1 = 114, F2 = 57, C0 = 48, C1 = 48, C2 = 96, FC = 768, H = 384, G = 4 * H;
export function parseWeights(hdr, buf) {
  const W = {};
  for (const e of hdr) {
    const n = e.shape.reduce((a, b) => a * b, 1);
    if (e.dtype === 'f32') { W[e.name] = new Float32Array(buf.slice(e.offset, e.offset + n * 4)); continue; }
    const out = e.shape[e.shape.length - 1], q = new Uint8Array(buf, e.offset, n), mn = new Float32Array(buf.slice(e.offset + n, e.offset + n + out * 4)), sc = new Float32Array(buf.slice(e.offset + n + out * 4, e.offset + n + out * 8));
    const a = new Float32Array(n); for (let i = 0; i < n; i++) { const c = i % out; a[i] = mn[c] + q[i] * sc[c]; } W[e.name] = a;
  }
  return W;
}
// one output frame of a same-padded 3x3 conv (+ folded BN, relu), optional (1,2) max-pool over frequency
function conv(rows, F, Cin, Cout, w, b, out, pool) {
  const tmp = pool ? conv.tmp[Cout] || (conv.tmp[Cout] = new Float32Array(F * Cout)) : out;
  for (let f = 0; f < F; f++) { const o = f * Cout; for (let c = 0; c < Cout; c++) tmp[o + c] = b[c]; }
  for (let dt = 0; dt < 3; dt++) { const x = rows[dt]; if (!x) continue;
    for (let f = 0; f < F; f++) { const o = f * Cout;
      for (let df = 0; df < 3; df++) { const g = f + df - 1; if (g < 0 || g >= F) continue;
        for (let ci = 0; ci < Cin; ci++) { const v = x[g * Cin + ci]; if (v === 0) continue; const wo = ((dt * 3 + df) * Cin + ci) * Cout;
          for (let c = 0; c < Cout; c++) tmp[o + c] += v * w[wo + c]; } } } }
  if (!pool) { for (let i = 0; i < F * Cout; i++) if (out[i] < 0) out[i] = 0; return out; }
  const P = F >> 1;
  for (let f = 0; f < P; f++) for (let c = 0; c < Cout; c++) { const v = Math.max(tmp[2 * f * Cout + c], tmp[(2 * f + 1) * Cout + c]); out[f * Cout + c] = v > 0 ? v : 0; }
  return out;
}
conv.tmp = {};
const sig = x => 1 / (1 + Math.exp(-x));
export class Ear {
  constructor(W) { this.W = W; this.reset(); }
  reset() { this.mel = [null, null, null]; this.a0 = [null, null, null]; this.a1 = [null, null, null]; this.pool = { mel: [0, 1, 2, 3].map(() => new Float32Array(F0)), a0: [0, 1, 2, 3].map(() => new Float32Array(F0 * C0)), a1: [0, 1, 2, 3].map(() => new Float32Array(F1 * C1)) };
    this.a2 = new Float32Array(F2 * C2); this.fc = new Float32Array(FC); this.z = new Float32Array(G); this.p = new Float32Array(KEYS); this.h = new Float32Array(H); this.c = new Float32Array(H); this.n = 0; }
  // push frame; returns Float32Array(88) for frame n-LOOK, or null while warming up
  push(mel) {
    const W = this.W, n = this.n, sh = (arr, v) => { arr.shift(); arr.push(v); }, buf = k => this.pool[k][n % 4];
    { const b = buf('mel'); b.set(mel); sh(this.mel, b); } this.n++;
    if (this.n < 2) return null;
    // conv0 at frame n-2 (needs mel n-3, n-2, n-1)
    sh(this.a0, conv(this.mel, F0, 1, C0, W['conv0.w'], W['conv0.b'], buf('a0'), false)); if (this.n < 3) return null;
    sh(this.a1, conv(this.a0, F0, C0, C1, W['conv1.w'], W['conv1.b'], buf('a1'), true)); if (this.n < 4) return null;
    const a2 = conv(this.a1, F1, C1, C2, W['conv2.w'], W['conv2.b'], this.a2, true);
    const fc = this.fc; fc.set(W['fc.b']); const _f = 0, fw = W['fc.w'];
    for (let i = 0; i < a2.length; i++) { const v = a2[i]; if (v === 0) continue; const o = i * FC; for (let j = 0; j < FC; j++) fc[j] += v * fw[o + j]; }
    for (let j = 0; j < FC; j++) if (fc[j] < 0) fc[j] = 0;
    const z = this.z; z.set(W['lstm.b']); const _z = 0, wx = W['lstm.wx'], wh = W['lstm.wh'], h = this.h, c = this.c;
    for (let i = 0; i < FC; i++) { const v = fc[i]; if (v === 0) continue; const o = i * G; for (let j = 0; j < G; j++) z[j] += v * wx[o + j]; }
    for (let i = 0; i < H; i++) { const v = h[i]; if (v === 0) continue; const o = i * G; for (let j = 0; j < G; j++) z[j] += v * wh[o + j]; }
    for (let j = 0; j < H; j++) { const ig = sig(z[j]), fg = sig(z[H + j]), gg = Math.tanh(z[2 * H + j]), og = sig(z[3 * H + j]); c[j] = fg * c[j] + ig * gg; h[j] = og * Math.tanh(c[j]); }
    const p = this.p; p.set(W['out.b']); const _p = 0, ow = W['out.w'];
    for (let i = 0; i < H; i++) { const v = h[i]; if (v === 0) continue; const o = i * KEYS; for (let k = 0; k < KEYS; k++) p[k] += v * ow[o + k]; }
    for (let k = 0; k < KEYS; k++) p[k] = sig(p[k]);
    return p;
  }
}

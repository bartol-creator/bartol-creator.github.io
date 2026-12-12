// AudioWorklet: hands the microphone's raw samples, with the audio-clock frame they started at, straight to the ear worker.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.out = null; this.buf = new Float32Array(1024); this.n = 0; this.at = 0;
    this.port.onmessage = e => { if (e.data.port) this.out = e.data.port; }; }
  process(inputs) {
    const x = inputs[0] && inputs[0][0];
    if (x && this.out) {
      if (!this.n) this.at = currentFrame;
      this.buf.set(x, this.n); this.n += x.length;
      if (this.n + 128 > this.buf.length) { this.out.postMessage({ x: this.buf.slice(0, this.n), at: this.at, sr: sampleRate }); this.n = 0; }
    }
    return true;
  }
}
registerProcessor("pv-tap", Tap);

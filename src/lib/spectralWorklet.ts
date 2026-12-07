/**
 * 頻譜扣除的 AudioWorklet：把取樣到的雜音頻譜從每一小框聲音裡扣掉（和講話疊在一起的穩定雜音也能減輕）。
 * 框長 512、每次前進 128（剛好一個處理區塊），延遲約 8 毫秒。寫成字串，預覽和匯出載入同一份。
 */
export const SPECTRAL_WORKLET = `
const N = 512, HOP = 128, BINS = N / 2 + 1;
const WIN = Float32Array.from({ length: N }, (_, i) => Math.sin(Math.PI * i / N));
const REV = new Uint16Array(N);
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b); REV[i] = r; }
function fft(re, im, inverse) {
  for (let i = 0; i < N; i++) {
    const j = REV[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (inverse ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
class SpectralSubtract extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'amount', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }];
  }
  constructor(options) {
    super();
    const { mag, sr } = options.processorOptions;
    // 取樣時的取樣率可能不同，按頻率對過來
    this.noise = Float32Array.from({ length: BINS }, (_, k) => {
      const at = Math.min(mag.length - 1, (k * sampleRate) / sr);
      const i = Math.floor(at);
      return mag[i] + (mag[Math.min(mag.length - 1, i + 1)] - mag[i]) * (at - i);
    });
    this.channels = [];
    this.re = new Float32Array(N);
    this.im = new Float32Array(N);
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0], output = outputs[0];
    if (!output || !output.length) return true;
    const amount = parameters.amount[0];
    const over = 1 + amount * 1.5, floor = 1 - amount * 0.92;
    for (let ch = 0; ch < output.length; ch++) {
      const st = this.channels[ch] || (this.channels[ch] = { in: new Float32Array(N), out: new Float32Array(N), gain: new Float32Array(BINS).fill(1) });
      st.in.copyWithin(0, HOP);
      const src = input && input[ch];
      if (src) st.in.set(src, N - HOP); else st.in.fill(0, N - HOP);
      const re = this.re, im = this.im;
      for (let i = 0; i < N; i++) { re[i] = st.in[i] * WIN[i]; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < BINS; k++) {
        const level = Math.hypot(re[k], im[k]);
        let g = Math.max(floor, 1 - (over * this.noise[k]) / (level || 1e-9));
        // 增益慢慢收回，避免零星冒出的「音樂雜訊」
        g = Math.max(g, st.gain[k] * 0.7);
        st.gain[k] = g;
        re[k] *= g; im[k] *= g;
        if (k > 0 && k < N / 2) { re[N - k] *= g; im[N - k] *= g; }
      }
      fft(re, im, true);
      for (let i = 0; i < N; i++) st.out[i] += (re[i] / N) * WIN[i] * 0.5;
      output[ch].set(st.out.subarray(0, HOP));
      st.out.copyWithin(0, HOP);
      st.out.fill(0, N - HOP);
    }
    return true;
  }
}
registerProcessor('spectral-subtract', SpectralSubtract);
`;

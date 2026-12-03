/**
 * 響度（LUFS）：照 ITU-R BS.1770 的方式量。先過 K 加權濾波（模擬人耳對高低頻的敏感度），
 * 取 400 毫秒一段（重疊 75%）的平均能量，捨掉太安靜的段落（絕對 −70 LUFS、相對 −10 LU）後平均。
 * YouTube、IG、TikTok 大約以 −14 LUFS 為準，Podcast 常用 −16，廣播 −23。
 * 這是一般的訊號處理，不用任何 AI。
 */
export const LOUDNESS_TARGETS = [
  { lufs: -14, label: '−14（YouTube、IG、TikTok）' },
  { lufs: -16, label: '−16（Podcast、Apple）' },
  { lufs: -23, label: '−23（廣播）' },
] as const;

interface Biquad {
  b: [number, number, number];
  a: [number, number];
}

/** 兩段 K 加權濾波器的係數（依取樣率換算） */
export function kWeighting(fs: number): Biquad[] {
  const f1 = 1681.974450955533, G = 3.999843853973347, Q1 = 0.7071752369554196;
  const K1 = Math.tan((Math.PI * f1) / fs);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K1 / Q1 + K1 * K1;
  const shelf: Biquad = {
    b: [(Vh + (Vb * K1) / Q1 + K1 * K1) / a0, (2 * (K1 * K1 - Vh)) / a0, (Vh - (Vb * K1) / Q1 + K1 * K1) / a0],
    a: [(2 * (K1 * K1 - 1)) / a0, (1 - K1 / Q1 + K1 * K1) / a0],
  };
  const f2 = 38.13547087602444, Q2 = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f2) / fs);
  const c0 = 1 + K2 / Q2 + K2 * K2;
  const high: Biquad = { b: [1, -2, 1], a: [(2 * (K2 * K2 - 1)) / c0, (1 - K2 / Q2 + K2 * K2) / c0] };
  return [shelf, high];
}

function filter(x: Float32Array, q: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = q.b[0] * x[i] + q.b[1] * x1 + q.b[2] * x2 - q.a[0] * y1 - q.a[1] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

/** 整段的綜合響度（LUFS）；太短或完全無聲回傳 null。左右聲道權重都是 1 */
export function integratedLoudness(channels: Float32Array[], sampleRate: number): number | null {
  if (!channels.length) return null;
  const weighted = channels.map((c) => kWeighting(sampleRate).reduce<Float32Array>((acc, q) => filter(acc, q), c));
  const block = Math.round(sampleRate * 0.4);
  const hop = Math.round(sampleRate * 0.1);
  const n = weighted[0].length;
  if (n < block) return null;
  const energies: number[] = [];
  for (let start = 0; start + block <= n; start += hop) {
    let sum = 0;
    for (const ch of weighted) {
      let s = 0;
      for (let i = start; i < start + block; i++) s += ch[i] * ch[i];
      sum += s / block;
    }
    energies.push(sum);
  }
  const lufs = (e: number) => -0.691 + 10 * Math.log10(e);
  const abs = energies.filter((e) => e > 0 && lufs(e) > -70);
  if (!abs.length) return null;
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const rel = lufs(mean(abs)) - 10;
  const gated = abs.filter((e) => lufs(e) > rel);
  return gated.length ? lufs(mean(gated)) : null;
}

/** 要乘多少倍才會到目標響度；限制在合理範圍，避免一次調太多 */
export function gainToTarget(current: number, target: number, min = 0.2, max = 4): number {
  return Math.max(min, Math.min(max, Math.pow(10, (target - current) / 20)));
}

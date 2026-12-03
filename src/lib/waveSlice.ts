/** 波形放大：從解碼好的取樣取出一段，算成要畫的長條高度（0~1），和時間與畫面位置互相換算 */
export function slicePeaks(samples: Float32Array, sampleRate: number, from: number, to: number, bars: number): number[] {
  const a = Math.max(0, Math.floor(from * sampleRate));
  const b = Math.min(samples.length, Math.ceil(to * sampleRate));
  if (b <= a || bars < 1) return new Array(Math.max(0, bars)).fill(0);
  const size = (b - a) / bars;
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const s = a + Math.floor(i * size);
    const e = Math.max(s + 1, a + Math.floor((i + 1) * size));
    let max = 0;
    for (let j = s; j < Math.min(e, b); j++) max = Math.max(max, Math.abs(samples[j]));
    out.push(max);
  }
  const top = Math.max(...out);
  return top > 0 ? out.map((v) => v / top) : out;
}

/** 畫面上的位置（0~1）對應到的時間（素材秒數） */
export const timeAtFraction = (from: number, to: number, frac: number) => from + (to - from) * Math.min(1, Math.max(0, frac));

/** 以 center 為中心、放大 zoom 倍後看到的範圍（不超出 [0, length]） */
export function viewWindow(length: number, center: number, zoom: number): { from: number; to: number } {
  const span = length / Math.max(1, zoom);
  const from = Math.min(Math.max(0, center - span / 2), Math.max(0, length - span));
  return { from, to: from + span };
}

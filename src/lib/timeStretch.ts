/**
 * 改變播放速度但保持音高（WSOLA）。預覽用的影音元素本來就保持音高，匯出混音若直接調
 * playbackRate 會變尖或變低沉，兩邊聽起來不一樣，所以匯出前先把聲音拉長或縮短。
 * 做法：把聲音切成重疊的小段重新排列，每段在附近找波形最接得上的位置，避免接縫雜音。
 */

/** 相關度和搜尋每幾個取樣看一次，夠準又快 */
const STEP = 4;

export function timeStretch(channels: Float32Array[], speed: number, sampleRate: number): Float32Array[] {
  const length = channels[0]?.length ?? 0;
  const outLength = Math.max(1, Math.round(length / speed));
  const hop = Math.max(64, Math.round(sampleRate * 0.02));
  const size = hop * 2;
  const tolerance = Math.round(sampleRate * 0.012);
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const out = channels.map(() => new Float32Array(outLength));
  const weight = new Float32Array(outLength);
  const guide = channels[0] ?? new Float32Array(0);
  let previous = 0;
  for (let k = 0, at = 0; at < outLength; k++, at += hop) {
    let from = Math.round(k * hop * speed);
    if (k > 0) {
      // 上一段如果照原速接下去會長什麼樣，就在理想位置附近找最像它的那一段
      const target = previous + hop;
      const score = (candidate: number) => {
        let sum = 0;
        let energy = 1e-9;
        for (let i = 0; i < hop; i += STEP) {
          const a = guide[candidate + i] ?? 0;
          sum += a * (guide[target + i] ?? 0);
          energy += a * a;
        }
        return sum / Math.sqrt(energy);
      };
      const ideal = from;
      let best = -Infinity;
      for (let d = -tolerance; d <= tolerance; d += STEP) {
        const candidate = ideal + d;
        if (candidate < 0 || candidate >= length) continue;
        const s = score(candidate);
        if (s > best) [best, from] = [s, candidate];
      }
      const coarse = from;
      for (let candidate = coarse - STEP + 1; candidate < coarse + STEP; candidate++) {
        if (candidate < 0 || candidate >= length) continue;
        const s = score(candidate);
        if (s > best) [best, from] = [s, candidate];
      }
    }
    previous = from;
    for (let i = 0; i < size && at + i < outLength; i++) {
      // 第一段沒有前一段可以交疊，前半不淡入
      const w = k === 0 && i < hop ? 1 : window[i];
      weight[at + i] += w;
      for (let c = 0; c < channels.length; c++) out[c][at + i] += (channels[c][from + i] ?? 0) * w;
    }
  }
  for (const samples of out) for (let i = 0; i < outLength; i++) if (weight[i] > 1e-6) samples[i] /= weight[i];
  return out;
}

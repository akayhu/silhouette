/**
 * 時間軸上音訊片段的真實聲音波形：先把整段音訊算成「每秒 PEAKS_PER_SECOND 個峰值」，
 * 再依片段實際用到的範圍（入點～出點）和畫面寬度，重新取樣成剛好的條數。
 */

export const PEAKS_PER_SECOND = 20;

/** 取樣資料 → 每個時間格取最大振幅（0～1） */
export function peaksFromSamples(samples: ArrayLike<number>, sampleRate: number, perSecond = PEAKS_PER_SECOND): number[] {
  const size = Math.max(1, Math.floor(sampleRate / perSecond));
  const count = Math.ceil(samples.length / size);
  const peaks = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    let max = 0;
    const end = Math.min(samples.length, (i + 1) * size);
    // 跳著看（每 8 個取一個）就夠畫波形，省時間
    for (let j = i * size; j < end; j += 8) {
      const v = Math.abs(samples[j]);
      if (v > max) max = v;
    }
    peaks[i] = Math.min(1, max);
  }
  return peaks;
}

/**
 * 分段解碼用：把一小段取樣依它在素材裡的時間併進 peaks（每格取最大振幅），
 * 這樣不用把整支影片的聲音同時放在記憶體裡。
 */
export function addToPeaks(peaks: number[], samples: ArrayLike<number>, sampleRate: number, timestamp: number, perSecond = PEAKS_PER_SECOND) {
  for (let j = 0; j < samples.length; j += 8) {
    const i = Math.floor((timestamp + j / sampleRate) * perSecond);
    if (i < 0) continue;
    while (peaks.length <= i) peaks.push(0);
    const v = Math.min(1, Math.abs(samples[j]));
    if (v > peaks[i]) peaks[i] = v;
  }
}

/**
 * 手機收音常常很小聲，照原始振幅畫會只剩一排點。依整支素材裡「偏大聲」的部分（第 99 百分位，
 * 不受單一爆音影響）放大到接近滿格；最多放大 8 倍，幾乎無聲的素材不放大以免把底噪當人聲。
 */
export function normalizePeaks(peaks: number[]): number[] {
  const ref = [...peaks].sort((a, b) => a - b)[Math.floor((peaks.length - 1) * 0.99)] ?? 0;
  if (ref < 0.02) return peaks;
  const gain = Math.min(8, Math.max(1, 0.9 / ref));
  return peaks.map((p) => Math.min(1, p * gain));
}

/**
 * 把音訊的 [inPoint, outPoint]（素材秒數）這一段，取樣成 count 條高度（0～1）。
 * peaksPerSecond：peaks 陣列每秒有幾個值（精細的是 PEAKS_PER_SECOND；素材附帶的粗略波形是 長度 / 秒數）。
 */
export function barsFor(peaks: ArrayLike<number>, peaksPerSecond: number, inPoint: number, outPoint: number, count: number): number[] {
  if (!peaks.length || count <= 0 || outPoint <= inPoint) return [];
  const bars = new Array<number>(count);
  const span = outPoint - inPoint;
  for (let i = 0; i < count; i++) {
    const a = Math.floor((inPoint + (span * i) / count) * peaksPerSecond);
    const b = Math.max(a + 1, Math.ceil((inPoint + (span * (i + 1)) / count) * peaksPerSecond));
    let max = 0;
    for (let j = Math.max(0, a); j < Math.min(peaks.length, b); j++) if (peaks[j] > max) max = peaks[j];
    bars[i] = max;
  }
  return bars;
}

/** 波形高度要不要跟著音量縮放：音量越小波形越矮，但至少留一點讓人看得到 */
export const displayHeight = (peak: number, volume: number) => Math.min(1, peak * Math.min(1.2, Math.max(0.2, volume)));

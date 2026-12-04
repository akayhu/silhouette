/** 節拍校正與剪接點吸附 */
export interface Beat {
  bpm: number;
  offset: number;
}

/** 敲節拍：至少 4 下；用相鄰間隔的中位數當速度，第一拍用所有敲點對拍格的平均相位 */
export function beatFromTaps(taps: number[]): Beat | null {
  const t = [...taps].sort((a, b) => a - b);
  if (t.length < 4) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]).filter((g) => g > 0.2 && g < 2);
  if (gaps.length < 3) return null;
  const s = [...gaps].sort((a, b) => a - b);
  let period = s[s.length >> 1];
  // 用「第幾下」對時間做直線擬合，比單看相鄰間隔穩（漏敲、手抖都不太影響）
  const idx = t.map((x) => Math.round((x - t[0]) / period));
  if (new Set(idx).size === idx.length) {
    const n = t.length;
    const mi = idx.reduce((a, b) => a + b, 0) / n;
    const mt = t.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (idx[i] - mi) * (t[i] - mt);
      den += (idx[i] - mi) ** 2;
    }
    if (den > 0) period = num / den;
  }
  let sx = 0;
  let sy = 0;
  for (const x of t) {
    const ph = ((x % period) / period) * 2 * Math.PI;
    sx += Math.cos(ph);
    sy += Math.sin(ph);
  }
  const phase = ((Math.atan2(sy, sx) / (2 * Math.PI)) * period + period) % period;
  return { bpm: Math.round((60 / period) * 100) / 100, offset: Math.round(phase * 1000) / 1000 };
}

export const halve = (b: Beat): Beat => ({ ...b, bpm: Math.round((b.bpm / 2) * 100) / 100 });
export const double = (b: Beat): Beat => ({ ...b, bpm: Math.round(b.bpm * 2 * 100) / 100 });
/** 第一拍位置前後微調（秒），保持在一拍之內 */
export function nudge(b: Beat, delta: number): Beat {
  const period = 60 / b.bpm;
  return { ...b, offset: Math.round((((b.offset + delta) % period) + period) % period * 1000) / 1000 };
}

export interface Junction {
  /** 前一段的片段 id（調它的出點） */
  clipId: string;
  /** 接點在時間軸上的時間 */
  time: number;
  /** 前一段還能往後延伸的秒數（時間軸秒） */
  room: number;
  /** 前一段最短還能縮到的長度前能縮的秒數 */
  shrink: number;
}

export interface SnapMove {
  clipId: string;
  from: number;
  to: number;
  /** 前一段長度增減（時間軸秒，正 = 變長） */
  delta: number;
}

/** 把剪接點移到最近的拍點（最多 maxShift 秒）。前面的接點移動會讓後面的整體平移，所以依序累計 */
export function snapJunctions(junctions: Junction[], beats: number[], maxShift = 0.2): SnapMove[] {
  const sorted = [...beats].sort((a, b) => a - b);
  const out: SnapMove[] = [];
  let cum = 0;
  for (const j of [...junctions].sort((a, b) => a.time - b.time)) {
    const now = j.time + cum;
    let best: number | null = null;
    for (const b of sorted) if (best === null || Math.abs(b - now) < Math.abs(best - now)) best = b;
    if (best === null) continue;
    let delta = best - now;
    if (Math.abs(delta) > maxShift || Math.abs(delta) < 0.01) continue;
    if (delta > 0 && delta > j.room) continue;
    if (delta < 0 && -delta > j.shrink) continue;
    out.push({ clipId: j.clipId, from: now, to: best, delta });
    cum += delta;
    delta = 0;
  }
  return out;
}

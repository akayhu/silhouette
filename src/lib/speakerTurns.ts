/** 說話者換人偵測：用每句的平均音高（基頻）分成兩群。只有兩人音高差得夠多才分得開，不是聲紋辨識 */
export function estimateF0(x: Float32Array, sr: number, min = 70, max = 400): number | null {
  const n = x.length;
  if (n < sr * 0.03) return null;
  const lagMin = Math.floor(sr / max);
  const lagMax = Math.min(Math.floor(sr / min), n - 1);
  let energy = 0;
  for (let i = 0; i < n; i++) energy += x[i] * x[i];
  if (energy / n < 1e-6) return null;
  let best = 0;
  let bestLag = 0;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
    if (s > best) {
      best = s;
      bestLag = lag;
    }
  }
  if (!bestLag || best / energy < 0.3) return null;
  return sr / bestLag;
}

/** 一句話取幾個小段落分別估音高，取中位數 */
export function segmentF0(samples: Float32Array, sr: number, from: number, to: number): number | null {
  const vals: number[] = [];
  const frame = Math.floor(sr * 0.04);
  const step = Math.max(frame, Math.floor((to - from) * sr / 12));
  for (let p = Math.floor(from * sr); p + frame < Math.min(samples.length, Math.floor(to * sr)); p += step) {
    const f = estimateF0(samples.subarray(p, p + frame), sr);
    if (f) vals.push(f);
  }
  if (vals.length < 3) return null;
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1];
}

export interface SpeakerSeg {
  start: number;
  end: number;
  f0: number | null;
}
export interface Turn {
  start: number;
  end: number;
  speaker: 0 | 1;
}

/** 兩群音高差至少 18% 才算有兩個人；沒有音高的句子沿用前一個人 */
export function assignSpeakers(segs: SpeakerSeg[], minGap = 0.18): Turn[] | null {
  const v = segs.map((s) => s.f0).filter((f): f is number => !!f);
  if (v.length < 4) return null;
  let a = Math.min(...v);
  let b = Math.max(...v);
  for (let i = 0; i < 12; i++) {
    const A = v.filter((f) => Math.abs(f - a) <= Math.abs(f - b));
    const B = v.filter((f) => Math.abs(f - a) > Math.abs(f - b));
    if (!A.length || !B.length) return null;
    a = A.reduce((n, f) => n + f, 0) / A.length;
    b = B.reduce((n, f) => n + f, 0) / B.length;
  }
  if (Math.abs(b - a) / Math.min(a, b) < minGap) return null;
  const lowIsZero = a <= b;
  let prev: 0 | 1 = 0;
  return segs.map((s) => {
    if (s.f0) prev = ((Math.abs(s.f0 - a) <= Math.abs(s.f0 - b)) === lowIsZero ? 0 : 1) as 0 | 1;
    return { start: s.start, end: s.end, speaker: prev };
  });
}

/** 合併同一個人連續的句子，只留換人的位置 */
export function mergeTurns(turns: Turn[], gap = 1.5): Turn[] {
  const out: Turn[] = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.speaker === t.speaker && t.start - last.end <= gap) last.end = t.end;
    else out.push({ ...t });
  }
  return out;
}

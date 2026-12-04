/** 歌曲結構：用能量變化分出前奏、主歌、副歌、尾奏；縮短時在小節邊界剪，接起來不會亂拍 */
export type SectionLabel = '前奏' | '主歌' | '副歌' | '尾奏';
export interface Section {
  start: number;
  end: number;
  label: SectionLabel;
  /** 0–1 相對能量 */
  energy: number;
}
export interface BeatInfo {
  bpm: number;
  offset: number;
}

/** 每 hop 秒一格的音量（RMS） */
export function energyEnvelope(samples: ArrayLike<number>, sampleRate: number, hop = 0.5): number[] {
  const n = Math.floor(sampleRate * hop);
  const out: number[] = [];
  for (let p = 0; p + n <= samples.length; p += n) {
    let s = 0;
    for (let i = p; i < p + n; i++) s += samples[i] * samples[i];
    out.push(Math.sqrt(s / n));
  }
  return out;
}

const avg = (a: number[], from: number, to: number) => {
  let s = 0;
  let c = 0;
  for (let i = Math.max(0, from); i < Math.min(a.length, to); i++) {
    s += a[i];
    c++;
  }
  return c ? s / c : 0;
};

const barSec = (b?: BeatInfo | null) => (b ? (4 * 60) / b.bpm : 0);
/** 對到最近的小節線 */
export const snapToBar = (t: number, b?: BeatInfo | null) => {
  const bar = barSec(b);
  return bar ? Math.max(0, b!.offset + Math.round((t - b!.offset) / bar) * bar) : t;
};

export function findSections(env: number[], hop = 0.5, beat?: BeatInfo | null, minSec = 8): Section[] {
  const dur = env.length * hop;
  if (dur < minSec * 2) return [];
  const peak = Math.max(...env);
  if (peak <= 0) return [];
  const e = env.map((v) => v / peak);
  const W = Math.round(4 / hop);
  const nov = e.map((_, i) => Math.abs(avg(e, i, i + W) - avg(e, i - W, i)));
  const range = Math.max(...e) - Math.min(...e);
  const thr = Math.max(0.08, range * 0.25);
  const cand: number[] = [];
  for (let i = 1; i < nov.length - 1; i++) if (nov[i] >= thr && nov[i] >= nov[i - 1] && nov[i] >= nov[i + 1]) cand.push(i * hop);
  // 對到小節線，太近的合併（留變化大的）
  const cuts: number[] = [];
  for (const c of cand.sort((a, b) => a - b)) {
    const t = snapToBar(c, beat);
    if (t < minSec * 0.6 || t > dur - minSec * 0.6) continue;
    const last = cuts[cuts.length - 1];
    if (last !== undefined && t - last < minSec) {
      if (nov[Math.round(c / hop)] > (nov[Math.round(last / hop)] ?? 0)) cuts[cuts.length - 1] = t;
    } else cuts.push(t);
  }
  const bounds = [0, ...cuts, dur];
  const secs = bounds.slice(0, -1).map((s, i) => ({ start: s, end: bounds[i + 1], energy: avg(e, Math.round(s / hop), Math.round(bounds[i + 1] / hop)) }));
  if (secs.length < 2) return [];
  const sorted = [...secs.map((s) => s.energy)].sort((a, b) => a - b);
  const mid = sorted[sorted.length >> 1];
  const hi = sorted[sorted.length - 1] - (sorted[sorted.length - 1] - sorted[0]) * 0.35;
  return secs.map((s, i) => {
    let label: SectionLabel = '主歌';
    if (i === 0 && s.energy < mid + 1e-9 && secs.length > 2) label = '前奏';
    else if (i === secs.length - 1 && s.energy < mid + 1e-9 && secs.length > 2) label = '尾奏';
    else if (s.energy >= hi - 1e-9 && s.energy > 0.5) label = '副歌';
    return { ...s, label };
  });
}

/** 想讓副歌從影片的 highlightT 開始：回傳音訊片段要放在哪（start）、從音檔哪裡開始播（in） */
export function chorusPlacement(chorusStart: number, highlightT: number, minStart = 0): { start: number; in: number } {
  const start = highlightT - chorusStart;
  if (start >= minStart) return { start, in: 0 };
  return { start: minStart, in: chorusStart - (highlightT - minStart) };
}

export type Range = [number, number];

/**
 * 要把一首 D 秒的音樂縮成約 T 秒：留開頭、剪掉中間幾個小節、保留結尾（自然收尾）。
 * 剪的兩端都落在小節線上，接起來拍子不會歪。沒有節拍資訊就直接剪，由呼叫端加交叉淡化。
 */
export function shortenPlan(D: number, T: number, beat?: BeatInfo | null): { ranges: Range[]; total: number; snapped: boolean } {
  if (T >= D - 0.5) return { ranges: [[0, D]], total: D, snapped: false };
  const bar = barSec(beat);
  const head = Math.max(bar || 4, T * 0.4);
  let a = head;
  if (bar) a = beat!.offset + Math.max(1, Math.round((head - beat!.offset) / bar)) * bar;
  a = Math.min(a, T - 1);
  const tailLen = T - a;
  let b = D - tailLen;
  if (bar) b = beat!.offset + Math.ceil((b - beat!.offset) / bar - 1e-6) * bar;
  if (b <= a + 0.5) return { ranges: [[0, T]], total: T, snapped: false };
  const total = a + (D - b);
  return { ranges: [[0, a], [b, D]], total, snapped: !!bar };
}

/** 把一段音訊依照幾段素材範圍切開、頭尾相接放在時間軸上；接縫兩邊各加一點淡化 */
export function splitByRanges<T extends { id: string; start: number; in: number; out: number; speed?: number; fadeIn?: number; fadeOut?: number }>(clip: T, ranges: Range[], newId: () => string, joinFade = 0.08): T[] {
  const speed = clip.speed ?? 1;
  let at = clip.start;
  return ranges.map(([a, b], i) => {
    const c = { ...clip, id: i === 0 ? clip.id : newId(), start: at, in: a, out: b } as T;
    at += (b - a) / speed;
    if (i > 0) c.fadeIn = joinFade;
    if (i < ranges.length - 1) c.fadeOut = joinFade;
    return c;
  });
}

/** 移除其中一段（例如重複的主歌）：回傳剩下的素材範圍 */
export function removeSection(inOut: Range, section: Pick<Section, 'start' | 'end'>): Range[] {
  const [i0, o0] = inOut;
  const out: Range[] = [];
  if (section.start > i0 + 0.3) out.push([i0, Math.min(section.start, o0)]);
  if (section.end < o0 - 0.3) out.push([Math.max(section.end, i0), o0]);
  return out;
}

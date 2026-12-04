/**
 * 自動剪輯的規劃：同一份分析結果，依「強度、風格、目標長度、方案」重新算出要留哪些段落（純函數，不用重新分析）。
 * 強度 normal＋風格 default＋沒有目標長度，結果跟原本的一鍵自動剪輯完全一樣。
 */
import type { ScoredSeg } from './autoScore.ts';

export type Range = [number, number];

export interface Analysis {
  /** 分析的範圍（素材時間） */
  from: number;
  to: number;
  /** 安靜的段落（至少 0.5 秒） */
  silences: Range[];
  /** 辨識到的字幕（已扣掉重複口白的前一次），含評分 */
  speech: ScoredSeg[];
  /** 「嗯、啊」這類語助詞 */
  fillers: Range[];
  /** 重複口白（講錯重講）前一次的範圍 */
  retakes: Range[];
}

export type Intensity3 = 'gentle' | 'normal' | 'tight';
export const INTENSITY_LABELS: Record<Intensity3, string> = { gentle: '保守', normal: '標準', tight: '積極' };
const BASE: Record<Intensity3, { pad: number; minSilence: number }> = {
  gentle: { pad: 0.5, minSilence: 1.2 },
  normal: { pad: 0.3, minSilence: 0 },
  tight: { pad: 0.15, minSilence: 0 },
};

export type PaceStyle = 'default' | 'fast' | 'calm' | 'vlog' | 'product' | 'teach';
export interface StyleSpec {
  label: string;
  hint: string;
  padMul: number;
  minKeep: number;
  /** 兩段保留的片段中間隔不到這麼多秒就接起來，避免剪得太碎 */
  mergeGap: number;
  /** 套用後順便加運鏡與轉場時用的強度 */
  effects: 'light' | 'normal' | 'strong';
  /** 有值就把保留的段落收緊到「說話前後各這麼多秒」，連呼吸聲、環境雜音都剪掉；null 保留整段有聲音的範圍 */
  clipPad: number | null;
}
export const STYLES: Record<PaceStyle, StyleSpec> = {
  default: { label: '一般', hint: '預設的剪法', padMul: 1, minKeep: 0.15, mergeGap: 0, effects: 'normal', clipPad: null },
  fast: { label: '快節奏', hint: '停頓剪得很短、碎片丟掉，運鏡轉場多', padMul: 0.7, minKeep: 0.4, mergeGap: 0, effects: 'strong', clipPad: 0.25 },
  calm: { label: '沉穩敘事', hint: '多留一點呼吸、少碎剪，運鏡轉場少', padMul: 1.5, minKeep: 0.15, mergeGap: 0.6, effects: 'light', clipPad: null },
  vlog: { label: 'Vlog', hint: '自然的節奏，保留一點語氣停頓', padMul: 1.2, minKeep: 0.2, mergeGap: 0.4, effects: 'normal', clipPad: null },
  product: { label: '產品介紹', hint: '俐落、重點密集，運鏡轉場多', padMul: 0.9, minKeep: 0.3, mergeGap: 0, effects: 'strong', clipPad: 0.3 },
  teach: { label: '教學', hint: '留足停頓讓人跟得上，少特效', padMul: 1.3, minKeep: 0.15, mergeGap: 0.8, effects: 'light', clipPad: null },
};

export interface PlanSettings {
  intensity: Intensity3;
  style: PaceStyle;
  /** 剪到這麼多秒以內；null 不限 */
  targetSec: number | null;
  /** 方案編號：0 是依重要度的主方案，其他是換一組取捨 */
  variant: number;
}
export const DEFAULT_SETTINGS: PlanSettings = { intensity: 'normal', style: 'default', targetSec: null, variant: 0 };

const overlaps = (a: Range, b: Range) => a[0] < b[1] && b[0] < a[1];

export function complement(gaps: Range[], from: number, to: number): Range[] {
  const out: Range[] = [];
  let t = from;
  for (const [a, b] of [...gaps].sort((x, y) => x[0] - y[0])) {
    if (a > t) out.push([t, a]);
    t = Math.max(t, b);
  }
  if (t < to) out.push([t, to]);
  return out;
}

const subtract = (ranges: Range[], cut: Range[]): Range[] => ranges.flatMap((r) => complement(cut.filter((c) => overlaps(c, r)), r[0], r[1]));
const total = (r: Range[]) => r.reduce((n, [a, b]) => n + b - a, 0);

/** 合併重疊或相鄰（間隔不到 gap 秒）的範圍 */
export function mergeRanges(ranges: Range[], gap = 0): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + gap) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/** 依強度與風格算出要保留的段落（還沒套目標長度） */
export function planKeeps(a: Analysis, s: Pick<PlanSettings, 'intensity' | 'style'>): Range[] {
  const base = BASE[s.intensity];
  const st = STYLES[s.style];
  const pad = base.pad * st.padMul;
  const silences = a.silences.filter(([x, y]) => y - x >= base.minSilence);
  const sound = complement(silences, a.from, a.to);
  const speech: Range[] = a.speech.map((g) => [g.start - pad, g.end + pad]);
  let keeps = subtract(
    sound.filter((r) => speech.some((sp) => overlaps(sp, r))),
    [...a.fillers, ...a.retakes],
  ).filter(([x, y]) => y - x >= st.minKeep);
  // 積極（或快節奏風格）：把保留的段落收緊到說話的前後，連呼吸聲和環境雜音都剪掉
  const clipPad = st.clipPad ?? (s.intensity === 'tight' ? 0.15 * st.padMul : null);
  if (clipPad !== null) {
    const talk = mergeRanges(a.speech.map((g): Range => [g.start - clipPad, g.end + clipPad]));
    keeps = keeps.flatMap(([x, y]) => talk.flatMap(([p, q]): Range[] => (Math.max(x, p) < Math.min(y, q) ? [[Math.max(x, p), Math.min(y, q)]] : []))).filter(([x, y]) => y - x >= st.minKeep);
  }
  if (st.mergeGap > 0) keeps = mergeRanges(keeps, st.mergeGap);
  return keeps;
}

interface Unit {
  range: Range;
  score: number;
}

/** 把保留的段落在句子之間切成小單位，每個單位帶一個重要度分數 */
function toUnits(keeps: Range[], speech: ScoredSeg[]): Unit[] {
  const units: Unit[] = [];
  for (const [ka, kb] of keeps) {
    const inside = speech.filter((g) => g.end > ka && g.start < kb).sort((x, y) => x.start - y.start);
    if (!inside.length) {
      units.push({ range: [ka, kb], score: 0 });
      continue;
    }
    let from = ka;
    inside.forEach((g, i) => {
      const next = inside[i + 1];
      const to = next ? Math.min(kb, Math.max(from, (g.end + next.start) / 2)) : kb;
      if (to > from) units.push({ range: [from, to], score: g.score });
      from = to;
    });
  }
  return units;
}

/** 固定種子的亂數，讓「換一組取捨」每次點都一樣 */
function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 超過目標長度時，從最不重要的單位開始剪掉，直到不超過。第一個單位（開場）盡量保留；至少留一個 */
export function fitToLength(keeps: Range[], speech: ScoredSeg[], targetSec: number, variant = 0): { keeps: Range[]; reached: boolean } {
  if (total(keeps) <= targetSec) return { keeps, reached: true };
  const units = toUnits(keeps, speech);
  const r = rng(variant + 1);
  const rank = units.map((u, i) => ({ i, key: u.score * (variant ? 1 + (r() - 0.5) * 0.9 : 1) + (i === 0 ? 0.5 : 0) }));
  rank.sort((x, y) => x.key - y.key);
  const dropped = new Set<number>();
  let len = total(units.map((u) => u.range));
  for (const { i } of rank) {
    if (len <= targetSec || dropped.size >= units.length - 1) break;
    dropped.add(i);
    len -= units[i].range[1] - units[i].range[0];
  }
  return { keeps: mergeRanges(units.filter((_, i) => !dropped.has(i)).map((u) => u.range)), reached: len <= targetSec + 0.01 };
}

export interface Plan {
  keeps: Range[];
  kept: number;
  removed: number;
  cuts: number;
  /** 有設目標長度時，有沒有剪到目標以內 */
  reached: boolean;
}

export function makePlan(a: Analysis, s: PlanSettings): Plan {
  let keeps = planKeeps(a, s);
  let reached = true;
  if (s.targetSec !== null && s.targetSec > 0) {
    const fit = fitToLength(keeps, a.speech, s.targetSec, s.variant);
    keeps = fit.keeps;
    reached = fit.reached;
  }
  const kept = total(keeps);
  const dur = a.to - a.from;
  return { keeps, kept, removed: dur - kept, cuts: complement(keeps, a.from, a.to).filter(([x, y]) => y - x > 0.05).length, reached };
}

export interface Variant {
  label: string;
  settings: PlanSettings;
  plan: Plan;
}

/** 三種方案：有目標長度時是「依重要度」和兩組不同的取捨；沒有目標時是標準、更緊湊、更完整 */
export function makeVariants(a: Analysis, s: PlanSettings): Variant[] {
  const tighter: Record<Intensity3, Intensity3> = { gentle: 'normal', normal: 'tight', tight: 'tight' };
  const looser: Record<Intensity3, Intensity3> = { gentle: 'gentle', normal: 'gentle', tight: 'normal' };
  const defs: { label: string; settings: PlanSettings }[] =
    s.targetSec !== null && s.targetSec > 0
      ? [
          { label: '依重要度', settings: { ...s, variant: 0 } },
          { label: '換一組取捨', settings: { ...s, variant: 1 } },
          { label: '再換一組', settings: { ...s, variant: 2 } },
        ]
      : [
          { label: '目前設定', settings: { ...s, variant: 0 } },
          { label: '更緊湊', settings: { ...s, intensity: tighter[s.intensity], variant: 0 } },
          { label: '更完整', settings: { ...s, intensity: looser[s.intensity], variant: 0 } },
        ];
  return defs.map((d) => ({ ...d, plan: makePlan(a, d.settings) }));
}

export type RemovedReason = 'retake' | 'filler' | 'trim' | 'silence';
export const REASON_LABELS: Record<RemovedReason, string> = { retake: '重複口白', filler: '語助詞', trim: '精簡長度', silence: '空拍' };

/** 為什麼剪掉這一段（給前後對照顯示） */
export const REASON_WHY: Record<RemovedReason, string> = {
  retake: '同一句講了兩次以上，只留最後一次',
  filler: '只有「嗯、呃」這類語助詞',
  trim: '為了符合目標長度或強度設定，這句重要度較低',
  silence: '沒有人聲的停頓或空拍',
};

export interface RemovedPart {
  range: Range;
  reason: RemovedReason;
}

/** 剪掉了哪些段落、各是什麼原因（前後對照用） */
export function removedParts(a: Analysis, keeps: Range[]): RemovedPart[] {
  return complement(keeps, a.from, a.to)
    .filter(([x, y]) => y - x > 0.05)
    .map((range) => {
      const hits = (list: Range[]) => list.some((r) => overlaps(r, range));
      const reason: RemovedReason = hits(a.retakes) ? 'retake' : hits(a.fillers) ? 'filler' : a.speech.some((g) => overlaps([g.start, g.end], range)) ? 'trim' : 'silence';
      return { range, reason };
    });
}

/** 把使用者按「還原」的段落加回保留範圍 */
export const restoreRanges = (keeps: Range[], restore: Range[]): Range[] => mergeRanges([...keeps, ...restore]);

export interface Hook {
  range: Range;
  text: string;
  score: number;
}

/** 預告開頭：挑最抓人的一句（強調、笑聲、音量大、語速快），取 2.5～5 秒。第一句和太靠前的不選 */
export function buildHook(speech: ScoredSeg[], keeps: Range[], opts: { minLen?: number; maxLen?: number } = {}): Hook | null {
  const minLen = opts.minLen ?? 2.5;
  const maxLen = opts.maxLen ?? 5;
  if (speech.length < 3 || !keeps.length) return null;
  const firstStart = keeps[0][0];
  const lastEnd = keeps[keeps.length - 1][1];
  const early = firstStart + (lastEnd - firstStart) * 0.08;
  const inKeeps = (g: ScoredSeg) => keeps.some(([a, b]) => g.start >= a - 0.01 && g.start < b);
  const pool = speech.filter((g, i) => i > 0 && g.start > early && inKeeps(g) && g.text.trim().length >= 4);
  if (!pool.length) return null;
  const best = pool.reduce((m, g) => (g.score > m.score ? g : m));
  if (best.score <= 0) return null;
  const len = Math.min(maxLen, Math.max(minLen, best.end - best.start));
  const end = Math.min(lastEnd, best.start + len);
  if (end - best.start < Math.min(minLen, 1.5)) return null;
  return { range: [best.start, end], text: best.text.trim(), score: best.score };
}

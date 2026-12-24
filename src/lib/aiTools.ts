/** AI 工具面板共用的純函式：分析結果過期判斷、字典校正、過期翻譯、智能口播設定與勾選 */
import { replaceCaptionsInRanges } from './captions.ts';
import { applyRulesToCaptions, mergeRules, readGlobalRules, type DictRule } from './captionDict.ts';
import type { Caption, ProjectData } from './types';
import type { CutItem } from './cutItems';

/**
 * 主軌時間的指紋：分析之後只要剪過、換過素材、改過速度或轉場，指紋就不同，舊的時間點不能再用。
 * 濾鏡、音量這類不影響時間的調整不算。captions：結果也依賴字幕時間時（口誤字幕）一起比。
 */
export function timingKey(d: Pick<ProjectData, 'clips' | 'captions'>, opts: { captions?: boolean } = {}): string {
  const clips = d.clips.map((c) => [c.mediaId, c.in, c.out, c.speed, c.transition?.duration ?? 0]);
  const captions = opts.captions ? d.captions.filter((c) => !c.role).map((c) => [c.start, c.end, c.text]) : null;
  return JSON.stringify([clips, captions]);
}

/** 重新辨識這些範圍會蓋掉幾句現有字幕 */
export function replacedCount(captions: Caption[], ranges?: [number, number][]): number {
  return captions.length - replaceCaptionsInRanges(captions, [], ranges).length;
}

/** 新辨識出來的字幕套用專案字典 */
export function correctCaptions(captions: Caption[], rules: DictRule[] | undefined) {
  const merged = mergeRules(rules, readGlobalRules());
  if (!merged.length) return { captions, changed: 0 };
  return applyRulesToCaptions(captions, undefined, merged);
}

/** 翻譯之後原文又改過的字幕。沒有記錄原文的舊翻譯無從判斷，不算 */
export const isStaleTranslation = (c: Caption) => !c.role && !!c.translation?.trim() && c.translationOf !== undefined && c.translationOf !== c.text;

export const needsTranslation = (c: Caption) => !c.role && !!c.text.trim() && (!c.translation?.trim() || isStaleTranslation(c));

// ---------- 智能口播 ----------
export interface CutSettings {
  threshold: number;
  minSilence: number;
  padding: number;
  fillers: boolean;
}
export const CUT_DEFAULTS: CutSettings = { threshold: -38, minSilence: 0.5, padding: 0.12, fillers: true };

const within = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && v >= min && v <= max ? v : fallback);

/** 讀回記住的設定；壞掉或超出範圍的值用預設 */
export function parseCutSettings(raw: string | null): CutSettings {
  let v: Partial<CutSettings> = {};
  try {
    v = JSON.parse(raw ?? '{}') ?? {};
  } catch {
    /* 用預設 */
  }
  return {
    threshold: within(v.threshold, -60, -20, CUT_DEFAULTS.threshold),
    minSilence: within(v.minSilence, 0.2, 2, CUT_DEFAULTS.minSilence),
    padding: within(v.padding, 0, 0.4, CUT_DEFAULTS.padding),
    fillers: typeof v.fillers === 'boolean' ? v.fillers : CUT_DEFAULTS.fillers,
  };
}

/** 只勾某一類 */
export const onlyKind = (items: CutItem[], kind: CutItem['kind']) => new Set(items.filter((i) => i.kind === kind).map((i) => i.id));

/** 各段影片估出來的靜音門檻，依長度取加權中位數（短短一段雜音不會左右整支） */
export function suggestThreshold(estimates: { db: number; seconds: number }[]): number | null {
  const sorted = estimates.filter((e) => e.seconds > 0 && Number.isFinite(e.db)).sort((a, b) => a.db - b.db);
  const half = sorted.reduce((n, e) => n + e.seconds, 0) / 2;
  let seen = 0;
  for (const e of sorted) {
    seen += e.seconds;
    if (seen >= half) return Math.round(e.db);
  }
  return null;
}

// ---------- AI 自動剪輯的剪除清單 ----------
export const cutKey = ([a, b]: [number, number]) => `${a.toFixed(2)}-${b.toFixed(2)}`;

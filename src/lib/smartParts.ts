/** 智能剪輯的套用項目、偏好、以及「分析期間專案有沒有被改過」的判斷 */
import { planKeeps, removedParts, restoreRanges, type Analysis, type PlanSettings, type Range, type RemovedReason } from './autoPlan.ts';
import type { MediaItem, ProjectData } from './types';

export const PART_LABELS = {
  cut: '剪空拍與口誤',
  captionStyle: '字幕樣式',
  flowers: '花字',
  effects: '運鏡、轉場、貼紙',
  music: '配樂',
  sfx: '音效',
  filter: '濾鏡',
} as const;
export type SmartPart = keyof typeof PART_LABELS;
export type SmartParts = Record<SmartPart, boolean>;
export const ALL_PARTS = Object.fromEntries(Object.keys(PART_LABELS).map((k) => [k, true])) as SmartParts;

/** 讀回記住的勾選；壞掉或沒存過就全部套用 */
export function parseParts(raw: string | null): SmartParts {
  try {
    const v = JSON.parse(raw ?? '{}') as Record<string, unknown> | null;
    return Object.fromEntries(Object.keys(PART_LABELS).map((k) => [k, v?.[k] !== false])) as SmartParts;
  } catch {
    return { ...ALL_PARTS };
  }
}

/** 依記住的強度、風格、「哪類不剪」算出要保留的段落 */
export function prefKeeps(a: Analysis, prefs: Pick<PlanSettings, 'intensity' | 'style'> & { keepReasons: RemovedReason[] }): Range[] {
  const keeps = planKeeps(a, prefs);
  if (!prefs.keepReasons.length) return keeps;
  return restoreRanges(keeps, removedParts(a, keeps).filter((p) => prefs.keepReasons.includes(p.reason)).map((p) => p.range));
}

/** 背景工作會改的素材欄位（預覽代理檔、波形、本機網址），不算使用者改了專案 */
const BACKGROUND: (keyof MediaItem)[] = ['url', 'proxy', 'peaks', 'local', 'thumb'];

export function editKey(d: ProjectData): string {
  return JSON.stringify({ ...d, media: d.media.map((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !BACKGROUND.includes(k as keyof MediaItem)))) });
}

/**
 * 把根據 base 算出的 result 套到目前的專案 now：使用者沒改過才回傳（背景欄位用目前的），改過回傳 null。
 */
export function applyOnto(base: ProjectData, now: ProjectData, result: ProjectData): ProjectData | null {
  if (base === now) return result;
  if (editKey(base) !== editKey(now)) return null;
  const current = new Map(now.media.map((m) => [m.id, m]));
  return {
    ...result,
    media: result.media.map((m) => {
      const c = current.get(m.id);
      if (!c) return m;
      const next = { ...m } as unknown as Record<string, unknown>;
      for (const k of BACKGROUND) if (c[k] !== undefined) next[k] = c[k];
      return next as unknown as MediaItem;
    }),
  };
}

/** 轉場的幾組純計算：總覽與警告、套用前的衝突數、換場景靈敏度、批次對拍與音效、我的轉場。不碰畫面 */
import { beatDuration, setJunctionSound, type TransitionEase } from './transitionTools.ts';
import type { LibraryTrack, ProjectData, Transition, TransitionType } from './types';

/** 主軌排好之後的片段（只用到這幾個欄位） */
export interface Placed {
  id: string;
  index: number;
  start: number;
  overlap: number;
  transition?: Transition;
}

// ---------- 總覽 ----------
export interface JunctionRow {
  id: string;
  /** 第幾個接點（從 1 開始） */
  n: number;
  type?: TransitionType;
  want?: number;
  got?: number;
  /** 轉場被縮短（片段太短，最多佔片段的一半） */
  trimmed: boolean;
  /** 和前一個接點同一款 */
  repeat: boolean;
}

export function junctionRows(placed: Placed[]): JunctionRow[] {
  return placed.slice(1).map((c, i) => {
    const t = c.transition;
    const prev = placed[i]?.index > 0 ? placed[i].transition : undefined;
    return {
      id: c.id,
      n: i + 1,
      type: t?.type,
      want: t?.duration,
      got: t ? c.overlap : undefined,
      trimmed: !!t && c.overlap + 0.01 < t.duration,
      repeat: !!t && !!prev && prev.type === t.type,
    };
  });
}

export const trimmedCount = (placed: Placed[]) => junctionRows(placed).filter((r) => r.trimmed).length;

// ---------- 套用前的衝突 ----------
/** ids 這些接點裡，已經有轉場、而且套用後會變不一樣的有幾個（要不要先問使用者） */
export function conflicts(placed: Placed[], ids: string[], next: Transition | undefined): number {
  const set = new Set(ids);
  return placed.filter((c) => c.index > 0 && set.has(c.id) && c.transition && (!next || c.transition.type !== next.type || c.transition.duration !== next.duration || c.transition.ease !== next.ease)).length;
}

/** 只留還沒有轉場的接點 */
export const emptyOnly = (placed: Placed[], ids: string[]) => {
  const set = new Set(ids);
  return placed.filter((c) => c.index > 0 && set.has(c.id) && !c.transition).map((c) => c.id);
};

// ---------- 換場景靈敏度 ----------
/** 靈敏度 0～100（50 = 預設）換成顏色差門檻：越靈敏門檻越低，會多加轉場 */
export const sceneThreshold = (sensitivity: number, base = 20) => Math.round(base * 2 ** ((50 - Math.min(100, Math.max(0, sensitivity))) / 50) * 10) / 10;

// ---------- 批次對拍 ----------
/** 有轉場的接點全部換成 N 拍的長度，其他欄位不動；回傳 id → 新轉場 */
export function beatAll(placed: Placed[], bpm: number, beats: number, playRate = 1): Map<string, Transition> {
  const duration = beatDuration(bpm, beats, playRate);
  return new Map(placed.filter((c) => c.index > 0 && c.transition).map((c) => [c.id, { ...c.transition!, duration }]));
}

// ---------- 批次音效 ----------
/** 每個（有轉場的）接點都換成同一個音效；track 為 null 就全部拿掉。只改接點音效，其他音訊不動 */
export function soundAll(d: ProjectData, placed: Placed[], track: LibraryTrack | null, newId: () => string, onlyWithTransition = true): ProjectData {
  let out = d;
  for (const c of placed.slice(1)) {
    if (onlyWithTransition && !c.transition) continue;
    out = setJunctionSound(out, c.id, c.start, track, newId);
  }
  return out;
}

// ---------- 我的轉場 ----------
export interface TransitionPreset {
  id: string;
  name: string;
  type: TransitionType;
  duration: number;
  ease?: TransitionEase;
  /** 音效庫的曲目 id；沒有 = 不加音效 */
  soundId?: string;
}

export const makePreset = (id: string, name: string, t: Transition, soundId?: string): TransitionPreset => ({
  id,
  name: name.trim().slice(0, 20) || '我的轉場',
  type: t.type,
  duration: t.duration,
  ...(t.ease ? { ease: t.ease } : {}),
  ...(soundId ? { soundId } : {}),
});

export const presetTransition = (p: TransitionPreset): Transition => ({ type: p.type, duration: p.duration, ...(p.ease ? { ease: p.ease } : {}) });

export function parsePresets(raw: string | null, valid: readonly string[]): TransitionPreset[] {
  try {
    const list = JSON.parse(raw ?? '[]') as TransitionPreset[];
    if (!Array.isArray(list)) return [];
    return list.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && valid.includes(p.type) && Number.isFinite(p.duration) && p.duration > 0 && p.duration <= 5);
  } catch {
    return [];
  }
}

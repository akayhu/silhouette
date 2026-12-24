/** 照片快閃的純計算：運鏡與轉場風格、對拍點的停留秒數、混合專案（影片加照片）、張數提醒。只用型別匯入，方便單元測試 */
import type { ClipFilter } from './filters';
import type { ClipMotion, Transition, VideoClip } from './types';

export type MotionStyle = 'zoomIn' | 'alternate' | 'random' | 'none' | 'keep';
export type FlashTransition = 'flash' | 'fade' | 'slideLeft' | 'none' | 'keep';
export const MOTION_LABELS: Record<MotionStyle, string> = { zoomIn: '全部慢慢放大', alternate: '放大縮小交替', random: '隨機放大縮小', none: '不要運鏡', keep: '保留各張原本的' };
export const TRANSITION_LABELS: Record<FlashTransition, string> = { flash: '閃白', fade: '淡化', slideLeft: '向左推移', none: '不加轉場', keep: '保留各張原本的' };

/** 每一張要用的運鏡。keep 沿用原本的（沒設定就不動） */
export function motionFor(style: MotionStyle, i: number, existing?: ClipMotion): ClipMotion | undefined {
  switch (style) {
    case 'keep':
      return existing;
    case 'none':
      return 'none';
    case 'alternate':
      return i % 2 ? 'zoomOut' : 'zoomIn';
    case 'random':
      // 固定的雜湊，不是亂數：同一張排同一個位置，重排不會每次都變
      return (Math.imul(i + 1, 2654435761) >>> 0) % 2 ? 'zoomOut' : 'zoomIn';
    default:
      return 'zoomIn';
  }
}

/** 第 i 張接到前一張的轉場；第一張沒有 */
export function transitionFor(kind: FlashTransition, i: number, overlap: number, existing?: Transition): Transition | undefined {
  if (i === 0) return undefined;
  switch (kind) {
    case 'none':
      return undefined;
    case 'keep':
      return existing;
    case 'fade':
      return { type: 'fade', duration: Math.min(0.4, Math.max(0.15, overlap)) };
    case 'slideLeft':
      return { type: 'slideLeft', duration: Math.min(0.4, Math.max(0.15, overlap)) };
    default:
      return { type: 'flash', duration: overlap };
  }
}

/** 把停留秒數換成整數拍（1、2、4 拍，很慢時 8 拍），換張就落在拍點上。沒有 bpm 資料時原樣回傳 */
export function snapToBeats(sec: number, bpm: number | null | undefined): number {
  if (!bpm || bpm < 40 || bpm > 240) return sec;
  const beat = 60 / bpm;
  const want = sec / beat;
  const choices = want > 6 ? [1, 2, 4, 8] : [1, 2, 4];
  const beats = choices.reduce((best, c) => (Math.abs(c - want) < Math.abs(best - want) ? c : best), choices[0]);
  return beats * beat;
}

export interface DurationOptions {
  bpm?: number | null;
  beatSync?: boolean;
  /** 最後一張停留的倍數（1 = 不特別停久） */
  endHold?: number;
  /** 每一張自己指定的秒數；沒指定的用 sec */
  overrides?: (number | null | undefined)[];
}
export const MIN_SEC = 0.4;
export const MAX_SEC = 3;
/** n 張照片各停幾秒：先看每張自己指定的，再套對拍，最後一張可停久一點（對拍時進位到整拍） */
export function planDurations(n: number, sec: number, o: DurationOptions = {}): number[] {
  const base = Math.min(MAX_SEC, Math.max(MIN_SEC, sec));
  const beat = o.beatSync && o.bpm ? 60 / o.bpm : 0;
  const out = Array.from({ length: n }, (_, i) => {
    const own = o.overrides?.[i];
    const s = own != null ? Math.min(MAX_SEC * 2, Math.max(MIN_SEC, own)) : base;
    return own == null && o.beatSync ? snapToBeats(s, o.bpm) : s;
  });
  if (n > 0 && (o.endHold ?? 1) > 1) {
    const held = out[n - 1] * (o.endHold ?? 1);
    out[n - 1] = beat ? Math.ceil(held / beat - 1e-6) * beat : held;
  }
  return out;
}

/** 張數太多或太少的提醒 */
export function photoCountWarning(n: number, totalSec: number): string | null {
  if (n > 60) return `共 ${n} 張，一次排太多了，成品會很長（約 ${Math.round(totalSec)} 秒），建議分成兩段做。`;
  if (n > 0 && n < 3) return `只有 ${n} 張，快閃的節奏出不來，建議至少 3 張。`;
  if (totalSec > 90) return `全長約 ${Math.round(totalSec)} 秒，超過多數短影音平台的上限，可以調短每張停留或減少張數。`;
  return null;
}

export interface MixedOptions {
  motion: MotionStyle;
  transition: FlashTransition;
  soft: boolean;
  /** 柔和色調要套的濾鏡（由呼叫端提供預設值） */
  cream: ClipFilter;
  overlap: number;
}
/** 混合專案：只處理主軌上的照片片段（運鏡、轉場、柔和色調），影片片段與每段長度完全不動，字幕時間不會錯位 */
export function styleMixedPhotos(clips: VideoClip[], isPhoto: (mediaId: string) => boolean, o: MixedOptions): { clips: VideoClip[]; count: number } {
  let k = 0;
  let count = 0;
  const out = clips.map((c, i) => {
    if (!isPhoto(c.mediaId)) return c;
    const idx = k++;
    count++;
    const motion = motionFor(o.motion, idx, c.motion);
    // 轉場只影響這張接到前一段的接點；第一段（i = 0）沒有前一段
    const transition = i === 0 ? c.transition : transitionFor(o.transition, 1, o.overlap, c.transition);
    return { ...c, motion, transition, ...(o.soft && !c.filter ? { filter: o.cream } : {}) };
  });
  return { clips: out, count };
}

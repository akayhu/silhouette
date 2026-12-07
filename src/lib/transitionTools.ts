/** 轉場的輔助：內容跟著移動、分類收藏、混搭、節拍長度、速度曲線、片頭片尾淡化、換場景判斷。純運算 */
import type { AudioClip, LibraryTrack, MediaItem, ProjectData, TransitionType } from './types';

// ---------- 內容跟著畫面移動 ----------
export interface Spot {
  id: string;
  start: number;
  end: number;
  overlap: number;
}

export interface FollowLocks {
  caption: (id: string) => boolean;
  audio: (a: AudioClip) => boolean;
  sticker: boolean;
  overlay: boolean;
}

/**
 * 轉場改變後，主軌每段的開始時間會不一樣。每個時間點跟著「當時畫面上的那一段」平移；
 * 轉場中以重疊的中點分界。before、after 是同一批片段改前改後的排列
 */
export function timeMapper(before: Spot[], after: Spot[]) {
  const moved = new Map(after.map((c) => [c.id, c.start]));
  const cuts = before.map((c) => ({ from: c.start + c.overlap / 2, by: (moved.get(c.id) ?? c.start) - c.start }));
  const oldEnd = before.at(-1)?.end ?? 0;
  const tail = (after.at(-1)?.end ?? 0) - oldEnd;
  /** isEnd：結束時間剛好落在接點上時算前一段的 */
  return (t: number, isEnd = false) => {
    let by = 0;
    if (t >= oldEnd - 1e-6 && !(isEnd && t <= oldEnd + 1e-6)) by = tail;
    else
      for (const c of cuts) {
        if (isEnd ? c.from < t - 1e-6 : c.from <= t + 1e-6) by = c.by;
        else break;
      }
    return Math.max(0, Math.round((t + by) * 10000) / 10000);
  };
}

/** 接點音效比接點早一點開始 */
export const SOUND_LEAD = 0.15;

export function follow(d: ProjectData, before: Spot[], after: Spot[], locks: FollowLocks): ProjectData {
  const map = timeMapper(before, after);
  // 接點上的音效跟著接點走，不是跟著前一段
  const audioStart = (a: AudioClip) => {
    const old = before.find((c, i) => i > 0 && (a.junction === c.id || (a.role === 'auto' && Math.abs(a.start - Math.max(0, c.start - SOUND_LEAD)) < 0.02)));
    const now = old && after.find((c) => c.id === old.id);
    return now ? Math.max(0, Math.round((now.start - SOUND_LEAD) * 10000) / 10000) : map(a.start);
  };
  const span = <T extends { start: number; end: number }>(x: T): T => {
    const start = map(x.start);
    return { ...x, start, end: Math.max(start + 0.05, map(x.end, true)) };
  };
  return {
    ...d,
    captions: d.captions.map((c) => {
      if (locks.caption(c.id)) return c;
      const next = span(c);
      return c.words ? { ...next, words: c.words.map(span) } : next;
    }),
    stickers: locks.sticker ? d.stickers : (d.stickers ?? []).map(span),
    overlays: locks.overlay ? d.overlays : (d.overlays ?? []).map((o) => ({ ...o, start: map(o.start) })),
    audio: d.audio.map((a) => (locks.audio(a) ? a : { ...a, start: audioStart(a) })),
    markers: (d.markers ?? []).map((m) => ({ ...m, time: map(m.time) })),
  };
}

// ---------- 分類、收藏、混搭 ----------
export const TRANSITION_CATEGORIES: { id: string; label: string; types: TransitionType[] }[] = [
  { id: 'basic', label: '基本', types: ['fade', 'flash', 'dip', 'blur', 'zoom'] },
  { id: 'slide', label: '推移', types: ['slideLeft', 'slideRight', 'slideUp', 'slideDown', 'bounceUp'] },
  { id: 'wipe', label: '擦除', types: ['wipe', 'wipeUp', 'softWipe', 'doubleWipe', 'diagonal', 'circle', 'iris', 'shutter', 'doors', 'mirrorSplit'] },
  { id: 'fx', label: '特效', types: ['spin', 'rotate3d', 'flipCard', 'stretch', 'ripple', 'glitch', 'pixelate', 'mosaic'] },
];

export function parseFavorites(raw: string | null, valid: readonly string[]): TransitionType[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(list) ? [...new Set(list.filter((t): t is TransitionType => typeof t === 'string' && valid.includes(t)))] : [];
  } catch {
    return [];
  }
}

/** 幫 count 個接點排轉場：輪流照順序，隨機則盡量不和前一個一樣 */
export function mixTypes(pool: TransitionType[], count: number, mode: 'cycle' | 'random', rand: () => number = Math.random): TransitionType[] {
  const out: TransitionType[] = [];
  if (!pool.length) return out;
  for (let i = 0; i < count; i++) {
    if (mode === 'cycle') out.push(pool[i % pool.length]);
    else {
      const left = pool.length > 1 ? pool.filter((t) => t !== out[i - 1]) : pool;
      out.push(left[Math.min(left.length - 1, Math.floor(rand() * left.length))]);
    }
  }
  return out;
}

// ---------- 節拍 ----------
export const MIN_TRANSITION = 0.2;
export const MAX_TRANSITION = 2;

/** 幾拍換算成轉場秒數（playRate 是配樂的播放快慢） */
export const beatDuration = (bpm: number, beats: number, playRate = 1) => Math.round(Math.min(MAX_TRANSITION, Math.max(MIN_TRANSITION, (60 / bpm / playRate) * beats)) * 100) / 100;

// ---------- 速度曲線 ----------
export type TransitionEase = 'smooth' | 'linear' | 'in' | 'out' | 'bounce';
export const EASE_LABELS: Record<TransitionEase, string> = { smooth: '平順', linear: '等速', in: '先慢後快', out: '先快後慢', bounce: '彈一下' };

/** 進度 0～1 換算；彈跳會到底後彈回一點，但不超過 1（超過會露出黑邊） */
export function easeValue(kind: TransitionEase | undefined, x: number): number {
  const v = Math.min(1, Math.max(0, x));
  if (kind === 'linear') return v;
  if (kind === 'in') return v * v * v;
  if (kind === 'out') return 1 - (1 - v) ** 3;
  if (kind === 'bounce') {
    const n = 7.5625, k = 2.75;
    if (v < 1 / k) return n * v * v;
    if (v < 2 / k) return n * (v - 1.5 / k) ** 2 + 0.75;
    if (v < 2.5 / k) return n * (v - 2.25 / k) ** 2 + 0.9375;
    return Math.min(1, n * (v - 2.625 / k) ** 2 + 0.984375);
  }
  return v < 0.5 ? 2 * v * v : 1 - (-2 * v + 2) ** 2 / 2;
}

// ---------- 片頭淡入、片尾淡出 ----------
export interface EdgeFade {
  /** 秒數，0 或沒有設定 = 不淡化 */
  in?: number;
  out?: number;
  white?: boolean;
}

export const MAX_EDGE_FADE = 3;

/** 時間 t 的畫面和聲音還剩幾成（1 = 完全正常） */
export function edgeLevel(fade: EdgeFade | undefined, t: number, duration: number): number {
  if (!fade || duration <= 0) return 1;
  const len = (v: number | undefined) => Math.min(MAX_EDGE_FADE, Math.max(0, v ?? 0), duration / 2);
  const a = len(fade.in);
  const b = len(fade.out);
  let level = 1;
  if (a > 0 && t < a) level = Math.max(0, t / a);
  // 最後一格要完全淡掉：以倒數第一格（約 1/30 秒前）當終點
  if (b > 0 && t > duration - b) level = Math.min(level, Math.max(0, (duration - 1 / 30 - t) / Math.max(1e-6, b - 1 / 30)));
  return level;
}

// ---------- 換場景判斷 ----------
/** 兩段是不是同一個鏡頭接續下去（同一支素材、剪掉的部分很短） */
export const sameShot = (a: { mediaId: string; out: number }, b: { mediaId: string; in: number }) => a.mediaId === b.mediaId && Math.abs(b.in - a.out) < 1;

/** 色彩指紋平均差超過這個值（0～255）才算換了場景 */
export const SCENE_CHANGE = 20;
export const colorDistance = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return a.length ? sum / a.length : 0;
};

// ---------- 接點音效 ----------
export const junctionSound = (d: Pick<ProjectData, 'audio' | 'media'>, clipId: string) => d.audio.find((a) => a.junction === clipId);

/** 這個接點換成指定音效（null = 拿掉）。同一時間自動配的音效一併換掉，避免兩個疊在一起 */
export function setJunctionSound(d: ProjectData, clipId: string, at: number, track: LibraryTrack | null, newId: () => string): ProjectData {
  const start = Math.max(0, at - SOUND_LEAD);
  const audio = d.audio.filter((a) => a.junction !== clipId && !(a.role === 'auto' && Math.abs(a.start - start) < 0.3));
  if (!track) return { ...d, audio };
  let media = d.media;
  let item: MediaItem | undefined = media.find((m) => m.url === track.url);
  if (!item) {
    item = { id: newId(), name: track.title, kind: 'audio', url: track.url, duration: track.duration, origin: 'library', cat: 'sfx' };
    media = [...media, item];
  }
  return { ...d, media, audio: [...audio, { id: newId(), mediaId: item.id, start, in: 0, out: track.duration, volume: 0.7, junction: clipId }] };
}

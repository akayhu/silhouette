/** 表情貼紙的整理（純計算）：加之前的大小／時長／位置／動畫／臉色、一排表情、用量提醒、批次換款與刪除 */
import type { StickerAnimation, StickerItem } from './types.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** 內建貼紙的「色相旋轉」：黃臉整張轉色，嘴巴、腮紅等其他顏色也會跟著轉，不是只換臉 */
export const FACE_TONES = [
  { id: 'yellow', label: '黃', hue: 0 },
  { id: 'orange', label: '橘紅', hue: -35 },
  { id: 'green', label: '綠', hue: 80 },
  { id: 'blue', label: '藍', hue: 170 },
  { id: 'purple', label: '紫', hue: -130 },
] as const;
export type ToneId = (typeof FACE_TONES)[number]['id'];

export const FACE_POS = {
  preset: { label: '預設', x: null, y: null },
  top: { label: '上', x: 0.5, y: 0.2 },
  middle: { label: '中', x: 0.5, y: 0.5 },
  bottom: { label: '下', x: 0.5, y: 0.8 },
  left: { label: '左', x: 0.2, y: 0.45 },
  right: { label: '右', x: 0.8, y: 0.45 },
} as const;
export type FacePos = keyof typeof FACE_POS;
export const FACE_SIZES = [{ id: 'S', label: '小', scale: 0.6 }, { id: 'M', label: '中', scale: 1 }, { id: 'L', label: '大', scale: 1.5 }] as const;
export const FACE_LENGTHS = [1.5, 3, 5] as const;
export const FACE_ANIMS: { id: StickerAnimation; label: string }[] = [
  { id: 'pop', label: '彈出' }, { id: 'bounce', label: '彈跳' }, { id: 'wobble', label: '搖晃' }, { id: 'pulse', label: '脈動' }, { id: 'spin', label: '旋轉' }, { id: 'float', label: '漂浮' }, { id: 'none', label: '無' },
];

export interface FaceOpts { size: (typeof FACE_SIZES)[number]['id']; length: number; pos: FacePos; anim: StickerAnimation; tone: ToneId }
export const DEFAULT_FACE_OPTS: FaceOpts = { size: 'M', length: 3, pos: 'preset', anim: 'pop', tone: 'yellow' };
const clampLen = (n: number) => Math.min(10, Math.max(0.5, Number.isFinite(n) ? n : 3));

/** 轉成 stickerAt 的覆寫欄位；預設位置時 x、y 不覆寫（由面板的錯開邏輯決定） */
export function faceOver(o: FaceOpts, start: number): Partial<StickerItem> {
  const pos = FACE_POS[o.pos] ?? FACE_POS.preset;
  const over: Partial<StickerItem> = {
    end: r3(start + clampLen(o.length)),
    scale: FACE_SIZES.find((s) => s.id === o.size)?.scale ?? 1,
    animation: o.anim,
    hue: FACE_TONES.find((t) => t.id === o.tone)?.hue ?? 0,
  };
  if (pos.x !== null) { over.x = pos.x; over.y = pos.y; }
  return over;
}

/** 一排表情：從 at 開始每隔 gap 秒一個，左右輪流錯開避免完全疊在一起；超出影片尾端的不放 */
export function faceSeries(count: number, o: { at: number; gap: number; total: number }): { start: number; dx: number }[] {
  const n = Math.min(10, Math.max(1, Math.floor(count)));
  const gap = Math.min(5, Math.max(0.3, o.gap));
  const out: { start: number; dx: number }[] = [];
  for (let i = 0; i < n; i++) {
    const start = r3(Math.max(0, o.at) + i * gap);
    if (o.total > 0 && start >= o.total - 0.05) break;
    out.push({ start, dx: ((i % 3) - 1) * 0.15 });
  }
  return out;
}

/* ---------- 用量與清單 ---------- */
/** 判斷哪些貼紙算同一類：字串是 id 前綴，函式是自訂條件（指示類的 id 沒有共同前綴） */
export type KindMatch = string | ((id: string) => boolean);
export const isKind = (s: Pick<StickerItem, 'stickerId' | 'shape' | 'effect' | 'mediaId' | 'viz' | 'meter'>, prefix: KindMatch): boolean => (typeof prefix === 'string' ? s.stickerId.startsWith(prefix) : prefix(s.stickerId)) && !s.shape && !s.effect && !s.mediaId && !s.viz && !s.meter;
export const isFace = (s: Parameters<typeof isKind>[0]): boolean => isKind(s, 'face-');
export const faceList = (stickers: StickerItem[], prefix: KindMatch = 'face-'): StickerItem[] => stickers.filter((s) => isKind(s, prefix)).sort((a, b) => a.start - b.start);
export function faceCounts(stickers: StickerItem[], prefix: KindMatch = 'face-'): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of faceList(stickers, prefix)) out[s.stickerId] = (out[s.stickerId] ?? 0) + 1;
  return out;
}
/** 同一款用 4 次以上、或任何 6 秒內同時有 4 個以上表情，就提醒（只是提醒，不會自動改） */
export function faceWarnings(stickers: StickerItem[], nameOf: (id: string) => string, prefix: KindMatch = 'face-', noun = '表情'): string[] {
  const list = faceList(stickers, prefix);
  const out: string[] = [];
  for (const [id, n] of Object.entries(faceCounts(stickers, prefix))) if (n >= 4) out.push(`「${nameOf(id)}」用了 ${n} 次，看起來會重複`);
  for (let i = 0; i + 3 < list.length; i++) {
    if (list[i + 3].start - list[i].start < 6) { out.push(`${list[i].start.toFixed(1)} 秒附近 6 秒內擠了 4 個以上${noun}`); break; }
  }
  return out;
}
export const replaceFaces = (stickers: StickerItem[], ids: Set<string>, newStickerId: string, prefix: KindMatch = 'face-'): { stickers: StickerItem[]; changed: number } => {
  let changed = 0;
  const next = stickers.map((s) => { if (!ids.has(s.id) || !isKind(s, prefix) || s.stickerId === newStickerId) return s; changed++; return { ...s, stickerId: newStickerId }; });
  return { stickers: changed ? next : stickers, changed };
};
export const removeFaces = (stickers: StickerItem[], ids: Set<string>, prefix: KindMatch = 'face-'): { stickers: StickerItem[]; removed: number } => {
  const next = stickers.filter((s) => !(ids.has(s.id) && isKind(s, prefix)));
  return { stickers: next.length === stickers.length ? stickers : next, removed: stickers.length - next.length };
};
/** 貼紙在預覽畫面裡佔的寬度比例：scale 1 = 短邊的 30% */
export const faceWidthRatio = (scale: number, w: number, h: number): number => (w > 0 ? (0.3 * scale * Math.min(w, h)) / w : 0.3);

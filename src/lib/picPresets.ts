/** 常用圖片：每張圖的疊加預設（位置、大小、透明度、長度）、分組、搜尋排序（純函式） */
import type { MediaItem } from './types';

export type PicPos = 'tl' | 'tr' | 'bl' | 'br' | 'center' | 'top' | 'bottom';
export const PIC_POSITIONS: { id: PicPos; label: string }[] = [
  { id: 'tl', label: '左上' },
  { id: 'top', label: '上方' },
  { id: 'tr', label: '右上' },
  { id: 'bl', label: '左下' },
  { id: 'bottom', label: '下方' },
  { id: 'br', label: '右下' },
  { id: 'center', label: '正中央' },
];

export interface PicPreset {
  pos: PicPos;
  /** 圖片相對畫面的大小（0.05–1） */
  scale: number;
  opacity: number;
  /** whole = 整支影片；secs = 固定秒數 */
  span: 'whole' | 'secs';
  secs: number;
}

export type PicGroup = 'logo' | 'watermark' | 'card' | 'bg';
export const PIC_GROUPS: { id: PicGroup; label: string }[] = [
  { id: 'logo', label: 'Logo' },
  { id: 'watermark', label: '浮水印' },
  { id: 'card', label: '圖卡' },
  { id: 'bg', label: '背景圖' },
];
export const validGroup = (v: unknown): PicGroup | undefined => (PIC_GROUPS.some((g) => g.id === v) ? (v as PicGroup) : undefined);

/** 分了組、又沒自己設定預設時，用這組的慣例 */
export const GROUP_DEFAULTS: Record<PicGroup, PicPreset> = {
  logo: { pos: 'tr', scale: 0.15, opacity: 1, span: 'whole', secs: 3 },
  watermark: { pos: 'br', scale: 0.2, opacity: 0.5, span: 'whole', secs: 3 },
  card: { pos: 'center', scale: 0.8, opacity: 1, span: 'secs', secs: 3 },
  bg: { pos: 'center', scale: 1, opacity: 1, span: 'whole', secs: 3 },
};

export function clampPreset(p: Partial<PicPreset>): PicPreset {
  const base = GROUP_DEFAULTS.card;
  const pos = PIC_POSITIONS.some((x) => x.id === p.pos) ? (p.pos as PicPos) : base.pos;
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return { pos, scale: n(p.scale, 0.05, 1, 0.5), opacity: n(p.opacity, 0.1, 1, 1), span: p.span === 'whole' ? 'whole' : 'secs', secs: n(p.secs, 0.5, 600, 3) };
}

/** 這張圖實際用的預設：自己設的 > 分組的慣例 > 沒有（維持原本的疊加方式） */
export function effectivePreset(m: { picPreset?: Partial<PicPreset>; picGroup?: string }): PicPreset | null {
  if (m.picPreset) return clampPreset(m.picPreset);
  const g = validGroup(m.picGroup);
  return g ? GROUP_DEFAULTS[g] : null;
}

export const canvasRatio = (aspect: string): [number, number] => (aspect === '16:9' ? [16, 9] : aspect === '1:1' ? [1, 1] : [9, 16]);

/** 圖片放進畫面（適合畫布）時占畫面寬、高的比例 */
export function imageFootprint(scale: number, imgW: number, imgH: number, aspect: string): { fw: number; fh: number } {
  const [cw, ch] = canvasRatio(aspect);
  const a = imgW / Math.max(1, imgH);
  const A = cw / ch;
  return { fw: (a > A ? 1 : a / A) * scale, fh: (a > A ? A / a : 1) * scale };
}

const MARGIN = 0.04;
/** 算出疊加用的位置與縮放：圖片的外框離畫面邊緣 4%；transform.x/y 是中心離畫面中心的比例（y 往下為正） */
export function placeImage(pos: PicPos, scale: number, imgW: number, imgH: number, aspect: string): { x: number; y: number; scale: number } {
  const { fw, fh } = imageFootprint(scale, imgW, imgH, aspect);
  const dx = Math.max(0, 0.5 - MARGIN - fw / 2);
  const dy = Math.max(0, 0.5 - MARGIN - fh / 2);
  const x = pos === 'tl' || pos === 'bl' ? -dx : pos === 'tr' || pos === 'br' ? dx : 0;
  const y = pos === 'tl' || pos === 'tr' || pos === 'top' ? -dy : pos === 'bl' || pos === 'br' || pos === 'bottom' ? dy : 0;
  return { x, y, scale };
}

/** 疊加的起點與長度：整支影片從 0 秒開始；沒有內容時退回 3 秒 */
export function presetSpan(p: PicPreset, at: number, projectDuration: number): { start: number; len: number } {
  if (p.span === 'whole' && projectDuration > 0.5) return { start: 0, len: projectDuration };
  return { start: at, len: p.secs };
}

// ---------- 搜尋、排序 ----------
export type PicSort = 'fav' | 'recent' | 'used' | 'name';
export const PIC_SORTS: { id: PicSort; label: string }[] = [
  { id: 'fav', label: '收藏優先' },
  { id: 'recent', label: '最新加入' },
  { id: 'used', label: '最常用' },
  { id: 'name', label: '名稱' },
];
export type PicUse = 'all' | 'used' | 'unused';

/** 面板列的圖片：圖片、不是貼紙專用圖、不是分離出的聲音 */
export const isPanelImage = (m: MediaItem) => m.kind === 'image' && !m.sticker && m.origin !== 'stem';

export function filterPics(list: MediaItem[], f: { query: string; group: PicGroup | 'all' | 'none'; use: PicUse }, counts: Map<string, number>): MediaItem[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((m) => {
    if (q && !`${m.name} ${(m.tags ?? []).join(' ')}`.toLowerCase().includes(q)) return false;
    if (f.group === 'none' ? !!validGroup(m.picGroup) : f.group !== 'all' && m.picGroup !== f.group) return false;
    const used = (counts.get(m.id) ?? 0) > 0;
    return f.use === 'all' || (f.use === 'used' ? used : !used);
  });
}

export function sortPics(list: MediaItem[], key: PicSort, counts: Map<string, number>): MediaItem[] {
  const recent = (a: MediaItem, b: MediaItem) => (b.added ?? 0) - (a.added ?? 0);
  const out = [...list];
  if (key === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  else if (key === 'used') out.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || recent(a, b));
  else if (key === 'fav') out.sort((a, b) => Number(!!b.fav) - Number(!!a.fav) || recent(a, b));
  else out.sort(recent);
  return out;
}

/** 設成預設：只改這張圖的欄位，其他不動 */
export const withPreset = (m: MediaItem, preset: PicPreset | null, group: PicGroup | undefined): MediaItem => {
  const { picPreset: _p, picGroup: _g, ...rest } = m;
  return { ...rest, ...(preset ? { picPreset: preset } : {}), ...(group ? { picGroup: group } : {}) };
};

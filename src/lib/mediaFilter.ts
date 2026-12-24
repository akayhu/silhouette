/** 素材庫的搜尋、類型篩選、標籤 */
import type { MediaItem } from './types';
import { inCollection } from './libraryTools.ts';

export type KindFilter = 'all' | 'video' | 'image' | 'audio';

export interface MediaFilter {
  query: string;
  kind: KindFilter;
  /** 只看有這個標籤的素材；null 不篩 */
  tag: string | null;
  /** 只看還沒用在時間軸上的素材 */
  unusedOnly: boolean;
  /** 畫面方向；null 不篩 */
  shape: 'portrait' | 'landscape' | 'square' | null;
  /** 解析度等級；null 不篩 */
  res: '4k' | 'hd' | 'sd' | null;
  /** 只看有這個顏色標籤的素材；null 不篩 */
  color: string | null;
  /** 快速集合：最近加入、常用、收藏、缺檔 */
  collection: 'all' | 'recent' | 'many' | 'fav' | 'missing';
}

export const NO_FILTER: MediaFilter = { query: '', kind: 'all', tag: null, unusedOnly: false, shape: null, res: null, color: null, collection: 'all' };
export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 12;

export const isFiltering = (f: MediaFilter) => !!f.query.trim() || f.kind !== 'all' || f.tag !== null || f.unusedOnly || f.shape !== null || f.res !== null || f.color !== null || f.collection !== 'all';

/** 標籤整理：去掉頭尾空白和 #，限制長度；空的回傳 null */
export function normalizeTag(raw: string): string | null {
  const t = raw.trim().replace(/^#+/, '').trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH);
  return t || null;
}

export function filterMedia(list: MediaItem[], f: MediaFilter, used: Set<string>, ctx?: { uses: Map<string, number>; now: number; missing: (m: MediaItem) => boolean }): MediaItem[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((m) => {
    if (f.kind !== 'all' && m.kind !== f.kind) return false;
    if (f.tag !== null && !(m.tags ?? []).includes(f.tag)) return false;
    if (f.unusedOnly && used.has(m.id)) return false;
    if (f.shape !== null && shapeOf(m) !== f.shape) return false;
    if (f.res !== null && resOf(m) !== f.res) return false;
    if (f.color !== null && m.color !== f.color) return false;
    if (f.collection !== 'all' && ctx && !inCollection(m, f.collection, ctx)) return false;
    if (!q) return true;
    return m.name.toLowerCase().includes(q) || (m.tags ?? []).some((t) => t.toLowerCase().includes(q)) || (m.note ?? '').toLowerCase().includes(q);
  });
}

/** 所有用過的標籤和各自的數量，多的排前面 */
export function allTags(list: MediaItem[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of list) for (const t of m.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-TW'));
}

/** 幫素材加一個標籤（已經有、太多、空的都忽略） */
export function withTag(m: MediaItem, raw: string): MediaItem {
  const tag = normalizeTag(raw);
  const tags = m.tags ?? [];
  if (!tag || tags.includes(tag) || tags.length >= MAX_TAGS) return m;
  return { ...m, tags: [...tags, tag] };
}

export function withoutTag(m: MediaItem, tag: string): MediaItem {
  const tags = (m.tags ?? []).filter((t) => t !== tag);
  const { tags: _old, ...rest } = m;
  return tags.length ? { ...rest, tags } : rest;
}

/** 畫面方向（寬高相差 5% 以內算正方形）；音訊或沒有尺寸回傳 null */
export function shapeOf(m: Pick<MediaItem, 'width' | 'height' | 'kind'>): 'portrait' | 'landscape' | 'square' | null {
  if (m.kind === 'audio' || !m.width || !m.height) return null;
  const r = m.width / m.height;
  return r > 1.05 ? 'landscape' : r < 0.95 ? 'portrait' : 'square';
}

/** 解析度等級：看短邊 */
export function resOf(m: Pick<MediaItem, 'width' | 'height' | 'kind'>): '4k' | 'hd' | 'sd' | null {
  if (m.kind === 'audio' || !m.width || !m.height) return null;
  const short = Math.min(m.width, m.height);
  return short >= 2000 ? '4k' : short >= 700 ? 'hd' : 'sd';
}

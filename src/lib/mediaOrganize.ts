/** 素材庫的整理工具：排序、用在哪裡、資料夾、重複偵測、清理沒用到的素材（純函數，不碰畫面） */
import type { MediaItem } from './types';

export type SortKey = 'manual' | 'new' | 'name' | 'duration' | 'uses';
export const SORT_LABELS: Record<SortKey, string> = { manual: '預設', new: '最新加入', name: '名稱', duration: '長度', uses: '使用次數' };
export const MAX_FOLDER = 16;

/** 只取需要的欄位，讓這個檔案不必依賴整個專案資料型別 */
export interface SoundRef {
  mediaId: string;
  before?: { mediaId: string };
}

interface UsageData {
  stickers?: { mediaId?: string }[];
  clips: { id: string; mediaId: string; vocals?: SoundRef; reversed?: { mediaId: string; vocals?: SoundRef } }[];
  overlays?: { id: string; mediaId: string; start: number }[];
  audio: { id: string; mediaId: string; start: number; ai?: { mediaId: string } }[];
  backdrop?: { mediaId?: string };
  cover?: { mediaId?: string };
}

export interface Usage {
  type: 'clip' | 'overlay' | 'audio';
  id: string;
  /** 在時間軸上的開始秒數 */
  start: number;
}

/** 專案裡所有被用到的素材 id（主軌、疊加、音訊、背景、封面，連同分離人聲和倒放的備用素材） */
export function referencedIds(d: UsageData): Set<string> {
  const s = new Set<string>();
  for (const c of d.clips) {
    s.add(c.mediaId);
    if (c.vocals) s.add(c.vocals.mediaId);
    if (c.vocals?.before) s.add(c.vocals.before.mediaId);
    if (c.reversed) {
      s.add(c.reversed.mediaId);
      if (c.reversed.vocals) s.add(c.reversed.vocals.mediaId);
      if (c.reversed.vocals?.before) s.add(c.reversed.vocals.before.mediaId);
    }
  }
  for (const o of d.overlays ?? []) s.add(o.mediaId);
  for (const k of d.stickers ?? []) if (k.mediaId) s.add(k.mediaId);
  for (const a of d.audio) {
    s.add(a.mediaId);
    if (a.ai) s.add(a.ai.mediaId);
  }
  if (d.backdrop?.mediaId) s.add(d.backdrop.mediaId);
  if (d.cover?.mediaId) s.add(d.cover.mediaId);
  return s;
}

/** 每個素材在時間軸上用了幾處 */
export function useCounts(d: UsageData): Map<string, number> {
  const n = new Map<string, number>();
  const add = (id: string) => n.set(id, (n.get(id) ?? 0) + 1);
  d.clips.forEach((c) => add(c.mediaId));
  (d.overlays ?? []).forEach((o) => add(o.mediaId));
  d.audio.forEach((a) => add(a.mediaId));
  return n;
}

/** 這個素材用在時間軸的哪些地方，依時間排序。placed：主軌片段排好後的開始時間（呼叫端用 layoutMain 算） */
export function usageOf(d: UsageData, mediaId: string, placed: { id: string; start: number }[]): Usage[] {
  const start = new Map(placed.map((p) => [p.id, p.start]));
  const out: Usage[] = [];
  d.clips.forEach((c) => c.mediaId === mediaId && out.push({ type: 'clip', id: c.id, start: start.get(c.id) ?? 0 }));
  (d.overlays ?? []).forEach((o) => o.mediaId === mediaId && out.push({ type: 'overlay', id: o.id, start: o.start }));
  d.audio.forEach((a) => a.mediaId === mediaId && out.push({ type: 'audio', id: a.id, start: a.start }));
  return out.sort((a, b) => a.start - b.start);
}

/** 排序：收藏的永遠固定在最前面，同一組裡再依選的方式排 */
export function sortMedia(list: MediaItem[], key: SortKey, uses: Map<string, number>): MediaItem[] {
  const idx = new Map(list.map((m, i) => [m.id, i]));
  const added = (m: MediaItem) => m.added ?? 0;
  const by: Record<SortKey, (a: MediaItem, b: MediaItem) => number> = {
    manual: () => 0,
    new: (a, b) => added(b) - added(a) || idx.get(b.id)! - idx.get(a.id)!,
    name: (a, b) => a.name.localeCompare(b.name, 'zh-TW', { numeric: true }),
    duration: (a, b) => b.duration - a.duration,
    uses: (a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0),
  };
  return [...list].sort((a, b) => Number(!!b.fav) - Number(!!a.fav) || by[key](a, b) || idx.get(a.id)! - idx.get(b.id)!);
}

/** 資料夾名稱整理：去頭尾空白、限制長度；空的回傳 null */
export function normalizeFolder(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_FOLDER);
  return t || null;
}

export function folderNames(list: MediaItem[]): string[] {
  return [...new Set(list.map((m) => m.folder).filter((f): f is string => !!f))].sort((a, b) => a.localeCompare(b, 'zh-TW'));
}

/** 依資料夾分組：沒放資料夾的在最前面（folder 為 null），其餘依名稱 */
export function groupByFolder(list: MediaItem[]): { folder: string | null; items: MediaItem[] }[] {
  const groups: { folder: string | null; items: MediaItem[] }[] = [{ folder: null, items: list.filter((m) => !m.folder) }];
  for (const f of folderNames(list)) groups.push({ folder: f, items: list.filter((m) => m.folder === f) });
  return groups.filter((g) => g.items.length > 0 || g.folder === null);
}

export function withFolder(m: MediaItem, raw: string | null): MediaItem {
  const folder = normalizeFolder(raw);
  const { folder: _old, ...rest } = m;
  return folder ? { ...rest, folder } : rest;
}

/** 改名：去頭尾空白、不能是空的（空的就維持原名） */
export function renamed(m: MediaItem, raw: string): MediaItem {
  const name = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
  return name && name !== m.name ? { ...m, name } : m;
}

/** 上傳前比對：檔名、大小、長度都一樣就當作同一個檔案 */
export function findDuplicate(list: MediaItem[], f: { name: string; size: number; duration?: number }): MediaItem | undefined {
  return list.find(
    (m) =>
      m.local &&
      m.local.fileName === f.name &&
      m.local.size === f.size &&
      (f.duration === undefined || Math.abs(m.duration - f.duration) < 0.1),
  );
}

export interface Cleanup {
  items: MediaItem[];
  /** 可釋放的空間（位元組，只算存在這台裝置的檔案） */
  bytes: number;
}

/** 沒用到的素材，可以一鍵清掉。收藏的、音樂庫內建的、用到的素材的倒放備份都不會列入 */
export function unusedMedia(media: MediaItem[], d: UsageData): Cleanup {
  const refs = referencedIds(d);
  const keep = new Set<string>();
  for (const m of media) if (refs.has(m.id) && m.reverseOf) keep.add(m.reverseOf);
  const items = media.filter((m) => m.origin !== 'stem' && !m.fav && m.origin !== 'library' && !refs.has(m.id) && !keep.has(m.id));
  return { items, bytes: items.reduce((n, m) => n + (m.local?.size ?? 0), 0) };
}

/** 檔案大小的顯示：KB／MB／GB */
export function sizeText(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** 從專案移除素材：連同用到它的片段、貼紙、場景，以及拿它當背景或封面的設定一起清掉 */
export function removeMedia<T extends { media: MediaItem[]; clips: { mediaId: string }[]; audio: { mediaId: string }[]; overlays: { mediaId: string }[]; stickers: { mediaId?: string }[]; scenes?: { of: string }[]; backdrop?: { mediaId?: string }; cover?: { mediaId?: string } }>(d: T, ids: Set<string>): T {
  return {
    ...d,
    media: d.media.filter((x) => !ids.has(x.id)),
    clips: d.clips.filter((c) => !ids.has(c.mediaId)),
    audio: d.audio.filter((a) => !ids.has(a.mediaId)),
    overlays: d.overlays.filter((o) => !ids.has(o.mediaId)),
    stickers: d.stickers.filter((k) => !k.mediaId || !ids.has(k.mediaId)),
    scenes: d.scenes?.filter((s) => !ids.has(s.of)),
    backdrop: d.backdrop?.mediaId && ids.has(d.backdrop.mediaId) ? undefined : d.backdrop,
    cover: d.cover?.mediaId && ids.has(d.cover.mediaId) ? undefined : d.cover,
  };
}

/** 我的常用素材：跨專案共用的素材清單（Logo、片頭、音效）。檔案本來就存在這台裝置上，這裡只記清單 */
import type { MediaItem } from './types';

export const COMMON_KEY = 'silhouette.commonMedia';
export const MAX_COMMON = 60;
const MAX_THUMB = 40_000;

export type CommonEntry = Omit<MediaItem, 'url' | 'proxy' | 'peaks' | 'tags' | 'folder' | 'fav'>;

const safeId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);

/** 只收有本機檔案的素材（沒有檔案就沒辦法在別的專案用） */
export const canBeCommon = (m: MediaItem) => !!m.local && m.origin !== 'stem';

export function toEntry(m: MediaItem): CommonEntry {
  const { url: _u, proxy: _p, peaks: _k, tags: _t, folder: _f, fav: _v, ...rest } = m;
  if (rest.thumb && rest.thumb.length > MAX_THUMB) delete rest.thumb;
  return rest;
}

export function addCommon(list: CommonEntry[], m: MediaItem): CommonEntry[] {
  if (!canBeCommon(m) || list.some((e) => e.id === m.id)) return list;
  return [toEntry(m), ...list].slice(0, MAX_COMMON);
}

export const removeCommon = (list: CommonEntry[], id: string) => list.filter((e) => e.id !== id);
export const isCommon = (list: CommonEntry[], id: string) => list.some((e) => e.id === id);

/** 讀回來的清單不能照單全收：格式不對的略過 */
export function parseCommon(raw: string | null): CommonEntry[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const out: CommonEntry[] = [];
    for (const e of v) {
      if (!e || typeof e !== 'object' || !safeId(e.id) || typeof e.name !== 'string') continue;
      if (!['video', 'image', 'audio'].includes(e.kind) || typeof e.duration !== 'number' || !e.local || typeof e.local.fileName !== 'string') continue;
      const thumb = typeof e.thumb === 'string' && e.thumb.startsWith('data:image/') && e.thumb.length <= MAX_THUMB ? e.thumb : undefined;
      out.push({ ...e, thumb, local: { fileName: e.local.fileName, size: Number(e.local.size) || 0, type: String(e.local.type ?? '') } });
      if (out.length >= MAX_COMMON) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function loadCommon(storage: Pick<Storage, 'getItem'> = localStorage): CommonEntry[] {
  try {
    return parseCommon(storage.getItem(COMMON_KEY));
  } catch {
    return [];
  }
}

export function saveCommon(list: CommonEntry[], storage: Pick<Storage, 'setItem'> = localStorage): boolean {
  try {
    storage.setItem(COMMON_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** 加進專案時用的素材（網址先留成本機網址，由呼叫端接上這台裝置的檔案） */
export const fromEntry = (e: CommonEntry): MediaItem => ({ ...e, url: `local:${e.id}` });

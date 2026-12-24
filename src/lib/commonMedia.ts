/** 我的常用素材：跨專案共用的素材清單（Logo、片頭、音效）。檔案本來就存在這台裝置上，這裡只記清單 */
import type { MediaItem } from './types';

export const COMMON_KEY = 'silhouette.commonMedia';
export const MAX_COMMON = 60;
const MAX_THUMB = 40_000;

export type CommonEntry = Omit<MediaItem, 'url' | 'proxy' | 'peaks' | 'tags' | 'folder' | 'fav'> & {
  /** 在「我的常用」裡顯示的名字（不改原素材名稱） */
  alias?: string;
  /** 一行備註 */
  note?: string;
  /** 釘在最前面 */
  pinned?: boolean;
};
export const MAX_ALIAS = 40;
export const MAX_NOTE = 100;

const safeId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);

/** 只收有本機檔案的素材（沒有檔案就沒辦法在別的專案用） */
export const canBeCommon = (m: MediaItem) => !!m.local && m.origin !== 'stem';

export function toEntry(m: MediaItem): CommonEntry {
  const { url: _u, proxy: _p, peaks: _k, tags: _t, folder: _f, fav: _v, ...rest } = m;
  if (rest.thumb && rest.thumb.length > MAX_THUMB) delete rest.thumb;
  return rest;
}

/** 同一個檔案（原檔名稱、大小、長度一樣）不管從哪個專案加進來，都算同一筆 */
export const sameFile = (a: Pick<CommonEntry, 'kind' | 'duration' | 'local'>, b: Pick<CommonEntry, 'kind' | 'duration' | 'local'>) =>
  !!a.local && !!b.local && a.kind === b.kind && a.local.fileName === b.local.fileName && a.local.size === b.local.size && Math.abs(a.duration - b.duration) < 0.1;

export interface AddResult {
  list: CommonEntry[];
  /** 已經有同一個檔案：只更新資料（例如疊加預設），不新增 */
  refreshed: boolean;
  /** 超過上限被擠掉的最舊一筆 */
  dropped?: CommonEntry;
}

export function addCommonInfo(list: CommonEntry[], m: MediaItem): AddResult {
  if (!canBeCommon(m)) return { list, refreshed: false };
  const entry = toEntry(m);
  const at = list.findIndex((e) => e.id === m.id || sameFile(e, entry));
  if (at >= 0) {
    // 保留使用者在這裡設的別名、備註、釘選與原本的 id
    const old = list[at];
    const next = [...list];
    next[at] = { ...entry, id: old.id, ...(old.alias ? { alias: old.alias } : {}), ...(old.note ? { note: old.note } : {}), ...(old.pinned ? { pinned: true } : {}) };
    return { list: next, refreshed: true };
  }
  const all = [entry, ...list];
  // 擠掉的是最舊的（排在最後）、而且不是釘選的；全都釘選才擠最後一個
  let dropped: CommonEntry | undefined;
  if (all.length > MAX_COMMON) {
    const idx = [...all].reverse().findIndex((e) => !e.pinned);
    const at2 = idx < 0 ? all.length - 1 : all.length - 1 - idx;
    dropped = all[at2];
    all.splice(at2, 1);
  }
  return { list: all, refreshed: false, dropped };
}

export const addCommon = (list: CommonEntry[], m: MediaItem): CommonEntry[] => addCommonInfo(list, m).list;

export const removeCommon = (list: CommonEntry[], id: string) => list.filter((e) => e.id !== id);
export const isCommon = (list: CommonEntry[], id: string) => list.some((e) => e.id === id);

/** 讀回來的清單不能照單全收：格式不對的略過 */
export function parseCommon(raw: string | null, max = MAX_COMMON): CommonEntry[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const out: CommonEntry[] = [];
    for (const e of v) {
      if (!e || typeof e !== 'object' || !safeId(e.id) || typeof e.name !== 'string') continue;
      if (!['video', 'image', 'audio'].includes(e.kind) || typeof e.duration !== 'number' || !e.local || typeof e.local.fileName !== 'string') continue;
      const thumb = typeof e.thumb === 'string' && e.thumb.startsWith('data:image/') && e.thumb.length <= MAX_THUMB ? e.thumb : undefined;
      const alias = typeof e.alias === 'string' ? e.alias.trim().slice(0, MAX_ALIAS) : '';
      const note = typeof e.note === 'string' ? e.note.trim().slice(0, MAX_NOTE) : '';
      out.push({ ...e, alias: alias || undefined, note: note || undefined, pinned: e.pinned === true ? true : undefined, thumb, local: { fileName: e.local.fileName, size: Number(e.local.size) || 0, type: String(e.local.type ?? '') } });
      if (out.length >= max) break;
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

/** 顯示名稱：有別名用別名 */
export const displayName = (e: Pick<CommonEntry, 'name' | 'alias'>) => e.alias || e.name;

/** 釘選的排最前面，其餘維持原本的順序 */
export const arranged = (list: CommonEntry[]): CommonEntry[] => [...list.filter((e) => e.pinned), ...list.filter((e) => !e.pinned)];

export type CommonTab = 'all' | 'video' | 'image' | 'audio';
export function searchCommon(list: CommonEntry[], tab: CommonTab, query: string): CommonEntry[] {
  const q = query.trim().toLowerCase();
  return arranged(list).filter((e) => (tab === 'all' || e.kind === tab) && (!q || `${e.name} ${e.alias ?? ''} ${e.note ?? ''} ${e.local?.fileName ?? ''}`.toLowerCase().includes(q)));
}

/** 改別名與備註（空字串＝清掉）、釘選 */
export function patchCommon(list: CommonEntry[], id: string, p: { alias?: string; note?: string; pinned?: boolean }): CommonEntry[] {
  return list.map((e) => {
    if (e.id !== id) return e;
    const next: CommonEntry = { ...e };
    if (p.alias !== undefined) {
      const a = p.alias.trim().replace(/\s+/g, ' ').slice(0, MAX_ALIAS);
      if (a) next.alias = a;
      else delete next.alias;
    }
    if (p.note !== undefined) {
      const n = p.note.trim().slice(0, MAX_NOTE);
      if (n) next.note = n;
      else delete next.note;
    }
    if (p.pinned !== undefined) {
      if (p.pinned) next.pinned = true;
      else delete next.pinned;
    }
    return next;
  });
}

/** 在顯示順序裡往前或往後移一格（只在同一組：釘選的跟釘選的換、其他跟其他換） */
export function moveCommon(list: CommonEntry[], id: string, dir: -1 | 1): CommonEntry[] {
  const order = arranged(list);
  const at = order.findIndex((e) => e.id === id);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= order.length || !!order[to].pinned !== !!order[at].pinned) return list;
  [order[at], order[to]] = [order[to], order[at]];
  return order;
}

export interface Missing {
  /** 這台裝置存了哪些檔案（key） */
  have: Set<string>;
}
/** 找不到檔案的項目：這台裝置上沒有這個 id 的檔案 */
export const missingIds = (list: CommonEntry[], have: Set<string>): Set<string> => new Set(list.filter((e) => !have.has(e.id)).map((e) => e.id));

// ---------- 匯出與匯入 ----------
export const EXPORT_KIND = 'pianke-common-media';
export const exportCommon = (list: CommonEntry[]): string => JSON.stringify({ kind: EXPORT_KIND, version: 1, items: arranged(list) }, null, 2);

export interface ImportResult {
  list: CommonEntry[];
  added: number;
  /** 已經有同一個檔案、略過 */
  skipped: number;
  /** 超過上限放不下 */
  overflow: number;
}
/** 匯入：格式不對的整個拒絕；內容逐筆檢查，已有的略過，放不下的丟掉 */
export function importCommon(current: CommonEntry[], raw: string): ImportResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const obj = parsed as { kind?: unknown; items?: unknown };
  if (!obj || obj.kind !== EXPORT_KIND || !Array.isArray(obj.items)) return null;
  const incoming = parseCommon(JSON.stringify(obj.items), 500);
  const list = [...current];
  let added = 0;
  let skipped = 0;
  let overflow = 0;
  for (const e of incoming) {
    if (list.some((x) => x.id === e.id || sameFile(x, e))) skipped++;
    else if (list.length >= MAX_COMMON) overflow++;
    else {
      list.push(e);
      added++;
    }
  }
  return { list, added, skipped, overflow };
}

/** 加進專案時用的素材（網址先留成本機網址，由呼叫端接上這台裝置的檔案） */
export const fromEntry = (e: CommonEntry): MediaItem => ({ ...e, url: `local:${e.id}` });

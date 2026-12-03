/** 配樂與音效的「收藏」和「最近使用」：只存在這台裝置的瀏覽器，用曲目 id 記 */
export interface SoundPrefs {
  favs: string[];
  recent: string[];
}

export const KEY = 'silhouette.soundPrefs';
export const MAX_RECENT = 12;
export const MAX_FAVS = 200;

export const EMPTY: SoundPrefs = { favs: [], recent: [] };

const ids = (v: unknown, max: number): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 80))].slice(0, max) : []);

export function parsePrefs(raw: string | null): SoundPrefs {
  if (!raw) return EMPTY;
  try {
    const p = JSON.parse(raw) as Partial<SoundPrefs>;
    return { favs: ids(p.favs, MAX_FAVS), recent: ids(p.recent, MAX_RECENT) };
  } catch {
    return EMPTY;
  }
}

export const toggleFav = (p: SoundPrefs, id: string): SoundPrefs => ({ ...p, favs: p.favs.includes(id) ? p.favs.filter((x) => x !== id) : [id, ...p.favs].slice(0, MAX_FAVS) });

/** 最近用的排在最前面，重複用同一首只留一筆 */
export const pushRecent = (p: SoundPrefs, id: string): SoundPrefs => ({ ...p, recent: [id, ...p.recent.filter((x) => x !== id)].slice(0, MAX_RECENT) });

export function loadPrefs(storage: Pick<Storage, 'getItem'> = localStorage): SoundPrefs {
  try {
    return parsePrefs(storage.getItem(KEY));
  } catch {
    return EMPTY;
  }
}

export function savePrefs(p: SoundPrefs, storage: Pick<Storage, 'setItem'> = localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* 無痕模式存不了就只在這次有效 */
  }
}

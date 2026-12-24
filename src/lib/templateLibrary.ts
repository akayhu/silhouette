/** 「我的模板」的管理：命名、改名、更新、複製、排序搜尋、釘選、匯出入、位置提醒。只用型別匯入，方便單元測試 */
import type { Anchor, UserTemplate } from './userTemplates';

export const NAME_MAX = 30;
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
const MAX_CARDS = 30;
const MAX_STICKERS = 100;
const MAX_PEAKS = 2000;

const pad = (n: number) => String(n).padStart(2, '0');
/** 預設名稱：我的模板 12/24 */
export const defaultName = (now: number) => {
  const d = new Date(now);
  return `我的模板 ${d.getMonth() + 1}/${d.getDate()}`;
};
export const nameTaken = (list: UserTemplate[], name: string, exceptId?: string) => list.some((t) => t.id !== exceptId && t.name === name.trim());
/** 名稱重複時加上 (2)、(3) */
export function uniqueName(list: UserTemplate[], name: string, exceptId?: string): string {
  const base = (name.trim() || '我的模板').slice(0, NAME_MAX);
  if (!nameTaken(list, base, exceptId)) return base;
  for (let i = 2; i < 100; i++) {
    const suffix = ` (${i})`;
    const cand = base.slice(0, NAME_MAX - suffix.length) + suffix;
    if (!nameTaken(list, cand, exceptId)) return cand;
  }
  return base;
}

export const renameTemplate = (list: UserTemplate[], id: string, name: string): UserTemplate[] => {
  const n = name.trim().slice(0, NAME_MAX);
  return n ? list.map((t) => (t.id === id ? { ...t, name: n } : t)) : list;
};
/** 用新存的內容覆蓋舊模板，保留 id、名稱、釘選、建立時間與使用紀錄 */
export const updateTemplate = (list: UserTemplate[], id: string, fresh: UserTemplate): UserTemplate[] =>
  list.map((t) => (t.id === id ? { ...fresh, id: t.id, name: t.name, pinned: t.pinned, createdAt: t.createdAt, usedAt: t.usedAt, uses: t.uses } : t));
export function duplicateTemplate(list: UserTemplate[], id: string, newId: string, now: number, max: number): UserTemplate[] {
  const src = list.find((t) => t.id === id);
  if (!src || list.length >= max) return list;
  const copy: UserTemplate = { ...JSON.parse(JSON.stringify(src)), id: newId, name: uniqueName(list, `${src.name} 副本`), createdAt: now, usedAt: undefined, uses: 0, pinned: false };
  return [copy, ...list];
}
export const markUsed = (list: UserTemplate[], id: string, now: number): UserTemplate[] => list.map((t) => (t.id === id ? { ...t, usedAt: now, uses: (t.uses ?? 0) + 1 } : t));
export const togglePinned = (list: UserTemplate[], id: string): UserTemplate[] => list.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));

export type TemplateSort = 'recent' | 'created' | 'name';
export const SORT_LABELS: Record<TemplateSort, string> = { recent: '最近用過', created: '最新建立', name: '名稱' };
/** 釘選的永遠在前；其餘依選的方式。舊模板沒有時間就排後面 */
export function sortTemplates(list: UserTemplate[], mode: TemplateSort): UserTemplate[] {
  const key = (t: UserTemplate) => (mode === 'recent' ? t.usedAt ?? t.createdAt ?? 0 : t.createdAt ?? 0);
  return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (mode === 'name' ? a.name.localeCompare(b.name, 'zh-Hant') : key(b) - key(a)));
}
export const searchTemplates = (list: UserTemplate[], q: string) => {
  const s = q.trim().toLowerCase();
  return s ? list.filter((t) => t.name.toLowerCase().includes(s)) : list;
};

/** 「3 天前」「剛剛」 */
export function agoLabel(at: number | undefined, now: number): string {
  if (!at) return '';
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return '剛剛';
  if (min < 60) return `${min} 分鐘前`;
  if (min < 60 * 24) return `${Math.floor(min / 60)} 小時前`;
  const d = Math.floor(min / 60 / 24);
  return d < 60 ? `${d} 天前` : `${Math.floor(d / 30)} 個月前`;
}
export const dateLabel = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
};

// ---------- 匯出入 ----------
export const FILE_TAG = 'silhouette-templates';
export const exportTemplates = (list: UserTemplate[]): string => JSON.stringify({ app: FILE_TAG, version: 1, templates: list }, null, 1);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** 只收需要的欄位，檔案裡多餘或奇怪的東西一律丟掉 */
function cleanOne(v: unknown): UserTemplate | null {
  if (!isObj(v) || typeof v.name !== 'string' || !Array.isArray(v.cards) || !Array.isArray(v.stickers)) return null;
  const music = isObj(v.music) && isObj(v.music.media) && typeof v.music.media.url === 'string' && typeof v.music.media.name === 'string' ? v.music : undefined;
  if (music && !/^\/|^https?:\/\//.test(String((music.media as Record<string, unknown>).url))) return null;
  const t: UserTemplate = {
    id: typeof v.id === 'string' ? v.id.slice(0, 40) : '',
    name: v.name.trim().slice(0, NAME_MAX) || '匯入的模板',
    captionStyle: isObj(v.captionStyle) ? (v.captionStyle as unknown as UserTemplate['captionStyle']) : undefined,
    cards: (v.cards as UserTemplate['cards']).filter((c) => isObj(c) && isObj(c.caption) && isObj(c.anchor)).slice(0, MAX_CARDS),
    stickers: (v.stickers as UserTemplate['stickers']).filter((c) => isObj(c) && isObj(c.item) && isObj(c.anchor)).slice(0, MAX_STICKERS),
    music: music ? ({ ...music, media: { ...(music.media as object), peaks: Array.isArray((music.media as Record<string, unknown>).peaks) ? ((music.media as Record<string, unknown>).peaks as number[]).filter((n) => typeof n === 'number').slice(0, MAX_PEAKS) : [] } } as UserTemplate['music']) : undefined,
    backdrop: isObj(v.backdrop) ? (v.backdrop as unknown as UserTemplate['backdrop']) : undefined,
    filter: isObj(v.filter) ? (v.filter as unknown as UserTemplate['filter']) : undefined,
    createdAt: typeof v.createdAt === 'number' ? v.createdAt : undefined,
    pinned: v.pinned === true ? true : undefined,
  };
  return t;
}
export function parseImport(raw: string): { templates: UserTemplate[]; error?: string; dropped: number } {
  if (raw.length > IMPORT_MAX_BYTES) return { templates: [], dropped: 0, error: '檔案太大（上限 2 MB），不像是模板檔' };
  let json: unknown;
  try {
    json = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    return { templates: [], dropped: 0, error: '不是有效的 JSON 檔' };
  }
  const arr = isObj(json) && json.app === FILE_TAG && Array.isArray(json.templates) ? json.templates : Array.isArray(json) ? json : null;
  if (!arr) return { templates: [], dropped: 0, error: '這不是「我的模板」匯出的檔案' };
  const templates = arr.map(cleanOne).filter((t): t is UserTemplate => !!t);
  return { templates, dropped: arr.length - templates.length };
}
export interface MergeResult {
  list: UserTemplate[];
  added: number;
  replaced: number;
  skipped: number;
  /** 超過上限放不下的 */
  overflow: number;
}
/** 同名時照使用者的選擇略過或取代；一律換新的 id，不會跟現有的撞；放不下的算 overflow */
export function mergeImport(list: UserTemplate[], incoming: UserTemplate[], onSame: 'skip' | 'replace', max: number, makeId: () => string, now: number): MergeResult {
  let out = [...list];
  const r: MergeResult = { list: out, added: 0, replaced: 0, skipped: 0, overflow: 0 };
  for (const t of incoming) {
    const same = out.find((x) => x.name === t.name);
    if (same) {
      if (onSame === 'skip') {
        r.skipped++;
        continue;
      }
      out = out.map((x) => (x.id === same.id ? { ...t, id: same.id, createdAt: same.createdAt ?? now, usedAt: same.usedAt, uses: same.uses } : x));
      r.replaced++;
      continue;
    }
    if (out.length >= max) {
      r.overflow++;
      continue;
    }
    out = [{ ...t, id: makeId(), createdAt: t.createdAt ?? now }, ...out];
    r.added++;
  }
  r.list = out;
  return r;
}

// ---------- 套到不同長度的影片 ----------
const rawStart = (a: Anchor, duration: number) => (a.at === 'full' ? 0 : a.at === 'start' ? a.offset : duration - a.offset - a.length);
/** 套到這個長度的影片時，哪些圖卡／貼紙的位置會被迫挪動或擠在一起；回傳要顯示的提醒 */
export function anchorWarnings(t: Pick<UserTemplate, 'cards' | 'stickers'>, duration: number): string[] {
  if (duration <= 0) return [];
  const anchors = [...t.cards.map((c) => c.anchor), ...t.stickers.map((s) => s.anchor)].filter((a): a is Exclude<Anchor, { at: 'full' }> => a.at !== 'full');
  const out: string[] = [];
  const clamped = anchors.filter((a) => {
    const len = Math.min(a.length, duration);
    const s = rawStart(a, duration);
    return s < -0.01 || s + len > duration + 0.01;
  }).length;
  if (clamped) out.push(`有 ${clamped} 個圖卡或貼紙放不進這支 ${Math.round(duration)} 秒的影片，會被挪到邊緣`);
  const long = anchors.filter((a) => a.length > duration * 0.5).length;
  if (long) out.push(`有 ${long} 個圖卡或貼紙停留時間超過影片的一半，影片很短，可能蓋住內容`);
  return out;
}

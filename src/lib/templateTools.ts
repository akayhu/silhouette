/** 套用模板的輔助：分類與搜尋、收藏與最近用過、強度調整、只套用到部分片段（純函式，不依賴畫面） */
import type { SmartTemplate } from './templates';
import type { Caption } from './types';

// ---------- 分類 ----------
export type TemplateCategory = 'talk' | 'life' | 'food' | 'travel' | 'party' | 'mood' | 'family' | 'review';
export const TEMPLATE_CATEGORIES: { id: TemplateCategory; label: string; ids: string[] }[] = [
  { id: 'talk', label: '口播知識', ids: ['talk', 'motivate', 'study'] },
  { id: 'life', label: '日常生活', ids: ['vlog', 'softvlog', 'simplelife', 'cozyhome', 'morningwalk', 'citystroll', 'breeze', 'newbegin'] },
  { id: 'food', label: '美食咖啡', ids: ['food', 'cafe', 'ukulelecafe', 'afternoontea'] },
  { id: 'travel', label: '旅遊戶外', ids: ['travel', 'camp', 'wanderlust', 'tropical', 'beachsunset', 'pool', 'springbloom', 'autumnwalk', 'winterlight'] },
  { id: 'party', label: '派對活動', ids: ['hype', 'neonparty', 'festival', 'countdown', 'friends', 'graduation', 'wedding', 'streetstyle', 'epicintro'] },
  { id: 'mood', label: '情感氛圍', ids: ['story', 'sad', 'blues', 'rainyday', 'dreamyclouds', 'zenstyle', 'elegant', 'minimal', 'jazz', 'citypop', 'midnightcity', 'mystery'] },
  { id: 'family', label: '親子寵物', ids: ['cute', 'kids', 'puppyplay', 'familytime'] },
  { id: 'review', label: '開箱推薦', ids: ['tech', 'shopeepick'] },
];
export const categoryOf = (id: string): TemplateCategory | null => TEMPLATE_CATEGORIES.find((c) => c.ids.includes(id))?.id ?? null;
export const categoryLabel = (id: string) => TEMPLATE_CATEGORIES.find((c) => c.ids.includes(id))?.label ?? '其他';

export type TemplateFilter = { query: string; category: 'all' | 'fav' | 'recent' | 'other' | TemplateCategory };
export const NO_TEMPLATE_FILTER: TemplateFilter = { query: '', category: 'all' };

/** 搜尋名稱、說明、分類名稱；「最近用過」依最近順序排在最前面 */
export function filterTemplates(list: SmartTemplate[], f: TemplateFilter, fav: string[], recent: string[]): SmartTemplate[] {
  const q = f.query.trim().toLowerCase();
  let out = list.filter((t) => {
    if (f.category === 'fav') return fav.includes(t.id);
    if (f.category === 'recent') return recent.includes(t.id);
    if (f.category === 'other') return categoryOf(t.id) === null;
    if (f.category !== 'all') return categoryOf(t.id) === f.category;
    return true;
  });
  if (q) out = out.filter((t) => `${t.name} ${t.desc} ${categoryLabel(t.id)}`.toLowerCase().includes(q));
  if (f.category === 'recent') out = [...out].sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id));
  return out;
}

// ---------- 收藏與最近用過 ----------
export const MAX_RECENT = 6;
export const toggleFav = (fav: string[], id: string) => (fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id]);
export const pushRecent = (recent: string[], ids: string[]) => [...ids, ...recent.filter((r) => !ids.includes(r))].slice(0, MAX_RECENT);
export const cleanIds = (raw: unknown, valid: Set<string>, max = 200): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string' && valid.has(x)))].slice(0, max) : [];

// ---------- 強度調整 ----------
export type TuneLevel = 'light' | 'normal' | 'heavy';
export const TUNE_LABELS: Record<TuneLevel, string> = { light: '輕', normal: '標準', heavy: '重' };
export interface Tune {
  level: TuneLevel;
  /** 花字上限；undefined = 依模板（再依輕重調整） */
  flowerMax?: number;
  /** 配樂音量 0–1；undefined = 依模板 */
  musicVolume?: number;
  /** 換成音樂庫的另一首；undefined = 依模板 */
  music?: string;
}
export const NO_TUNE: Tune = { level: 'normal' };
export const isTuned = (t: Tune) => t.level !== 'normal' || t.flowerMax !== undefined || t.musicVolume !== undefined || t.music !== undefined;

const STEP = ['light', 'normal', 'strong'] as const;
/** 回傳調整後的新模板，不動原本的 */
export function tuneTemplate(tpl: SmartTemplate, tune: Tune): SmartTemplate {
  if (!isTuned(tune)) return tpl;
  const at = STEP.indexOf(tpl.intensity);
  const shift = tune.level === 'light' ? -1 : tune.level === 'heavy' ? 1 : 0;
  const out: SmartTemplate = { ...tpl, sfx: { ...tpl.sfx }, intensity: STEP[Math.max(0, Math.min(2, at + shift))] };
  if (tune.level === 'light') {
    out.flowerMax = Math.max(tpl.flowerMax > 0 ? 1 : 0, Math.round(tpl.flowerMax * 0.5));
    out.stickers = false;
    delete out.sfx.flower;
    delete out.sfx.sticker;
  } else if (tune.level === 'heavy') {
    out.flowerMax = Math.round(tpl.flowerMax * 1.5) + 1;
    out.stickers = true;
  }
  if (tune.flowerMax !== undefined) out.flowerMax = Math.max(0, Math.min(20, Math.round(tune.flowerMax)));
  if (tune.musicVolume !== undefined) out.musicVolume = Math.max(0, Math.min(1, tune.musicVolume));
  if (tune.music) out.music = tune.music;
  return out;
}

// ---------- 只套用到部分片段 ----------
export interface Span {
  start: number;
  end: number;
}
/** 相接或重疊的範圍併在一起 */
export function mergeRanges(list: Span[]): Span[] {
  const sorted = [...list].filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 0.001) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}
const inside = (c: Caption, ranges: Span[]) => {
  const mid = (c.start + c.end) / 2;
  return ranges.some((r) => mid >= r.start && mid <= r.end);
};

/** 範圍內的字幕換上模板樣式（保留各句原本的進場動畫）、範圍內舊花字換成新的；範圍外一律不動 */
export function styleCaptionsInRange(
  captions: Caption[],
  tpl: SmartTemplate,
  ranges: Span[],
  restyle: boolean,
  /** null＝不動花字（沒勾花字項目時） */
  makeFlowers: ((lines: Caption[]) => Caption[]) | null,
): { captions: Caption[]; styled: number; flowers: number } {
  const lines = captions.filter((c) => !c.role && inside(c, ranges)).map((c) => (restyle ? { ...c, style: { ...tpl.caption, animation: c.style.animation } } : c));
  const flowers = makeFlowers ? makeFlowers(lines) : [];
  const lineById = new Map(lines.map((c) => [c.id, c]));
  const rest = captions
    .filter((c) => !(makeFlowers && c.role === 'flower' && inside(c, ranges)))
    .map((c) => lineById.get(c.id) ?? c);
  return { captions: [...rest, ...flowers].sort((a, b) => a.start - b.start), styled: restyle ? lines.length : 0, flowers: flowers.length };
}

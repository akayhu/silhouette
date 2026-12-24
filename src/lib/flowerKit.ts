/**
 * 花字的整理（純計算）：分類與標籤、搜尋與收藏、依文字長度縮字、轉成／轉回花字、
 * 新增時避開已有花字、批次換樣式與刪除。
 */
import type { Caption, CaptionStyle } from './types.ts';

export const FLOWER_CATEGORIES = [
  { id: 'hype', label: '熱血強調' },
  { id: 'cute', label: '可愛童趣' },
  { id: 'neon', label: '霓虹夜晚' },
  { id: 'retro', label: '復古情懷' },
  { id: 'biz', label: '商務知識' },
  { id: 'warm', label: '溫暖日常' },
  { id: 'fresh', label: '清新自然' },
  { id: 'love', label: '浪漫紀念' },
] as const;
export type FlowerCategory = (typeof FLOWER_CATEGORIES)[number]['id'];

/** 依模板 id 手動分的類；沒列到的歸「清新自然」。tags 是額外的搜尋關鍵字 */
export const FLOWER_META: Record<string, { cat: FlowerCategory; tags?: string[] }> = {
  hype: { cat: 'hype', tags: ['運動', '動感'] }, countdown: { cat: 'hype', tags: ['抽獎', '倒數'] }, epicintro: { cat: 'hype', tags: ['史詩', '開場'] },
  festival: { cat: 'hype', tags: ['節慶', '熱鬧'] }, motivate: { cat: 'hype', tags: ['勵志'] }, streetstyle: { cat: 'hype', tags: ['潮流', '街頭'] },
  food: { cat: 'hype', tags: ['美食', '餐廳'] }, newbegin: { cat: 'hype', tags: ['開始'] },
  cute: { cat: 'cute', tags: ['萌', '寵物'] }, kids: { cat: 'cute', tags: ['兒童', '親子'] }, puppyplay: { cat: 'cute', tags: ['狗', '寵物'] },
  citypop: { cat: 'neon', tags: ['城市', '夜'] }, neonparty: { cat: 'neon', tags: ['派對', '霓虹'] }, midnightcity: { cat: 'neon', tags: ['午夜', '城市'] },
  tech: { cat: 'neon', tags: ['科技', '開箱'] }, mystery: { cat: 'neon', tags: ['懸疑', '探索'] },
  blues: { cat: 'retro', tags: ['藍調', '懷舊'] }, jazz: { cat: 'retro', tags: ['爵士', '復古'] }, story: { cat: 'retro', tags: ['回憶', '老照片'] }, sad: { cat: 'retro', tags: ['感傷', '離別'] },
  talk: { cat: 'biz', tags: ['口播', '知識'] }, minimal: { cat: 'biz', tags: ['極簡', '簡約'] }, elegant: { cat: 'biz', tags: ['優雅', '質感'] },
  shopeepick: { cat: 'biz', tags: ['推薦', '購物'] }, study: { cat: 'biz', tags: ['讀書', '學習'] },
  vlog: { cat: 'warm', tags: ['日常'] }, cafe: { cat: 'warm', tags: ['咖啡', '慢活'] }, afternoontea: { cat: 'warm', tags: ['下午茶', '甜點'] },
  ukulelecafe: { cat: 'warm', tags: ['咖啡館', '悠閒'] }, cozyhome: { cat: 'warm', tags: ['居家', '舒適'] }, softvlog: { cat: 'warm', tags: ['手記', '日常'] },
  simplelife: { cat: 'warm', tags: ['簡單', '生活'] }, friends: { cat: 'warm', tags: ['朋友', '聚會'] }, familytime: { cat: 'warm', tags: ['家庭', '親子'] }, winterlight: { cat: 'warm', tags: ['冬天', '暖'] },
  travel: { cat: 'fresh', tags: ['旅遊', '出遊'] }, camp: { cat: 'fresh', tags: ['露營', '野外'] }, zenstyle: { cat: 'fresh', tags: ['禪', '放鬆'] },
  breeze: { cat: 'fresh', tags: ['微風'] }, morningwalk: { cat: 'fresh', tags: ['晨間', '散步'] }, citystroll: { cat: 'fresh', tags: ['漫遊', '城市'] },
  pool: { cat: 'fresh', tags: ['夏天', '泳池'] }, springbloom: { cat: 'fresh', tags: ['春天', '花'] }, autumnwalk: { cat: 'fresh', tags: ['秋天', '楓葉'] },
  beachsunset: { cat: 'fresh', tags: ['海', '夕陽'] }, dreamyclouds: { cat: 'fresh', tags: ['夢幻', '天空'] }, wanderlust: { cat: 'fresh', tags: ['旅途', '未知'] },
  tropical: { cat: 'fresh', tags: ['熱帶', '度假'] }, rainyday: { cat: 'fresh', tags: ['雨天', '心情'] },
  wedding: { cat: 'love', tags: ['婚禮', '浪漫'] }, graduation: { cat: 'love', tags: ['畢業', '紀念'] },
};
export const categoryOf = (id: string): FlowerCategory => FLOWER_META[id]?.cat ?? 'fresh';
export const categoryLabel = (c: FlowerCategory): string => FLOWER_CATEGORIES.find((x) => x.id === c)?.label ?? '';

export interface FlowerItem { id: string; name: string; style: CaptionStyle }
/** 依分類、關鍵字篩選；收藏的排最前（其餘維持原順序） */
export function searchFlowers<T extends { id: string; name: string }>(list: T[], o: { query: string; cat: FlowerCategory | 'fav' | 'all'; favs: string[] }): T[] {
  const q = o.query.trim().toLowerCase();
  const fav = new Set(o.favs);
  const hit = list.filter((f) => {
    if (o.cat === 'fav' && !fav.has(f.id)) return false;
    if (o.cat !== 'fav' && o.cat !== 'all' && categoryOf(f.id) !== o.cat) return false;
    if (!q) return true;
    const hay = [f.name, categoryLabel(categoryOf(f.id)), ...(FLOWER_META[f.id]?.tags ?? [])].join(' ').toLowerCase();
    return hay.includes(q);
  });
  return [...hit.filter((f) => fav.has(f.id)), ...hit.filter((f) => !fav.has(f.id))];
}
export const toggleFav = (favs: string[], id: string): string[] => (favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]);
export const FAV_KEY = 'silhouette.flowerFavs';
export function parseFavs(raw: string | null): string[] {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 100) : []; } catch { return []; }
}

/* ---------- 縮字與位置 ---------- */
const frameWidth = (aspect: string) => (aspect === '16:9' ? 1920 : 1080);
/** 花字只排一行：太長就縮到剛好放得下（可用寬度是畫面的 86%），和智能剪輯一致；多行取最長那行 */
export function fitSize(size: number, text: string, aspect: string): number {
  const longest = Math.max(1, ...text.split('\n').map((l) => [...l.trim()].length));
  return Math.max(24, Math.min(size, Math.floor((frameWidth(aspect) * 0.86) / longest)));
}
export type FlowerPos = 'style' | 'top' | 'middle' | 'bottom';
export const POS_Y: Record<Exclude<FlowerPos, 'style'>, number> = { top: 0.2, middle: 0.5, bottom: 0.82 };
export const withPos = (style: CaptionStyle, pos: FlowerPos): CaptionStyle => (pos === 'style' ? style : { ...style, y: POS_Y[pos] });

/* ---------- 套用、轉換 ---------- */
const isFlowerable = (c: Caption) => c.role !== 'card';
/** 把花字樣式套到這幾句（依各自文字縮字）；asFlower 為真時一般字幕也會變成花字角色 */
export function applyFlowerStyle(captions: Caption[], ids: Set<string>, style: CaptionStyle, aspect: string, asFlower: boolean): { captions: Caption[]; changed: number; converted: number } {
  let changed = 0, converted = 0;
  const next = captions.map((c) => {
    if (!ids.has(c.id) || !isFlowerable(c)) return c;
    changed++;
    const becomes = asFlower && c.role !== 'flower';
    if (becomes) converted++;
    return { ...c, style: { ...style, size: fitSize(style.size, c.text, aspect) }, ...(asFlower ? { role: 'flower' as const } : {}) };
  });
  return { captions: changed ? next : captions, changed, converted };
}
/** 一般字幕轉成花字：保留自己的樣式、只縮到放得下 */
export function convertToFlower(captions: Caption[], ids: Set<string>, aspect: string): { captions: Caption[]; changed: number } {
  let changed = 0;
  const next = captions.map((c) => {
    if (!ids.has(c.id) || c.role || !isFlowerable(c)) return c;
    changed++;
    return { ...c, role: 'flower' as const, style: { ...c.style, size: fitSize(c.style.size, c.text, aspect) } };
  });
  return { captions: changed ? next : captions, changed };
}
export function convertToPlain(captions: Caption[], ids: Set<string>): { captions: Caption[]; changed: number } {
  let changed = 0;
  const next = captions.map((c) => {
    if (!ids.has(c.id) || c.role !== 'flower') return c;
    changed++;
    const { role: _r, ...rest } = c;
    return rest as Caption;
  });
  return { captions: changed ? next : captions, changed };
}
export const flowerList = (captions: Caption[]): Caption[] => captions.filter((c) => c.role === 'flower').sort((a, b) => a.start - b.start);
export const removeFlowers = (captions: Caption[], ids: Set<string>): { captions: Caption[]; removed: number } => {
  const next = captions.filter((c) => !(c.role === 'flower' && ids.has(c.id)));
  return { captions: next.length === captions.length ? captions : next, removed: captions.length - next.length };
};

/* ---------- 新增 ---------- */
/** 從播放頭放一句花字；撞到已有花字就接在後面（只看花字，不管一般字幕） */
export function placeFlower(captions: Pick<Caption, 'start' | 'end' | 'role'>[], at: number, length: number): { start: number; end: number; moved: boolean } {
  const len = Math.max(0.3, length);
  const flowers = captions.filter((c) => c.role === 'flower').sort((a, b) => a.start - b.start);
  let start = Math.max(0, at);
  let moved = false;
  for (let i = 0; i <= flowers.length; i++) {
    const hit = flowers.find((c) => c.start < start + len - 1e-6 && c.end > start + 1e-6);
    if (!hit) break;
    start = hit.end; moved = true;
  }
  return { start: Math.round(start * 1000) / 1000, end: Math.round((start + len) * 1000) / 1000, moved };
}

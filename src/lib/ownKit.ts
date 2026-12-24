/** 我的貼紙與組合的整理（純計算）：搜尋排序、資料夾、上傳處理的算法、加入前設定、組合管理、備份打包、專案用量 */
import type { StickerAnimation, StickerItem } from './types.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));

export const MAX_OWN_STICKERS = 60;
export interface OwnInfo { id: string; name: string; at: number; width: number; height: number; bytes: number; folder?: string; used?: number; usedAt?: number }
export const cleanName = (name: string, fallback = '我的貼紙') => name.replace(/\s+/g, ' ').trim().slice(0, 20) || fallback;
export const cleanFolder = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 12);

/* ---------- 搜尋、資料夾、排序 ---------- */
export type OwnSort = 'new' | 'recent' | 'used' | 'name';
/** folder：'all' 全部、'none' 未分類，其餘是資料夾名稱 */
export function filterOwn<T extends OwnInfo>(list: T[], query: string, folder: string): T[] {
  const q = query.trim().toLowerCase();
  return list.filter((o) => (folder === 'all' || (folder === 'none' ? !o.folder : o.folder === folder)) && (!q || o.name.toLowerCase().includes(q) || (o.folder ?? '').toLowerCase().includes(q)));
}
export function sortOwn<T extends OwnInfo>(list: T[], sort: OwnSort): T[] {
  const by: Record<OwnSort, (a: T, b: T) => number> = {
    new: (a, b) => b.at - a.at,
    recent: (a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0) || b.at - a.at,
    used: (a, b) => (b.used ?? 0) - (a.used ?? 0) || b.at - a.at,
    name: (a, b) => a.name.localeCompare(b.name, 'zh-Hant'),
  };
  return [...list].sort(by[sort] ?? by.new);
}
export const folderList = (list: OwnInfo[]): { name: string; count: number }[] => {
  const m = new Map<string, number>();
  for (const o of list) if (o.folder) m.set(o.folder, (m.get(o.folder) ?? 0) + 1);
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
};
export const totalBytes = (list: OwnInfo[]) => list.reduce((s, o) => s + (o.bytes || 0), 0);
export const formatBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/* ---------- 上傳處理 ---------- */
export interface ProcessOpts { trim: boolean; border: number; round: number; maxSide: number }
export const DEFAULT_PROCESS: ProcessOpts = { trim: false, border: 0, round: 0, maxSide: 640 };
export const cleanProcess = (o: Partial<ProcessOpts>): ProcessOpts => ({ trim: o.trim === true, border: Math.round(clamp(o.border ?? 0, 0, 24)), round: Math.round(clamp(o.round ?? 0, 0, 50)), maxSide: [320, 480, 640].includes(o.maxSide as number) ? (o.maxSide as number) : 640 });
/** RGBA 像素裡「不透明」的範圍（alpha 超過 threshold 的最小外框）；整張都透明回傳 null */
export function trimBox(data: ArrayLike<number>, w: number, h: number, threshold = 8): { x: number; y: number; w: number; h: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > threshold) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** 處理後的尺寸：內容加上白邊後，最長邊縮到 maxSide 以內（不放大） */
export function processedSize(content: { w: number; h: number }, o: ProcessOpts): { w: number; h: number; k: number; pad: number } {
  const longest = Math.max(1, Math.max(content.w, content.h) + o.border * 2);
  const k = Math.min(1, o.maxSide / longest);
  const pad = Math.round(o.border * k);
  return { w: Math.max(1, Math.round(content.w * k) + pad * 2), h: Math.max(1, Math.round(content.h * k) + pad * 2), k, pad };
}
export const isGif = (file: { name: string; type?: string }) => file.type === 'image/gif' || /\.gif$/i.test(file.name);

/* ---------- 加入前設定 ---------- */
export const OWN_SIZES = { S: 0.7, M: 1, L: 1.6 } as const;
export const OWN_POS = { middle: { x: 0.5, y: 0.38 }, top: { x: 0.5, y: 0.18 }, bottom: { x: 0.5, y: 0.75 }, left: { x: 0.22, y: 0.4 }, right: { x: 0.78, y: 0.4 } } as const;
export type OwnPos = keyof typeof OWN_POS;
export interface OwnOpts { size: keyof typeof OWN_SIZES; pos: OwnPos; length: number; anim: StickerAnimation }
export const DEFAULT_OWN_OPTS: OwnOpts = { size: 'M', pos: 'middle', length: 3, anim: 'pop' };
export function ownItemOver(o: OwnOpts, start: number): Pick<StickerItem, 'start' | 'end' | 'x' | 'y' | 'scale' | 'animation'> {
  const p = OWN_POS[o.pos] ?? OWN_POS.middle;
  return { start: r3(start), end: r3(start + clamp(o.length, 0.5, 30)), x: p.x, y: p.y, scale: OWN_SIZES[o.size] ?? 1, animation: o.anim };
}

/* ---------- 組合管理 ---------- */
interface ComboLike { id: string; name: string; items: StickerItem[] }
export function renameCombo<T extends ComboLike>(list: T[], id: string, name: string): T[] {
  const n = cleanName(name, '我的組合');
  return list.map((c) => (c.id === id ? { ...c, name: n } : c));
}
export function duplicateCombo<T extends ComboLike>(list: T[], id: string, newId: string): T[] {
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) return list;
  return [...list.slice(0, i + 1), { ...structuredClone(list[i]), id: newId, name: cleanName(`${list[i].name} 副本`, '我的組合') }, ...list.slice(i + 1)];
}
export function moveCombo<T extends ComboLike>(list: T[], id: string, dir: -1 | 1): T[] {
  const i = list.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
/** 縮圖用：每個元素的位置、大小（占短邊的比例）、旋轉與種類 */
export function comboLayout(c: ComboLike): { x: number; y: number; size: number; rotation: number; stickerId: string; kind: 'shape' | 'sticker' | 'mine' | 'other' }[] {
  return c.items.map((s) => ({ x: s.x, y: s.y, size: 0.3 * (s.scale || 1), rotation: s.rotation || 0, stickerId: s.stickerId, kind: s.shape ? 'shape' : s.stickerId.startsWith('my:') ? 'mine' : s.effect || s.viz || s.meter ? 'other' : 'sticker' }));
}
export const comboOwnIds = (c: ComboLike): string[] => [...new Set(c.items.filter((s) => s.stickerId.startsWith('my:')).map((s) => s.stickerId.slice(3)))];

/* ---------- 備份打包 ---------- */
export const BUNDLE_FORMAT = 'silhouette-my-stickers';
export interface BundleSticker { id: string; name: string; folder?: string; width: number; height: number; data: string }
export interface BundleCombo { id: string; name: string; items: StickerItem[] }
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
export const MAX_BUNDLE_STICKER_CHARS = 8 * 1024 * 1024;
export function packBundle(stickers: BundleSticker[], combos: BundleCombo[], now = new Date()): string {
  return JSON.stringify({ format: BUNDLE_FORMAT, version: 1, savedAt: now.toISOString(), stickers, combos });
}
export interface Unpacked { stickers: BundleSticker[]; combos: BundleCombo[]; skipped: number }
/** 只收格式正確的項目；圖片不是 PNG 的 base64、尺寸不合理、太大、超過上限的跳過 */
export function unpackBundle(text: string, room = MAX_OWN_STICKERS): Unpacked | null {
  let v: any;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || v.format !== BUNDLE_FORMAT || v.version !== 1 || !Array.isArray(v.stickers)) return null;
  let skipped = 0;
  const stickers: BundleSticker[] = [];
  for (const s of v.stickers) {
    const ok = s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.data === 'string' && s.data.length > 0 && s.data.length <= MAX_BUNDLE_STICKER_CHARS && B64.test(s.data) && s.data.startsWith('iVBOR') && Number.isFinite(s.width) && Number.isFinite(s.height) && s.width > 0 && s.height > 0 && s.width <= 4096 && s.height <= 4096;
    if (!ok || stickers.length >= Math.max(0, room)) { skipped++; continue; }
    stickers.push({ id: s.id, name: cleanName(s.name), ...(typeof s.folder === 'string' && cleanFolder(s.folder) ? { folder: cleanFolder(s.folder) } : {}), width: Math.round(s.width), height: Math.round(s.height), data: s.data });
  }
  const itemOk = (s: StickerItem) => !!s && typeof s.stickerId === 'string' && [s.start, s.end, s.x, s.y, s.scale].every(Number.isFinite);
  const combos: BundleCombo[] = Array.isArray(v.combos) ? v.combos.filter((c: BundleCombo) => c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.items) && c.items.length > 0 && c.items.every(itemOk)).slice(0, 30).map((c: BundleCombo) => ({ id: c.id, name: cleanName(c.name, '我的組合'), items: c.items })) : [];
  return { stickers, combos, skipped };
}
/** 匯入後貼紙換了新編號，組合裡指到它們的要跟著換；指到沒匯入的貼紙就整個元素拿掉，拿光就整組不要 */
export function remapCombos(combos: BundleCombo[], idMap: Record<string, string>, newId: () => string): BundleCombo[] {
  const out: BundleCombo[] = [];
  for (const c of combos) {
    const items: StickerItem[] = [];
    for (const s of c.items) {
      if (!s.stickerId.startsWith('my:')) { items.push(s); continue; }
      const to = idMap[s.stickerId.slice(3)];
      if (to) items.push({ ...s, stickerId: `my:${to}`, mediaId: 'import' });
    }
    if (items.length) out.push({ ...c, id: newId(), items });
  }
  return out;
}

/* ---------- 專案用量 ---------- */
export interface OwnUsage { counts: Record<string, number>; missing: Record<string, number>; total: number }
/** 專案裡每張「我的貼紙」用了幾次；貼紙庫裡已經沒有的另外列出 */
export function ownUsage(stickers: StickerItem[], libraryIds: string[]): OwnUsage {
  const lib = new Set(libraryIds);
  const counts: Record<string, number> = {};
  const missing: Record<string, number> = {};
  let total = 0;
  for (const s of stickers) {
    if (!s.stickerId.startsWith('my:')) continue;
    const id = s.stickerId.slice(3);
    total++;
    (lib.has(id) ? counts : missing)[id] = ((lib.has(id) ? counts : missing)[id] ?? 0) + 1;
  }
  return { counts, missing, total };
}
export function swapOwn(stickers: StickerItem[], fromId: string, toId: string, toMediaId: string): { stickers: StickerItem[]; changed: number } {
  if (fromId === toId) return { stickers, changed: 0 };
  let changed = 0;
  const next = stickers.map((s) => (s.stickerId === `my:${fromId}` ? (changed++, { ...s, stickerId: `my:${toId}`, mediaId: toMediaId }) : s));
  return { stickers: changed ? next : stickers, changed };
}

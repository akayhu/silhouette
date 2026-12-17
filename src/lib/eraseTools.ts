/** 智能全消的純函式：框在某一刻的位置、重複判斷、裁掉、套到其他素材。座標都是原始畫面的比例，時間是素材秒數 */
import type { ClipCrop, EraseRegion } from './types';

type Box = { x: number; y: number; w: number; h: number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const EPS = 0.001;

/** 這一刻框在哪裡；不在出現時間內回傳 null。有追蹤路徑時沿路徑內插，路徑頭尾之外停在端點 */
export function regionAt(r: EraseRegion, t: number): EraseRegion | null {
  if (r.from !== undefined && t < r.from - EPS) return null;
  if (r.to !== undefined && t > r.to + EPS) return null;
  const track = r.track;
  if (!track?.length) return r;
  let i = track.findIndex((p) => p.t >= t);
  if (i < 0) i = track.length - 1;
  const b = track[i];
  const a = track[Math.max(0, i - 1)];
  const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
  return { ...r, x: clamp(a.x + (b.x - a.x) * k, 0, 1 - r.w), y: clamp(a.y + (b.y - a.y) * k, 0, 1 - r.h) };
}

/** 漸入漸出：離出現／消失的時間點越近越淡（fade 秒內由 0 升到 1）；沒設漸變或沒有時間範圍就是 1 */
export function eraseAlpha(r: Pick<EraseRegion, 'from' | 'to' | 'fade'>, t: number): number {
  const f = r.fade ?? 0;
  if (f <= 0) return 1;
  let a = 1;
  if (r.from !== undefined) a = Math.min(a, (t - r.from) / f);
  if (r.to !== undefined) a = Math.min(a, (r.to - t) / f);
  return clamp(a, 0, 1);
}

/** 這一刻要蓋的框：關閉的不算，漸變中的帶上 alpha */
export const activeErase = (regions: EraseRegion[] | undefined, t: number): EraseRegion[] =>
  (regions ?? []).flatMap((r) => {
    if (r.off) return [];
    const at = regionAt(r, t);
    if (!at) return [];
    const alpha = eraseAlpha(r, t);
    return alpha < 1 ? { ...at, alpha } : at;
  });

/** 自動偵測到的框預設怎麼蓋：字幕帶面積大，色塊比模糊乾淨；Logo 用模糊 */
export const detectedDefaults = (kind: EraseRegion['kind']): Pick<EraseRegion, 'mode' | 'color'> => (kind === 'subtitle' ? { mode: 'color', color: '#000000' } : { mode: 'blur' });

/** 方向鍵微調：dx、dy 是 -1／0／1，step 是畫面比例；resize 時改大小而不是位置。有追蹤路徑的整條一起移 */
export function nudgeRegion(r: EraseRegion, dx: number, dy: number, step: number, resize = false): EraseRegion {
  if (!resize) return moveRegion(r, dx * step, dy * step);
  const w = clamp(r.w + dx * step, 0.01, 1 - r.x);
  const h = clamp(r.h + dy * step, 0.01, 1 - r.y);
  return { ...r, w, h };
}

/** 框的名字：自己取的優先，沒有就是類型 */
export const regionName = (r: EraseRegion) => r.label?.trim() || (r.kind === 'subtitle' ? '字幕帶' : r.kind === 'logo' ? 'Logo／浮水印' : '區域');

// ---------- 自動偵測的靈敏度 ----------
export type Sensitivity = 'loose' | 'normal' | 'strict';
export const SENSITIVITY_LABELS: Record<Sensitivity, string> = { loose: '寬鬆', normal: '標準', strict: '嚴格' };
/** 寬鬆會多找到一些（也多一些誤判），嚴格只留很確定的 */
export const detectParams = (s: Sensitivity) => ({ normal: { minEdge: 28, std: 12, hits: 12, band: 3 }, loose: { minEdge: 20, std: 16, hits: 8, band: 2.2 }, strict: { minEdge: 36, std: 9, hits: 18, band: 4 } })[s];

/** 偵測範圍：整個片段，或只掃播放頭前後各 seconds 秒（長片段比較快） */
export function detectWindow(inT: number, outT: number, at: number, scope: 'all' | 'near', seconds = 10): [number, number] {
  if (scope === 'all') return [inT, outT];
  const a = clamp(at - seconds, inT, outT);
  const b = clamp(at + seconds, inT, outT);
  return b - a < 1 ? [inT, outT] : [a, b];
}

// ---------- 追蹤接力 ----------
export interface TrackPt { t: number; x: number; y: number }
export interface TrackLeg { track: TrackPt[]; lost: number[]; from: number; to: number }
type Leg = (pos: { x: number; y: number }, at: number, dir: 'both' | 'forward' | 'backward') => Promise<TrackLeg>;

/**
 * 長片段接力追蹤：一次最多追前後各 15 秒，沒跟丟又還沒到頭，就從最後一點接著再追，往前往後各最多 rounds 輪。
 * 跟丟（或到頭）就停；回傳合併後的路徑和所有跟丟的時間
 */
export async function relayTrack(leg: Leg, start: { x: number; y: number }, at: number, lo: number, hi: number, rounds = 6, onRound?: (n: number) => void) {
  const first = await leg(start, at, 'both');
  let pts = [...first.track];
  const lost = [...first.lost];
  let from = first.from;
  let to = first.to;
  let fwdLost = first.lost.some((t) => t > at + 1e-6);
  let backLost = first.lost.some((t) => t < at - 1e-6);
  for (let n = 1; n <= rounds && !fwdLost && to < hi - 0.2; n++) {
    onRound?.(n);
    const last = pts.reduce((best, p) => (p.t <= to + 1e-6 && p.t > best.t ? p : best), pts[0]);
    const res = await leg({ x: last.x, y: last.y }, to, 'forward');
    const fresh = res.track.filter((p) => p.t > to + 1e-6);
    if (!fresh.length) break;
    pts = [...pts, ...fresh];
    const l = res.lost.filter((t) => t > to);
    lost.push(...l);
    fwdLost = l.length > 0;
    to = res.to;
  }
  for (let n = 1; n <= rounds && !backLost && from > lo + 0.2; n++) {
    onRound?.(n);
    const first0 = pts.reduce((best, p) => (p.t >= from - 1e-6 && p.t < best.t ? p : best), pts[pts.length - 1]);
    const res = await leg({ x: first0.x, y: first0.y }, from, 'backward');
    const fresh = res.track.filter((p) => p.t < from - 1e-6);
    if (!fresh.length) break;
    pts = [...fresh, ...pts];
    const l = res.lost.filter((t) => t < from);
    lost.push(...l);
    backLost = l.length > 0;
    from = res.from;
  }
  pts.sort((a, b) => a.t - b.t);
  return { track: pts, lost: [...new Set(lost.map((t) => Math.round(t * 1000) / 1000))].sort((a, b) => a - b), from, to };
}

// ---------- 匯出前檢查 ----------
export interface EraseIssue { mediaId: string; regionId: string; name: string; reason: string }
/** 檢查每個框：追蹤跟丟過、跑出畫面、出現時間不在用到的素材範圍裡、暫時關閉中。uses 是各片段用到的素材範圍（素材秒數） */
export function checkErase(media: { id: string; name: string; erase?: EraseRegion[] }[], uses: { mediaId: string; in: number; out: number }[]): EraseIssue[] {
  const out: EraseIssue[] = [];
  for (const m of media) {
    const mine = uses.filter((u) => u.mediaId === m.id);
    if (!mine.length) continue;
    for (const r of m.erase ?? []) {
      const add = (reason: string) => out.push({ mediaId: m.id, regionId: r.id, name: `${m.name}・${regionName(r)}`, reason });
      if (r.off) add('暫時關閉中，匯出時不會蓋');
      if (r.lost?.length && r.track?.length) add('追蹤時跟丟過，匯出後請看一遍');
      if (r.w < 0.01 || r.h < 0.01 || r.x < -0.002 || r.y < -0.002 || r.x + r.w > 1.002 || r.y + r.h > 1.002) add('框超出畫面或太小');
      const never = mine.every((u) => (r.from !== undefined && r.from >= u.out) || (r.to !== undefined && r.to <= u.in));
      if (never) add('出現時間不在這支素材用到的範圍內，不會蓋到任何東西');
    }
  }
  return out;
}

/** 拖動框：有追蹤路徑的話整條路徑一起平移 */
export function moveRegion(r: EraseRegion, du: number, dv: number): EraseRegion {
  const shift = (p: { x: number; y: number }) => ({ x: clamp(p.x + du, 0, 1 - r.w), y: clamp(p.y + dv, 0, 1 - r.h) });
  return { ...r, ...shift(r), track: r.track?.map((p) => ({ ...p, ...shift(p) })) };
}

/** 新框大部分面積已經被某個框蓋住 */
export function isCovered(box: Box, existing: Box[]): boolean {
  const area = box.w * box.h;
  return existing.some((e) => {
    const w = Math.min(box.x + box.w, e.x + e.w) - Math.max(box.x, e.x);
    const h = Math.min(box.y + box.h, e.y + e.h) - Math.max(box.y, e.y);
    return w > 0 && h > 0 && (w * h) / area > 0.6;
  });
}

/** 框大概在畫面哪裡 */
export function placeName(r: Box): string {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const v = cy < 0.33 ? '上' : cy > 0.67 ? '下' : '中';
  const h = cx < 0.33 ? '左' : cx > 0.67 ? '右' : '中';
  return v === '中' && h === '中' ? '正中央' : v === '中' ? `${h}側` : h === '中' ? `${v}方` : `${h}${v}`;
}

/** 裁掉最多吃掉畫面寬或高的這個比例，超過就不建議 */
const MAX_CROP = 0.3;

/**
 * 放大裁切把框推出畫面外：從最近的邊裁，長寬等比例縮小，畫面比例不變。
 * 框在畫面中間（要裁太多）或本來就在畫面外時回傳 null。
 */
export function cropOut(r: Box, crop: ClipCrop = { l: 0, t: 0, r: 0, b: 0 }): ClipCrop | null {
  const x0 = crop.l, x1 = 1 - crop.r, y0 = crop.t, y1 = 1 - crop.b;
  const W = x1 - x0, H = y1 - y0;
  const rx0 = Math.max(r.x, x0), rx1 = Math.min(r.x + r.w, x1);
  const ry0 = Math.max(r.y, y0), ry1 = Math.min(r.y + r.h, y1);
  if (rx1 <= rx0 || ry1 <= ry0) return null;
  const sides = [
    { side: 'left', f: (rx1 - x0) / W },
    { side: 'right', f: (x1 - rx0) / W },
    { side: 'top', f: (ry1 - y0) / H },
    { side: 'bottom', f: (y1 - ry0) / H },
  ].sort((a, b) => a.f - b.f);
  const { side, f } = sides[0];
  if (f > MAX_CROP) return null;
  const w = W * (1 - f), h = H * (1 - f);
  const nx = side === 'left' ? x1 - w : side === 'right' ? x0 : x0 + (W - w) / 2;
  const ny = side === 'top' ? y1 - h : side === 'bottom' ? y0 : y0 + (H - h) / 2;
  const round = (v: number) => Math.max(0, Math.round(v * 10000) / 10000);
  return { l: round(nx), t: round(ny), r: round(1 - nx - w), b: round(1 - ny - h) };
}

/** 拿掉時間與追蹤路徑，只留位置和樣式（套到別的素材、存成常用位置用） */
export const placeOnly = ({ from: _f, to: _t, track: _k, lost: _l, alpha: _a, fade: _d, ...r }: EraseRegion): EraseRegion => r;

/** 把一組框加到別的素材上；已經蓋住的位置不重複加 */
export function addRegions(existing: EraseRegion[], incoming: EraseRegion[], id: () => string): EraseRegion[] {
  const out = [...existing];
  for (const r of incoming) if (!isCovered(r, out.filter((e) => e.from === undefined && e.to === undefined && !e.track))) out.push({ ...placeOnly(r), id: id() });
  return out;
}

/** 倒放後的素材是原本 [start, end] 倒過來：時間一起鏡射，整段都在範圍外的框丟掉 */
export function reverseErase(regions: EraseRegion[] | undefined, start: number, end: number): EraseRegion[] | undefined {
  return regions?.flatMap((r) => {
    if ((r.from !== undefined && r.from > end) || (r.to !== undefined && r.to < start)) return [];
    return [{
      ...r,
      from: r.to === undefined || r.to >= end ? undefined : end - r.to,
      to: r.from === undefined || r.from <= start ? undefined : end - r.from,
      track: r.track?.map((p) => ({ ...p, t: end - p.t })).reverse(),
    }];
  });
}

/** 定格圖片：只留那一刻看得到的框，固定在當時的位置 */
export const freezeErase = (regions: EraseRegion[] | undefined, t: number): EraseRegion[] | undefined => (regions ? activeErase(regions, t).map(placeOnly) : undefined);

/** 樣板比對的像素位置（框中心）→ 追蹤路徑（框左上角比例） */
export function trackPoints(positions: { x: number; y: number }[], times: number[], fw: number, fh: number, w: number, h: number) {
  const round = (v: number) => Math.round(v * 10000) / 10000;
  return positions.map((p, i) => ({ t: round(times[i]), x: round(clamp(p.x / fw - w / 2, 0, 1 - w)), y: round(clamp(p.y / fh - h / 2, 0, 1 - h)) }));
}

// ---------- 常用位置 ----------
export interface ErasePreset {
  name: string;
  regions: EraseRegion[];
}
export const PRESET_MAX = 10;

export function parsePresets(raw: string | null): ErasePreset[] {
  try {
    const list = JSON.parse(raw ?? '[]');
    if (!Array.isArray(list)) return [];
    const num = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;
    return list
      .filter((p) => typeof p?.name === 'string' && Array.isArray(p.regions) && p.regions.length && p.regions.every((r: Box) => num(r?.x) && num(r?.y) && num(r?.w) && num(r?.h)))
      .slice(0, PRESET_MAX);
  } catch {
    return [];
  }
}

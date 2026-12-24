/** 節拍特效、音樂波形、進度條與倒數的整理（純計算）：拍點挑選、輪播、加入前設定、清單與提醒 */
import { DEFAULT_METERS, isCountdownKind, type MeterKind } from './meter.ts';
import { DEFAULT_VIZ, VIZ_STYLES, type VizStyle } from './visualizer.ts';
import type { ScreenEffectKind, StickerItem } from './types.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));

/* ---------- 節拍特效 ---------- */
/** 需要指定位置的特效不適合每拍重複放 */
export const BEAT_EXCLUDE: ScreenEffectKind[] = ['spotlight', 'magnify', 'look'];
export type BeatMode = 'every' | 'strong' | 'bar';
export interface BeatPlan { mode: BeatMode; every: number; kinds: ScreenEffectKind[]; strength: number; length: number }
export const DEFAULT_BEAT_PLAN: BeatPlan = { mode: 'every', every: 4, kinds: ['flash'], strength: 55, length: 0.3 };
export const BEAT_ROTATIONS: { id: string; name: string; kinds: ScreenEffectKind[] }[] = [
  { id: 'pump', name: '閃光＋鼓動輪播', kinds: ['flash', 'pulse'] },
  { id: 'rgb', name: '三色輪播', kinds: ['rgbflash', 'chroma', 'flash'] },
  { id: 'impact', name: '重擊輪播', kinds: ['zoompulse', 'shake', 'pulse'] },
  { id: 'club', name: '夜店', kinds: ['strobe', 'rgbflash', 'invert', 'zoompulse'] },
];
/** 每拍的間隔中位數換成每分鐘幾拍 */
export function bpmOf(beats: number[]): number | null {
  const t = [...new Set(beats.map(r3))].sort((a, b) => a - b);
  if (t.length < 3) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)];
  return mid > 0 ? Math.round(60 / mid) : null;
}
/** 依模式挑出要放特效的拍：every＝每 N 拍；strong＝每小節的第 1、3 拍；bar＝每小節第 1 拍（一小節 4 拍） */
export function selectBeats(beats: number[], mode: BeatMode, every: number, total: number): number[] {
  const times = [...new Set(beats.map(r3))].filter((t) => t >= 0 && t < total - 0.1).sort((a, b) => a - b);
  if (mode === 'strong') return times.filter((_, i) => i % 4 === 0 || i % 4 === 2);
  if (mode === 'bar') return times.filter((_, i) => i % 4 === 0);
  return times.filter((_, i) => i % Math.max(1, Math.floor(every)) === 0);
}
export function beatItems(beats: number[], plan: BeatPlan, total: number, id: () => string): StickerItem[] {
  const picked = selectBeats(beats, plan.mode, plan.every, total);
  const kinds = plan.kinds.filter((k) => !BEAT_EXCLUDE.includes(k));
  if (!kinds.length) return [];
  return picked.map((start, i) => {
    const kind = kinds[i % kinds.length];
    const next = picked[i + 1] ?? total;
    const end = Math.min(total, start + clamp(plan.length, 0.1, 2), next);
    return { id: id(), stickerId: `fx:${kind}`, effect: { kind, strength: clamp(Math.round(plan.strength), 10, 100), auto: 'beat' as const }, start, end: r3(end), x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' as const };
  });
}
export const isBeatFx = (s: StickerItem) => s.effect?.auto === 'beat';

/* ---------- 音樂波形 ---------- */
export const LIVE_PALETTES = [
  { id: 'coral', label: '珊瑚紅', color: '#ff5a3c' },
  { id: 'white', label: '純白', color: '#ffffff' },
  { id: 'mint', label: '薄荷綠', color: '#00c58e' },
  { id: 'sky', label: '天空藍', color: '#2fb4ff' },
  { id: 'sunset', label: '日落漸層', color: '#ff9f1c', color2: '#ff3b6b' },
  { id: 'neon', label: '霓虹漸層', color: '#7a4cf5', color2: '#2fd5ff' },
] as const;
export type LivePaletteId = (typeof LIVE_PALETTES)[number]['id'];
export const LIVE_POS = { top: { label: '上', y: 0.12 }, middle: { label: '中', y: 0.5 }, bottom: { label: '下', y: 0.82 } } as const;
export type LivePos = keyof typeof LIVE_POS;
export const VIZ_SIZES = { S: 0.45, M: 0.7, L: 1.0 } as const;
export interface VizOpts { style: VizStyle; palette: LivePaletteId; count: number; pos: LivePos; size: keyof typeof VIZ_SIZES; length: number | 'end' }
export const DEFAULT_VIZ_OPTS: VizOpts = { style: 'bars', palette: 'coral', count: 24, pos: 'bottom', size: 'M', length: 'end' };
const pal = (id: string) => LIVE_PALETTES.find((p) => p.id === id) ?? LIVE_PALETTES[0];
/** 長度 'end'＝放到影片結尾（至少 1 秒） */
export function vizItem(o: VizOpts, start: number, total: number, id: string): StickerItem {
  const p = pal(o.palette);
  const s = Math.max(0, start);
  const end = o.length === 'end' ? Math.max(s + 1, total) : s + clamp(o.length, 1, 600);
  const style = VIZ_STYLES.some((v) => v.id === o.style) ? o.style : 'bars';
  return { id, stickerId: `viz:${style}`, viz: { ...DEFAULT_VIZ, style, color: p.color, ...('color2' in p ? { color2: p.color2 } : {}), count: Math.round(clamp(o.count, 8, 48)) }, start: r3(s), end: r3(end), x: 0.5, y: (LIVE_POS[o.pos] ?? LIVE_POS.bottom).y, scale: VIZ_SIZES[o.size] ?? 0.7, rotation: 0, opacity: 1, animation: 'none' };
}

/* ---------- 進度條與倒數 ---------- */
export interface MeterOpts { kind: MeterKind; palette: LivePaletteId | null; pos: LivePos; seconds: number }
export const DEFAULT_METER_OPTS: MeterOpts = { kind: 'progress', palette: null, pos: 'top', seconds: 5 };
export const COUNT_SECONDS = [3, 5, 10];
/** 進度類走到影片結尾（至少 2 秒）；倒數類依指定秒數 */
export function meterItem(o: MeterOpts, start: number, total: number, id: string): StickerItem {
  const base = DEFAULT_METERS[o.kind] ?? DEFAULT_METERS.progress;
  const s = Math.max(0, start);
  const count = isCountdownKind(base.kind);
  const p = o.palette ? pal(o.palette) : null;
  const y = o.pos === 'top' ? (count ? 0.14 : 0.05) : o.pos === 'bottom' ? (count ? 0.86 : 0.95) : 0.5;
  return { id, stickerId: `meter:${base.kind}`, meter: { ...base, ...(p ? { color: p.color } : {}) }, start: r3(s), end: r3(count ? s + clamp(o.seconds, 1, 60) : Math.max(s + 2, total)), x: 0.5, y, scale: base.kind === 'bignum' ? 1.2 : count ? 0.8 : base.kind === 'percent' ? 0.5 : 0.6, rotation: 0, opacity: 1, animation: 'none' };
}

/* ---------- 專案清單與提醒 ---------- */
export type LiveGroup = 'beat' | 'viz' | 'meter';
export const groupOf = (s: StickerItem): LiveGroup | null => (isBeatFx(s) ? 'beat' : s.viz ? 'viz' : s.meter ? 'meter' : null);
export const liveList = (stickers: StickerItem[]): StickerItem[] => stickers.filter((s) => s.viz || s.meter).sort((a, b) => a.start - b.start);
/** audioCount：專案裡有聲音的音訊軌／影片片段數；total：影片本身長度 */
export function liveWarnings(stickers: StickerItem[], audioCount: number, total: number): string[] {
  const out: string[] = [];
  if (stickers.some((s) => s.viz) && audioCount <= 0) out.push('有音樂波形，但專案裡沒有任何音樂、人聲或有聲的影片，波形會是平的');
  const short = stickers.filter((s) => s.meter && !isCountdownKind(s.meter.kind) && total > 2 && s.end < total - 0.5);
  if (short.length) out.push(`${short.length} 個進度條沒有走到影片結尾（影片 ${total.toFixed(1)} 秒）`);
  const tiny = stickers.filter((s) => s.meter && isCountdownKind(s.meter.kind) && s.end - s.start < 1);
  if (tiny.length) out.push(`${tiny.length} 個倒數不到 1 秒，看不到數字`);
  const vizs = stickers.filter((s) => s.viz);
  for (const s of vizs) if (vizs.filter((o) => o !== s && o.start < s.end && o.end > s.start).length >= 2) { out.push('同一段時間疊了 3 個以上音樂波形，畫面會很擠'); break; }
  return out;
}
export function recolorLive(stickers: StickerItem[], ids: Set<string>, palette: LivePaletteId): { stickers: StickerItem[]; changed: number } {
  const p = pal(palette);
  let changed = 0;
  const next = stickers.map((s) => {
    if (!ids.has(s.id)) return s;
    if (s.viz) {
      const same = s.viz.color === p.color && s.viz.color2 === ('color2' in p ? p.color2 : undefined);
      if (same) return s;
      changed++;
      const { color2: _drop, ...rest } = s.viz;
      return { ...s, viz: { ...rest, color: p.color, ...('color2' in p ? { color2: p.color2 } : {}) } };
    }
    if (s.meter && s.meter.color !== p.color) { changed++; return { ...s, meter: { ...s.meter, color: p.color } }; }
    return s;
  });
  return { stickers: changed ? next : stickers, changed };
}
/** 進度條走到影片結尾 */
export function extendMeters(stickers: StickerItem[], ids: Set<string>, total: number): { stickers: StickerItem[]; changed: number } {
  let changed = 0;
  const next = stickers.map((s) => {
    if (!s.meter || !ids.has(s.id) || isCountdownKind(s.meter.kind) || s.end >= total - 0.05 || total <= s.start + 1) return s;
    changed++;
    return { ...s, end: r3(total) };
  });
  return { stickers: changed ? next : stickers, changed };
}
export function removeLive(stickers: StickerItem[], ids: Set<string>): { stickers: StickerItem[]; removed: number } {
  const next = stickers.filter((s) => !((s.viz || s.meter) && ids.has(s.id)));
  return { stickers: next.length === stickers.length ? stickers : next, removed: stickers.length - next.length };
}

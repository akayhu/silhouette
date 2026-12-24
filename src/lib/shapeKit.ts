/** 圖形的整理（純計算）：加入前的設定、配色組合、一次放多個的排法、我的圖形樣式、清單管理 */
import type { StickerAnimation, StickerItem, StickerShape, ShapeKind } from './types.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const SHAPE_SIZES = [{ id: 'S', label: '小', scale: 0.9 }, { id: 'M', label: '中', scale: 1.4 }, { id: 'L', label: '大', scale: 2 }] as const;
export const SHAPE_POS = {
  middle: { label: '中', x: 0.5, y: 0.45 }, top: { label: '上', x: 0.5, y: 0.2 }, bottom: { label: '下', x: 0.5, y: 0.8 }, left: { label: '左', x: 0.22, y: 0.45 }, right: { label: '右', x: 0.78, y: 0.45 },
} as const;
export type ShapePos = keyof typeof SHAPE_POS;
export const SHAPE_PALETTES = [
  { id: 'yellow', label: '螢光黃', color: '#ffe600' },
  { id: 'red', label: '警示紅', color: '#ff3b30' },
  { id: 'blue', label: '清爽藍', color: '#2f7bff' },
  { id: 'mint', label: '薄荷綠', color: '#00c58e' },
  { id: 'white', label: '純白', color: '#ffffff' },
  { id: 'sunset', label: '日落漸層', color: '#ff9f1c', color2: '#ff3b6b', angle: 0 },
  { id: 'ocean', label: '海洋漸層', color: '#7a4cf5', color2: '#2fd5ff', angle: 0 },
] as const;
export type PaletteId = (typeof SHAPE_PALETTES)[number]['id'];

export interface ShapeOpts { size: (typeof SHAPE_SIZES)[number]['id']; length: number; pos: ShapePos; anim: StickerAnimation; palette: PaletteId | null; fill: 'auto' | 'outline' | 'filled'; thickness: number }
export const DEFAULT_SHAPE_OPTS: ShapeOpts = { size: 'M', length: 3, pos: 'middle', anim: 'none', palette: null, fill: 'auto', thickness: 8 };
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));

/** 把設定套到一個新圖形：沒選配色就用該圖形的預設色 */
export function applyShapeOpts(base: StickerShape, o: ShapeOpts): StickerShape {
  const out: StickerShape = { ...base, thickness: clamp(o.thickness, 2, 20) };
  const p = SHAPE_PALETTES.find((x) => x.id === o.palette);
  if (p) { out.color = p.color; if ('color2' in p) { out.color2 = p.color2; out.angle = p.angle; } else { delete out.color2; delete out.angle; } }
  if (o.fill === 'filled') out.filled = true;
  else if (o.fill === 'outline') out.filled = false;
  return out;
}
/** 加入時的貼紙欄位（位置、大小、時長、動畫）；opacity 色塊維持 0.85 */
export function shapeItemOver(kind: ShapeKind, o: ShapeOpts, start: number): Pick<StickerItem, 'start' | 'end' | 'x' | 'y' | 'scale' | 'opacity' | 'animation'> {
  const pos = SHAPE_POS[o.pos] ?? SHAPE_POS.middle;
  return { start: r3(start), end: r3(start + clamp(o.length, 0.5, 10)), x: pos.x, y: pos.y, scale: SHAPE_SIZES.find((s) => s.id === o.size)?.scale ?? 1.4, opacity: kind === 'block' ? 0.85 : 1, animation: o.anim };
}

/* ---------- 一次放多個 ---------- */
export type ShapeLayout = 'row' | 'col' | 'ring';
/** 以 (cx, cy) 為中心排 count 個（2～10）；環狀從正上方順時針，aspect = 寬／高，半徑依短邊換算，畫面不是正方形也不會變橢圓 */
export function layoutPoints(count: number, mode: ShapeLayout, cx: number, cy: number, aspect = 1): { x: number; y: number }[] {
  const n = Math.min(10, Math.max(2, Math.floor(count) || 2));
  const c = (v: number) => r3(Math.min(0.95, Math.max(0.05, v)));
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (mode === 'row') out.push({ x: c(0.2 + (0.6 * i) / (n - 1)), y: c(cy) });
    else if (mode === 'col') out.push({ x: c(cx), y: c(0.2 + (0.6 * i) / (n - 1)) });
    else { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; const r = 0.22; const xk = Math.min(1, 1 / Math.max(aspect, 0.01)), yk = Math.min(1, aspect); out.push({ x: c(cx + Math.cos(a) * r * xk), y: c(cy + Math.sin(a) * r * yk) }); }
  }
  return out;
}

/* ---------- 我的圖形樣式 ---------- */
export interface MyShape { id: string; name: string; shape: StickerShape; scale: number; length: number }
export const MY_SHAPES_KEY = 'silhouette.myShapes';
export function makeMyShape(s: Pick<StickerItem, 'shape' | 'scale' | 'start' | 'end'>, name: string, id: string): MyShape | null {
  if (!s.shape) return null;
  return { id, name: name.trim().slice(0, 12) || '我的圖形', shape: { ...s.shape }, scale: s.scale, length: r3(Math.max(0.5, s.end - s.start)) };
}
const KINDS: ShapeKind[] = ['arrow', 'circle', 'rect', 'block', 'underline', 'star', 'heart', 'triangle', 'dashed', 'double', 'roundrect', 'cross', 'diamond', 'hexagon', 'bracket', 'bubble'];
export function parseMyShapes(raw: string | null): MyShape[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string' && m.shape && KINDS.includes(m.shape.kind) && typeof m.shape.color === 'string' && typeof m.shape.thickness === 'number' && typeof m.shape.ratio === 'number').slice(0, 30)
      .map((m) => ({ id: m.id, name: m.name, shape: m.shape, scale: typeof m.scale === 'number' && m.scale > 0 ? m.scale : 1.4, length: typeof m.length === 'number' && m.length > 0 ? m.length : 3 }));
  } catch { return []; }
}

/* ---------- 清單管理 ---------- */
export const shapeList = (stickers: StickerItem[]): StickerItem[] => stickers.filter((s) => !!s.shape).sort((a, b) => a.start - b.start);
export function shapeWarnings(stickers: StickerItem[], nameOf: (k: ShapeKind) => string): string[] {
  const list = shapeList(stickers);
  const out: string[] = [];
  const counts: Record<string, number> = {};
  for (const s of list) counts[s.shape!.kind] = (counts[s.shape!.kind] ?? 0) + 1;
  for (const [k, n] of Object.entries(counts)) if (n >= 4) out.push(`「${nameOf(k as ShapeKind)}」用了 ${n} 次，看起來會重複`);
  for (let i = 0; i + 3 < list.length; i++) if (list[i + 3].start - list[i].start < 6) { out.push(`${list[i].start.toFixed(1)} 秒附近 6 秒內擠了 4 個以上圖形`); break; }
  return out;
}
export function recolorShapes(stickers: StickerItem[], ids: Set<string>, palette: PaletteId): { stickers: StickerItem[]; changed: number } {
  const p = SHAPE_PALETTES.find((x) => x.id === palette);
  if (!p) return { stickers, changed: 0 };
  let changed = 0;
  const next = stickers.map((s) => {
    if (!s.shape || !ids.has(s.id)) return s;
    const shape = applyShapeOpts(s.shape, { ...DEFAULT_SHAPE_OPTS, thickness: s.shape.thickness, palette, fill: 'auto' });
    if (shape.color === s.shape.color && shape.color2 === s.shape.color2) return s;
    changed++;
    return { ...s, shape };
  });
  return { stickers: changed ? next : stickers, changed };
}
/** 換形狀：保留顏色、粗細，高寬比換成新形狀的預設值（由呼叫端給） */
export function reshape(stickers: StickerItem[], ids: Set<string>, kind: ShapeKind, ratioOf: (k: ShapeKind) => number): { stickers: StickerItem[]; changed: number } {
  let changed = 0;
  const next = stickers.map((s) => {
    if (!s.shape || !ids.has(s.id) || s.shape.kind === kind) return s;
    changed++;
    return { ...s, stickerId: `shape:${kind}`, shape: { ...s.shape, kind, ratio: ratioOf(kind) } };
  });
  return { stickers: changed ? next : stickers, changed };
}
export const removeShapes = (stickers: StickerItem[], ids: Set<string>): { stickers: StickerItem[]; removed: number } => {
  const next = stickers.filter((s) => !(s.shape && ids.has(s.id)));
  return { stickers: next.length === stickers.length ? stickers : next, removed: stickers.length - next.length };
};

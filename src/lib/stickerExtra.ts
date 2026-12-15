/** 貼紙的幾組純計算：疊放順序、拖曳吸附、對齊與等距、時間批次調整、貼到臉旁、GIF 逐格、外觀濾鏡。不碰畫布和 UI，方便單獨測試 */

export interface Pos { id: string; x: number; y: number }
export interface Timed { id: string; start: number; end: number }

// ---------- GIF ----------

/** 動圖在 local 秒（從貼紙開始算）要顯示第幾格；delays 是每格秒數，播完就從頭循環 */
export function gifFrameIndex(delays: number[], local: number): number {
  if (!delays.length) return 0;
  const total = delays.reduce((n, d) => n + d, 0);
  if (total <= 0) return 0;
  let t = ((local % total) + total) % total;
  for (let i = 0; i < delays.length; i++) {
    if (t < delays[i]) return i;
    t -= delays[i];
  }
  return delays.length - 1;
}

// ---------- 疊放順序 ----------

export type LayerMove = 'front' | 'back' | 'up' | 'down';
/** 調整一張貼紙在陣列裡的位置（越後面畫得越上面）。特效（effect）不參與排序，up／down 會跳過它們 */
export function moveLayer<T extends { id: string; effect?: unknown }>(list: T[], id: string, move: LayerMove): T[] {
  const from = list.findIndex((s) => s.id === id);
  if (from < 0) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  const normal = (i: number) => !out[i]?.effect;
  let to = from;
  if (move === 'front') to = out.length;
  else if (move === 'back') to = 0;
  else if (move === 'up') {
    to = from;
    for (let i = from; i < out.length; i++) if (normal(i)) { to = i + 1; break; }
  } else {
    to = from;
    for (let i = from - 1; i >= 0; i--) if (normal(i)) { to = i; break; }
  }
  out.splice(to, 0, item);
  return out.every((s, i) => s === list[i]) ? list : out;
}

// ---------- 拖曳吸附 ----------

/** 這個值離任何候選值小於 th，就吸到最近的那個；回傳吸附後的值與命中的線（沒吸到 guide 是 null） */
export function snapValue(v: number, candidates: number[], th = 0.015): { v: number; guide: number | null } {
  let best: number | null = null;
  for (const c of candidates) if (Math.abs(v - c) < th && (best === null || Math.abs(v - c) < Math.abs(v - best))) best = c;
  return best === null ? { v, guide: null } : { v: best, guide: best };
}

/** 貼紙拖曳：吸附到畫面中線、三分線和其他貼紙的中心線 */
export function snapSticker(x: number, y: number, others: { x: number; y: number }[], th = 0.015) {
  const sx = snapValue(x, [0.5, 1 / 3, 2 / 3, ...others.map((o) => o.x)], th);
  const sy = snapValue(y, [0.5, 1 / 3, 2 / 3, ...others.map((o) => o.y)], th);
  return { x: sx.v, y: sy.v, guideX: sx.guide, guideY: sy.guide };
}

// ---------- 對齊與等距 ----------

export type AlignMode = 'left' | 'cx' | 'right' | 'top' | 'cy' | 'bottom' | 'distH' | 'distV';
/** 以貼紙中心點對齊；等距分佈保留最左（上）與最右（下）的位置，中間的依原本順序平均排開 */
export function alignStickers<T extends Pos>(list: T[], ids: Set<string>, mode: AlignMode): T[] {
  const sel = list.filter((s) => ids.has(s.id));
  if (sel.length < 2) return list;
  const xs = sel.map((s) => s.x), ys = sel.map((s) => s.y);
  const patch = new Map<string, Partial<Pos>>();
  const r = (n: number) => Math.round(n * 1000) / 1000;
  if (mode === 'left') sel.forEach((s) => patch.set(s.id, { x: Math.min(...xs) }));
  else if (mode === 'right') sel.forEach((s) => patch.set(s.id, { x: Math.max(...xs) }));
  else if (mode === 'cx') sel.forEach((s) => patch.set(s.id, { x: r((Math.min(...xs) + Math.max(...xs)) / 2) }));
  else if (mode === 'top') sel.forEach((s) => patch.set(s.id, { y: Math.min(...ys) }));
  else if (mode === 'bottom') sel.forEach((s) => patch.set(s.id, { y: Math.max(...ys) }));
  else if (mode === 'cy') sel.forEach((s) => patch.set(s.id, { y: r((Math.min(...ys) + Math.max(...ys)) / 2) }));
  else {
    if (sel.length < 3) return list;
    const horizontal = mode === 'distH';
    const key = horizontal ? 'x' : 'y';
    const sorted = [...sel].sort((a, b) => a[key] - b[key]);
    const lo = sorted[0][key], hi = sorted[sorted.length - 1][key];
    sorted.forEach((s, i) => patch.set(s.id, { [key]: r(lo + ((hi - lo) * i) / (sorted.length - 1)) }));
  }
  return list.map((s) => (patch.has(s.id) ? { ...s, ...patch.get(s.id) } : s));
}

// ---------- 時間批次調整 ----------

/** 全部改成同樣長度（開始時間不變） */
export function sameLength<T extends Timed>(list: T[], ids: Set<string>, length: number): T[] {
  const len = Math.max(0.2, length);
  return list.map((s) => (ids.has(s.id) ? { ...s, end: Math.round((s.start + len) * 1000) / 1000 } : s));
}

/** 貼紙的開始與結束對齊字幕：用開始時間落在哪一句字幕裡；沒有就用開始時間之後最近的一句（相距不超過 1.5 秒） */
export function fitToCaptions<T extends Timed>(list: T[], ids: Set<string>, caps: { start: number; end: number }[]): { list: T[]; fitted: number } {
  const sorted = [...caps].sort((a, b) => a.start - b.start);
  let fitted = 0;
  const out = list.map((s) => {
    if (!ids.has(s.id)) return s;
    const hit = sorted.find((c) => s.start >= c.start - 0.001 && s.start < c.end) ?? sorted.find((c) => c.start >= s.start && c.start - s.start <= 1.5);
    if (!hit || hit.end - hit.start < 0.2) return s;
    fitted++;
    return { ...s, start: hit.start, end: hit.end };
  });
  return { list: out, fitted };
}

// ---------- 貼到臉旁 ----------

/** 臉的框（0–1）→ 貼紙中心：優先放臉的右邊，右邊放不下就放左邊；高度對齊臉的上緣附近 */
export function besideFace(face: { x: number; y: number; w: number; h: number }, size = 0.16): { x: number; y: number } {
  const gap = size / 2 + 0.02;
  const right = face.x + face.w + gap;
  const left = face.x - gap;
  const x = right + size / 2 <= 0.98 ? right : Math.max(size / 2 + 0.02, left);
  const y = Math.min(0.95, Math.max(0.05, face.y + face.h * 0.3));
  return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
}

// ---------- 外觀濾鏡 ----------

export interface Look { hue?: number; shadow?: boolean; outline?: number }
/** 換色、陰影、白邊 → canvas 的 filter 字串（沒有任何設定回傳 ''）。px 是依畫面寬度換算後的 1 像素 */
export function lookFilter(look: Look, px = 1): string {
  const parts: string[] = [];
  const hue = Math.round(look.hue ?? 0);
  if (hue) parts.push(`hue-rotate(${hue}deg)`);
  const o = Math.max(0, Math.min(8, look.outline ?? 0)) * px;
  if (o > 0) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) parts.push(`drop-shadow(${dx * o}px ${dy * o}px 0 #fff)`);
  if (look.shadow) parts.push(`drop-shadow(0 ${4 * px}px ${6 * px}px rgba(0,0,0,0.5))`);
  return parts.join(' ');
}

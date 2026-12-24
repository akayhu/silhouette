/** 撒滿畫面（純計算）：固定種子的亂數，同樣的設定每次撒出來的位置一樣；盡量保持間距、不超出畫面 */
export const SCATTER_REGIONS = [
  { id: 'all', label: '整個畫面' }, { id: 'corners', label: '四個角落' }, { id: 'top', label: '上緣' }, { id: 'bottom', label: '下緣' },
] as const;
export type ScatterRegion = (typeof SCATTER_REGIONS)[number]['id'];
export interface ScatterItem { x: number; y: number; scale: number; rotation: number; delay: number }

/** mulberry32：很小的種子亂數 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const BOXES: Record<ScatterRegion, [number, number, number, number][]> = {
  all: [[0.08, 0.1, 0.92, 0.9]],
  corners: [[0.06, 0.06, 0.3, 0.3], [0.7, 0.06, 0.94, 0.3], [0.06, 0.7, 0.3, 0.94], [0.7, 0.7, 0.94, 0.94]],
  top: [[0.06, 0.05, 0.94, 0.25]],
  bottom: [[0.06, 0.75, 0.94, 0.95]],
};
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** 撒 count 個（3～20）：大小是基準的 0.6～1.1 倍、角度 ±25 度，每個晚 stagger 秒出現；間距太近的會重抽幾次 */
export function scatter(count: number, region: ScatterRegion, seed: number, o: { baseScale?: number; stagger?: number } = {}): ScatterItem[] {
  const n = Math.min(20, Math.max(3, Math.floor(count) || 3));
  const rnd = rng(seed);
  const boxes = BOXES[region] ?? BOXES.all;
  const base = o.baseScale ?? 1;
  const stagger = Math.min(1, Math.max(0, o.stagger ?? 0));
  const out: ScatterItem[] = [];
  const minDist = Math.max(0.05, 0.28 / Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const box = region === 'corners' ? boxes[i % boxes.length] : boxes[0];
    let x = 0, y = 0;
    for (let tries = 0; tries < 12; tries++) {
      x = box[0] + rnd() * (box[2] - box[0]);
      y = box[1] + rnd() * (box[3] - box[1]);
      if (out.every((p) => Math.hypot(p.x - x, p.y - y) >= minDist)) break;
    }
    out.push({ x: r3(x), y: r3(y), scale: r3(base * (0.6 + rnd() * 0.5)), rotation: Math.round((rnd() - 0.5) * 50), delay: r3(i * stagger) });
  }
  return out;
}

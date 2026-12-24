/** 點畫面指向（純計算）：選好目標位置後，挑一個放得下、不超出畫面的箭頭方向，讓箭頭尖端貼著目標 */
export const ARROW_DIRS = [
  { id: 'arrow-right', dx: 1, dy: 0 }, { id: 'arrow-left', dx: -1, dy: 0 }, { id: 'arrow-down', dx: 0, dy: 1 }, { id: 'arrow-up', dx: 0, dy: -1 },
  { id: 'arrow-upright', dx: 0.7071, dy: -0.7071 }, { id: 'arrow-upleft', dx: -0.7071, dy: -0.7071 }, { id: 'arrow-downright', dx: 0.7071, dy: 0.7071 }, { id: 'arrow-downleft', dx: -0.7071, dy: 0.7071 },
] as const;
export const isArrowId = (id: string): boolean => ARROW_DIRS.some((d) => d.id === id) || id.startsWith('arrow-');
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, a = 0.03, b = 0.97) => Math.min(b, Math.max(a, n));

/**
 * 目標位置 (tx, ty)（畫面寬高的比例）。箭頭類：試 8 個方向，挑箭頭整個還在畫面內、離邊緣夠遠的；
 * 同分時依橫、直、斜的順序優先。其他指示（圈、框、驚嘆號…）直接放在目標上。scale 1 = 短邊的 30%
 */
export function pointerPlacement(stickerId: string, tx: number, ty: number, scale: number, w: number, h: number): { stickerId: string; x: number; y: number } {
  if (!isArrowId(stickerId)) return { stickerId, x: r3(clamp(tx)), y: r3(clamp(ty)) };
  const half = 0.15 * scale * Math.min(w, h);
  const hx = half / w, hy = half / h, gap = 0.02;
  let best: { id: string; x: number; y: number; score: number } | null = null;
  for (const d of ARROW_DIRS) {
    const x = tx - d.dx * (hx + gap), y = ty - d.dy * (hy + gap);
    // 離邊緣 6% 以上就算放得下（再遠不加分），這樣畫面中間會優先用橫向、直向的箭頭，不會偏好斜箭頭
    const score = Math.min(0.06, x - hx, 1 - (x + hx), y - hy, 1 - (y + hy));
    if (!best || score > best.score + 1e-9) best = { id: d.id, x, y, score };
  }
  return { stickerId: best!.id, x: r3(clamp(best!.x)), y: r3(clamp(best!.y)) };
}

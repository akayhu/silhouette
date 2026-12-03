/** 疊加片段的邊框、圓角、陰影（畫中畫常用的外框） */
export interface OverlayFrame {
  /** 圓角，佔短邊的比例 0~0.5（0.5 = 圓形／膠囊） */
  radius: number;
  /** 邊框粗細，佔短邊的比例 0~0.08 */
  border: number;
  borderColor: string;
  /** 陰影強度 0~1 */
  shadow: number;
}

export const DEFAULT_FRAME: OverlayFrame = { radius: 0.06, border: 0, borderColor: '#ffffff', shadow: 0 };
export const MAX_RADIUS = 0.5;
export const MAX_BORDER = 0.08;

const num = (v: unknown, lo: number, hi: number, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/** 整理成合法的外框；全部都是 0 就當作沒有 */
export function normalizeFrame(f: unknown): OverlayFrame | undefined {
  if (!f || typeof f !== 'object') return undefined;
  const o = f as Record<string, unknown>;
  const frame: OverlayFrame = {
    radius: num(o.radius, 0, MAX_RADIUS),
    border: num(o.border, 0, MAX_BORDER),
    borderColor: typeof o.borderColor === 'string' && /^#[0-9a-f]{6}$/i.test(o.borderColor) ? o.borderColor.toLowerCase() : '#ffffff',
    shadow: num(o.shadow, 0, 1),
  };
  return frame.radius || frame.border || frame.shadow ? frame : undefined;
}

/** 實際畫圖用的數值（像素）；陰影的顏色固定是半透明黑 */
export function frameMetrics(f: OverlayFrame, dw: number, dh: number) {
  const side = Math.min(dw, dh);
  return {
    radius: Math.min(f.radius * side, side / 2),
    border: f.border * side,
    blur: f.shadow * side * 0.12,
    offset: f.shadow * side * 0.04,
    alpha: 0.15 + f.shadow * 0.45,
  };
}

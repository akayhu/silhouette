/**
 * 片段遮罩：只露出片段畫面的一塊（圓形、矩形，或一邊漸漸消失的漸層），可羽化、反向。
 * 位置和大小都用「片段畫面」的比例表示，所以片段縮放、旋轉時遮罩會跟著動。
 */

export type MaskShape = 'rect' | 'ellipse' | 'linear';

export interface ClipMask {
  shape: MaskShape;
  /** 遮罩中心，相對片段畫面中心的比例（-0.5～0.5） */
  x: number;
  y: number;
  /** 遮罩寬高，相對片段畫面的比例 */
  w: number;
  h: number;
  /** 角度（度） */
  rotation: number;
  /** 邊緣柔化 0～100 */
  feather: number;
  /** 矩形圓角 0～100 */
  round: number;
  /** 反向：露出遮罩以外的部分 */
  invert: boolean;
  /** 動態遮罩的終點：片段播放時，遮罩從上面的位置慢慢移動、縮放到這裡 */
  to?: MaskEnd;
}

export interface MaskEnd {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}

export const MASK_SHAPES: { id: MaskShape; label: string; hint: string }[] = [
  { id: 'ellipse', label: '圓形', hint: '只露出圓形（橢圓）範圍，常用在人像或商品特寫。' },
  { id: 'rect', label: '矩形', hint: '只露出矩形範圍，可調圓角。' },
  { id: 'linear', label: '漸層', hint: '一邊露出、另一邊漸漸消失，可用角度改方向。' },
];

export const DEFAULT_MASK: ClipMask = { shape: 'ellipse', x: 0, y: 0, w: 0.7, h: 0.7, rotation: 0, feather: 12, round: 0, invert: false };

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/** 專案檔、舊資料或亂填的數值都收斂到合理範圍，避免畫出空白或當掉 */
export function normalizeMask(m: Partial<ClipMask> | undefined | null): ClipMask | undefined {
  if (!m || !MASK_SHAPES.some((s) => s.id === m.shape)) return undefined;
  return {
    shape: m.shape as MaskShape,
    x: clamp(m.x, -0.5, 0.5, 0),
    y: clamp(m.y, -0.5, 0.5, 0),
    w: clamp(m.w, 0.05, 2, DEFAULT_MASK.w),
    h: clamp(m.h, 0.05, 2, DEFAULT_MASK.h),
    rotation: clamp(m.rotation, -180, 180, 0),
    feather: clamp(m.feather, 0, 100, 0),
    round: clamp(m.round, 0, 100, 0),
    invert: m.invert === true,
    ...(m.to && typeof m.to === 'object' ? { to: { x: clamp(m.to.x, -0.5, 0.5, 0), y: clamp(m.to.y, -0.5, 0.5, 0), w: clamp(m.to.w, 0.05, 2, DEFAULT_MASK.w), h: clamp(m.to.h, 0.05, 2, DEFAULT_MASK.h), rotation: clamp(m.to.rotation, -180, 180, 0) } } : {}),
  };
}

const ease = (p: number) => p * p * (3 - 2 * p);

/** 播放到片段的 p（0～1）時實際用的遮罩：有設終點就從起點平順移到終點 */
export function maskAtProgress(m: ClipMask | undefined, p: number): ClipMask | undefined {
  if (!m?.to) return m;
  const k = ease(Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0)));
  const lerp = (a: number, b: number) => a + (b - a) * k;
  const { to } = m;
  return { ...m, x: lerp(m.x, to.x), y: lerp(m.y, to.y), w: lerp(m.w, to.w), h: lerp(m.h, to.h), rotation: lerp(m.rotation, to.rotation), to: undefined };
}

/** 切換形狀時保留位置和羽化，只換形狀本身 */
export const withShape = (m: ClipMask | undefined, shape: MaskShape): ClipMask => ({ ...(normalizeMask(m) ?? DEFAULT_MASK), shape });

const MAX_SIDE = 1600;
let scratch: HTMLCanvasElement | undefined;

/**
 * 把片段畫面套上遮罩，回傳一張和 dw×dh 等比例的畫布（共用同一張暫存畫布，呼叫端要馬上畫出去）。
 * from 是要取用的原始畫面範圍（已含裁切）。
 */
export function maskedLayer(el: CanvasImageSource, from: [number, number, number, number], dw: number, dh: number, mask: ClipMask): HTMLCanvasElement {
  const k = Math.min(1, MAX_SIDE / Math.max(dw, dh, 1));
  const lw = Math.max(2, Math.round(dw * k));
  const lh = Math.max(2, Math.round(dh * k));
  scratch ??= document.createElement('canvas');
  if (scratch.width !== lw) scratch.width = lw;
  if (scratch.height !== lh) scratch.height = lh;
  const g = scratch.getContext('2d')!;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.globalAlpha = 1;
  g.clearRect(0, 0, lw, lh);
  g.drawImage(el, ...from, 0, 0, lw, lh);

  g.globalCompositeOperation = mask.invert ? 'destination-out' : 'destination-in';
  const cx = lw / 2 + mask.x * lw;
  const cy = lh / 2 + mask.y * lh;
  const rad = (mask.rotation * Math.PI) / 180;
  if (mask.shape === 'linear') {
    // 沿著角度的方向，從完全露出漸變到完全遮住；羽化 0 時是一條銳利的線
    const span = Math.max(1, (mask.feather / 100) * 0.5 * Math.max(lw, lh));
    const dx = Math.cos(rad) * (span / 2);
    const dy = Math.sin(rad) * (span / 2);
    const grad = g.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, lw, lh);
  } else {
    const mw = mask.w * lw;
    const mh = mask.h * lh;
    const blur = (mask.feather / 100) * 0.25 * Math.min(mw, mh);
    g.filter = blur > 0.5 ? `blur(${blur.toFixed(1)}px)` : 'none';
    g.translate(cx, cy);
    g.rotate(rad);
    g.fillStyle = '#000';
    g.beginPath();
    if (mask.shape === 'ellipse') g.ellipse(0, 0, mw / 2, mh / 2, 0, 0, Math.PI * 2);
    else g.roundRect(-mw / 2, -mh / 2, mw, mh, (mask.round / 100) * Math.min(mw, mh) * 0.5);
    g.fill();
  }
  g.restore();
  return scratch;
}

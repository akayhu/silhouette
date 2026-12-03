import type { Backdrop } from './types';

/**
 * 畫面背景：影片沒有佔滿畫布時露出的部分。沒有設定時是「同一畫面模糊放大」（引擎原本的做法）；
 * 這裡畫的是使用者另外選的純色、漸層或圓點。
 */

export const BACKDROP_PRESETS: { id: string; name: string; value: Backdrop | null }[] = [
  { id: 'blur', name: '模糊放大', value: null },
  { id: 'black', name: '純黑', value: { style: 'solid', color: '#000000' } },
  { id: 'white', name: '米白', value: { style: 'solid', color: '#f4f1ea' } },
  { id: 'navy-dots', name: '深藍圓點', value: { style: 'dots', color: '#10162e', color2: '#2f3f7a' } },
  { id: 'dark-dots', name: '深灰圓點', value: { style: 'dots', color: '#1b1c20', color2: '#3a3d46' } },
  { id: 'stripes', name: '斜條紋', value: { style: 'stripes', color: '#f4efe6', color2: '#e3d9c6' } },
  { id: 'grid', name: '方格紙', value: { style: 'grid', color: '#fbfbf8', color2: '#d5d8de' } },
  { id: 'stars', name: '星空', value: { style: 'stars', color: '#0a0f2c', color2: '#ffffff' } },
  { id: 'flow', name: '流動漸層', value: { style: 'flow', color: '#ff7ab8', color2: '#6a5cff' } },
  { id: 'sunset', name: '暖橘漸層', value: { style: 'gradient', color: '#ff9a5a', color2: '#d4425f' } },
  { id: 'ocean', name: '藍紫漸層', value: { style: 'gradient', color: '#2b6cf0', color2: '#5b2bb5' } },
  { id: 'mint', name: '薄荷漸層', value: { style: 'gradient', color: '#b8f0d8', color2: '#4fb59a' } },
];

export const backdropId = (b: Backdrop | undefined) =>
  !b ? 'blur' : b.style === 'image' || b.style === 'video' ? 'media' : BACKDROP_PRESETS.find((p) => p.value && p.value.style === b.style && p.value.color === b.color && p.value.color2 === b.color2)?.id ?? 'custom';

export interface BackdropMedia {
  el: CanvasImageSource;
  size: [number, number];
}

/** 用素材當背景時，最多壓暗到多少 */
export const MAX_DIM = 0.8;
export const dimOf = (b: Backdrop) => Math.min(MAX_DIM, Math.max(0, Number.isFinite(b.dim) ? (b.dim as number) : 0.25));

/** 填滿整個畫布、等比例裁掉多的部分 */
function drawCover(ctx: CanvasRenderingContext2D, el: CanvasImageSource, size: [number, number], W: number, H: number) {
  const k = Math.max(W / size[0], H / size[1]);
  const dw = size[0] * k;
  const dh = size[1] * k;
  ctx.drawImage(el, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

/** media：圖片或影片背景要畫的那一格；還沒載入好就先用底色 */
export function drawBackdrop(ctx: CanvasRenderingContext2D, b: Backdrop, W: number, H: number, media?: BackdropMedia | null, time = 0) {
  if (b.style === 'image' || b.style === 'video') {
    ctx.fillStyle = b.color || '#000000';
    ctx.fillRect(0, 0, W, H);
    if (!media) return;
    drawCover(ctx, media.el, media.size, W, H);
    const dim = dimOf(b);
    if (dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${dim})`;
      ctx.fillRect(0, 0, W, H);
    }
    return;
  }
  if (b.style === 'flow') return drawFlow(ctx, b, W, H, time);
  if (b.style === 'gradient') {
    const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, b.color);
    g.addColorStop(1, b.color2 ?? b.color);
    ctx.fillStyle = g;
  } else ctx.fillStyle = b.color;
  ctx.fillRect(0, 0, W, H);
  if (b.style === 'stripes') return drawStripes(ctx, b, W, H);
  if (b.style === 'grid') return drawGrid(ctx, b, W, H);
  if (b.style === 'stars') return drawStars(ctx, b, W, H, time);
  if (b.style !== 'dots') return;
  // 交錯排列的圓點，間距跟著畫面寬度，預覽和匯出看起來一樣
  const gap = W / 22;
  const r = gap * 0.16;
  ctx.fillStyle = b.color2 ?? '#ffffff';
  ctx.beginPath();
  for (let row = 0, y = gap / 2; y < H + gap; row++, y += gap) {
    for (let x = row % 2 ? gap : gap / 2; x < W + gap; x += gap) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
}

/** 斜條紋：45 度、寬度跟著畫面寬度 */
function drawStripes(ctx: CanvasRenderingContext2D, b: Backdrop, W: number, H: number) {
  const w = W / 14;
  ctx.fillStyle = b.color2 ?? '#ffffff';
  ctx.beginPath();
  for (let x = -H; x < W + H; x += w * 2) {
    ctx.moveTo(x, H);
    ctx.lineTo(x + w, H);
    ctx.lineTo(x + w + H, 0);
    ctx.lineTo(x + H, 0);
    ctx.closePath();
  }
  ctx.fill();
}

/** 方格紙：細線畫在底色上 */
function drawGrid(ctx: CanvasRenderingContext2D, b: Backdrop, W: number, H: number) {
  const gap = W / 16;
  ctx.strokeStyle = b.color2 ?? '#cccccc';
  ctx.lineWidth = Math.max(1, W / 540);
  ctx.beginPath();
  for (let x = gap; x < W; x += gap) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = gap; y < H; y += gap) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
}

/** 固定種子的亂數，預覽和匯出的星星位置一樣 */
export function starAt(i: number): { x: number; y: number; r: number; phase: number } {
  const h = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  return { x: h(i + 1), y: h(i + 101), r: 0.4 + h(i + 201) * 1.4, phase: h(i + 301) * Math.PI * 2 };
}
export const STAR_COUNT = 90;

/** 星空：星星會慢慢閃爍 */
function drawStars(ctx: CanvasRenderingContext2D, b: Backdrop, W: number, H: number, time: number) {
  const unit = W / 540;
  ctx.fillStyle = b.color2 ?? '#ffffff';
  for (let i = 0; i < STAR_COUNT; i++) {
    const s = starAt(i);
    ctx.globalAlpha = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * 1.6 + s.phase));
    ctx.beginPath();
    ctx.arc(s.x * W, s.y * H, s.r * unit, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** 流動漸層：兩個顏色的漸層方向隨時間慢慢轉動 */
function drawFlow(ctx: CanvasRenderingContext2D, b: Backdrop, W: number, H: number, time: number) {
  const a = time * 0.35;
  const r = Math.hypot(W, H) / 2;
  const dx = Math.cos(a) * r;
  const dy = Math.sin(a) * r;
  const g = ctx.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
  g.addColorStop(0, b.color);
  g.addColorStop(0.5, b.color2 ?? b.color);
  g.addColorStop(1, b.color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

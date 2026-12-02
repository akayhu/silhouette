/** 圖形（箭頭、圈、框、色塊、底線、星形、愛心、三角形）：圈重點、裝飾用。和貼紙共用軌道、拖曳、旋轉、動畫 */
import type { ShapeKind, StickerShape } from './types';

export const SHAPES: { kind: ShapeKind; name: string; ratio: number; color: string; icon: string }[] = [
  { kind: 'arrow', name: '箭頭', ratio: 0.45, color: '#ff3b30', icon: '➜' },
  { kind: 'circle', name: '圓圈', ratio: 0.75, color: '#ff3b30', icon: '◯' },
  { kind: 'rect', name: '方框', ratio: 0.6, color: '#ffcc00', icon: '▭' },
  { kind: 'block', name: '色塊', ratio: 0.35, color: '#ffcc00', icon: '▮' },
  { kind: 'underline', name: '底線', ratio: 0.12, color: '#ffcc00', icon: '▁' },
  { kind: 'star', name: '星形', ratio: 0.95, color: '#ffcc00', icon: '★' },
  { kind: 'heart', name: '愛心', ratio: 0.9, color: '#ff3b6b', icon: '♥' },
  { kind: 'triangle', name: '三角形', ratio: 0.85, color: '#34c759', icon: '▲' },
];

export const newShape = (kind: ShapeKind): StickerShape => {
  const s = SHAPES.find((x) => x.kind === kind)!;
  return { kind, color: s.color, thickness: 8, ratio: s.ratio };
};

export const shapeName = (kind: ShapeKind) => SHAPES.find((s) => s.kind === kind)?.name ?? '圖形';

/** 這個形狀有沒有「外框／填滿」可以選（箭頭、色塊、底線本來就固定） */
export const canToggleFill = (kind: ShapeKind) => kind === 'circle' || kind === 'rect' || kind === 'star' || kind === 'heart' || kind === 'triangle';

/** 實際要不要填滿：沒設定時，星形、愛心、三角形填滿，圓圈、方框只畫外框 */
export const isFilled = (shape: StickerShape) => {
  if (shape.kind === 'block') return true;
  if (!canToggleFill(shape.kind)) return false;
  return shape.filled ?? (shape.kind === 'star' || shape.kind === 'heart' || shape.kind === 'triangle');
};

const HEX = /^#[0-9a-f]{6}$/i;
/** 專案檔或舊資料裡亂填的顏色不能直接拿去畫 */
export const safeColor = (value: unknown, fallback: string) => (typeof value === 'string' && HEX.test(value) ? value : fallback);

/** 五角星的頂點：外圈和內圈交錯，塞進 w×h 的框裡 */
export function starPoints(w: number, h: number, inner = 0.42): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 1 : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([Math.cos(a) * r * (w / 2), Math.sin(a) * r * (h / 2)]);
  }
  return pts;
}

/** 以 (0,0) 為中心畫一個寬 width 的圖形；thickness 是寬度的百分比 */
export function drawShape(ctx: CanvasRenderingContext2D, shape: StickerShape, width: number) {
  const w = width;
  const h = width * shape.ratio;
  const line = Math.max(1, (shape.thickness / 100) * width);
  const color = safeColor(shape.color, '#ff3b30');
  const filled = isFilled(shape);
  ctx.save();
  let paint: string | CanvasGradient = color;
  if (shape.color2) {
    // 漸層沿著指定角度橫跨整個圖形
    const a = (((shape.angle ?? 90) % 360) * Math.PI) / 180;
    const dx = (Math.cos(a) * w) / 2;
    const dy = (Math.sin(a) * h) / 2;
    const grad = ctx.createLinearGradient(-dx, -dy, dx, dy);
    grad.addColorStop(0, color);
    grad.addColorStop(1, safeColor(shape.color2, color));
    paint = grad;
  }
  ctx.fillStyle = ctx.strokeStyle = paint;
  ctx.lineWidth = line;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (shape.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = Math.max(2, width * 0.05);
    ctx.shadowOffsetY = Math.max(1, width * 0.025);
  }
  const finish = () => (filled ? ctx.fill() : ctx.stroke());
  ctx.beginPath();
  if (shape.kind === 'arrow') {
    // 朝右的箭頭，方向用旋轉調整
    const head = Math.min(w * 0.4, Math.max(line * 2.2, h * 0.6));
    ctx.moveTo(-w / 2 + line / 2, 0);
    ctx.lineTo(w / 2 - head * 0.8, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2 - head, -h / 2);
    ctx.lineTo(w / 2 - head, h / 2);
    ctx.closePath();
    ctx.fill();
  } else if (shape.kind === 'circle') {
    // 外框的線畫在框內，填滿時填到框邊
    const inset = filled ? 0 : line;
    ctx.ellipse(0, 0, Math.max(1, (w - inset) / 2), Math.max(1, (h - inset) / 2), 0, 0, Math.PI * 2);
    finish();
  } else if (shape.kind === 'rect') {
    const inset = filled ? 0 : line;
    ctx.roundRect(-w / 2 + inset / 2, -h / 2 + inset / 2, Math.max(1, w - inset), Math.max(1, h - inset), line);
    finish();
  } else if (shape.kind === 'block') {
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(h, w) * 0.1);
    ctx.fill();
  } else if (shape.kind === 'star') {
    const inset = filled ? 0 : line;
    starPoints(Math.max(2, w - inset), Math.max(2, h - inset)).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    finish();
  } else if (shape.kind === 'heart') {
    const inset = filled ? 0 : line;
    const hw = Math.max(1, w - inset) / 2;
    const hh = Math.max(1, h - inset) / 2;
    // 兩段貝茲曲線：左右對稱，底部尖、頂部兩個圓弧
    ctx.moveTo(0, hh);
    ctx.bezierCurveTo(-hw * 1.15, hh * 0.15, -hw * 0.95, -hh * 0.95, 0, -hh * 0.4);
    ctx.bezierCurveTo(hw * 0.95, -hh * 0.95, hw * 1.15, hh * 0.15, 0, hh);
    ctx.closePath();
    finish();
  } else if (shape.kind === 'triangle') {
    const inset = filled ? 0 : line;
    const hw = Math.max(1, w - inset) / 2;
    const hh = Math.max(1, h - inset) / 2;
    ctx.moveTo(0, -hh);
    ctx.lineTo(hw, hh);
    ctx.lineTo(-hw, hh);
    ctx.closePath();
    finish();
  } else {
    ctx.moveTo(-w / 2 + line / 2, 0);
    ctx.lineTo(w / 2 - line / 2, 0);
    ctx.stroke();
  }
  ctx.restore();
}

/** 圖形（箭頭、圈、框、色塊、底線）：圈重點用。和貼紙共用軌道、拖曳、旋轉、動畫 */
import type { ShapeKind, StickerShape } from './types';

export const SHAPES: { kind: ShapeKind; name: string; ratio: number; color: string }[] = [
  { kind: 'arrow', name: '箭頭', ratio: 0.45, color: '#ff3b30' },
  { kind: 'circle', name: '圓圈', ratio: 0.75, color: '#ff3b30' },
  { kind: 'rect', name: '方框', ratio: 0.6, color: '#ffcc00' },
  { kind: 'block', name: '色塊', ratio: 0.35, color: '#ffcc00' },
  { kind: 'underline', name: '底線', ratio: 0.12, color: '#ffcc00' },
];

export const newShape = (kind: ShapeKind): StickerShape => {
  const s = SHAPES.find((x) => x.kind === kind)!;
  return { kind, color: s.color, thickness: 8, ratio: s.ratio };
};

export const shapeName = (kind: ShapeKind) => SHAPES.find((s) => s.kind === kind)?.name ?? '圖形';

/** 以 (0,0) 為中心畫一個寬 width 的圖形；thickness 是寬度的百分比 */
export function drawShape(ctx: CanvasRenderingContext2D, shape: StickerShape, width: number) {
  const w = width;
  const h = width * shape.ratio;
  const line = Math.max(1, (shape.thickness / 100) * width);
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = shape.color;
  ctx.lineWidth = line;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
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
    ctx.ellipse(0, 0, Math.max(1, (w - line) / 2), Math.max(1, (h - line) / 2), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.kind === 'rect') {
    ctx.roundRect(-w / 2 + line / 2, -h / 2 + line / 2, Math.max(1, w - line), Math.max(1, h - line), line);
    ctx.stroke();
  } else if (shape.kind === 'block') {
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(h, w) * 0.1);
    ctx.fill();
  } else {
    ctx.moveTo(-w / 2 + line / 2, 0);
    ctx.lineTo(w / 2 - line / 2, 0);
    ctx.stroke();
  }
  ctx.restore();
}

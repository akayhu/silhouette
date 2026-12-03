/**
 * 進度條與倒數計時：貼紙軌上的元素，依貼紙的時間長度算出，預覽和匯出一致。
 * 進度條從 0 走到滿；倒數是一個圈慢慢縮短，中間顯示剩下幾秒。
 */
export type MeterKind = 'progress' | 'countdown';

export interface Meter {
  kind: MeterKind;
  color: string;
  /** 進度條的底色、倒數圈的底色 */
  track: string;
}

export const DEFAULT_METERS: Record<MeterKind, Meter> = {
  progress: { kind: 'progress', color: '#ff5a3c', track: '#ffffff' },
  countdown: { kind: 'countdown', color: '#ffffff', track: '#ffffff' },
};

const HEX = /^#[0-9a-f]{6}$/i;

export function normalizeMeter(m: Partial<Meter> | undefined | null): Meter | undefined {
  if (!m || (m.kind !== 'progress' && m.kind !== 'countdown')) return undefined;
  const d = DEFAULT_METERS[m.kind];
  return { kind: m.kind, color: typeof m.color === 'string' && HEX.test(m.color) ? m.color : d.color, track: typeof m.track === 'string' && HEX.test(m.track) ? m.track : d.track };
}

/** 貼紙放到第 local 秒（共 length 秒）時走了多少（0～1） */
export const progressOf = (local: number, length: number) => (length > 0 ? Math.min(1, Math.max(0, local / length)) : 0);

/** 倒數顯示的數字：還剩 0.2 秒也顯示 1，歸零那一刻才是 0 */
export const countdownNumber = (local: number, length: number) => Math.max(0, Math.ceil(length - local - 1e-9));

/** 在原點（置中）畫出來；size 是高度基準 */
export function drawMeter(ctx: CanvasRenderingContext2D, meter: Meter, progress: number, number: number, size: number) {
  if (meter.kind === 'progress') {
    const w = size * 3;
    const h = Math.max(6, size * 0.12);
    ctx.save();
    ctx.globalAlpha *= 0.35;
    ctx.fillStyle = meter.track;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.restore();
    if (progress > 0) {
      ctx.fillStyle = meter.color;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, Math.max(h, w * progress), h, h / 2);
      ctx.fill();
    }
    return;
  }
  const r = size * 0.45;
  const line = Math.max(6, size * 0.09);
  ctx.save();
  ctx.lineWidth = line;
  ctx.lineCap = 'round';
  ctx.globalAlpha *= 0.3;
  ctx.strokeStyle = meter.track;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  // 圈從頂端開始、順時針縮短：剩下的比例 = 1 - progress
  const left = 1 - progress;
  if (left > 0.001) {
    ctx.strokeStyle = meter.color;
    ctx.lineWidth = line;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
    ctx.stroke();
  }
  ctx.fillStyle = meter.color;
  ctx.font = `800 ${Math.round(size * 0.5)}px "Noto Sans TC", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), 0, size * 0.03);
}

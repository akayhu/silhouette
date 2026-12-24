/**
 * 進度條與倒數計時：貼紙軌上的元素，依貼紙的時間長度算出，預覽和匯出一致。
 * 進度條從 0 走到滿；倒數是一個圈慢慢縮短，中間顯示剩下幾秒。
 */
export type MeterKind = 'progress' | 'countdown' | 'segments' | 'thin' | 'percent' | 'bignum' | 'hourglass';
export const METER_KINDS: { id: MeterKind; label: string; count: boolean }[] = [
  { id: 'progress', label: '進度條', count: false },
  { id: 'segments', label: '分段進度條', count: false },
  { id: 'thin', label: '細線進度條', count: false },
  { id: 'percent', label: '百分比', count: false },
  { id: 'countdown', label: '倒數計時', count: true },
  { id: 'bignum', label: '倒數大字', count: true },
  { id: 'hourglass', label: '沙漏', count: true },
];
/** 倒數類（數字往下數）；其餘是隨影片走滿的進度類 */
export const isCountdownKind = (k: MeterKind) => METER_KINDS.find((x) => x.id === k)?.count ?? false;
export const meterName = (k: MeterKind) => METER_KINDS.find((x) => x.id === k)?.label ?? '進度條';

export interface Meter {
  kind: MeterKind;
  color: string;
  /** 進度條的底色、倒數圈的底色 */
  track: string;
}

export const DEFAULT_METERS: Record<MeterKind, Meter> = {
  progress: { kind: 'progress', color: '#ff5a3c', track: '#ffffff' },
  countdown: { kind: 'countdown', color: '#ffffff', track: '#ffffff' },
  segments: { kind: 'segments', color: '#ff5a3c', track: '#ffffff' },
  thin: { kind: 'thin', color: '#ffffff', track: '#ffffff' },
  percent: { kind: 'percent', color: '#ffffff', track: '#ffffff' },
  bignum: { kind: 'bignum', color: '#ffffff', track: '#ffffff' },
  hourglass: { kind: 'hourglass', color: '#ffd23c', track: '#ffffff' },
};

const HEX = /^#[0-9a-f]{6}$/i;

export function normalizeMeter(m: Partial<Meter> | undefined | null): Meter | undefined {
  if (!m || !METER_KINDS.some((x) => x.id === m.kind)) return undefined;
  const d = DEFAULT_METERS[m.kind as MeterKind];
  return { kind: m.kind as MeterKind, color: typeof m.color === 'string' && HEX.test(m.color) ? m.color : d.color, track: typeof m.track === 'string' && HEX.test(m.track) ? m.track : d.track };
}

/** 貼紙放到第 local 秒（共 length 秒）時走了多少（0～1） */
export const progressOf = (local: number, length: number) => (length > 0 ? Math.min(1, Math.max(0, local / length)) : 0);

/** 倒數顯示的數字：還剩 0.2 秒也顯示 1，歸零那一刻才是 0 */
export const countdownNumber = (local: number, length: number) => Math.max(0, Math.ceil(length - local - 1e-9));

/** 目前這個數字已經顯示了多久（0～1），數字剛跳出來時是 0 */
export const countdownPhase = (local: number, length: number) => {
  const remaining = Math.max(0, length - local);
  return Math.min(1, Math.max(0, Math.ceil(remaining - 1e-9) - remaining));
};

/** 在原點（置中）畫出來；size 是高度基準 */
export function drawMeter(ctx: CanvasRenderingContext2D, meter: Meter, progress: number, number: number, size: number, phase = 1) {
  if (meter.kind === 'segments') {
    const w = size * 3, h = Math.max(8, size * 0.14), n = 10, gap = w * 0.015, sw = (w - gap * (n - 1)) / n;
    const filled = progress * n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + i * (sw + gap);
      ctx.save();
      ctx.globalAlpha *= 0.3;
      ctx.fillStyle = meter.track;
      ctx.beginPath(); ctx.roundRect(x, -h / 2, sw, h, h * 0.3); ctx.fill();
      ctx.restore();
      const part = Math.min(1, Math.max(0, filled - i));
      if (part > 0) { ctx.fillStyle = meter.color; ctx.beginPath(); ctx.roundRect(x, -h / 2, Math.max(h * 0.3, sw * part), h, h * 0.3); ctx.fill(); }
    }
    return;
  }
  if (meter.kind === 'thin') {
    const w = size * 3, h = Math.max(2, size * 0.035);
    ctx.save(); ctx.globalAlpha *= 0.35; ctx.fillStyle = meter.track; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore();
    ctx.fillStyle = meter.color; ctx.fillRect(-w / 2, -h / 2, w * progress, h);
    return;
  }
  if (meter.kind === 'percent') {
    const w = size * 3, h = Math.max(3, size * 0.05);
    ctx.fillStyle = meter.color;
    ctx.font = `800 ${Math.round(size * 0.6)}px "Noto Sans TC", system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`${Math.round(progress * 100)}%`, 0, 0);
    ctx.save(); ctx.globalAlpha *= 0.35; ctx.fillStyle = meter.track; ctx.fillRect(-w / 2, size * 0.12, w, h); ctx.restore();
    ctx.fillStyle = meter.color; ctx.fillRect(-w / 2, size * 0.12, w * progress, h);
    return;
  }
  if (meter.kind === 'bignum') {
    // 每一秒的數字從放大一點縮回正常大小，像「3、2、1」一個一個跳出來
    const pop = 1 + 0.35 * Math.max(0, 1 - phase * 4) ** 2;
    ctx.save();
    ctx.scale(pop, pop);
    ctx.fillStyle = meter.color;
    ctx.font = `900 ${Math.round(size * 1.3)}px "Noto Sans TC", system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(number), 0, 0);
    ctx.restore();
    return;
  }
  if (meter.kind === 'hourglass') {
    const hw = size * 0.32, hh = size * 0.5, left = 1 - progress;
    ctx.save();
    ctx.lineWidth = Math.max(3, size * 0.06); ctx.lineJoin = 'round'; ctx.strokeStyle = meter.track;
    ctx.beginPath(); ctx.moveTo(-hw, -hh); ctx.lineTo(hw, -hh); ctx.lineTo(0, 0); ctx.lineTo(hw, hh); ctx.lineTo(-hw, hh); ctx.lineTo(0, 0); ctx.closePath(); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = meter.color;
    // 上半的沙：剩下的比例；下半的沙：已經漏下來的比例
    if (left > 0.001) {
      ctx.beginPath(); ctx.moveTo(-hw * left, -hh * left); ctx.lineTo(hw * left, -hh * left); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    }
    if (progress > 0.001) {
      const top = hh - hh * progress, tw = hw * (1 - progress);
      ctx.beginPath(); ctx.moveTo(-hw, hh); ctx.lineTo(hw, hh); ctx.lineTo(tw, top); ctx.lineTo(-tw, top); ctx.closePath(); ctx.fill();
    }
    return;
  }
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

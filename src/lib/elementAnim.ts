/** 進場、出場、循環動畫：影片、疊加、貼紙、圖形、字幕共用同一套計算 */
import type { ElementAnim } from './types';

export const IN_OUT = [
  { id: 'fade', label: '淡' },
  { id: 'pop', label: '彈出' },
  { id: 'zoom', label: '放大' },
  { id: 'slideUp', label: '往上滑' },
  { id: 'slideDown', label: '往下滑' },
  { id: 'slideLeft', label: '往左滑' },
  { id: 'slideRight', label: '往右滑' },
  { id: 'spin', label: '旋轉' },
] as const;

export const LOOPS = [
  { id: 'breathe', label: '呼吸' },
  { id: 'float', label: '漂浮' },
  { id: 'swing', label: '搖擺' },
  { id: 'shake', label: '抖動' },
  { id: 'blink', label: '閃爍' },
] as const;

/** 進場和出場各花的秒數；片段太短就縮成長度的一半 */
const DURATION = 0.5;

export interface AnimPose {
  alpha: number;
  scale: number;
  /** 位移：畫面寬、高的比例 */
  dx: number;
  dy: number;
  /** 角度（度） */
  rotation: number;
}

export const STILL: AnimPose = { alpha: 1, scale: 1, dx: 0, dy: 0, rotation: 0 };

const easeOut = (p: number) => 1 - (1 - p) ** 3;
const back = (p: number) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2;

/** p：0 = 完全不在、1 = 就定位。出場是同一套倒著走 */
function entrance(kind: NonNullable<ElementAnim['in']>, p: number): AnimPose {
  const e = easeOut(p);
  const rest = 1 - e;
  const fade = Math.min(1, p * 2);
  switch (kind) {
    case 'fade': return { ...STILL, alpha: p };
    case 'pop': return { ...STILL, alpha: fade, scale: Math.max(0, back(p)) };
    case 'zoom': return { ...STILL, alpha: fade, scale: 0.6 + 0.4 * e };
    // 名稱是移動方向：往上滑＝從下面上來
    case 'slideUp': return { ...STILL, alpha: fade, dy: 0.25 * rest };
    case 'slideDown': return { ...STILL, alpha: fade, dy: -0.25 * rest };
    case 'slideLeft': return { ...STILL, alpha: fade, dx: 0.35 * rest };
    case 'slideRight': return { ...STILL, alpha: fade, dx: -0.35 * rest };
    case 'spin': return { ...STILL, alpha: fade, scale: 0.5 + 0.5 * e, rotation: -180 * rest };
  }
}

function loop(kind: NonNullable<ElementAnim['loop']>, t: number): AnimPose {
  const wave = (hz: number) => Math.sin(t * Math.PI * 2 * hz);
  switch (kind) {
    case 'breathe': return { ...STILL, scale: 1 + 0.05 * wave(0.6) };
    case 'float': return { ...STILL, dy: 0.012 * wave(0.5) };
    case 'swing': return { ...STILL, rotation: 4 * wave(0.8) };
    case 'shake': return { ...STILL, dx: 0.006 * wave(9), dy: 0.006 * wave(7) };
    case 'blink': return { ...STILL, alpha: 0.65 + 0.35 * Math.cos(t * Math.PI * 2 * 1.5) };
  }
}

/** local：元素出現後經過的秒數；length：元素總長 */
export function animPose(anim: ElementAnim | undefined, local: number, length: number): AnimPose {
  if (!anim) return STILL;
  const duration = Math.max(0.05, Math.min(DURATION, length / 2));
  const parts: AnimPose[] = [];
  if (anim.in && local < duration) parts.push(entrance(anim.in, Math.max(0, local / duration)));
  if (anim.out && local > length - duration) parts.push(entrance(anim.out, Math.max(0, (length - local) / duration)));
  if (anim.loop) parts.push(loop(anim.loop, Math.max(0, local)));
  return parts.reduce((a, b) => ({ alpha: a.alpha * b.alpha, scale: a.scale * b.scale, dx: a.dx + b.dx, dy: a.dy + b.dy, rotation: a.rotation + b.rotation }), STILL);
}

/** 畫面裁切和關鍵影格的計算（預覽、匯出、介面共用） */
import type { ClipCrop, ClipTransform, Keyframe, KeyframeEase } from './types';

export const NO_CROP: ClipCrop = { l: 0, t: 0, r: 0, b: 0 };
/** 單邊最多裁掉這麼多，兩邊合計不會超過畫面 */
export const MAX_CROP = 0.45;

/** 裁切後要從原始畫面取哪一塊（像素） */
export function cropRect(crop: ClipCrop | undefined, width: number, height: number) {
  const c = crop ?? NO_CROP;
  return { sx: c.l * width, sy: c.t * height, sw: (1 - c.l - c.r) * width, sh: (1 - c.t - c.b) * height };
}

/** 置中裁成指定長寬比（寬／高）需要裁掉的比例 */
export function cropToRatio(width: number, height: number, ratio: number): ClipCrop {
  const current = width / height;
  const cut = (v: number) => Math.min(MAX_CROP, Math.max(0, v / 2));
  if (current > ratio) {
    const side = cut(1 - ratio / current);
    return { l: side, r: side, t: 0, b: 0 };
  }
  const side = cut(1 - current / ratio);
  return { l: 0, r: 0, t: side, b: side };
}

export type Pose = Omit<Keyframe, 't'>;

/** 同一個時間點（這麼近以內）視為同一個關鍵影格 */
const SAME = 0.1;
const EASES: Record<KeyframeEase, (p: number) => number> = {
  inOut: (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
  linear: (p) => p,
  in: (p) => p * p * p,
  out: (p) => 1 - (1 - p) ** 3,
  // 衝過頭再回來：結尾稍微超過目標值，有彈性的感覺
  back: (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2,
  // 停在上一個關鍵影格的值，到下一個關鍵影格才瞬間換過去
  hold: (p) => (p >= 1 ? 1 : 0),
};

export const KEYFRAME_EASES: { id: KeyframeEase; label: string; hint: string }[] = [
  { id: 'inOut', label: '平順', hint: '慢慢開始、慢慢停下，最自然（預設）。' },
  { id: 'linear', label: '等速', hint: '從頭到尾速度不變，機械感。' },
  { id: 'in', label: '先慢後快', hint: '慢慢起步再加速，適合飛出畫面。' },
  { id: 'out', label: '先快後慢', hint: '一開始就很快、慢慢收尾，適合飛入畫面。' },
  { id: 'back', label: '彈性', hint: '衝過頭一點再彈回來，適合彈出的貼紙和標題。' },
  { id: 'hold', label: '瞬間切換', hint: '停在這個值，到下一個關鍵影格才瞬間跳過去。' },
];

/** 緩動曲線：p 是 0～1 的進度；未知的值當成平順 */
export const easeValue = (kind: KeyframeEase | undefined, p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : (Object.hasOwn(EASES, kind ?? 'inOut') ? EASES[kind ?? 'inOut'] : EASES.inOut)(p));

export const basePose = (tf: ClipTransform, opacity = 1): Pose => ({ x: tf.x, y: tf.y, scale: tf.scale, rotation: tf.rotation, opacity });

/** 素材時間 t 的畫面狀態；沒有關鍵影格回傳 null。頭尾以外維持第一個／最後一個 */
export function poseAt(keyframes: Keyframe[] | undefined, t: number): Pose | null {
  if (!keyframes?.length) return null;
  const next = keyframes.findIndex((k) => k.t >= t);
  const pick = ({ t: _, ...pose }: Keyframe): Pose => pose;
  if (next === 0) return pick(keyframes[0]);
  if (next < 0) return pick(keyframes[keyframes.length - 1]);
  const a = keyframes[next - 1];
  const b = keyframes[next];
  const p = easeValue(a.ease, (t - a.t) / Math.max(1e-6, b.t - a.t));
  const mix = (x: number, y: number) => x + (y - x) * p;
  // 彈性曲線會衝過頭，不透明度不能超出 0～1、大小不能變負的
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    scale: Math.max(0.01, mix(a.scale, b.scale)),
    rotation: mix(a.rotation, b.rotation),
    opacity: Math.min(1, Math.max(0, mix(a.opacity, b.opacity))),
    sx: Math.max(0.05, mix(a.sx ?? 1, b.sx ?? 1)),
    sy: Math.max(0.05, mix(a.sy ?? 1, b.sy ?? 1)),
  };
}

export const keyframeNear = (keyframes: Keyframe[] | undefined, t: number) => keyframes?.find((k) => Math.abs(k.t - t) < SAME);

/** 在素材時間 t 設定關鍵影格：附近已經有就改它，否則新增。沒改到的值沿用當下的狀態 */
export function setKeyframe(keyframes: Keyframe[] | undefined, t: number, patch: Partial<Pose>, base: Pose): Keyframe[] {
  const list = keyframes ?? [];
  const near = keyframeNear(list, t);
  const next: Keyframe = { ...(near ?? { t, ...(poseAt(list, t) ?? base) }), ...patch };
  return [...list.filter((k) => k !== near), next].sort((a, b) => a.t - b.t);
}

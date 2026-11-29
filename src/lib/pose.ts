/** 畫面裁切和關鍵影格的計算（預覽、匯出、介面共用） */
import type { ClipCrop, ClipTransform, Keyframe } from './types';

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
const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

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
  const p = ease((t - a.t) / Math.max(1e-6, b.t - a.t));
  const mix = (x: number, y: number) => x + (y - x) * p;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), scale: mix(a.scale, b.scale), rotation: mix(a.rotation, b.rotation), opacity: mix(a.opacity, b.opacity) };
}

export const keyframeNear = (keyframes: Keyframe[] | undefined, t: number) => keyframes?.find((k) => Math.abs(k.t - t) < SAME);

/** 在素材時間 t 設定關鍵影格：附近已經有就改它，否則新增。沒改到的值沿用當下的狀態 */
export function setKeyframe(keyframes: Keyframe[] | undefined, t: number, patch: Partial<Pose>, base: Pose): Keyframe[] {
  const list = keyframes ?? [];
  const near = keyframeNear(list, t);
  const next: Keyframe = { ...(near ?? { t, ...(poseAt(list, t) ?? base) }), ...patch };
  return [...list.filter((k) => k !== near), next].sort((a, b) => a.t - b.t);
}

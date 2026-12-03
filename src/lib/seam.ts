/**
 * 剪接點音訊淡化：主軌片段在沒有轉場的接縫處，聲音在切點前後各淡出、淡入一小段，
 * 消除切點上常聽到的「啪」一聲；0 = 不處理（預設，維持原本硬切）。
 */
export const SEAM_MAX = 0.3;

export function normalizeSeam(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const v = Math.round(Math.min(SEAM_MAX, Math.max(0, raw)) * 100) / 100;
  return v > 0 ? v : undefined;
}

/** 片段內 local 秒（總長 len 秒）處的淡化倍率；開頭、結尾沒有相鄰片段的那一側不淡化 */
export function seamGain(local: number, len: number, seam: number, hasPrev: boolean, hasNext: boolean): number {
  if (!(seam > 0)) return 1;
  const fi = hasPrev ? Math.min(1, local / seam) : 1;
  const fo = hasNext ? Math.min(1, (len - local) / seam) : 1;
  return Math.max(0, Math.min(fi, fo));
}

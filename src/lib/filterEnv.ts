/** 濾鏡強度關鍵影格：讓濾鏡（和調色檔）的強度隨時間變化，例如慢慢變黑白、慢慢變暖 */
import type { ClipFilter } from './filters';
import { volumeAt } from './volumeEnv.ts';
import { applyKf } from './adjustKit.ts';

/** 素材第 t 秒時實際套用的濾鏡：強度乘上曲線的倍數（0～1）；沒有曲線就原樣回傳 */
export function filterAt(raw: ClipFilter | undefined, t: number): ClipFilter | undefined {
  const f = raw ? applyKf(raw, t) : raw;
  if (!f?.intensityEnv?.length) return f;
  const k = Math.min(1, Math.max(0, volumeAt(f.intensityEnv, t)));
  return { ...f, intensity: f.intensity * k, lutAmount: (f.lutAmount ?? 1) * k, ...(f.preset2 ? { intensity2: (f.intensity2 ?? 0.5) * k } : {}) };
}

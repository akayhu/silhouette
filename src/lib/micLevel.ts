/** 錄音時的麥克風狀態：依最近這一小段的最大振幅判斷要不要提醒 */

/** 超過這個振幅視為爆音 */
export const CLIP_PEAK = 0.98;
/** 一直低於這個振幅視為沒收到聲音 */
export const SILENT_PEAK = 0.01;
const SILENT_SECONDS = 2.5;
/** 爆音提示留在畫面上的秒數，免得一閃就看不到 */
const CLIP_HOLD = 1.5;

export function createMicMonitor() {
  let silentSince: number | null = null;
  let clippedAt = -Infinity;
  return (peak: number, seconds: number): 'clip' | 'silent' | null => {
    if (peak >= CLIP_PEAK) clippedAt = seconds;
    if (peak < SILENT_PEAK) silentSince ??= seconds;
    else silentSince = null;
    if (seconds - clippedAt < CLIP_HOLD) return 'clip';
    return silentSince !== null && seconds - silentSince >= SILENT_SECONDS ? 'silent' : null;
  };
}

/** 片段「去掉背景音樂」的共用規則：預覽、匯出、介面看同一套 */
import type { MediaItem, VideoClip } from './types';

/** 單次最長處理的素材秒數：模型很吃記憶體和時間 */
export const MAX_SEPARATE_SECONDS = 180;

/** 分離出來的人聲有沒有涵蓋這個片段現在用到的範圍（之後又拉長就沒有） */
export const vocalsCover = (c: Pick<VideoClip, 'in' | 'out' | 'vocals'>) => !!c.vocals && c.in >= c.vocals.from - 0.05 && c.out <= c.vocals.to + 0.05;

/** 這個片段播放和匯出時要用的人聲素材；沒有、關掉、範圍不夠或檔案不在這台裝置就回傳 undefined（用原聲） */
export function vocalsMedia(c: Pick<VideoClip, 'in' | 'out' | 'vocals'>, media: MediaItem[]): MediaItem | undefined {
  if (!c.vocals || c.vocals.off || !vocalsCover(c)) return undefined;
  const m = media.find((x) => x.id === c.vocals!.mediaId);
  return m?.url ? m : undefined;
}

/** 大概要花幾分鐘（依實測抓寬鬆的值） */
export const estimateMinutes = (seconds: number, gpu: boolean) => Math.max(1, Math.ceil((seconds * (gpu ? 3 : 6)) / 60));

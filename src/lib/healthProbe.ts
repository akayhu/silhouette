import type { Health } from './mediaHealth';

/** 讀影片的音軌與幀率資訊（mediabunny，只讀檔頭和少量封包）；讀不出來的欄位不填，絕不丟錯 */
export async function probeHealth(file: Blob, timeoutMs = 4000): Promise<Health> {
  const work = (async (): Promise<Health> => {
    const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const out: Health = {};
      out.audio = !!(await input.getPrimaryAudioTrack());
      const video = await input.getPrimaryVideoTrack();
      if (video) {
        const m = await video.computeFrameRateMetrics();
        out.vfr = m.underlyingFrameRate === null && m.maxFrameRate > m.minFrameRate * 1.5;
        out.fps = Math.round(m.bestGuessFrameRate * 100) / 100;
      }
      return out;
    } finally {
      input.dispose();
    }
  })().catch(() => ({}) as Health);
  return Promise.race([work, new Promise<Health>((r) => setTimeout(() => r({}), timeoutMs))]);
}

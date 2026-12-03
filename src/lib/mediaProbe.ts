/** 素材分析（要在瀏覽器裡跑）：估算幀率、取樣畫面差異、滑過預覽用的影格 */
import { frameDiff } from './sceneDetect';

/** 估算影片幀率：靜音播放半秒，量影格之間的間隔。瀏覽器不支援就回傳 undefined */
export function estimateFps(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const v = document.createElement('video') as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number };
    if (typeof v.requestVideoFrameCallback !== 'function') return resolve(undefined);
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    const times: number[] = [];
    const finish = () => {
      v.pause();
      v.removeAttribute('src');
      v.load();
      const gaps = times.slice(1).map((t, i) => t - times[i]).filter((g) => g > 0.004);
      if (gaps.length < 4) return resolve(undefined);
      gaps.sort((a, b) => a - b);
      const fps = 1 / gaps[Math.floor(gaps.length / 2)];
      // 貼近常見的幀率
      const common = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60];
      const near = common.find((c) => Math.abs(c - fps) < 0.8);
      resolve(Math.round((near ?? fps) * 100) / 100);
    };
    const tick = (_now: number, meta: { mediaTime: number }) => {
      times.push(meta.mediaTime);
      if (times.length >= 24) finish();
      else v.requestVideoFrameCallback!(tick);
    };
    const timer = setTimeout(finish, 3000);
    v.onended = () => (clearTimeout(timer), finish());
    v.onerror = () => (clearTimeout(timer), resolve(undefined));
    v.requestVideoFrameCallback(tick);
    void v.play().catch(() => (clearTimeout(timer), resolve(undefined)));
  });
}

const W = 32;
const H = 18;

/** 每隔 step 秒取一格縮小的灰階畫面，回傳和前一格的差異。可以隨時取消 */
export async function sampleDiffs(url: string, duration: number, opts: { step: number; onProgress?: (p: number) => void; signal?: AbortSignal }): Promise<{ diffs: number[]; times: number[] }> {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.src = url;
  await new Promise<void>((res, rej) => {
    v.onloadeddata = () => res();
    v.onerror = () => rej(new Error('這支影片讀不出畫面'));
  });
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const diffs: number[] = [];
  const times: number[] = [];
  let prev: Uint8ClampedArray | null = null;
  try {
    for (let t = 0; t < duration; t += opts.step) {
      if (opts.signal?.aborted) throw new DOMException('已取消', 'AbortError');
      await new Promise<void>((res) => {
        v.onseeked = () => res();
        v.currentTime = Math.min(t, Math.max(0, duration - 0.05));
      });
      ctx.drawImage(v, 0, 0, W, H);
      const px = ctx.getImageData(0, 0, W, H).data;
      const gray = new Uint8ClampedArray(W * H);
      for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
      diffs.push(prev ? frameDiff(prev, gray) : 0);
      times.push(t);
      prev = gray;
      opts.onProgress?.(Math.min(1, t / duration));
    }
  } finally {
    v.removeAttribute('src');
    v.load();
  }
  return { diffs, times };
}

/** 取影片在幾個時間點的小縮圖（一次開一個影片，依序跳過去） */
export async function framesAt(url: string, times: number[], width = 160): Promise<string[]> {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.src = url;
  const out: string[] = [];
  try {
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new Error('讀不出畫面'));
    });
    const c = document.createElement('canvas');
    c.width = width;
    c.height = Math.max(1, Math.round((width * (v.videoHeight || 9)) / (v.videoWidth || 16)));
    const ctx = c.getContext('2d')!;
    for (const t of times) {
      await new Promise<void>((res) => {
        v.onseeked = () => res();
        v.currentTime = Math.max(0, Math.min(t, v.duration - 0.05));
      });
      ctx.drawImage(v, 0, 0, c.width, c.height);
      out.push(c.toDataURL('image/jpeg', 0.7));
    }
  } catch {
    /* 讀不出來就沒有縮圖 */
  } finally {
    v.removeAttribute('src');
    v.load();
  }
  return out;
}

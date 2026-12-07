import type { MediaKind } from './types';

export function kindOf(file: File): MediaKind | null {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/')) return 'audio';
  return null;
}

/** 讀取長度與尺寸（用本機 object URL，不必等上傳完成） */
export function probe(src: string, kind: MediaKind): Promise<{ duration: number; width?: number; height?: number }> {
  return new Promise((resolve, reject) => {
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => resolve({ duration: 3, width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error('無法讀取圖片'));
      img.src = src;
      return;
    }
    const el = document.createElement(kind);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const v = el as HTMLVideoElement;
      const done = () => resolve({ duration: el.duration, width: v.videoWidth || undefined, height: v.videoHeight || undefined });
      if (Number.isFinite(el.duration)) return done();
      // 瀏覽器錄出來的 WebM 沒寫長度（顯示成無限大）：跳到很後面，瀏覽器就會算出真正的長度
      const timer = setTimeout(done, 4000);
      el.ontimeupdate = () => {
        if (!Number.isFinite(el.duration)) return;
        clearTimeout(timer);
        el.ontimeupdate = null;
        done();
      };
      el.currentTime = 1e9;
    };
    el.onerror = () => reject(new Error('這個檔案格式瀏覽器無法播放'));
    el.src = src;
  });
}

/** 擷取影片某一格當作縮圖 */
export function videoPoster(src: string, at = 0.5): Promise<string> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = src;
    v.onloadeddata = () => {
      v.currentTime = Math.min(at, v.duration / 2);
    };
    v.onseeked = () => {
      const c = document.createElement('canvas');
      const scale = 240 / Math.max(v.videoWidth, v.videoHeight);
      c.width = Math.round(v.videoWidth * scale);
      c.height = Math.round(v.videoHeight * scale);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    v.onerror = () => resolve('');
  });
}

const audioCache = new Map<string, Promise<AudioBuffer>>();

/** 解碼整個檔案的音軌（同一個檔案只解碼一次） */
export function decodeAudio(url: string): Promise<AudioBuffer> {
  if (!audioCache.has(url)) {
    audioCache.set(
      url,
      (async () => {
        const buf = await (await fetch(url)).arrayBuffer();
        const ctx = new OfflineAudioContext(1, 1, 44100);
        return ctx.decodeAudioData(buf);
      })().catch((e) => {
        audioCache.delete(url);
        throw new Error('這段影片沒有可分析的音軌：' + (e as Error).message);
      }),
    );
  }
  return audioCache.get(url)!;
}

/** 取出 [from, to) 秒的片段，轉成單聲道並重新取樣（Whisper 需要 16kHz） */
export async function sliceMono(buffer: AudioBuffer, from: number, to: number, sampleRate: number) {
  const length = Math.max(1, Math.ceil((to - from) * sampleRate));
  const ctx = new OfflineAudioContext(1, length, sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0, from, to - from);
  const rendered = await ctx.startRendering();
  return rendered.getChannelData(0);
}

export interface SilenceOptions {
  /** 低於此音量（dBFS）視為靜音；省略時依這段音訊本身的噪音基準自動估算，不用手動調 */
  thresholdDb?: number;
  /** 靜音至少持續多久才剪 */
  minSilence: number;
  /** 剪掉後前後保留的緩衝 */
  padding: number;
  /** 想知道這段音訊本身的噪音基準（dBFS，估算門檻前的原始值）時用，例如依噪音挑辨識模型 */
  onNoiseFloor?: (floorDb: number) => void;
  /** 依這段音訊估出來的建議門檻 */
  onEstimate?: (thresholdDb: number) => void;
}

/** 抓最安靜一成窗格的 RMS 中位數當「背景音量」（dBFS），風扇聲、環境噪音偏高的吵雜環境這個值會偏高 */
function noiseFloorDb(rmsList: number[]) {
  if (!rmsList.length) return -80;
  const sorted = [...rmsList].sort((a, b) => a - b);
  const quietCount = Math.max(1, Math.round(sorted.length * 0.1));
  const floor = sorted[Math.floor(quietCount / 2)];
  return floor > 0 ? 20 * Math.log10(floor) : -80;
}

/** 依噪音基準自動估算靜音門檻：噪音基準加一點餘量；吵雜跟安靜環境都能抓到合理的門檻，不用手動調 */
function estimateThresholdDb(rmsList: number[]) {
  return Math.max(-50, Math.min(-20, noiseFloorDb(rmsList) + 12));
}

/** 回傳來源檔案時間（秒）中的靜音區段 */
export async function detectSilence(buffer: AudioBuffer, from: number, to: number, opts: SilenceOptions) {
  const sr = 8000;
  const samples = await sliceMono(buffer, from, to, sr);
  const win = Math.round(sr * 0.02);
  const windows = Math.floor(samples.length / win);
  const rmsAt = (w: number) => {
    let sum = 0;
    for (let i = w * win; i < (w + 1) * win; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / win);
  };
  const rmsList = Array.from({ length: windows }, (_, w) => rmsAt(w));
  opts.onNoiseFloor?.(noiseFloorDb(rmsList));
  opts.onEstimate?.(estimateThresholdDb(rmsList));
  const thresholdDb = opts.thresholdDb ?? estimateThresholdDb(rmsList);
  const threshold = Math.pow(10, thresholdDb / 20);
  const silent: [number, number][] = [];
  let runStart = -1;
  for (let w = 0; w <= windows; w++) {
    const rms = w < windows ? rmsList[w] : 1;
    const t = (w * win) / sr;
    if (rms < threshold) {
      if (runStart < 0) runStart = t;
    } else if (runStart >= 0) {
      if (t - runStart >= opts.minSilence) {
        const a = runStart === 0 ? 0 : runStart + opts.padding;
        const b = w === windows ? t : t - opts.padding;
        if (b - a > 0.05) silent.push([from + a, from + b]);
      }
      runStart = -1;
    }
  }
  return silent;
}

/** 解碼音訊檔，取出固定數量的音量峰值畫波形；解碼失敗（格式不支援）就回傳 undefined */
export async function audioPeaks(file: Blob, bars = 48): Promise<number[] | undefined> {
  const ctx = new AudioContext();
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const ch = buf.getChannelData(0);
    const size = Math.max(1, Math.floor(ch.length / bars));
    const peaks = Array.from({ length: bars }, (_, i) => {
      let max = 0;
      for (let j = i * size; j < Math.min(ch.length, (i + 1) * size); j += 16) max = Math.max(max, Math.abs(ch[j]));
      return max;
    });
    const top = Math.max(...peaks) || 1;
    return peaks.map((p) => Math.round((p / top) * 100) / 100);
  } catch {
    return undefined;
  } finally {
    ctx.close();
  }
}

import { create } from 'zustand';
import type { MediaItem } from './types';
import { blobForUrl, saveProxy } from './localMedia';

/**
 * 預覽代理檔：高解析度影片（手機拍的 4K）在瀏覽器裡拖曳、跳轉很吃力。
 * 在背景轉成約 720p 的小檔（每秒一個關鍵格，跳轉很快），預覽改播它；匯出一律用原檔，畫質不受影響。
 * 全部在這台電腦的瀏覽器裡做，存在本機素材庫，不上傳。
 */

/** 長邊超過這個像素才需要代理檔 */
export const PROXY_ABOVE = 1920;
/** 代理檔長邊的像素 */
export const PROXY_SIDE = 1280;
/** 太長的影片不做（轉檔結果放在記憶體，太大會把瀏覽器拖垮） */
export const PROXY_MAX_SECONDS = 600;

export function needsProxy(m: Pick<MediaItem, 'kind' | 'local' | 'url' | 'proxy' | 'width' | 'height' | 'duration'>): boolean {
  if (m.kind !== 'video' || !m.local || !m.url || m.proxy || !m.width || !m.height) return false;
  return Math.max(m.width, m.height) > PROXY_ABOVE && m.duration > 0 && m.duration <= PROXY_MAX_SECONDS;
}

/** 代理檔的寬高：維持比例、長邊 PROXY_SIDE、編碼器要求偶數 */
export function proxySize(width: number, height: number) {
  const k = PROXY_SIDE / Math.max(width, height);
  const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  return { width: even(width), height: even(height) };
}

interface Job {
  state: 'queued' | 'running';
  progress: number;
}
export const useProxyJobs = create<{ jobs: Record<string, Job> }>(() => ({ jobs: {} }));
const setJob = (id: string, job: Job | null) =>
  useProxyJobs.setState((s) => {
    const jobs = { ...s.jobs };
    if (job) jobs[id] = job;
    else delete jobs[id];
    return { jobs };
  });

const tried = new Set<string>();
const queue: MediaItem[] = [];
let running = false;
let cancelCurrent: (() => Promise<void>) | null = null;
let onReady: ((id: string, url: string) => void) | null = null;

async function build(m: MediaItem, source: Blob, progress: (p: number) => void) {
  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const { width, height } = proxySize(m.width!, m.height!);
  const conversion = await Conversion.init({
    input,
    output,
    video: { width, height, fit: 'fill', codec: 'avc', bitrate: 2_500_000, keyFrameInterval: 1, forceTranscode: true },
    audio: { codec: 'aac', bitrate: 96_000 },
    showWarnings: false,
  });
  if (!conversion.isValid) throw new Error('這個瀏覽器無法轉出預覽檔');
  conversion.onProgress = progress;
  cancelCurrent = () => conversion.cancel();
  try {
    await conversion.execute();
  } finally {
    cancelCurrent = null;
  }
  return new Blob([output.target.buffer!], { type: 'video/mp4' });
}

async function pump() {
  if (running) return;
  const m = queue.shift();
  if (!m) return;
  running = true;
  setJob(m.id, { state: 'running', progress: 0 });
  try {
    const source = blobForUrl(m.url);
    if (!source) throw new Error('找不到原始素材');
    const blob = await build(m, source, (p) => setJob(m.id, { state: 'running', progress: p }));
    const url = await saveProxy(m.id, blob);
    onReady?.(m.id, url);
  } catch (error) {
    // 做不出來就維持用原檔預覽，不打擾使用者
    console.warn('[proxy] 預覽代理檔失敗', m.name, error);
  } finally {
    setJob(m.id, null);
    running = false;
    void pump();
  }
}

/** 掃一遍素材，需要的排進背景佇列（同一個素材這次開啟只試一次） */
export function ensureProxies(media: MediaItem[], ready: (id: string, url: string) => void) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return;
  onReady = ready;
  for (const m of media) {
    if (!needsProxy(m) || tried.has(m.id)) continue;
    tried.add(m.id);
    queue.push(m);
    setJob(m.id, { state: 'queued', progress: 0 });
  }
  void pump();
}

/** 離開編輯器：停掉還在做的，下次開啟再重新排 */
export function cancelProxies() {
  for (const m of queue.splice(0)) {
    tried.delete(m.id);
    setJob(m.id, null);
  }
  void cancelCurrent?.();
  onReady = null;
}

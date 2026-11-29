import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, UrlSource } from 'mediabunny';
import { blobForUrl } from './localMedia';
import { decodeAudio } from './media';
import { encodeWav } from './wav';

/** 模型固定用 44.1kHz 雙聲道 */
const SAMPLE_RATE = 44100;

export interface SeparateProgress {
  phase: 'read' | 'download' | 'preparing' | 'separate';
  progress?: number;
}

/** 讀出素材 [from, to] 的聲音。分段解碼，大影片不用整支載進記憶體 */
export async function readRange(url: string, from: number, to: number): Promise<AudioBuffer> {
  const length = Math.max(1, Math.round((to - from) * SAMPLE_RATE));
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE);
  const play = (buffer: AudioBuffer, at: number, offset = 0) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.start(Math.max(0, at), offset + Math.max(0, -at));
  };
  const blob = blobForUrl(url);
  const input = new Input({ source: blob ? new BlobSource(blob) : new UrlSource(url), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error('這段影片沒有聲音');
    if (await track.canDecode()) {
      for await (const sample of new AudioSampleSink(track).samples(from, to)) {
        play(sample.toAudioBuffer(), sample.timestamp - from);
        sample.close();
      }
    } else play(await decodeAudio(url), 0, from);
  } finally {
    input.dispose();
  }
  return ctx.startRendering();
}

/** 把素材 [from, to] 的人聲分離出來，回傳 WAV。signal 中止時結束背景執行緒 */
export async function separateVocals(url: string, from: number, to: number, onProgress: (p: SeparateProgress) => void, signal: AbortSignal): Promise<Blob> {
  onProgress({ phase: 'read' });
  const audio = await readRange(url, from, to);
  signal.throwIfAborted();
  const left = audio.getChannelData(0).slice();
  const right = audio.getChannelData(1).slice();
  const worker = new Worker(new URL('./separate.worker.ts', import.meta.url), { type: 'module' });
  let abort = () => {};
  try {
    return await new Promise<Blob>((resolve, reject) => {
      abort = () => reject(new DOMException('已取消', 'AbortError'));
      signal.addEventListener('abort', abort);
      worker.onerror = () => reject(new Error('人聲分離執行失敗，可能是記憶體不足，請縮短片段再試'));
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'download') onProgress({ phase: 'download', progress: m.progress });
        else if (m.type === 'preparing') onProgress({ phase: 'preparing' });
        else if (m.type === 'progress') onProgress({ phase: 'separate', progress: m.progress });
        else if (m.type === 'error') reject(new Error(m.error));
        else if (m.type === 'result') resolve(encodeWav(m.left, m.right, SAMPLE_RATE));
      };
      worker.postMessage({ left, right }, [left.buffer, right.buffer]);
    });
  } finally {
    signal.removeEventListener('abort', abort);
    // 每次做完就收掉，模型佔的記憶體很大
    worker.terminate();
  }
}

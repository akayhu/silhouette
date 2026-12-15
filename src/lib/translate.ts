/**
 * 字幕翻譯（雙語字幕）：在瀏覽器裡用翻譯模型把中文字幕翻成英文，第一次會下載模型並快取。
 * 之後要加其他語言，在 TRANSLATE_TARGETS 加一筆模型即可。
 */
export const TRANSLATE_TARGETS = [
  { id: 'en', label: '英文', model: 'Xenova/opus-mt-zh-en' },
  { id: 'zh', label: '繁體中文（外語字幕用）', model: 'Xenova/opus-mt-en-zh' },
] as const;
export type TranslateTarget = (typeof TRANSLATE_TARGETS)[number]['id'];

type Progress = (info: { phase: 'download' | 'translating'; progress: number }) => void;

let worker: Worker | null = null;
let seq = 0;
let pending = 0;

function getWorker() {
  worker ??= new Worker(new URL('./translate.worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

import { getConverter } from './asr';

export function translateTexts(texts: string[], target: TranslateTarget, onProgress: Progress, signal?: AbortSignal): Promise<string[]> {
  const model = TRANSLATE_TARGETS.find((t) => t.id === target)!.model;
  const w = getWorker();
  const id = ++seq;
  if (signal?.aborted) return Promise.reject(signal.reason);
  pending++;
  return new Promise((resolve, reject) => {
    const done = () => {
      pending--;
      w.removeEventListener('message', handler);
      signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      done();
      if (!pending) {
        w.terminate();
        worker = null;
      }
      reject(signal!.reason);
    };
    signal?.addEventListener('abort', abort, { once: true });
    const handler = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'download') return onProgress({ phase: 'download', progress: m.progress });
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress({ phase: 'translating', progress: (m.done / m.total) * 100 });
      if (m.type === 'error') {
        done();
        reject(new Error(m.error));
      }
      if (m.type === 'result') {
        done();
        // 英翻中的模型輸出簡體，轉成繁體
        if (target === 'zh') void getConverter().then((c) => resolve((m.texts as string[]).map((t) => c(t))), reject);
        else resolve(m.texts);
      }
    };
    w.addEventListener('message', handler);
    w.postMessage({ id, model, texts });
  });
}

/// <reference lib="webworker" />
/** 人聲分離（Demucs）：模型和運算都在使用者的瀏覽器裡，聲音不會傳出去 */
import * as ort from 'onnxruntime-web/webgpu';
import { DemucsProcessor } from '../vendor/demucs/processor.js';

// 固定版本並核對內容，避免下載到被換掉的檔案
const MODEL_URL = 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx';
const MODEL_BYTES = 180_534_758;
const MODEL_SHA256 = 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077';
const CACHE = 'pianke-models';

async function loadModel(): Promise<ArrayBuffer> {
  const cache = await caches.open(CACHE).catch(() => null);
  const cached = await cache?.match(MODEL_URL);
  if (cached) {
    const buffer = await cached.arrayBuffer();
    if (buffer.byteLength === MODEL_BYTES) return buffer;
    await cache?.delete(MODEL_URL);
  }
  const response = await fetch(MODEL_URL);
  if (!response.ok || !response.body) throw new Error('人聲分離模型下載失敗，請檢查網路後再試');
  const data = new Uint8Array(MODEL_BYTES);
  const reader = response.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > MODEL_BYTES) throw new Error('下載的模型大小不對，已停止使用');
    data.set(value, received);
    received += value.length;
    self.postMessage({ type: 'download', progress: (received / MODEL_BYTES) * 100 });
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (received !== MODEL_BYTES || hex !== MODEL_SHA256) throw new Error('下載的模型內容不符，已停止使用');
  // 存不下（空間不足）就下次重新下載
  await cache?.put(MODEL_URL, new Response(data)).catch(() => {});
  return data.buffer;
}

self.onmessage = async (e: MessageEvent<{ left: Float32Array; right: Float32Array }>) => {
  try {
    const model = await loadModel();
    self.postMessage({ type: 'preparing' });
    const processor = new DemucsProcessor({
      ort,
      sessionOptions: { executionProviders: 'gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm'] },
      onProgress: (p) => self.postMessage({ type: 'progress', progress: Math.min(1, p.progress) * 100 }),
    });
    await processor.loadModel(model);
    self.postMessage({ type: 'progress', progress: 0 });
    const { vocals } = await processor.separate(e.data.left, e.data.right);
    self.postMessage({ type: 'result', left: vocals.left, right: vocals.right }, [vocals.left.buffer, vocals.right.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', error: (err as Error).message || '人聲分離失敗' });
  }
};

/// <reference lib="webworker" />
/** 人物去背（MediaPipe Selfie Segmentation，Apache-2.0）：模型和運算都在使用者的瀏覽器裡 */
import * as ort from 'onnxruntime-web/webgpu';
import { MASK_SIZE } from './cutoutMask';

let session: Promise<ort.InferenceSession> | null = null;
// 模型很小，用處理器就夠快（每格約 20 毫秒），不和畫面搶顯示卡
const load = (url: string) =>
  (session ??= (async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('人物去背模型載入失敗');
    return ort.InferenceSession.create(await response.arrayBuffer(), { executionProviders: ['wasm'] });
  })().catch((e) => {
    session = null;
    throw e;
  }));

/** 同一個模型一次只能跑一張，依序處理 */
let queue = Promise.resolve();

self.onmessage = (e: MessageEvent<{ id: number; url: string; input: Float32Array }>) => {
  const { id, url, input } = e.data;
  queue = queue.then(async () => {
    try {
      const model = await load(url);
      const result = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, MASK_SIZE, MASK_SIZE]) });
      const mask = new Float32Array((await result[model.outputNames[0]].getData()) as Float32Array);
      self.postMessage({ id, mask }, [mask.buffer]);
    } catch (err) {
      self.postMessage({ id, error: (err as Error).message || '人物去背失敗' });
    }
  });
};

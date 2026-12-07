/// <reference lib="webworker" />
/** AI 降噪（RNNoise，經 @shiguredo/rnnoise-wasm）：模型包在套件裡，運算都在使用者的瀏覽器 */
import { Rnnoise } from '@shiguredo/rnnoise-wasm';
import { runFrames } from './aiDenoiseCore';

let loaded: Promise<Rnnoise> | null = null;

self.onmessage = async (e: MessageEvent<{ samples: Float32Array; mix: number }>) => {
  try {
    const model = await (loaded ??= Rnnoise.load());
    const state = model.createDenoiseState();
    try {
      const out = runFrames(e.data.samples, (frame) => state.processFrame(frame), e.data.mix, (progress) => self.postMessage({ progress }));
      self.postMessage({ out }, [out.buffer]);
    } finally {
      state.destroy();
    }
  } catch (error) {
    self.postMessage({ error: (error as Error).message || 'AI 降噪失敗' });
  }
};

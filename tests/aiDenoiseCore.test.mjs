import { referencedIds } from '../src/lib/mediaOrganize.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { runFrames, aiRange, withAiVoice, withAiAudio, removeAi, AI_DELAY, AI_FRAME } from '../src/lib/aiDenoiseCore.ts';
import { Rnnoise } from '@shiguredo/rnnoise-wasm';

/** 假模型：只做固定延遲，和真的一樣晚兩框 */
function delayer() {
  const line = [];
  return (frame) => {
    line.push(...frame);
    for (let i = 0; i < frame.length; i++) frame[i] = line.length > AI_DELAY ? line.shift() : 0;
  };
}

test('分框處理：延遲補回來，長度不變，可和原聲混合', () => {
  const x = Float32Array.from({ length: AI_FRAME * 3 + 100 }, (_, i) => ((i % 97) - 48) / 100);
  const y = runFrames(x, delayer());
  assert.equal(y.length, x.length);
  for (const i of [0, 500, x.length - 1]) assert.ok(Math.abs(y[i] - x[i]) < 1e-4, `${i}: ${y[i]} ${x[i]}`);
  const half = runFrames(x, (f) => f.fill(0), 0.5);
  assert.ok(Math.abs(half[500] - x[500] / 2) < 1e-6);
});

test('真的模型：停頓處的雜音大幅變小，講話保留', async () => {
  // 套件只認瀏覽器環境
  globalThis.window = globalThis;
  const model = await Rnnoise.load();
  delete globalThis.window;
  assert.equal(model.frameSize, AI_FRAME);
  const state = model.createDenoiseState();
  const SR = 48000;
  let seed = 1;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const x = Float32Array.from({ length: SR * 3 }, (_, i) => {
    const t = i / SR;
    let v = 0;
    if (t > 1 && t < 2) for (let h = 1; h <= 20; h++) v += Math.sin(2 * Math.PI * (110 * t + 80 * (t - 1) ** 2) * h) / h;
    return v * 0.15 + rand() * 0.03;
  });
  const y = runFrames(x, (f) => state.processFrame(f));
  state.destroy();
  const rms = (a, s, e) => Math.sqrt(a.subarray(s * SR, e * SR).reduce((m, v) => m + v * v, 0) / ((e - s) * SR));
  assert.ok(rms(y, 0.3, 0.9) < rms(x, 0.3, 0.9) * 0.1);
  assert.ok(rms(y, 1.3, 1.9) > rms(x, 1.3, 1.9) * 0.7);
});

test('套用與還原：主軌換聲音、音訊換素材，都回得去', () => {
  assert.deepEqual(aiRange({ in: 0.5, out: 8 }, 8.4), { from: 0, to: 8.4 });
  const stem = { mediaId: 'sep', from: 0, to: 10 };
  const d = { clips: [{ id: 'c', vocals: stem }, { id: 'n' }], audio: [{ id: 'a', mediaId: 'orig', in: 5, out: 9 }] };
  let x = withAiVoice(withAiVoice(d, 'c', 'ai1', 1, 9), 'c', 'ai2', 1, 9);
  assert.equal(x.clips[0].vocals.mediaId, 'ai2');
  assert.deepEqual(removeAi(x, 'clip', 'c').clips[0].vocals, stem);
  assert.equal(removeAi(withAiVoice(d, 'n', 'ai', 0, 3), 'clip', 'n').clips[1].vocals, undefined);
  x = withAiAudio(d, 'a', 'ai', 4);
  assert.deepEqual([x.audio[0].mediaId, x.audio[0].in, x.audio[0].out], ['ai', 1, 5]);
  const back = removeAi(x, 'audio', 'a').audio[0];
  assert.deepEqual([back.mediaId, back.in, back.out, back.ai], ['orig', 5, 9, undefined]);
});

test('處理後的聲音檔和原檔都算有用到；音量關鍵影格跟著換檔平移', () => {
  const d = {
    media: [], overlays: [],
    clips: [{ id: 'c', mediaId: 'v', in: 5, out: 8, vocals: { mediaId: 'stem', from: 4, to: 9 } }],
    audio: [{ id: 'a', mediaId: 'rec', start: 0, in: 5, out: 8, volume: 1, volEnv: [{ t: 6, v: 0.5 }] }],
  };
  const x = withAiAudio(withAiVoice(d, 'c', 'ai1', 4, 9), 'a', 'ai2', 4);
  const refs = referencedIds(x);
  for (const id of ['v', 'stem', 'ai1', 'rec', 'ai2']) assert.ok(refs.has(id), id);
  assert.deepEqual(x.audio[0].volEnv, [{ t: 2, v: 0.5 }]);
  assert.deepEqual(removeAi(x, 'audio', 'a').audio[0].volEnv, [{ t: 6, v: 0.5 }]);
});

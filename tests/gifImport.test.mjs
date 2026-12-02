import test from 'node:test';
import assert from 'node:assert/strict';
import { canDecodeGif, convertAnimatedGif, frameSeconds, gifSize, isGifFile } from '../src/lib/gifImport.ts';

test('辨認 GIF：看類型或副檔名', () => {
  assert.equal(isGifFile({ type: 'image/gif', name: 'a' }), true);
  assert.equal(isGifFile({ type: '', name: 'Cat.GIF' }), true);
  assert.equal(isGifFile({ type: 'image/png', name: 'a.png' }), false);
});

test('轉出尺寸：長邊不超過上限、寬高都是偶數、小圖不放大', () => {
  assert.deepEqual(gifSize(1440, 900), { width: 720, height: 450 });
  assert.deepEqual(gifSize(500, 333), { width: 500, height: 334 });
  const { width, height } = gifSize(721, 1281);
  assert.ok(width % 2 === 0 && height % 2 === 0 && Math.max(width, height) <= 720);
  assert.deepEqual(gifSize(1, 1), { width: 2, height: 2 });
});

test('每格長度：沒寫就 0.1 秒，太短拉到 0.02 秒', () => {
  assert.equal(frameSeconds(null), 0.1);
  assert.equal(frameSeconds(undefined), 0.1);
  assert.equal(frameSeconds(0), 0.1);
  assert.equal(frameSeconds(5_000), 0.02);
  assert.equal(frameSeconds(250_000), 0.25);
});

test('瀏覽器沒有 ImageDecoder 時不轉換，交給一般圖片流程', async () => {
  assert.equal(canDecodeGif(), false);
  assert.equal(await convertAnimatedGif({ name: 'a.gif', arrayBuffer: async () => new ArrayBuffer(0) }), null);
});

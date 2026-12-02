import test from 'node:test';
import assert from 'node:assert/strict';
import { cutPoints } from '../src/lib/beatCuts.ts';
import { replaceClipMedia } from '../src/lib/replaceMedia.ts';

test('每一拍、每小節的切點；太靠近頭尾或太密的不切', () => {
  const beats = Array.from({ length: 17 }, (_, i) => i * 0.5); // 120 BPM，0～8 秒
  assert.deepEqual(cutPoints(beats, 1, 8), [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5]);
  // 每 4 拍：第 1 拍（0 秒）本身在片頭不切，之後 2、4、6 秒
  assert.deepEqual(cutPoints(beats, 4, 8), [2, 4, 6]);
  // 很快的拍子（0.15 秒一拍）要隔至少 0.3 秒
  const fast = Array.from({ length: 40 }, (_, i) => 0.2 + i * 0.15);
  const cuts = cutPoints(fast, 1, 10);
  assert.ok(cuts.every((t, i) => i === 0 || t - cuts[i - 1] >= 0.3 - 1e-9));
  assert.deepEqual(cutPoints([NaN, 1, 2], 1, 10), [1, 2]);
  assert.deepEqual(cutPoints([], 4, 10), []);
});

const video = (id, duration) => ({ id, name: id, kind: 'video', url: 'blob:x', duration });
const image = (id) => ({ id, name: id, kind: 'image', url: 'blob:x', duration: 3 });
const base = (clip) => ({ aspect: '9:16', media: [], clips: [clip], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 5 });

test('替換素材：保留位置和濾鏡，清掉依原素材算的設定，長度盡量維持', () => {
  const clip = { id: 'c', mediaId: 'old', in: 2, out: 6, speed: 1, volume: 1, transform: { x: 0.1, y: 0, scale: 1.2, rotation: 0, fit: 'cover' }, filter: { preset: 'warm' }, mask: { shape: 'ellipse' }, reversed: { mediaId: 'r', from: 0, to: 4 }, stab: { mediaId: 'old' }, keyframes: [{ t: 3 }], transition: { type: 'fade', duration: 0.5 } };
  const out = replaceClipMedia(base(clip), 'clip', 'c', video('new', 20));
  const c = out.clips[0];
  assert.equal(c.mediaId, 'new');
  assert.deepEqual([c.in, c.out], [2, 6]);
  assert.equal(c.transform.scale, 1.2);
  assert.equal(c.filter.preset, 'warm');
  assert.ok(c.mask && c.transition);
  assert.equal(c.reversed, undefined);
  assert.equal(c.stab, undefined);
  assert.equal(c.keyframes, undefined);
  // 新素材比較短：往前挪、必要時縮短
  const short = replaceClipMedia(base(clip), 'clip', 'c', video('short', 5)).clips[0];
  assert.deepEqual([short.in, short.out], [1, 5]);
  const tiny = replaceClipMedia(base(clip), 'clip', 'c', video('tiny', 2.5)).clips[0];
  assert.deepEqual([tiny.in, tiny.out], [0, 2.5]);
  // 換成圖片：從 0 開始，顯示長度不變
  const img = replaceClipMedia(base(clip), 'clip', 'c', image('pic')).clips[0];
  assert.deepEqual([img.in, img.out, img.speed], [0, 4, 1]);
});

test('不能替換的情況', () => {
  const clip = { id: 'c', mediaId: 'old', in: 0, out: 3, speed: 1, volume: 1 };
  assert.equal(replaceClipMedia(base(clip), 'clip', 'c', { id: 'a', name: 'a', kind: 'audio', url: 'blob:x', duration: 9 }), null);
  assert.equal(replaceClipMedia(base(clip), 'clip', 'c', video('old', 9)), null);
  assert.equal(replaceClipMedia(base(clip), 'clip', 'nope', video('n', 9)), null);
  assert.equal(replaceClipMedia(base(clip), 'clip', 'c', { ...video('n', 9), url: '' }), null);
  const overlay = { id: 'o', mediaId: 'old', start: 1, in: 0, out: 3, speed: 2, volume: 0, lane: 0, opacity: 1 };
  const out = replaceClipMedia({ ...base(clip), overlays: [overlay] }, 'overlay', 'o', video('n', 30));
  assert.equal(out.overlays[0].mediaId, 'n');
  assert.equal(out.overlays[0].speed, 2);
  assert.equal(out.overlays[0].start, 1);
});

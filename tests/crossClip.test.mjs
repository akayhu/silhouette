import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBundle, missingMedia, parseBundle, referencedMediaIds, saveBundle, loadBundle } from '../src/lib/crossClip.ts';

const copied = () => ({
  clips: [{ id: 'c', mediaId: 'm1', reversed: { mediaId: 'm2', from: 0, to: 1 } }],
  audio: [{ id: 'a', mediaId: 'm3' }],
  captions: [], stickers: [], overlays: [{ id: 'o', mediaId: 'm1' }],
});
const media = [
  { id: 'm1', name: 'a', kind: 'video', url: 'blob:abc', local: { fileName: 'a.mp4', size: 1, type: 'video/mp4' } },
  { id: 'm2', name: 'b', kind: 'video', url: 'local:m2' },
  { id: 'm3', name: 'c', kind: 'audio', url: 'local:m3' },
  { id: 'm9', name: 'x', kind: 'image', url: 'local:m9' },
];

test('跨專案複製：掃出用到的素材，只帶用到的，blob 網址不存', () => {
  assert.deepEqual([...referencedMediaIds(copied())].sort(), ['m1', 'm2', 'm3']);
  const b = makeBundle(copied(), media, 5);
  assert.deepEqual(b.media.map((m) => m.id), ['m1', 'm2', 'm3']);
  assert.equal(b.media[0].url, '');
  assert.equal(b.media[1].url, 'local:m2');
});

test('跨專案貼上：只補素材庫還沒有的', () => {
  const b = makeBundle(copied(), media);
  assert.deepEqual(missingMedia({ media: [{ id: 'm2' }] }, b).map((m) => m.id), ['m1', 'm3']);
  assert.deepEqual(missingMedia({ media }, b), []);
});

test('暫存內容：壞資料、舊版本當作沒有；存不進去回傳 false', () => {
  assert.equal(parseBundle(null), null);
  assert.equal(parseBundle('{oops'), null);
  assert.equal(parseBundle(JSON.stringify({ v: 99, copied: copied(), media: [] })), null);
  assert.equal(parseBundle(JSON.stringify({ v: 1, copied: { clips: [] }, media: [] })), null);
  const store = {};
  const fake = { setItem: (k, v) => (store[k] = v), getItem: (k) => store[k] ?? null };
  assert.equal(saveBundle(makeBundle(copied(), media), fake), true);
  assert.equal(loadBundle(fake).copied.clips[0].id, 'c');
  assert.equal(saveBundle(makeBundle(copied(), media), { setItem: () => { throw new Error('quota'); } }), false);
});

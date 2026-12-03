import test from 'node:test';
import assert from 'node:assert/strict';
import { alignItems } from '../src/lib/align.ts';

const d = () => ({
  captions: [{ id: 'a', start: 1, end: 3, text: 'a', style: {}, words: [{ text: 'a', start: 1, end: 3 }] }, { id: 'b', start: 5, end: 6, text: 'b', style: {} }, { id: 'c', start: 10, end: 14, text: 'c', style: {} }],
  stickers: [], audio: [], clips: [],
  overlays: [{ id: 'o', start: 8, in: 0, out: 4, speed: 2 }],
});
const sel = (...ids) => ids.map((id) => ({ type: id === 'o' ? 'overlay' : 'caption', id }));

test('對齊開頭：全部移到最早的開始時間，長度不變，逐字時間跟著移', () => {
  const { data, count } = alignItems(d(), sel('a', 'b', 'c'), 'start');
  assert.equal(count, 2);
  assert.deepEqual(data.captions.map((c) => [c.start, c.end]), [[1, 3], [1, 2], [1, 5]]);
  assert.equal(alignItems(d(), sel('a'), 'start').count, 0);
});

test('對齊結尾：全部的結束時間貼齊最晚的', () => {
  const { data } = alignItems(d(), sel('a', 'b', 'c'), 'end');
  assert.deepEqual(data.captions.map((c) => c.end), [14, 14, 14]);
  assert.deepEqual(data.captions[0].words[0], { text: 'a', start: 12, end: 14 });
});

test('等距排列：頭尾不動，中間空隙一樣大；至少要 3 個', () => {
  const { data } = alignItems(d(), sel('a', 'b', 'c'), 'distribute');
  // 長度 2+1+4=7，範圍 1~14 共 13，空隙各 3
  assert.deepEqual(data.captions.map((c) => c.start), [1, 6, 10]);
  assert.equal(alignItems(d(), sel('a', 'c'), 'distribute').count, 0);
  const mixed = alignItems(d(), sel('a', 'o', 'c'), 'distribute').data;
  assert.equal(mixed.overlays[0].start, 5.5); // 長度 2+2+4=8，範圍 13，空隙各 2.5
});

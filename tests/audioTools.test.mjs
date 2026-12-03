import test from 'node:test';
import assert from 'node:assert/strict';
import { loopFill, reverseWindow } from '../src/lib/audioTools.ts';

test('倒放範圍換算：兩次換回原樣', () => {
  const w = reverseWindow({ in: 2, out: 5 }, 10);
  assert.deepEqual(w, { in: 5, out: 8 });
  assert.deepEqual(reverseWindow(w, 10), { in: 2, out: 5 });
});

test('配樂循環：對齊整數拍、相鄰重疊做交叉淡化、最後一圈剛好到影片結尾', () => {
  const clip = { id: 'a', mediaId: 'm', start: 0, in: 0, out: 10, volume: 1 };
  const list = loopFill(clip, { total: 35, bpm: 120, crossfade: 1 });
  assert.ok(list.length >= 4);
  assert.equal(list[0].id, 'a');
  assert.equal(new Set(list.map((c) => c.id)).size, list.length);
  // 120 BPM：一拍 0.5 秒，10 秒正好 20 拍，一圈 10 秒、重疊 1 秒
  assert.equal(list[1].start, 9);
  assert.equal(list[1].fadeIn, 1);
  assert.equal(list[0].fadeOut, 1);
  const last = list.at(-1);
  assert.ok(Math.abs(last.start + (last.out - last.in) - 35) < 1e-9);
  assert.ok(last.fadeOut > 0);
});

test('配樂循環：已經夠長、太短、沒有速度都能處理', () => {
  const clip = { id: 'a', mediaId: 'm', start: 2, in: 0, out: 10, volume: 1 };
  assert.equal(loopFill(clip, { total: 11 }), null);
  assert.equal(loopFill({ ...clip, out: 0.2 }, { total: 30 }), null);
  const noBpm = loopFill(clip, { total: 30 });
  assert.equal(noBpm[1].start, 11);
  // 一圈不是整拍時（bpm 130 → 0.4615 秒一拍）取不超過原長的最大整數拍
  const odd = loopFill(clip, { total: 30, bpm: 130 });
  assert.ok(odd[1].start - odd[0].start < 10);
});

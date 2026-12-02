import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedSpans, mergedSeconds, seamPreview } from '../src/lib/cutItems.ts';

test('剪掉的秒數：重疊的只算一次，順序亂也行', () => {
  assert.equal(mergedSeconds([]), 0);
  assert.equal(mergedSeconds([{ start: 5, end: 7 }, { start: 1, end: 2 }]), 3);
  assert.equal(mergedSeconds([{ start: 1, end: 4 }, { start: 3, end: 6 }, { start: 6, end: 7 }]), 6);
  assert.equal(mergedSeconds([{ start: 1, end: 10 }, { start: 2, end: 3 }]), 9);
});

test('試聽接縫：剪掉前的一小段接剪掉後的一小段，頭尾會縮短', () => {
  assert.deepEqual(seamPreview({ start: 5, end: 7 }, 20, 0.8), [[4.2, 5], [7, 7.8]]);
  assert.deepEqual(seamPreview({ start: 0.3, end: 1 }, 20, 0.8), [[0, 0.3], [1, 1.8]]);
  // 剪到結尾：後半沒有內容就只回傳前半
  assert.deepEqual(seamPreview({ start: 18, end: 20 }, 20, 0.8), [[17.2, 18]]);
  // 從頭剪起：前半沒有內容
  assert.deepEqual(seamPreview({ start: 0, end: 2 }, 20, 0.8), [[2, 2.8]]);
});

test('勾選的項目依時間排序', () => {
  const items = [
    { id: 'b', start: 8, end: 9, kind: 'silence' },
    { id: 'a', start: 1, end: 2, kind: 'filler' },
    { id: 'c', start: 4, end: 5, kind: 'silence' },
  ];
  assert.deepEqual(checkedSpans(items, new Set(['b', 'a'])), [[1, 2], [8, 9]]);
  assert.deepEqual(checkedSpans(items, new Set()), []);
});

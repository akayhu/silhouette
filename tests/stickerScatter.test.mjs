import test from 'node:test';
import assert from 'node:assert/strict';
import { rng, scatter } from '../src/lib/stickerScatter.ts';

test('種子亂數：同種子同序列、不同種子不同、範圍 0～1', () => {
  const a = rng(1), b = rng(1), c = rng(2);
  const sa = [a(), a(), a()], sb = [b(), b(), b()];
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, [c(), c(), c()]);
  assert.ok(sa.every((v) => v >= 0 && v < 1));
});

test('撒滿畫面：個數限制、同設定結果一樣、換種子不一樣', () => {
  assert.equal(scatter(1, 'all', 1).length, 3);
  assert.equal(scatter(99, 'all', 1).length, 20);
  assert.deepEqual(scatter(8, 'all', 7), scatter(8, 'all', 7));
  assert.notDeepEqual(scatter(8, 'all', 7), scatter(8, 'all', 8));
});

test('範圍：位置都在各自的區域內，四角落輪流分配', () => {
  for (const p of scatter(12, 'top', 3)) assert.ok(p.y >= 0.05 && p.y <= 0.25 && p.x >= 0.06 && p.x <= 0.94);
  for (const p of scatter(12, 'bottom', 3)) assert.ok(p.y >= 0.75 && p.y <= 0.95);
  for (const p of scatter(20, 'all', 5)) assert.ok(p.x >= 0.08 && p.x <= 0.92 && p.y >= 0.1 && p.y <= 0.9);
  const c = scatter(8, 'corners', 9);
  assert.ok(c[0].x <= 0.3 && c[0].y <= 0.3);
  assert.ok(c[1].x >= 0.7 && c[1].y <= 0.3);
  assert.ok(c[2].x <= 0.3 && c[2].y >= 0.7);
  assert.ok(c[3].x >= 0.7 && c[3].y >= 0.7);
});

test('大小、角度與延遲：大小 0.6～1.1 倍基準、角度 ±25、延遲依序遞增', () => {
  const list = scatter(10, 'all', 4, { baseScale: 2, stagger: 0.2 });
  for (const p of list) assert.ok(p.scale >= 1.2 - 1e-9 && p.scale <= 2.2 + 1e-9 && Math.abs(p.rotation) <= 25);
  assert.deepEqual(list.map((p) => p.delay), [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8]);
  assert.equal(scatter(3, 'all', 1, { stagger: 9 })[2].delay, 2);
  assert.equal(scatter(3, 'all', 1, { stagger: -1 })[2].delay, 0);
});

test('間距：多數情況下兩兩距離不會太近', () => {
  const list = scatter(6, 'all', 11);
  let close = 0;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y) < 0.1) close++;
  assert.ok(close <= 1, String(close));
});

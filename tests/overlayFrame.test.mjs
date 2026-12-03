import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeFrame, frameMetrics } from '../src/lib/overlayFrame.ts';

test('疊加外框：整理與限制範圍，全 0 視為沒有', () => {
  assert.equal(normalizeFrame(undefined), undefined);
  assert.equal(normalizeFrame({ radius: 0, border: 0, shadow: 0 }), undefined);
  assert.deepEqual(normalizeFrame({ radius: 9, border: -1, borderColor: 'red', shadow: 0.5 }), { radius: 0.5, border: 0, borderColor: '#ffffff', shadow: 0.5 });
  assert.equal(normalizeFrame({ radius: 0.1, borderColor: '#AABBCC' }).borderColor, '#aabbcc');
});

test('外框數值：圓角不超過短邊的一半，依畫面大小換算', () => {
  const m = frameMetrics({ radius: 0.5, border: 0.05, borderColor: '#fff', shadow: 1 }, 400, 200);
  assert.equal(m.radius, 100);
  assert.equal(m.border, 10);
  assert.ok(m.blur > 0 && m.alpha <= 0.6001);
});

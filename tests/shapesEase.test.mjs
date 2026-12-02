import test from 'node:test';
import assert from 'node:assert/strict';
import { canToggleFill, isFilled, safeColor, SHAPES, starPoints } from '../src/lib/shapes.ts';
import { easeValue, KEYFRAME_EASES, poseAt } from '../src/lib/pose.ts';

test('每種緩動都從 0 開始、到 1 結束；彈性會衝過頭', () => {
  for (const { id } of KEYFRAME_EASES) {
    assert.equal(easeValue(id, 0), 0, id);
    assert.equal(easeValue(id, 1), 1, id);
  }
  assert.equal(easeValue(undefined, 0.5), 0.5);
  assert.ok(easeValue('back', 0.8) > 1);
  assert.ok(easeValue('in', 0.5) < 0.5 && easeValue('out', 0.5) > 0.5);
  assert.equal(easeValue('hold', 0.99), 0);
  assert.equal(easeValue('nope', 0.25), easeValue('inOut', 0.25));
  assert.equal(easeValue('linear', 7), 1);
});

test('關鍵影格依前一個的緩動計算，不透明度不會超出範圍', () => {
  const k = (t, extra = {}) => ({ t, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...extra });
  const linear = poseAt([k(0, { ease: 'linear', x: 0 }), k(10, { x: 1 })], 5);
  assert.equal(linear.x, 0.5);
  const hold = poseAt([k(0, { ease: 'hold', x: 0 }), k(10, { x: 1 })], 9);
  assert.equal(hold.x, 0);
  const old = poseAt([k(0, { x: 0 }), k(10, { x: 1 })], 5);
  assert.equal(old.x, 0.5);
  const back = poseAt([k(0, { ease: 'back', opacity: 0.2 }), k(10, { opacity: 1 })], 8);
  assert.ok(back.opacity <= 1 && back.opacity >= 0);
  const fadeOut = poseAt([k(0, { ease: 'back', opacity: 1 }), k(10, { opacity: 0, scale: 1 })], 9);
  assert.ok(fadeOut.opacity >= 0);
});

test('圖形：預設填滿規則、星形頂點、顏色檢查', () => {
  assert.equal(SHAPES.length, new Set(SHAPES.map((s) => s.kind)).size);
  assert.equal(isFilled({ kind: 'star', color: '#fff', thickness: 8, ratio: 1 }), true);
  assert.equal(isFilled({ kind: 'circle', color: '#fff', thickness: 8, ratio: 1 }), false);
  assert.equal(isFilled({ kind: 'circle', color: '#fff', thickness: 8, ratio: 1, filled: true }), true);
  assert.equal(isFilled({ kind: 'block', color: '#fff', thickness: 8, ratio: 1, filled: false }), true);
  assert.equal(canToggleFill('arrow'), false);
  const pts = starPoints(100, 100);
  assert.equal(pts.length, 10);
  assert.ok(Math.abs(pts[0][0]) < 1e-9 && pts[0][1] === -50);
  assert.equal(safeColor('#12abEF', '#000'), '#12abEF');
  assert.equal(safeColor('red; background:url(x)', '#000'), '#000');
  assert.equal(safeColor(undefined, '#123456'), '#123456');
});

test('關鍵影格的寬高拉伸分開內插，沒設定視為 1', () => {
  const k = (t, extra = {}) => ({ t, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...extra });
  const mid = poseAt([k(0, { ease: 'linear', sx: 1 }), k(10, { sx: 2, sy: 0.5 })], 5);
  assert.equal(mid.sx, 1.5);
  assert.equal(mid.sy, 0.75);
  const plain = poseAt([k(0), k(10)], 5);
  assert.equal(plain.sx, 1);
  assert.equal(plain.sy, 1);
});

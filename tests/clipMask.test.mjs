import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MASK, normalizeMask, withShape } from '../src/lib/clipMask.ts';
import { BLEND_MODES, blendOf } from '../src/lib/blend.ts';

test('遮罩數值亂填也會收斂到合理範圍', () => {
  assert.equal(normalizeMask(undefined), undefined);
  assert.equal(normalizeMask({ shape: 'star' }), undefined);
  const m = normalizeMask({ shape: 'rect', x: 9, y: -9, w: 0, h: 99, rotation: 500, feather: -5, round: NaN, invert: 'yes' });
  assert.deepEqual(m, { shape: 'rect', x: 0.5, y: -0.5, w: 0.05, h: 2, rotation: 180, feather: 0, round: 0, invert: false });
  assert.deepEqual(normalizeMask(DEFAULT_MASK), DEFAULT_MASK);
});

test('換形狀保留位置和羽化', () => {
  const m = withShape({ ...DEFAULT_MASK, x: 0.2, feather: 40 }, 'linear');
  assert.equal(m.shape, 'linear');
  assert.equal(m.x, 0.2);
  assert.equal(m.feather, 40);
  assert.equal(withShape(undefined, 'rect').shape, 'rect');
});

test('混合模式只接受清單裡的值', () => {
  assert.equal(blendOf('screen'), 'screen');
  assert.equal(blendOf('source-over'), undefined);
  assert.equal(blendOf('destination-out'), undefined);
  assert.equal(blendOf(undefined), undefined);
  assert.equal(new Set(BLEND_MODES.map((b) => b.id)).size, BLEND_MODES.length);
});

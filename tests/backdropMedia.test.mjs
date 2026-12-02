import test from 'node:test';
import assert from 'node:assert/strict';
import { backdropId, dimOf, drawBackdrop, MAX_DIM } from '../src/lib/backdrop.ts';

const fakeCtx = () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (k === 'calls' ? calls : (...args) => calls.push([k, ...args])), set: (_, k, v) => (calls.push(['set', k, v]), true) });
  return ctx;
};

test('背景變暗：預設 25%，最多 80%，亂填用預設', () => {
  assert.equal(dimOf({ style: 'image', color: '#000' }), 0.25);
  assert.equal(dimOf({ style: 'image', color: '#000', dim: 0 }), 0);
  assert.equal(dimOf({ style: 'image', color: '#000', dim: 5 }), MAX_DIM);
  assert.equal(dimOf({ style: 'image', color: '#000', dim: NaN }), 0.25);
});

test('圖片背景：先鋪底色，再把圖等比例填滿並裁掉多的，最後壓暗', () => {
  const ctx = fakeCtx();
  const el = {};
  drawBackdrop(ctx, { style: 'image', color: '#101010', mediaId: 'm', dim: 0.4 }, 1080, 1920, { el, size: [1920, 1080] });
  const draw = ctx.calls.find((c) => c[0] === 'drawImage');
  assert.ok(draw);
  const [, , x, y, w, h] = draw;
  // 橫圖要放大到高度剛好填滿 1920，寬度超出左右各裁掉一半
  assert.ok(Math.abs(h - 1920) < 1e-6);
  assert.ok(w > 1080 && Math.abs(x + w / 2 - 540) < 1e-6);
  assert.ok(y === 0 || Math.abs(y) < 1e-6);
  assert.ok(ctx.calls.some((c) => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === 'rgba(0,0,0,0.4)'));
});

test('素材還沒載入好時只畫底色；不是素材背景時行為不變', () => {
  const ctx = fakeCtx();
  drawBackdrop(ctx, { style: 'video', color: '#202020', mediaId: 'm' }, 100, 100, null);
  assert.ok(!ctx.calls.some((c) => c[0] === 'drawImage'));
  assert.ok(ctx.calls.some((c) => c[0] === 'fillRect'));
  const solid = fakeCtx();
  drawBackdrop(solid, { style: 'solid', color: '#fff' }, 100, 100, { el: {}, size: [1, 1] });
  assert.ok(!solid.calls.some((c) => c[0] === 'drawImage'));
});

test('背景辨識：素材背景是 media，不會被當成預設色', () => {
  assert.equal(backdropId({ style: 'image', color: '#000', mediaId: 'm' }), 'media');
  assert.equal(backdropId({ style: 'video', color: '#000', mediaId: 'm' }), 'media');
  assert.equal(backdropId(undefined), 'blur');
  assert.equal(backdropId({ style: 'solid', color: '#000000' }), 'black');
});

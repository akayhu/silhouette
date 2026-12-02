import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SIDE, nextSide, PREVIEW_SIDES, usePreviewQuality, validSide } from '../src/editor/previewQuality.ts';

test('預覽畫質：只接受三個檔位，其他一律用預設', () => {
  assert.deepEqual(PREVIEW_SIDES.map((p) => p.side), [540, 360, 270]);
  assert.equal(validSide(360), 360);
  assert.equal(validSide(1000), DEFAULT_SIDE);
  assert.equal(validSide(NaN), DEFAULT_SIDE);
  assert.equal(validSide('x'), DEFAULT_SIDE);
  assert.equal(validSide(null), DEFAULT_SIDE);
});

test('預覽畫質：高→中→低→高，沒有 localStorage 也能切換', () => {
  assert.equal(nextSide(540), 360);
  assert.equal(nextSide(360), 270);
  assert.equal(nextSide(270), 540);
  assert.equal(nextSide(123), 540);
  assert.equal(usePreviewQuality.getState().side, DEFAULT_SIDE);
  usePreviewQuality.getState().set(270);
  assert.equal(usePreviewQuality.getState().side, 270);
  usePreviewQuality.getState().set(999);
  assert.equal(usePreviewQuality.getState().side, DEFAULT_SIDE);
});

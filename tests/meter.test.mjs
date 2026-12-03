import test from 'node:test';
import assert from 'node:assert/strict';
import { countdownNumber, DEFAULT_METERS, drawMeter, normalizeMeter, progressOf } from '../src/lib/meter.ts';

const fakeCtx = () => {
  const calls = [];
  return new Proxy({ globalAlpha: 1 }, { get: (t, k) => (k === 'calls' ? calls : k in t ? t[k] : (...a) => calls.push([k, ...a])), set: (t, k, v) => ((t[k] = v), calls.push(['set', k, v]), true) });
};

test('進度：依貼紙長度算 0～1，超出範圍夾住，長度 0 不爆', () => {
  assert.equal(progressOf(0, 10), 0);
  assert.equal(progressOf(2.5, 10), 0.25);
  assert.equal(progressOf(-1, 10), 0);
  assert.equal(progressOf(99, 10), 1);
  assert.equal(progressOf(1, 0), 0);
});

test('倒數數字：還剩一點點也顯示 1，歸零才是 0', () => {
  assert.equal(countdownNumber(0, 5), 5);
  assert.equal(countdownNumber(0.01, 5), 5);
  assert.equal(countdownNumber(1, 5), 4);
  assert.equal(countdownNumber(4.2, 5), 1);
  assert.equal(countdownNumber(5, 5), 0);
  assert.equal(countdownNumber(9, 5), 0);
});

test('整理設定：不認得的種類丟掉，顏色不對用預設', () => {
  assert.equal(normalizeMeter(undefined), undefined);
  assert.equal(normalizeMeter({ kind: 'x' }), undefined);
  assert.deepEqual(normalizeMeter({ kind: 'progress', color: 'red', track: '#00ff00' }), { kind: 'progress', color: DEFAULT_METERS.progress.color, track: '#00ff00' });
});

test('畫進度條：滿格時填滿整條；倒數：歸零時沒有圓弧、只有數字', () => {
  const full = fakeCtx();
  drawMeter(full, DEFAULT_METERS.progress, 1, 0, 300);
  const fills = full.calls.filter((c) => c[0] === 'roundRect');
  assert.equal(fills.length, 2);
  assert.equal(fills[0][3], fills[1][3], '滿格時進度條和底一樣寬');
  const half = fakeCtx();
  drawMeter(half, DEFAULT_METERS.progress, 0.5, 0, 300);
  const [track, fill] = half.calls.filter((c) => c[0] === 'roundRect');
  assert.ok(Math.abs(fill[3] - track[3] / 2) < 1e-9);
  const empty = fakeCtx();
  drawMeter(empty, DEFAULT_METERS.countdown, 1, 0, 300);
  assert.equal(empty.calls.filter((c) => c[0] === 'arc').length, 1, '只有底圈');
  assert.ok(empty.calls.some((c) => c[0] === 'fillText' && c[1] === '0'));
  const mid = fakeCtx();
  drawMeter(mid, DEFAULT_METERS.countdown, 0.4, 3, 300);
  assert.equal(mid.calls.filter((c) => c[0] === 'arc').length, 2);
  assert.ok(mid.calls.some((c) => c[0] === 'fillText' && c[1] === '3'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { autoCurves, matchCurves, percentile } from '../src/lib/colorAuto.ts';
import { curveAt, normalizeCurves } from '../src/lib/colorCurves.ts';
import { histogram } from '../src/lib/scopes.ts';

/** 每個畫素的 RGB 由 fn(i, n) 決定，共 n 個 */
const frame = (n, fn) => {
  const d = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) d.set([...fn(i, n), 255], i * 4);
  return histogram(d);
};
const apply = (curves, id, v) => Math.round(curveAt(curves[id] ?? curves.master, v / 255) * 255);

test('百分位：集中在一個值時就是那個值；空的給頭尾', () => {
  const c = new Uint32Array(256);
  c[100] = 50;
  assert.equal(percentile(c, 0.01), 100);
  assert.equal(percentile(c, 0.99), 100);
  assert.equal(percentile(new Uint32Array(256), 0.1), 0);
  assert.equal(percentile(new Uint32Array(256), 0.9), 255);
});

test('自動對比：灰灰的畫面（只有 80～170）被拉開，暗部更暗、亮部更亮', () => {
  const h = frame(1000, (i, n) => { const v = 80 + Math.round((i / n) * 90); return [v, v, v]; });
  const c = autoCurves(h, 'contrast', { strength: 1 });
  assert.ok(apply(c, 'master', 80) < 25, `暗端 ${apply(c, 'master', 80)}`);
  assert.ok(apply(c, 'master', 170) > 235, `亮端 ${apply(c, 'master', 170)}`);
  assert.equal(c.r, undefined);
});

test('自動色彩：偏藍的畫面，藍色通道被壓低、紅色通道被拉高，三個通道的範圍都拉開', () => {
  const h = frame(1000, (i, n) => { const t = i / n; return [40 + t * 90, 60 + t * 100, 120 + t * 120]; });
  const c = autoCurves(h, 'color', { strength: 1 });
  // 原本最暗處：紅 40、綠 60、藍 120 → 都該變成接近 0
  assert.ok(apply(c, 'r', 40) < 20 && apply(c, 'g', 60) < 20 && apply(c, 'b', 120) < 20);
  // 最亮處都該接近 255
  assert.ok(apply(c, 'r', 130) > 235 && apply(c, 'g', 160) > 235 && apply(c, 'b', 240) > 235);
});

test('已經很標準的畫面（0～255 均勻）自動調色幾乎不改動；強度 0 就是不動', () => {
  const h = frame(1024, (i, n) => { const v = Math.round((i / (n - 1)) * 255); return [v, v, v]; });
  const c = autoCurves(h, 'contrast', { strength: 1 });
  for (const v of [32, 96, 160, 224]) assert.ok(Math.abs(apply(c, 'master', v) - v) < 16, `${v} → ${apply(c, 'master', v)}`);
  const none = autoCurves(frame(500, (i, n) => [80 + (i / n) * 90, 80, 80]), 'color', { strength: 0 });
  assert.equal(normalizeCurves({ r: none.r, g: none.g, b: none.b }), undefined, '強度 0 全是直線');
});

test('色彩匹配：把偏暗偏冷的畫面對到明亮偏暖的參考，平均值靠近參考', () => {
  const src = frame(2000, (i, n) => { const t = i / n; return [30 + t * 80, 40 + t * 90, 80 + t * 100]; });
  const ref = frame(2000, (i, n) => { const t = i / n; return [120 + t * 130, 90 + t * 120, 60 + t * 90]; });
  const c = matchCurves(src, ref);
  const mean = (h, ch) => { let s = 0, n = 0; for (let v = 0; v < 256; v++) { s += v * h[ch][v]; n += h[ch][v]; } return s / n; };
  const mapped = (ch, id) => { let s = 0, n = 0; for (let v = 0; v < 256; v++) { const k = src[ch][v]; s += apply(c, id, v) * k; n += k; } return s / n; };
  for (const [ch, id] of [['r', 'r'], ['g', 'g'], ['b', 'b']]) {
    const before = Math.abs(mean(src, ch) - mean(ref, ch));
    const after = Math.abs(mapped(ch, id) - mean(ref, ch));
    assert.ok(after < before * 0.2, `${ch}：${before.toFixed(1)} → ${after.toFixed(1)}`);
  }
  // 自己對自己：幾乎是直線
  const self = matchCurves(src, src);
  // 只看畫面實際有的亮度範圍（範圍外沒有資料，怎麼對都可以）
  for (const [id, values] of [['r', [50, 70, 90]], ['g', [60, 90, 120]], ['b', [100, 130, 160]]]) for (const v of values) assert.ok(Math.abs(apply(self, id, v) - v) < 14, `${id} ${v} → ${apply(self, id, v)}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustRgb, normalizeHsl } from '../src/lib/colorBands.ts';
import { bakeCurves, gradeLut } from '../src/lib/colorCurves.ts';
import { sampleLut } from '../src/lib/lutCore.ts';

const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= e, `${a} 與 ${b} 差太多`);
const sat = (r, g, b) => { const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); return mx === mn ? 0 : (mx - mn) / (1 - Math.abs(mx + mn - 1)); };

test('整理：超出範圍收斂，全 0 的色帶丟掉，都沒調整回傳 undefined', () => {
  assert.equal(normalizeHsl(undefined), undefined);
  assert.equal(normalizeHsl({ red: { h: 0, s: 0, l: 0 } }), undefined);
  assert.deepEqual(normalizeHsl({ green: { h: 500, s: -500, l: NaN }, nope: { h: 1, s: 1, l: 1 } }), { green: { h: 100, s: -100, l: 0 } });
});

test('只動被選的顏色：綠色加飽和，紅色和灰色不變', () => {
  const bands = { green: { h: 0, s: 80, l: 0 } };
  const green = adjustRgb([0.4, 0.6, 0.4], bands);
  assert.ok(sat(...green) > sat(0.4, 0.6, 0.4) + 0.1);
  assert.deepEqual(adjustRgb([0.8, 0.2, 0.2], bands), [0.8, 0.2, 0.2]);
  assert.deepEqual(adjustRgb([0.5, 0.5, 0.5], bands), [0.5, 0.5, 0.5]);
});

test('色相和明度：藍色往青偏、橘色變亮；灰色完全不動', () => {
  const blue = adjustRgb([0.2, 0.3, 0.9], { blue: { h: -100, s: 0, l: 0 } });
  // 往青（色相變小）偏：綠色成分變多
  assert.ok(blue[1] > 0.3 + 0.05);
  const orange = adjustRgb([0.9, 0.5, 0.1], { orange: { h: 0, s: 0, l: 100 } });
  assert.ok(orange[0] + orange[1] + orange[2] > 0.9 + 0.5 + 0.1 + 0.2);
  assert.deepEqual(adjustRgb([0.3, 0.3, 0.3], { orange: { h: 100, s: 100, l: 100 } }), [0.3, 0.3, 0.3]);
});

test('烘進查表：和直接算一致，也能和曲線一起用', () => {
  const bands = { cyan: { h: 0, s: -100, l: 0 } };
  const lut = bakeCurves({}, undefined, bands);
  const c = [0.2, 0.7, 0.75];
  const direct = adjustRgb(c, bands);
  const baked = sampleLut(lut, c);
  for (let k = 0; k < 3; k++) near(baked[k], direct[k], 0.04);
  // 沒調整的顏色查表後不變
  const red = sampleLut(lut, [0.9, 0.1, 0.1]);
  near(red[0], 0.9, 0.03);
  near(red[1], 0.1, 0.03);
  // gradeLut：只有選色也會烘表；兩者都沒有才回 null
  assert.ok(gradeLut(undefined, undefined, 1, bands));
  assert.equal(gradeLut(undefined, undefined, 1, { cyan: { h: 0, s: 0, l: 0 } }), null);
  const both = sampleLut(gradeLut({ master: [{ x: 0, y: 0 }, { x: 0.5, y: 0.25 }, { x: 1, y: 1 }] }, undefined, 1, bands).lut, [0.5, 0.5, 0.5]);
  near(both[0], 0.25, 0.03);
});

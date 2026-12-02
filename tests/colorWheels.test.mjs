import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWheels, hueDirection, normalizeWheels, zoneWeights } from '../src/lib/colorWheels.ts';
import { bakeCurves, gradeLut } from '../src/lib/colorCurves.ts';
import { sampleLut } from '../src/lib/lutCore.ts';

const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= e, `${a} 與 ${b} 差太多`);

test('整理：色相轉成 0～360、數值收斂，沒調整的丟掉', () => {
  assert.equal(normalizeWheels(undefined), undefined);
  assert.equal(normalizeWheels({ shadows: { hue: 90, amount: 0, lum: 0 } }), undefined);
  assert.deepEqual(normalizeWheels({ mids: { hue: -90, amount: 500, lum: -500 }, nope: { hue: 1, amount: 1, lum: 1 } }), { mids: { hue: 270, amount: 100, lum: -100 } });
});

test('顏色方向：紅色偏紅、青色偏藍綠，亮度不變', () => {
  const red = hueDirection(0);
  assert.ok(red[0] > 0 && red[1] < 0 && red[2] < 0);
  near(red[0] + red[1] + red[2], 0, 1e-9);
  const cyan = hueDirection(180);
  assert.ok(cyan[0] < 0 && cyan[1] > 0 && cyan[2] > 0);
});

test('區域權重：暗處屬於陰影、中間灰屬於中間調、亮處屬於亮部，加起來是 1', () => {
  for (const l of [0, 0.1, 0.3, 0.5, 0.7, 0.95, 1]) {
    const w = zoneWeights(l);
    near(w.shadows + w.mids + w.highs, 1, 1e-9);
  }
  assert.equal(zoneWeights(0).shadows, 1);
  assert.equal(zoneWeights(0.5).mids, 1);
  assert.equal(zoneWeights(1).highs, 1);
});

test('只推陰影：暗部變色、亮部不變；推亮部則相反', () => {
  const shadowsCyan = { shadows: { hue: 180, amount: 100, lum: 0 } };
  const dark = applyWheels([0.1, 0.1, 0.1], shadowsCyan);
  assert.ok(dark[1] > 0.1 && dark[0] < 0.1);
  assert.deepEqual(applyWheels([0.9, 0.9, 0.9], shadowsCyan), [0.9, 0.9, 0.9]);
  const highsOrange = { highs: { hue: 30, amount: 100, lum: 0 } };
  const bright = applyWheels([0.9, 0.9, 0.9], highsOrange);
  assert.ok(bright[0] > bright[2]);
  assert.deepEqual(applyWheels([0.1, 0.1, 0.1], highsOrange), [0.1, 0.1, 0.1]);
});

test('明暗：陰影提亮只讓暗部變亮', () => {
  const lift = { shadows: { hue: 0, amount: 0, lum: 100 } };
  const dark = applyWheels([0.05, 0.05, 0.05], lift);
  assert.ok(dark[0] > 0.2);
  assert.deepEqual(applyWheels([0.8, 0.8, 0.8], lift), [0.8, 0.8, 0.8]);
});

test('烘進查表：和直接算一致；沒有其他調整也會烘；都沒有回 null', () => {
  const wheels = { shadows: { hue: 200, amount: 80, lum: 0 }, highs: { hue: 30, amount: 70, lum: 10 } };
  const lut = bakeCurves({}, undefined, undefined, wheels);
  for (const c of [[0.1, 0.1, 0.12], [0.5, 0.45, 0.4], [0.9, 0.85, 0.8]]) {
    const direct = applyWheels(c, wheels);
    const baked = sampleLut(lut, c);
    for (let k = 0; k < 3; k++) near(baked[k], direct[k], 0.03);
  }
  assert.ok(gradeLut(undefined, undefined, 1, undefined, wheels));
  assert.equal(gradeLut(undefined, undefined, 1, undefined, { mids: { hue: 0, amount: 0, lum: 0 } }), null);
});

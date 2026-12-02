import test from 'node:test';
import assert from 'node:assert/strict';
import { addCurvePoint, bakeCurves, curveAt, gradeLut, hasCurves, moveCurvePoint, normalizeCurve, normalizeCurves, removeCurvePoint } from '../src/lib/colorCurves.ts';
import { sampleLut } from '../src/lib/lutCore.ts';

const S = [{ x: 0, y: 0 }, { x: 0.25, y: 0.15 }, { x: 0.75, y: 0.85 }, { x: 1, y: 1 }];
const near = (a, b, e = 0.012) => assert.ok(Math.abs(a - b) <= e, `${a} 與 ${b} 差太多`);

test('曲線整理：直線視為沒調整，頭尾固定，點太近的丟掉，壞資料忽略', () => {
  assert.equal(normalizeCurve([{ x: 0, y: 0 }, { x: 1, y: 1 }]), undefined);
  assert.equal(normalizeCurve('x'), undefined);
  assert.equal(normalizeCurve([{ x: 0.3, y: 0.3 }]), undefined);
  const c = normalizeCurve([{ x: 0.5, y: 0.7 }, { x: 0.51, y: 0.2 }, { x: 9, y: 2 }, { x: -3, y: -1 }, { x: NaN, y: 0 }]);
  assert.equal(c[0].x, 0);
  assert.equal(c.at(-1).x, 1);
  assert.equal(c.length, 3);
  assert.ok(c.every((p) => p.y >= 0 && p.y <= 1));
  assert.equal(normalizeCurves({}), undefined);
  assert.ok(hasCurves({ r: S }));
  assert.equal(hasCurves({ r: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }), false);
});

test('曲線內插：經過每個控制點，S 曲線壓暗部、提亮部，不衝過頭', () => {
  for (const p of S) near(curveAt(S, p.x), p.y, 1e-9);
  assert.ok(curveAt(S, 0.1) < 0.1);
  assert.ok(curveAt(S, 0.9) > 0.9);
  // 單調：往右不會往下掉
  let prev = -1;
  for (let i = 0; i <= 100; i++) {
    const y = curveAt(S, i / 100);
    assert.ok(y >= prev - 1e-9);
    prev = y;
  }
  // 兩點之間沒有衝出 0～1
  const sharp = [{ x: 0, y: 0 }, { x: 0.1, y: 0.9 }, { x: 1, y: 1 }];
  for (let i = 0; i <= 100; i++) assert.ok(curveAt(sharp, i / 100) <= 1 && curveAt(sharp, i / 100) >= 0);
});

test('烘成查表：只有紅曲線時，只動紅色；亮度曲線三色一起動', () => {
  const lift = [{ x: 0, y: 0 }, { x: 0.5, y: 0.8 }, { x: 1, y: 1 }];
  const red = bakeCurves({ r: lift });
  const [r, g, b] = sampleLut(red, [0.5, 0.5, 0.5]);
  near(r, 0.8);
  near(g, 0.5);
  near(b, 0.5);
  const master = bakeCurves({ master: lift });
  const m = sampleLut(master, [0.5, 0.25, 1]);
  near(m[0], 0.8);
  near(m[1], curveAt(lift, 0.25));
  near(m[2], 1);
  // 沒有曲線的表等於不動
  const same = sampleLut(bakeCurves({}), [0.2, 0.6, 0.9]);
  near(same[0], 0.2);
  near(same[1], 0.6);
  near(same[2], 0.9);
});

test('和匯入的調色檔合成：先調色檔再曲線；強度 0 時只剩曲線', () => {
  // 把紅綠對調的調色檔
  const n = 5;
  const data = new Uint8Array(n * n * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const i = (g * n * n + b * n + r) * 4;
    data[i] = Math.round((g / (n - 1)) * 255);
    data[i + 1] = Math.round((r / (n - 1)) * 255);
    data[i + 2] = Math.round((b / (n - 1)) * 255);
    data[i + 3] = 255;
  }
  const cube = { size: n, data };
  const dark = [{ x: 0, y: 0 }, { x: 0.5, y: 0.25 }, { x: 1, y: 1 }];
  const full = gradeLut({ master: dark }, cube, 1);
  assert.equal(full.amount, 1);
  const out = sampleLut(full.lut, [1, 0, 0]); // 紅 → 調色檔變成綠 → 曲線
  near(out[0], 0, 0.03);
  near(out[1], 1, 0.03);
  const none = sampleLut(gradeLut({ master: dark }, cube, 0).lut, [0.5, 0.5, 0.5]);
  near(none[0], 0.25, 0.02);
  // 沒有曲線：原樣回傳調色檔和強度；兩邊都沒有：null
  assert.deepEqual(gradeLut(undefined, cube, 0.4), { lut: cube, amount: 0.4 });
  assert.equal(gradeLut(undefined, undefined, 1), null);
  // 同樣設定只烘一次
  assert.equal(gradeLut({ r: S }, undefined, 1).lut, gradeLut({ r: S }, undefined, 1).lut);
});

test('編輯點：新增排序、移動不越界、頭尾只能上下、只能刪中間', () => {
  const added = addCurvePoint(undefined, 0.5, 0.7);
  assert.deepEqual(added.map((p) => p.x), [0, 0.5, 1]);
  const moved = moveCurvePoint(added, 1, 5, 0.2);
  assert.ok(moved[1].x < 1);
  const ends = moveCurvePoint(added, 0, 0.4, 0.3);
  assert.equal(ends[0].x, 0);
  assert.equal(ends[0].y, 0.3);
  assert.equal(removeCurvePoint(added, 0), added);
  assert.equal(removeCurvePoint(added, 1).length, 2);
  // 點太多不再新增
  let pts = added;
  for (let i = 1; i <= 20; i++) pts = addCurvePoint(pts, i / 21, 0.5);
  assert.ok(pts.length <= 10);
});

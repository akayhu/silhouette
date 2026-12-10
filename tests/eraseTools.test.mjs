import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../src/lib/eraseTools.ts';

const box = (extra = {}) => ({ id: 'r', x: 0.1, y: 0.1, w: 0.2, h: 0.1, mode: 'blur', ...extra });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} ≠ ${b}`);

test('出現時間：範圍外沒有框，沒設定就整支', () => {
  const r = box({ from: 2, to: 5 });
  assert.equal(lib.regionAt(r, 1), null);
  assert.ok(lib.regionAt(r, 2) && lib.regionAt(r, 5));
  assert.equal(lib.regionAt(r, 5.1), null);
  assert.ok(lib.regionAt(box(), 999));
  assert.equal(lib.activeErase([r, box()], 0).length, 1);
});

test('追蹤路徑：內插，頭尾之外停在端點', () => {
  const r = box({ track: [{ t: 1, x: 0, y: 0 }, { t: 3, x: 0.4, y: 0.2 }] });
  near(lib.regionAt(r, 2).x, 0.2);
  near(lib.regionAt(r, 2).y, 0.1);
  near(lib.regionAt(r, 0).x, 0);
  near(lib.regionAt(r, 9).x, 0.4);
});

test('拖動追蹤中的框，整條路徑一起平移並留在畫面內', () => {
  const moved = lib.moveRegion(box({ track: [{ t: 0, x: 0.7, y: 0.1 }] }), 0.5, 0.1);
  near(moved.x, 0.6);
  near(moved.track[0].x, 0.8);
  near(moved.track[0].y, 0.2);
});

test('大部分已經蓋住才算重複；小框不會擋掉大框', () => {
  const small = box({ w: 0.05, h: 0.05 });
  assert.equal(lib.isCovered(box(), [box({ x: 0.11 })]), true);
  assert.equal(lib.isCovered(small, [box()]), true);
  assert.equal(lib.isCovered(box(), [small]), false);
  assert.equal(lib.addRegions([box()], [box(), box({ x: 0.7 })], () => 'n').length, 2);
});

test('裁掉：從最近的邊、長寬等比例；框在中間就不建議', () => {
  const crop = lib.cropOut({ x: 0.4, y: 0.9, w: 0.2, h: 0.08 });
  near(crop.b, 0.1);
  near(1 - crop.l - crop.r, 1 - crop.t - crop.b);
  near(crop.l, crop.r);
  const corner = lib.cropOut({ x: 0, y: 0.3, w: 0.15, h: 0.1 });
  near(corner.l, 0.15);
  near(corner.r, 0);
  assert.equal(lib.cropOut({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }), null);
  assert.equal(lib.cropOut({ x: 0, y: 0, w: 0.1, h: 0.1 }, { l: 0.2, t: 0, r: 0, b: 0 }), null);
});

test('倒放：時間和路徑鏡射，範圍外的框丟掉', () => {
  const [a] = lib.reverseErase([box({ from: 3, to: 4, track: [{ t: 3, x: 0, y: 0 }, { t: 4, x: 0.5, y: 0 }] })], 2, 8);
  assert.deepEqual([a.from, a.to], [4, 5]);
  assert.deepEqual(a.track.map((p) => [p.t, p.x]), [[4, 0.5], [5, 0]]);
  const [open] = lib.reverseErase([box({ from: 3 })], 2, 8);
  assert.deepEqual([open.from, open.to], [undefined, 5]);
  assert.equal(lib.reverseErase([box({ from: 10 })], 2, 8).length, 0);
});

test('定格只留當下看得到的框，固定位置', () => {
  const out = lib.freezeErase([box({ track: [{ t: 0, x: 0, y: 0 }, { t: 2, x: 0.4, y: 0 }] }), box({ from: 9 })], 1);
  assert.equal(out.length, 1);
  near(out[0].x, 0.2);
  assert.equal(out[0].track, undefined);
});

test('比對位置換成框的左上角', () => {
  assert.deepEqual(lib.trackPoints([{ x: 96, y: 54 }], [1], 192, 108, 0.2, 0.2), [{ t: 1, x: 0.4, y: 0.4 }]);
});

test('常用位置讀回，壞資料略過', () => {
  assert.deepEqual(lib.parsePresets('壞'), []);
  assert.equal(lib.parsePresets(JSON.stringify([{ name: 'a', regions: [box()] }, { name: 'b', regions: [{ x: 9 }] }, {}])).length, 1);
});

test('位置名稱', () => {
  assert.equal(lib.placeName({ x: 0, y: 0, w: 0.1, h: 0.1 }), '左上');
  assert.equal(lib.placeName({ x: 0.1, y: 0.85, w: 0.8, h: 0.1 }), '下方');
});

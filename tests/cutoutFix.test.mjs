import test from 'node:test';
import assert from 'node:assert/strict';
import { addPoint, dropLastStroke, MAX_POINTS, normalizeFix } from '../src/lib/cutoutFix.ts';
import { cleanData } from '../src/lib/projectFileCore.ts';

test('筆劃數值收斂、空的丟掉', () => {
  assert.equal(normalizeFix(undefined), undefined);
  assert.equal(normalizeFix({ keep: [], erase: [] }), undefined);
  const fix = normalizeFix({ keep: [{ size: 9, pts: [[-1, 2], [0.5, 0.5], [NaN, 0]] }], erase: [{ size: 0, pts: [] }, 'x'] });
  assert.deepEqual(fix, { keep: [{ size: 0.25, pts: [[0, 1], [0.5, 0.5]] }], erase: [] });
});

test('太近的點不記，點數有上限', () => {
  const pts = [];
  assert.equal(addPoint(pts, [0.5, 0.5]), true);
  assert.equal(addPoint(pts, [0.5005, 0.5]), false);
  assert.equal(addPoint(pts, [0.6, 0.5]), true);
  for (let i = 0; i < MAX_POINTS + 50; i++) addPoint(pts, [(i % 100) / 100, Math.floor(i / 100) / 20]);
  assert.ok(pts.length <= MAX_POINTS);
});

test('收掉最後畫的一筆（兩種筆劃一起比時間）', () => {
  const s = (at) => ({ size: 0.05, pts: [[0.1, 0.1]], at });
  const fix = { keep: [s(1), s(5)], erase: [s(3)] };
  const one = dropLastStroke(fix);
  assert.deepEqual(one.keep.map((x) => x.at), [1]);
  assert.deepEqual(one.erase.map((x) => x.at), [3]);
  const two = dropLastStroke(one);
  assert.deepEqual(two.erase, []);
  assert.deepEqual(dropLastStroke({ keep: [], erase: [] }), { keep: [], erase: [] });
});

test('專案檔裡的筆劃會被清理', () => {
  const base = { aspect: '9:16', media: [], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 1 };
  const out = cleanData({ ...base, clips: [{ id: 'a', mediaId: 'm', cutoutFix: { keep: [{ size: 99, pts: [[2, 2]] }], erase: [] } }, { id: 'b', mediaId: 'm', cutoutFix: 'bad' }] });
  assert.deepEqual(out.clips[0].cutoutFix.keep[0], { size: 0.25, pts: [[1, 1]] });
  assert.equal(out.clips[1].cutoutFix, undefined);
});

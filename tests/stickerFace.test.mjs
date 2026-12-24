import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FACE_OPTS, faceCounts, faceList, faceOver, faceSeries, faceWarnings, faceWidthRatio, isFace, removeFaces, replaceFaces } from '../src/lib/stickerFace.ts';

const st = (id, stickerId, start, extra = {}) => ({ id, stickerId, start, end: start + 3, x: 0.5, y: 0.4, scale: 1, rotation: 0, opacity: 1, animation: 'pop', ...extra });

test('加之前的設定轉成貼紙欄位：預設位置不覆寫 x、y', () => {
  const d = faceOver(DEFAULT_FACE_OPTS, 2);
  assert.deepEqual(d, { end: 5, scale: 1, animation: 'pop', hue: 0 });
  const o = faceOver({ size: 'L', length: 5, pos: 'bottom', anim: 'bounce', tone: 'blue' }, 1);
  assert.deepEqual(o, { end: 6, scale: 1.5, animation: 'bounce', hue: 170, x: 0.5, y: 0.8 });
  assert.equal(faceOver({ ...DEFAULT_FACE_OPTS, length: 99 }, 0).end, 10);
  assert.equal(faceOver({ ...DEFAULT_FACE_OPTS, length: NaN }, 0).end, 3);
  assert.equal(faceOver({ ...DEFAULT_FACE_OPTS, size: 'S', pos: 'left' }, 0).x, 0.2);
});

test('一排表情：間隔、張數上限、左右錯開、超出影片尾端不放', () => {
  assert.deepEqual(faceSeries(3, { at: 2, gap: 1, total: 30 }), [{ start: 2, dx: -0.15 }, { start: 3, dx: 0 }, { start: 4, dx: 0.15 }]);
  assert.equal(faceSeries(99, { at: 0, gap: 1, total: 0 }).length, 10);
  assert.equal(faceSeries(5, { at: 8, gap: 1, total: 10 }).length, 2);
  assert.equal(faceSeries(2, { at: 0, gap: 0.01, total: 10 })[1].start, 0.3);
});

test('只算表情：圖形、特效、上傳圖片不算', () => {
  const list = [st('a', 'face-smile', 5), st('b', 'face-wow', 1), st('c', 'badge-new', 2), st('d', 'face-smile', 3, { effect: { kind: 'flash' } }), st('e', 'face-cry', 4, { mediaId: 'm' }), st('f', 'face-smile', 9, { shape: { kind: 'circle' } })];
  assert.deepEqual(faceList(list).map((s) => s.id), ['b', 'a']);
  assert.deepEqual(faceCounts(list), { 'face-wow': 1, 'face-smile': 1 });
  assert.equal(isFace(list[2]), false);
});

test('用量提醒：同款太多、短時間擠太多', () => {
  const name = (id) => id;
  assert.deepEqual(faceWarnings([st('a', 'face-smile', 0), st('b', 'face-wow', 20)], name), []);
  const four = [0, 10, 20, 30].map((t, i) => st('s' + i, 'face-smile', t));
  assert.deepEqual(faceWarnings(four, name), ['「face-smile」用了 4 次，看起來會重複']);
  const crowd = [0, 1, 2, 3].map((t, i) => st('c' + i, ['face-smile', 'face-wow', 'face-cry', 'face-love'][i], t));
  assert.equal(faceWarnings(crowd, name).length, 1);
  assert.match(faceWarnings(crowd, name)[0], /擠了 4 個/);
  const spread = [0, 6, 12, 18].map((t, i) => st('d' + i, ['face-smile', 'face-wow', 'face-cry', 'face-love'][i], t));
  assert.deepEqual(faceWarnings(spread, name), []);
});

test('批次換款與刪除：只動勾選的表情', () => {
  const list = [st('a', 'face-smile', 0), st('b', 'face-wow', 1), st('c', 'badge-new', 2)];
  const r = replaceFaces(list, new Set(['a', 'c']), 'face-love');
  assert.equal(r.changed, 1);
  assert.deepEqual(r.stickers.map((s) => s.stickerId), ['face-love', 'face-wow', 'badge-new']);
  assert.equal(replaceFaces(list, new Set(['a']), 'face-smile').stickers, list);
  const d = removeFaces(list, new Set(['b', 'c']));
  assert.deepEqual([d.removed, d.stickers.map((s) => s.id)], [1, ['a', 'c']]);
  assert.equal(removeFaces(list, new Set(['c'])).stickers, list);
});

test('預覽寬度比例：短邊的 30%', () => {
  assert.equal(faceWidthRatio(1, 1080, 1920), 0.3);
  assert.ok(Math.abs(faceWidthRatio(1, 1920, 1080) - 0.16875) < 1e-9);
  assert.ok(Math.abs(faceWidthRatio(1.5, 1000, 1000) - 0.45) < 1e-9);
});

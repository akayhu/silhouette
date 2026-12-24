import test from 'node:test';
import assert from 'node:assert/strict';
import { ARROW_DIRS, isArrowId, pointerPlacement } from '../src/lib/stickerPointer.ts';
import { faceList, replaceFaces } from '../src/lib/stickerFace.ts';

test('箭頭 id 判斷', () => {
  assert.equal(isArrowId('arrow-right'), true);
  assert.equal(isArrowId('arrow-curve'), true);
  assert.equal(isArrowId('circle-mark'), false);
  assert.equal(ARROW_DIRS.length, 8);
});

test('非箭頭直接放在目標上並限制在畫面內', () => {
  assert.deepEqual(pointerPlacement('circle-mark', 0.4, 0.6, 1, 1080, 1920), { stickerId: 'circle-mark', x: 0.4, y: 0.6 });
  assert.deepEqual(pointerPlacement('exclaim', 1.5, -1, 1, 1080, 1920), { stickerId: 'exclaim', x: 0.97, y: 0.03 });
});

test('箭頭挑放得下的方向：目標在畫面中間偏左，橫向優先；在右邊緣改朝左', () => {
  const a = pointerPlacement('arrow-down', 0.5, 0.5, 1, 1920, 1080);
  assert.equal(a.stickerId, 'arrow-right');
  assert.ok(a.x < 0.5 && a.y === 0.5);
  const b = pointerPlacement('arrow-right', 0.97, 0.5, 1, 1920, 1080);
  assert.equal(b.stickerId, 'arrow-right');
  assert.ok(b.x < 0.97);
});

test('目標在左上角：箭頭放在右下並指向左上', () => {
  const p = pointerPlacement('arrow-right', 0.04, 0.05, 1, 1080, 1920);
  assert.ok(['arrow-upleft', 'arrow-left', 'arrow-up'].includes(p.stickerId));
  assert.ok(p.x >= 0.03 && p.y >= 0.03);
  const q = pointerPlacement('arrow-right', 0.04, 0.05, 1, 1080, 1920);
  assert.deepEqual(p, q);
});

test('箭頭尖端貼著目標：中心與目標的距離約等於半個箭頭加間隙', () => {
  const p = pointerPlacement('arrow-right', 0.5, 0.5, 1, 1000, 1000);
  assert.equal(p.stickerId, 'arrow-right');
  assert.ok(Math.abs(0.5 - p.x - (0.15 + 0.02)) < 0.002, String(p.x));
});

test('指示類用函式判斷：沒有共同前綴也能整理清單與換款', () => {
  const st = (id, sid, start) => ({ id, stickerId: sid, start, end: start + 3, x: 0.5, y: 0.4, scale: 1, rotation: 0, opacity: 1, animation: 'pop' });
  const isPointer = (id) => ['arrow-right', 'circle-mark', 'exclaim'].includes(id);
  const list = [st('a', 'circle-mark', 4), st('b', 'face-smile', 1), st('c', 'arrow-right', 2)];
  assert.deepEqual(faceList(list, isPointer).map((s) => s.id), ['c', 'a']);
  const r = replaceFaces(list, new Set(['a', 'b']), 'exclaim', isPointer);
  assert.deepEqual(r.stickers.map((s) => s.stickerId), ['exclaim', 'face-smile', 'arrow-right']);
});

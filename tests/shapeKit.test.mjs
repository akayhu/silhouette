import test from 'node:test';
import assert from 'node:assert/strict';
import { applyShapeOpts, DEFAULT_SHAPE_OPTS, layoutPoints, makeMyShape, parseMyShapes, recolorShapes, removeShapes, reshape, shapeItemOver, shapeList, shapeWarnings } from '../src/lib/shapeKit.ts';
import { canToggleFill, isFilled, newShape, SHAPES } from '../src/lib/shapes.ts';

const item = (id, kind, start, extra = {}) => ({ id, stickerId: `shape:${kind}`, shape: newShape(kind), start, end: start + 3, x: 0.5, y: 0.45, scale: 1.4, rotation: 0, opacity: 1, animation: 'none', ...extra });

test('圖形共 16 種，新增的都能選填滿、預設值合理', () => {
  assert.equal(SHAPES.length, 16);
  assert.equal(new Set(SHAPES.map((s) => s.kind)).size, 16);
  for (const k of ['roundrect', 'diamond', 'hexagon', 'bubble']) assert.equal(canToggleFill(k), true, k);
  for (const k of ['dashed', 'double', 'cross', 'bracket']) assert.equal(canToggleFill(k), false, k);
  assert.equal(isFilled(newShape('diamond')), true);
  assert.equal(isFilled(newShape('bubble')), true);
  assert.equal(isFilled(newShape('hexagon')), false);
  assert.equal(isFilled(newShape('roundrect')), false);
});

test('設定套到圖形：配色、漸層、填滿、粗細限制', () => {
  const base = newShape('circle');
  assert.equal(applyShapeOpts(base, DEFAULT_SHAPE_OPTS).color, base.color);
  const y = applyShapeOpts(base, { ...DEFAULT_SHAPE_OPTS, palette: 'yellow', fill: 'filled', thickness: 99 });
  assert.deepEqual([y.color, y.filled, y.thickness], ['#ffe600', true, 20]);
  const g = applyShapeOpts(base, { ...DEFAULT_SHAPE_OPTS, palette: 'sunset' });
  assert.deepEqual([g.color, g.color2, g.angle], ['#ff9f1c', '#ff3b6b', 0]);
  const back = applyShapeOpts(g, { ...DEFAULT_SHAPE_OPTS, palette: 'red', fill: 'outline' });
  assert.deepEqual([back.color2, back.filled], [undefined, false]);
  assert.equal(applyShapeOpts(base, { ...DEFAULT_SHAPE_OPTS, thickness: NaN }).thickness, 2);
});

test('加入時的貼紙欄位：位置、大小、時長、動畫，色塊半透明', () => {
  assert.deepEqual(shapeItemOver('circle', DEFAULT_SHAPE_OPTS, 2), { start: 2, end: 5, x: 0.5, y: 0.45, scale: 1.4, opacity: 1, animation: 'none' });
  assert.deepEqual(shapeItemOver('block', { ...DEFAULT_SHAPE_OPTS, size: 'L', pos: 'bottom', length: 99, anim: 'pop' }, 0), { start: 0, end: 10, x: 0.5, y: 0.8, scale: 2, opacity: 0.85, animation: 'pop' });
});

test('一次放多個：橫排、直排、環狀、張數限制', () => {
  const row = layoutPoints(3, 'row', 0.5, 0.45);
  assert.deepEqual(row, [{ x: 0.2, y: 0.45 }, { x: 0.5, y: 0.45 }, { x: 0.8, y: 0.45 }]);
  assert.deepEqual(layoutPoints(2, 'col', 0.3, 0.5), [{ x: 0.3, y: 0.2 }, { x: 0.3, y: 0.8 }]);
  assert.equal(layoutPoints(99, 'row', 0.5, 0.5).length, 10);
  assert.equal(layoutPoints(1, 'row', 0.5, 0.5).length, 2);
  const ring = layoutPoints(4, 'ring', 0.5, 0.5, 1);
  assert.deepEqual(ring[0], { x: 0.5, y: 0.28 });
  assert.deepEqual(ring[1], { x: 0.72, y: 0.5 });
  const wide = layoutPoints(4, 'ring', 0.5, 0.5, 16 / 9);
  assert.ok(wide[1].x - 0.5 < 0.22 && Math.abs(wide[0].y - 0.5 + 0.22) < 1e-9);
  const tall = layoutPoints(4, 'ring', 0.5, 0.5, 9 / 16);
  assert.ok(0.5 - tall[0].y < 0.22 && Math.abs(tall[1].x - 0.72) < 1e-9);
});

test('我的圖形樣式：只存圖形、名稱長度、壞資料容錯', () => {
  const my = makeMyShape(item('a', 'star', 1, { scale: 2 }), '  我的星星標記很長很長很長很長 ', 'm1');
  assert.deepEqual([my.name, my.shape.kind, my.scale, my.length], ['我的星星標記很長很長很長', 'star', 2, 3]);
  assert.equal(makeMyShape({ start: 0, end: 1, scale: 1 }, 'x', 'm'), null);
  assert.deepEqual(parseMyShapes(JSON.stringify([my, { id: 'x', name: 'y', shape: { kind: 'bad' } }, 3])).map((m) => m.id), ['m1']);
  assert.deepEqual(parseMyShapes('壞'), []);
});

test('清單、提醒、換色、換形狀、刪除', () => {
  const list = [item('a', 'arrow', 5), item('b', 'circle', 1), { id: 'c', stickerId: 'face-smile', start: 2, end: 5, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, animation: 'pop' }];
  assert.deepEqual(shapeList(list).map((s) => s.id), ['b', 'a']);
  const four = [0, 10, 20, 30].map((t, i) => item('s' + i, 'star', t));
  assert.deepEqual(shapeWarnings(four, (k) => k), ['「star」用了 4 次，看起來會重複']);
  const crowd = [0, 1, 2, 3].map((t, i) => item('c' + i, ['arrow', 'circle', 'rect', 'star'][i], t));
  assert.match(shapeWarnings(crowd, (k) => k)[0], /擠了 4 個以上圖形/);
  const rc = recolorShapes(list, new Set(['a', 'c']), 'blue');
  assert.equal(rc.changed, 1);
  assert.equal(rc.stickers.find((s) => s.id === 'a').shape.color, '#2f7bff');
  assert.equal(recolorShapes(rc.stickers, new Set(['a']), 'blue').stickers, rc.stickers);
  const rs = reshape(list, new Set(['a', 'c']), 'hexagon', () => 0.87);
  assert.equal(rs.changed, 1);
  const moved = rs.stickers.find((s) => s.id === 'a');
  assert.deepEqual([moved.stickerId, moved.shape.kind, moved.shape.ratio, moved.shape.color], ['shape:hexagon', 'hexagon', 0.87, '#ff3b30']);
  const rm = removeShapes(list, new Set(['a', 'c']));
  assert.deepEqual([rm.removed, rm.stickers.map((s) => s.id)], [1, ['b', 'c']]);
  assert.equal(removeShapes(list, new Set(['c'])).stickers, list);
});

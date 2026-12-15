import test from 'node:test';
import assert from 'node:assert/strict';
import { alignStickers, besideFace, fitToCaptions, gifFrameIndex, lookFilter, moveLayer, sameLength, snapSticker, snapValue } from '../src/lib/stickerExtra.ts';

test('GIF 逐格：依每格秒數換格、播完循環', () => {
  const d = [0.1, 0.2, 0.1];
  assert.equal(gifFrameIndex(d, 0), 0);
  assert.equal(gifFrameIndex(d, 0.15), 1);
  assert.equal(gifFrameIndex(d, 0.35), 2);
  assert.equal(gifFrameIndex(d, 0.45), 0);
  assert.equal(gifFrameIndex([], 5), 0);
});

test('疊放順序：置頂、置底、上下一層（跳過特效）', () => {
  const L = [{ id: 'a' }, { id: 'fx', effect: {} }, { id: 'b' }, { id: 'c' }];
  const ids = (l) => l.map((s) => s.id).join();
  assert.equal(ids(moveLayer(L, 'a', 'front')), 'fx,b,c,a');
  assert.equal(ids(moveLayer(L, 'c', 'back')), 'c,a,fx,b');
  assert.equal(ids(moveLayer(L, 'a', 'up')), 'fx,b,a,c');
  assert.equal(ids(moveLayer(L, 'c', 'down')), 'a,fx,c,b');
  assert.equal(moveLayer(L, 'c', 'front'), L);
  assert.equal(moveLayer(L, 'zz', 'up'), L);
});

test('拖曳吸附：中線、三分線、其他貼紙', () => {
  assert.deepEqual(snapValue(0.505, [0.5]), { v: 0.5, guide: 0.5 });
  assert.equal(snapValue(0.55, [0.5]).guide, null);
  const r = snapSticker(0.34, 0.7, [{ x: 0.1, y: 0.705 }]);
  assert.equal(r.x, 1 / 3);
  assert.equal(r.y, 0.705);
  assert.equal(r.guideX, 1 / 3);
});

test('對齊與等距', () => {
  const L = [{ id: 'a', x: 0.2, y: 0.3 }, { id: 'b', x: 0.5, y: 0.6 }, { id: 'c', x: 0.9, y: 0.4 }, { id: 'z', x: 0.1, y: 0.1 }];
  const sel = new Set(['a', 'b', 'c']);
  assert.deepEqual(alignStickers(L, sel, 'left').map((s) => s.x), [0.2, 0.2, 0.2, 0.1]);
  assert.deepEqual(alignStickers(L, sel, 'cx').map((s) => s.x), [0.55, 0.55, 0.55, 0.1]);
  assert.deepEqual(alignStickers(L, sel, 'bottom').map((s) => s.y), [0.6, 0.6, 0.6, 0.1]);
  assert.deepEqual(alignStickers(L, sel, 'distH').map((s) => s.x), [0.2, 0.55, 0.9, 0.1]);
  assert.equal(alignStickers(L, new Set(['a']), 'left'), L);
  assert.equal(alignStickers(L, new Set(['a', 'b']), 'distH'), L);
});

test('同樣長度與對齊字幕', () => {
  const L = [{ id: 'a', start: 1, end: 4 }, { id: 'b', start: 6.2, end: 7 }, { id: 'c', start: 20, end: 21 }, { id: 'd', start: 0, end: 1 }];
  assert.deepEqual(sameLength(L, new Set(['a', 'b']), 2).map((s) => s.end), [3, 8.2, 21, 1]);
  const caps = [{ start: 0.8, end: 3 }, { start: 6.5, end: 9 }];
  const r = fitToCaptions(L, new Set(['a', 'b', 'c']), caps);
  assert.equal(r.fitted, 2);
  assert.deepEqual([r.list[0].start, r.list[0].end, r.list[1].start, r.list[1].end], [0.8, 3, 6.5, 9]);
  assert.deepEqual(r.list[2], L[2]);
});

test('貼到臉旁：右邊優先，放不下放左邊', () => {
  const a = besideFace({ x: 0.3, y: 0.3, w: 0.2, h: 0.25 });
  assert.ok(a.x > 0.5 && a.y > 0.3 && a.y < 0.55);
  const b = besideFace({ x: 0.75, y: 0.3, w: 0.2, h: 0.25 });
  assert.ok(b.x < 0.75);
});

test('外觀濾鏡字串', () => {
  assert.equal(lookFilter({}), '');
  assert.equal(lookFilter({ hue: 90 }), 'hue-rotate(90deg)');
  assert.match(lookFilter({ outline: 2 }), /drop-shadow\(2px 0px 0 #fff\)/);
  assert.match(lookFilter({ shadow: true }, 2), /drop-shadow\(0 8px 12px/);
  assert.ok(!lookFilter({ outline: 0 }));
});

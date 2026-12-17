import test from 'node:test';
import assert from 'node:assert/strict';
import { anchoredScroll, clampZoom, laneHeight, neighborMarker, parsePrefs, scrollForFrac, viewportFrac, zoomForSpan, blockHeight } from '../src/lib/timelineView.ts';

test('滾輪縮放：游標下的時間點縮放前後位置不變', () => {
  const pad = 24, cursor = 300, old = 60, next = 120, sl = 500;
  const t = (sl + cursor - pad) / old;
  const sl2 = anchoredScroll(sl, cursor, old, next, pad);
  assert.ok(Math.abs((sl2 + cursor - pad) / next - t) < 1e-9);
  assert.ok(anchoredScroll(0, 400, 60, 8, 24) >= 0); // 不會捲成負的
  assert.equal(anchoredScroll(0, 24, 60, 8, 24), 0);
});

test('縮放：範圍夾住、指定秒數填滿視窗', () => {
  assert.equal(clampZoom(1), 8);
  assert.equal(clampZoom(9999), 400);
  assert.equal(zoomForSpan(1224, 10, 24), 115.2);
  assert.equal(zoomForSpan(1224, 100000, 24), 8);
});

test('音訊軌高度與方塊高度', () => {
  assert.deepEqual(['small', 'normal', 'large'].map(laneHeight), [28, 40, 64]);
  assert.equal(laneHeight('weird'), 40);
  assert.equal(blockHeight(40), 34);
});

test('上一個／下一個標記', () => {
  const m = [{ id: 'b', time: 10 }, { id: 'a', time: 2 }, { id: 'c', time: 20 }];
  assert.equal(neighborMarker(m, 5, 'next').id, 'b');
  assert.equal(neighborMarker(m, 5, 'prev').id, 'a');
  assert.equal(neighborMarker(m, 10, 'next').id, 'c'); // 正站在標記上時跳到下一個
  assert.equal(neighborMarker(m, 10, 'prev').id, 'a');
  assert.equal(neighborMarker(m, 25, 'next'), null);
  assert.equal(neighborMarker(m, 1, 'prev'), null);
  assert.equal(neighborMarker([], 0, 'next'), null);
});

test('縮圖導覽列：可視範圍與點擊位置', () => {
  assert.deepEqual(viewportFrac(0, 500, 2000), { left: 0, width: 0.25 });
  const v = viewportFrac(1900, 500, 2000);
  assert.ok(v.left + v.width <= 1 + 1e-9);
  assert.equal(viewportFrac(0, 10, 100000).width, 0.02);
  assert.equal(scrollForFrac(0.5, 500, 2000), 750);
  assert.equal(scrollForFrac(0, 500, 2000), 0);
  assert.equal(scrollForFrac(1, 500, 2000), 1500);
  assert.equal(scrollForFrac(0.5, 3000, 2000), 0);
});

test('記住偏好：壞資料回預設、值夾在範圍內', () => {
  assert.deepEqual(parsePrefs(null), { zoom: 60, size: 'normal', collapsed: [] });
  assert.deepEqual(parsePrefs('{壞掉'), { zoom: 60, size: 'normal', collapsed: [] });
  assert.deepEqual(parsePrefs('{"zoom":9999,"size":"large","collapsed":["music",3]}'), { zoom: 400, size: 'large', collapsed: ['music'] });
  assert.equal(parsePrefs('{"zoom":"a","size":"huge"}').size, 'normal');
});

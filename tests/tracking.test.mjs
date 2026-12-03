import test from 'node:test';
import assert from 'node:assert/strict';
import { canvasToSource, matchTemplate, normalizeTrack, sourceToCanvas, trackedAt } from '../src/lib/tracking.ts';

const W = 120;
const H = 80;
/** 一張有雜訊背景、中間有一塊亮方塊的灰階畫面；方塊中心在 (cx, cy) */
function frame(cx, cy, { visible = true } = {}) {
  const f = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = 40 + ((x * 7 + y * 13) % 23);
  if (visible) {
    for (let y = cy - 6; y <= cy + 6; y++)
      for (let x = cx - 6; x <= cx + 6; x++) if (x >= 0 && y >= 0 && x < W && y < H) f[y * W + x] = 200 + ((x + y) % 5) * 8;
  }
  return f;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('追蹤一個勻速移動的方塊：每一格都在 1 像素以內', () => {
  const frames = Array.from({ length: 20 }, (_, i) => frame(30 + i * 3, 40 + Math.round(i * 0.5)));
  const r = matchTemplate(frames, W, H, { x: 30, y: 40 }, { half: 8, radius: 8 });
  assert.equal(r.lostAt, null);
  assert.equal(r.positions.length, 20);
  r.positions.forEach((p, i) => assert.ok(dist(p, { x: 30 + i * 3, y: 40 + Math.round(i * 0.5) }) <= 1.5, `第 ${i} 格偏了 ${dist(p, { x: 30 + i * 3, y: 40 + Math.round(i * 0.5) })}`));
});

test('物體消失就判定跟丟，之後位置停在最後一個好位置', () => {
  const frames = [frame(40, 40), frame(43, 40), frame(46, 40), frame(0, 0, { visible: false }), frame(0, 0, { visible: false })];
  const r = matchTemplate(frames, W, H, { x: 40, y: 40 }, { half: 8, radius: 8 });
  assert.equal(r.lostAt, 3);
  assert.ok(dist(r.positions[2], { x: 46, y: 40 }) <= 1.5);
  assert.deepEqual(r.positions[3], r.positions[2]);
  assert.deepEqual(r.positions[4], r.positions[2]);
});

test('移動比搜尋範圍還快也會跟丟，不會亂跳到別的地方', () => {
  const frames = [frame(30, 40), frame(80, 40)];
  const r = matchTemplate(frames, W, H, { x: 30, y: 40 }, { half: 8, radius: 6 });
  assert.equal(r.lostAt, 1);
  assert.deepEqual(r.positions[1], r.positions[0]);
});

test('接近畫面邊緣：樣板會被夾在畫面內，不會讀到畫面外', () => {
  const frames = Array.from({ length: 6 }, (_, i) => frame(12 + i * 2, 12));
  const r = matchTemplate(frames, W, H, { x: 4, y: 4 }, { half: 8, radius: 6 });
  r.positions.forEach((p) => assert.ok(p.x >= 8 && p.y >= 8 && p.x <= W - 9 && p.y <= H - 9));
});

test('追蹤結果的內插：範圍外停在頭尾，中間是直線；點太少沒有結果', () => {
  const track = { origin: { x: 0.5, y: 0.5 }, points: [{ t: 1, x: 0.2, y: 0.4 }, { t: 3, x: 0.6, y: 0.8 }] };
  assert.deepEqual(trackedAt(track, 0), { x: 0.2, y: 0.4 });
  assert.deepEqual(trackedAt(track, 9), { x: 0.6, y: 0.8 });
  const mid = trackedAt(track, 2);
  assert.ok(Math.abs(mid.x - 0.4) < 1e-9 && Math.abs(mid.y - 0.6) < 1e-9);
  assert.equal(trackedAt(undefined, 1), null);
  assert.equal(trackedAt({ origin: { x: 0, y: 0 }, points: [{ t: 0, x: 0, y: 0 }] }, 1), null);
});

test('整理：壞資料丟掉、排序、收斂到 0～1', () => {
  assert.equal(normalizeTrack(undefined), undefined);
  assert.equal(normalizeTrack({ origin: { x: 0.5, y: 0.5 }, points: [{ t: 0, x: 0, y: 0 }] }), undefined);
  const t = normalizeTrack({ origin: { x: 9, y: -1 }, points: [{ t: 2, x: 5, y: -5 }, { t: 1, x: 0.5, y: 0.5 }, { t: NaN, x: 0, y: 0 }], lostAt: 1.5 });
  assert.deepEqual(t.origin, { x: 1, y: 0 });
  assert.deepEqual(t.points.map((p) => [p.t, p.x, p.y]), [[1, 0.5, 0.5], [2, 1, 0]]);
  assert.equal(t.lostAt, 1.5);
});

test('座標互換：畫布和原始畫面來回轉會回到原位（含旋轉、翻轉、裁切）', () => {
  const placements = [
    { cx: 540, cy: 960, dw: 1080, dh: 1920, rotation: 0 },
    { cx: 600, cy: 900, dw: 800, dh: 450, rotation: 25, flipX: true },
    { cx: 500, cy: 1000, dw: 700, dh: 500, rotation: -40, flipY: true, crop: { l: 0.1, t: 0.2, r: 0.05, b: 0.1 } },
  ];
  for (const p of placements) {
    for (const [u, v] of [[0.5, 0.5], [0.3, 0.7], [0.8, 0.4]]) {
      const c = sourceToCanvas(p, u, v);
      const back = canvasToSource(p, c.x, c.y);
      assert.ok(Math.abs(back.u - u) < 1e-9 && Math.abs(back.v - v) < 1e-9, JSON.stringify([p, u, v, back]));
    }
  }
  // 沒旋轉：畫面正中央就是畫布中心
  const c = sourceToCanvas({ cx: 540, cy: 960, dw: 1080, dh: 1920, rotation: 0 }, 0.5, 0.5);
  assert.ok(Math.abs(c.x - 540) < 1e-9 && Math.abs(c.y - 960) < 1e-9);
  // 翻轉：畫面左邊的點會出現在畫布右邊
  assert.ok(sourceToCanvas({ cx: 100, cy: 100, dw: 200, dh: 200, rotation: 0, flipX: true }, 0.1, 0.5).x > 100);
});

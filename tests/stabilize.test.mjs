import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStab, estimateShift, smooth, stabAt } from '../src/lib/stabilizeCore.ts';
import { cleanData } from '../src/lib/projectFileCore.ts';

const W = 128;
const H = 72;
/** 平滑的偽隨機紋理（多個正弦疊加），可以在任意小數位置取值，用來做「已知位移」的測試畫面 */
const texture = (x, y) => 128 + 40 * Math.sin(x * 0.31 + y * 0.17) + 35 * Math.sin(x * 0.07 - y * 0.23 + 1) + 25 * Math.sin(x * 0.13 + y * 0.41 + 2) + 15 * Math.sin(x * 0.53 - y * 0.29);
const frame = (ox, oy) => Uint8Array.from({ length: W * H }, (_, i) => Math.round(Math.max(0, Math.min(255, texture((i % W) - ox, Math.floor(i / W) - oy)))));

test('估出已知的位移（整數和小數）', () => {
  const base = frame(0, 0);
  for (const [dx, dy] of [[3, -2], [-5, 4], [0, 0], [1.5, -0.5]]) {
    const s = estimateShift(base, frame(dx, dy), W, H);
    assert.ok(Math.abs(s.dx - dx) < 0.35 && Math.abs(s.dy - dy) < 0.35, `${dx},${dy} → ${s.dx.toFixed(2)},${s.dy.toFixed(2)}`);
  }
});

test('沒有紋理（純色）的畫面不亂猜', () => {
  const flat = new Uint8Array(W * H).fill(120);
  assert.deepEqual(estimateShift(flat, flat, W, H), { dx: 0, dy: 0 });
});

test('平滑：步階變成緩坡，常數不變', () => {
  assert.deepEqual(smooth([5, 5, 5, 5], 2).map((v) => Math.round(v * 1000) / 1000), [5, 5, 5, 5]);
  const out = smooth([0, 0, 0, 0, 10, 10, 10, 10], 1.5);
  assert.ok(out[3] > 0.5 && out[3] < 5 && out[4] > 5 && out[4] < 9.5);
});

test('抖動被壓平：補償後的路徑比原本平穩，緩慢的平移保留', () => {
  const n = 150;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
  // 每格持續向右 0.2 像素（運鏡），加上隨機抖動
  const motions = Array.from({ length: n }, () => ({ dx: 0.2 + rnd() * 2, dy: rnd() * 2 }));
  const stab = buildStab(motions, 128, 72, 15, 2, 'm', 0);
  let path = 0;
  const raw = [];
  const fixed = [];
  motions.forEach((m, i) => {
    path += m.dx;
    raw.push(path);
    fixed.push(path + stab.dx[i] * 128);
  });
  const roughness = (a) => a.slice(1).reduce((s, v, i) => s + Math.abs(v - a[i] - 0.2), 0) / (a.length - 1);
  assert.ok(roughness(fixed) < roughness(raw) * 0.5, `${roughness(fixed).toFixed(3)} vs ${roughness(raw).toFixed(3)}`);
  assert.ok(Math.abs(fixed[n - 1] - raw[n - 1]) < 8, '整段運鏡沒有被抵消');
  assert.ok(stab.zoom > 1 && stab.zoom <= 1.17);
  assert.ok(stab.dx.every((v) => Math.abs(v) <= 0.08));
});

test('依素材時間取補償；素材對不上就不套用', () => {
  const stab = { mediaId: 'a', from: 10, fps: 10, level: 2, zoom: 1.1, dx: [0, 0.1, 0.2], dy: [0, 0, 0] };
  assert.equal(stabAt(stab, 'b', 10), null);
  assert.equal(stabAt(undefined, 'a', 10), null);
  assert.ok(Math.abs(stabAt(stab, 'a', 10.05).dx - 0.05) < 1e-9);
  assert.equal(stabAt(stab, 'a', 0).dx, 0);
  assert.equal(stabAt(stab, 'a', 99).dx, 0.2);
  assert.equal(stabAt({ ...stab, dx: [NaN, 0, 0] }, 'a', 10), null);
  assert.equal(stabAt({ ...stab, zoom: 99 }, 'a', 10).zoom, 1.3);
});

test('專案檔裡亂填的補償資料會被丟掉', () => {
  const stab = { mediaId: 'a', from: 0, fps: 15, level: 2, zoom: 1.1, dx: [0, 0.01], dy: [0, 0.02] };
  const base = { aspect: '9:16', media: [], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 1 };
  const out = cleanData({ ...base, clips: [{ id: 'ok', mediaId: 'a', stab }, { id: 'bad', mediaId: 'a', stab: { ...stab, dx: ['x'] } }, { id: 'huge', mediaId: 'a', stab: { ...stab, dx: new Array(30000).fill(0), dy: new Array(30000).fill(0) } }] });
  assert.ok(out.clips[0].stab);
  assert.equal(out.clips[1].stab, undefined);
  assert.equal(out.clips[2].stab, undefined);
});

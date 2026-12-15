import test from 'node:test';
import assert from 'node:assert/strict';
import { blemishSpots, envFactor, faceAt, faceEllipse, findBlemishes, pickBeauty, plasticWarning, sampleTimes, scaleBeauty } from '../src/lib/beautyExtra.ts';

test('強度曲線：沒有曲線＝1、線性內插、頭尾維持', () => {
  assert.equal(envFactor(undefined, 3), 1);
  const env = [{ t: 2, v: 0 }, { t: 4, v: 1 }];
  assert.equal(envFactor(env, 0), 0);
  assert.equal(envFactor(env, 3), 0.5);
  assert.equal(envFactor(env, 9), 1);
});

test('縮放強度：不動痘痘與範圍設定', () => {
  const b = { smooth: 60, whiten: 20, rosy: 10, warm: -20, even: 40, person: true, spots: [{ id: 'a' }] };
  const half = scaleBeauty(b, 0.5);
  assert.equal(half.smooth, 30); assert.equal(half.warm, -10); assert.equal(half.even, 20);
  assert.equal(half.person, true); assert.equal(half.spots, b.spots);
  assert.equal(scaleBeauty(b, 1), b);
  assert.equal(scaleBeauty(b, 0).smooth, 0);
});

test('臉部取樣：內插、橢圓與脖子、取樣時間', () => {
  const s = [{ t: 0, x: 0.2, y: 0.2, w: 0.2, h: 0.3 }, { t: 2, x: 0.4, y: 0.2, w: 0.2, h: 0.3 }];
  assert.equal(faceAt(undefined, 1), null);
  assert.equal(faceAt(s, 1).x.toFixed(2), '0.30');
  assert.equal(faceAt(s, 9).x, 0.4);
  const e = faceEllipse(s[0], false), n = faceEllipse(s[0], true);
  assert.ok(Math.abs(e.cx - 0.3) < 1e-9 && Math.abs(e.cy - 0.35) < 1e-9);
  assert.ok(n.ry > e.ry && n.cy > e.cy);
  const t = sampleTimes(10, 14, 1);
  assert.deepEqual([t[0], t.at(-1), t.length], [10, 14, 5]);
  assert.equal(sampleTimes(0, 1000, 1, 30).length, 31);
});

const img = (w, h, fn) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = fn(x, y); d.set([r, g, b, 255], (y * w + x) * 4); } return d; };
test('自動找痘痘：小紅圓點有、大紅區與非皮膚沒有', () => {
  const W = 200, H = 200;
  const skin = [200, 150, 130], red = [235, 105, 95];
  const data = img(W, H, (x, y) => {
    if (Math.hypot(x - 50, y - 60) < 3) return red;
    if (Math.hypot(x - 140, y - 120) < 4) return red;
    if (x > 100 && y < 40) return [60, 90, 200];
    if (x > 20 && x < 60 && y > 140 && y < 190) return red;
    return skin;
  });
  const found = findBlemishes(data, W, H);
  const near = (u, v) => found.some((f) => Math.hypot(f.u - u, f.v - v) < 0.03);
  assert.ok(near(50 / W, 60 / H), JSON.stringify(found));
  assert.ok(near(140 / W, 120 / H));
  assert.ok(!near(40 / W, 165 / H), '大面積的紅不算');
  assert.ok(!found.some((f) => f.u > 0.5 && f.v < 0.2), '藍色不算');
  assert.equal(found.length, 2);
  assert.ok(found.every((f) => f.r >= 0.008 && f.r <= 0.04));
  assert.equal(findBlemishes(img(W, H, () => skin), W, H).length, 0);
});

test('加入候選：已有的附近不重複、受上限限制', () => {
  let n = 0; const id = () => 's' + ++n;
  const ex = [{ id: 'old', u: 0.5, v: 0.5, r: 0.02, at: 0 }];
  const r = blemishSpots([{ u: 0.505, v: 0.5, r: 0.015, strength: 1 }, { u: 0.2, v: 0.2, r: 0.015, strength: 1 }, { u: 0.8, v: 0.8, r: 0.015, strength: 1 }], ex, 1.5, id, 3);
  assert.equal(r.length, 3);
  assert.deepEqual(r.map((s) => s.id), ['old', 's1', 's2']);
  assert.equal(r[1].at, 1.5);
});

test('磨皮過頭提醒', () => {
  assert.equal(plasticWarning(undefined), null);
  assert.equal(plasticWarning({ smooth: 40, whiten: 0, rosy: 0 }), null);
  assert.ok(plasticWarning({ smooth: 80, whiten: 0, rosy: 0, texture: 10 }));
  assert.equal(plasticWarning({ smooth: 80, whiten: 0, rosy: 0, texture: 40 }), null);
});

test('選擇性貼上美肌：只貼選到的，膚色取樣與臉部取樣保留目標', () => {
  const src = { smooth: 70, whiten: 30, rosy: 5, texture: 40, warm: 10, tan: 20, person: true, faceOnly: true, spots: [{ id: 'x', u: 0.1, v: 0.1, r: 0.01, at: 0 }], skinAt: [0.4, 0.6], faces: [{ t: 0, x: 0, y: 0, w: 0.1, h: 0.1 }] };
  const dst = { smooth: 10, whiten: 0, rosy: 0, warm: -5, skinAt: [0.3, 0.55], spots: [{ id: 'y', u: 0.9, v: 0.9, r: 0.02, at: 0 }] };
  const a = pickBeauty(src, dst, new Set(['smooth']));
  assert.equal(a.smooth, 70); assert.equal(a.texture, 40); assert.equal(a.warm, -5); assert.equal(a.spots[0].id, 'y');
  const b = pickBeauty(src, dst, new Set(['tone', 'range']));
  assert.equal(b.smooth, 10); assert.equal(b.warm, 10); assert.equal(b.tan, 20); assert.equal(b.faceOnly, true);
  assert.deepEqual(b.skinAt, [0.3, 0.55]); assert.equal(b.faces, undefined);
  const c = pickBeauty(src, dst, new Set(['spots']));
  assert.equal(c.spots[0].id, 'x');
  assert.notEqual(c.spots, src.spots);
  const d = pickBeauty({ smooth: 0, whiten: 0, rosy: 0 }, dst, new Set(['spots']));
  assert.equal(d.spots, undefined);
});

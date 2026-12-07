import test from 'node:test';
import assert from 'node:assert/strict';
import { isBeautyOn, skinChroma, spotAt, copyBeauty, makeBeautyLook, parseBeautyLooks } from '../src/lib/beautyTools.ts';

const base = { smooth: 0, whiten: 0, rosy: 0 };

test('美肌是否開啟：只勾只修人或取膚色不算，有痘痘算', () => {
  assert.equal(isBeautyOn(undefined), false);
  assert.equal(isBeautyOn({ ...base, person: true, skinAt: [0.4, 0.6], texture: 50 }), false);
  assert.equal(isBeautyOn({ ...base, warm: -10 }), true);
  assert.equal(isBeautyOn({ ...base, spots: [{ id: 'a', u: 0.5, v: 0.5, r: 0.02 }] }), true);
});

test('膚色取樣：皮膚可以，藍色、太暗、純白不行', () => {
  const skin = skinChroma([224, 172, 141]);
  assert.ok(skin && skin[1] > 0.55 && skin[0] < 0.5, JSON.stringify(skin));
  for (const rgb of [[40, 120, 220], [10, 8, 6], [255, 255, 255]]) assert.equal(skinChroma(rgb), null, rgb.join());
});

test('痘痘位置：沒追蹤固定，追蹤過就內插，超出範圍停在端點', () => {
  assert.deepEqual(spotAt({ u: 0.2, v: 0.3 }, 9), { u: 0.2, v: 0.3 });
  const spot = { u: 0, v: 0, points: [{ t: 1, u: 0.1, v: 0.2 }, { t: 3, u: 0.3, v: 0.2 }] };
  assert.equal(spotAt(spot, 0).u, 0.1);
  assert.ok(Math.abs(spotAt(spot, 2).u - 0.2) < 1e-9);
  assert.equal(spotAt(spot, 8).u, 0.3);
});

test('套到別的片段不帶痘痘和取樣膚色', () => {
  const from = { ...base, smooth: 30, skinAt: [0.4, 0.6], spots: [{ id: 'a' }] };
  assert.deepEqual(copyBeauty(from), { ...base, smooth: 30 });
  assert.deepEqual(copyBeauty(from, { ...base, spots: [{ id: 'b' }] }), { ...base, smooth: 30, spots: [{ id: 'b' }] });
  const look = makeBeautyLook('x', ' ', from);
  assert.equal(look.name, '我的美肌');
  assert.equal(look.beauty.spots, undefined);
  assert.equal(parseBeautyLooks(JSON.stringify([look, { id: 'y', name: 'z', beauty: {} }])).length, 1);
  assert.deepEqual(parseBeautyLooks('{'), []);
});

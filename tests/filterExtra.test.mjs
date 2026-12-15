import test from 'node:test';
import assert from 'node:assert/strict';
import { exposureFactor, grainScale, hasLook, inheritFilter, keepColor, keptColor, pickLook, tintValue, vignetteInner, withTonal } from '../src/lib/filterExtra.ts';

const base = { preset: 'none', intensity: 1, brightness: 0, contrast: 0, saturation: 0, temperature: 0, vignette: 0, grain: 0 };

test('曝光與色調、範圍數值', () => {
  assert.equal(exposureFactor(0), 1);
  assert.equal(exposureFactor(50), 2);
  assert.equal(exposureFactor(-100), 0.25);
  assert.equal(exposureFactor(999), 4);
  assert.equal(tintValue(-50), -75);
  assert.equal(tintValue(100), 75);
  assert.equal(vignetteInner(undefined), 0.45);
  assert.ok(vignetteInner(50) > 0.8 && vignetteInner(-50) < 0.1 + 0.1);
  assert.equal(grainScale(0), 1);
  assert.equal(grainScale(100), 3);
});

test('亮部／陰影：疊進亮度曲線、沒調就不動、兩端固定', () => {
  assert.equal(withTonal(undefined, 0, 0), undefined);
  const c = { r: [{ x: 0, y: 0 }, { x: 1, y: 0.9 }] };
  assert.equal(withTonal(c, undefined, 0), c);
  const lift = withTonal(undefined, 0, 100).master;
  assert.equal(lift[0].y, 0); assert.equal(lift.at(-1).y, 1);
  const at = (m, x) => m.find((p) => p.x === x).y;
  assert.ok(at(lift, 0.25) > 0.25 + 0.1);
  assert.ok(Math.abs(at(lift, 0.88) - 0.88) < 0.04);
  const recover = withTonal(undefined, -100, 0).master;
  assert.ok(at(recover, 0.75) < 0.75 - 0.1);
  const merged = withTonal({ master: [{ x: 0, y: 0 }, { x: 1, y: 0.8 }], r: c.r }, 0, 50);
  assert.deepEqual(merged.r, c.r);
  assert.ok(at(merged.master, 0.5) < 0.5);
});

test('hasLook：判斷有沒有調整', () => {
  assert.ok(!hasLook(undefined));
  assert.ok(!hasLook(base));
  assert.ok(hasLook({ ...base, preset: 'warm' }));
  assert.ok(hasLook({ ...base, exposure: 10 }));
  assert.ok(hasLook({ ...base, curves: { master: [] } }));
});

test('選擇性貼上：只貼選到的項目', () => {
  const src = { ...base, preset: 'film', intensity: 0.6, brightness: 12, hsl: { red: { h: 0, s: 20, l: 0 } }, curves: { master: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, lut: 'L1', lutAmount: 0.5 };
  const dst = { ...base, preset: 'warm', contrast: 7, wheels: { shadows: { h: 0, s: 10, l: 0 } } };
  const onlyHsl = pickLook(src, dst, new Set(['hsl']));
  assert.equal(onlyHsl.preset, 'warm');
  assert.deepEqual(onlyHsl.hsl, src.hsl);
  assert.ok(onlyHsl.wheels);
  const preset = pickLook(src, dst, new Set(['preset', 'lut']));
  assert.equal(preset.preset, 'film'); assert.equal(preset.intensity, 0.6); assert.equal(preset.lut, 'L1'); assert.equal(preset.contrast, 7);
  const clearWheels = pickLook(src, dst, new Set(['wheels']));
  assert.equal(clearWheels.wheels, undefined);
  const adj = pickLook(src, dst, new Set(['adjust']));
  assert.equal(adj.brightness, 12); assert.equal(adj.contrast, 0); assert.equal(adj.preset, 'warm');
  assert.notEqual(pickLook(src, dst, new Set(['curves'])).curves, src.curves);
});

test('留色：其餘色帶去色，取消後恢復', () => {
  const ALL = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'magenta'];
  const kept = keepColor('red', ALL, { green: { h: 10, s: 0, l: 0 } });
  assert.equal(kept.red, undefined);
  assert.equal(kept.blue.s, -100);
  assert.deepEqual(kept.green, { h: 10, s: -100, l: 0 });
  assert.equal(keptColor(ALL, kept), 'red');
  const off = keepColor(null, ALL, kept);
  assert.deepEqual(off, { green: { h: 10, s: 0, l: 0 } });
  assert.equal(keepColor(null, ALL, { red: { h: 0, s: -100, l: 0 } }), undefined);
  assert.equal(keptColor(ALL, undefined), null);
});

test('新片段繼承專案預設濾鏡：只給沒用過的新素材', () => {
  const def = { ...base, preset: 'warm' };
  const prev = [{ id: 'a', mediaId: 'm1' }];
  const next = [...prev, { id: 'b', mediaId: 'm2' }, { id: 'c', mediaId: 'm1' }, { id: 'd', mediaId: 'm3', filter: { ...base, preset: 'film' } }];
  const out = inheritFilter(prev, next, def);
  assert.equal(out[1].filter.preset, 'warm');
  assert.notEqual(out[1].filter, def);
  assert.equal(out[2].filter, undefined);
  assert.equal(out[3].filter.preset, 'film');
  assert.equal(inheritFilter(prev, next, undefined), next);
  assert.equal(inheritFilter(prev, prev, def), prev);
});

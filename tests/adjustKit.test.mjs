import test from 'node:test';
import assert from 'node:assert/strict';
import { ADJUST_DEFS, ADJUST_KEYS, ADJUST_PRESETS, applyAdjustPreset, applySuggestion, autoAdjust, captureAdjust, clampAdjust, dehazeRgb, makeMyAdjust, modifiedKeys, parseMyAdjusts, pushHistory, resetKeys, scaleAdjust, setAdjust, vibranceRgb } from '../src/lib/adjustKit.ts';
import { DEFAULT_CLIP_FILTER, resolveFilter } from '../src/lib/filters.ts';
import { withTonal, hasLook, pickLook } from '../src/lib/filterExtra.ts';
import { bakeCurves, gradeLut } from '../src/lib/colorCurves.ts';
import { sampleLut } from '../src/lib/lutCore.ts';

const F = (p = {}) => ({ ...DEFAULT_CLIP_FILTER, ...p });
const hist = (pairs) => { const h = new Array(256).fill(0); for (const [v, n] of pairs) h[v] += n; return h; };

test('滑桿定義：鍵不重複、分三組、範圍合理、20 條', () => {
  assert.equal(ADJUST_DEFS.length, 20);
  assert.equal(new Set(ADJUST_KEYS).size, 20);
  assert.ok(ADJUST_DEFS.every((d) => d.min < d.max && ['light', 'color', 'effect'].includes(d.group)));
  assert.equal(clampAdjust('hueShift', 999), 45);
  assert.equal(clampAdjust('clarity', -5), 0);
});

test('設定、重設、動過的滑桿', () => {
  let f = F();
  assert.deepEqual(modifiedKeys(f), []);
  f = setAdjust(f, 'clarity', 30);
  f = setAdjust(f, 'brightness', -10);
  assert.deepEqual(modifiedKeys(f).sort(), ['brightness', 'clarity']);
  f = setAdjust(f, 'clarity', 0);
  assert.equal('clarity' in f, false);
  assert.equal(setAdjust(f, 'brightness', 0).brightness, 0);
  assert.equal(resetKeys(setAdjust(f, 'dehaze', 20), ['dehaze', 'brightness']).dehaze, undefined);
});

test('整體縮放：按比例、不重複縮放、超範圍夾住', () => {
  const f = F({ brightness: 20, exposure: -40, clarity: 60, adjustScale: 50 });
  const s = scaleAdjust(f);
  assert.deepEqual([s.brightness, s.exposure, s.clarity, s.adjustScale], [10, -20, 30, undefined]);
  assert.deepEqual(scaleAdjust(s), s);
  assert.equal(scaleAdjust(F({ brightness: 40, adjustScale: 200 })).brightness, 50);
  assert.equal(scaleAdjust(F({ clarity: 40, adjustScale: 0 })).clarity, undefined);
  const plain = F({ brightness: 5 });
  assert.equal(scaleAdjust(plain), plain);
  assert.equal(scaleAdjust(F({ brightness: 5, adjustScale: 100 })).brightness, 5);
  assert.equal(hasLook(F({ adjustScale: 50 })), true);
  assert.equal(hasLook(F({ hueShift: 5 })), true);
  // 整體縮放進到實際畫面參數
  assert.ok(Math.abs(resolveFilter(F({ contrast: 40, adjustScale: 50 })).contrast - 1.2) < 1e-9);
  assert.equal(resolveFilter(F({ contrast: 40, adjustScale: 0 })), null);
  assert.equal(pickLook(F({ adjustScale: 70, brightness: 5 }), F(), new Set(['adjust'])).adjustScale, 70);
  assert.equal(pickLook(F(), F({ adjustScale: 70 }), new Set(['adjust'])).adjustScale, undefined);
});

test('新滑桿進到畫面參數：色相、霧面、去霧的飽和度', () => {
  assert.equal(resolveFilter(F({ hueShift: 20 })).hue, 20);
  assert.ok(Math.abs(resolveFilter(F({ fadeAdj: 100 })).fade - 0.5) < 1e-9);
  assert.ok(resolveFilter(F({ dehaze: 100 })).saturate > 1);
  assert.equal(resolveFilter(F({ vibrance: 50, clarity: 50 })), null); // 這兩項在調色表與濾鏡後製，不在 CSS 參數裡
});

test('預設組合：先清掉再放上、強度縮放、不碰濾鏡與曲線', () => {
  assert.ok(ADJUST_PRESETS.length >= 8);
  for (const p of ADJUST_PRESETS) for (const [k, v] of Object.entries(p.values)) assert.equal(clampAdjust(k, v), v, `${p.id}.${k}`);
  const base = F({ preset: 'film', contrast: 30, clarity: 50, curves: { master: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } });
  const lift = ADJUST_PRESETS.find((p) => p.id === 'lift');
  const a = applyAdjustPreset(base, lift.values);
  assert.equal(a.contrast, 0); assert.equal(a.clarity, undefined); assert.equal(a.shadows, 45);
  assert.equal(a.preset, 'film'); assert.ok(a.curves);
  assert.equal(applyAdjustPreset(base, lift.values, 0.5).shadows, 23);
});

test('我的調整預設：只存調整、壞資料略過、空的不存', () => {
  const f = F({ preset: 'film', brightness: 10, clarity: 20, curves: { master: [] } });
  const m = makeMyAdjust('1', '  很長很長很長很長很長很長很長的名字  ', f);
  assert.deepEqual(m.values, { brightness: 10, clarity: 20 });
  assert.equal(m.name.length, 16);
  assert.equal(makeMyAdjust('2', 'x', F()), null);
  assert.deepEqual(captureAdjust(f), { brightness: 10, clarity: 20 });
  const parsed = parseMyAdjusts(JSON.stringify([m, { id: 'x', name: 'y', values: { brightness: 999, bogus: 1 } }, { id: 'z', name: 'w', values: {} }, 5]));
  assert.deepEqual(parsed.map((p) => p.id), ['1', 'x']);
  assert.equal(parsed[1].values.brightness, 50);
  assert.deepEqual(parseMyAdjusts('壞'), []);
});

test('自動調整：偏暗偏黃偏平的畫面給建議，正常畫面不動', () => {
  const dim = { l: hist([[40, 500], [60, 500]]), r: hist([[80, 1000]]), b: hist([[30, 1000]]) };
  const s = autoAdjust(dim);
  assert.ok(s.values.exposure > 0, JSON.stringify(s));
  assert.ok(s.values.temperature < 0);
  assert.ok(s.reasons.length >= 2);
  const normal = { l: hist([[20, 100], [60, 200], [118, 300], [180, 200], [235, 100]]), r: hist([[120, 900]]), b: hist([[115, 900]]) };
  assert.deepEqual(autoAdjust(normal).values, {});
  const blown = { l: hist([[30, 100], [118, 600], [250, 300]]), r: hist([[120, 1000]]), b: hist([[120, 1000]]) };
  assert.equal(autoAdjust(blown).values.highlights, -30);
  const crushed = { l: hist([[5, 400], [118, 500], [200, 100]]), r: hist([[120, 1000]]), b: hist([[120, 1000]]) };
  assert.equal(autoAdjust(crushed).values.shadows, 30);
  assert.deepEqual(autoAdjust({ l: hist([]), r: hist([]), b: hist([]) }).values, {});
  const applied = applySuggestion(F({ exposure: 95 }), { exposure: 30, temperature: -10 });
  assert.deepEqual([applied.exposure, applied.temperature], [100, -10]);
});

test('自然飽和度：灰的補得多、艷的幾乎不動；去霧：拿掉灰層', () => {
  const dull = vibranceRgb([0.5, 0.45, 0.4], 1), vivid = vibranceRgb([0.9, 0.1, 0.1], 1);
  const sat = (c) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);
  assert.ok(sat(dull) > sat([0.5, 0.45, 0.4]) + 0.05);
  assert.ok(Math.abs(sat(vivid) - sat([0.9, 0.1, 0.1])) < 0.12);
  assert.deepEqual(vibranceRgb([0.3, 0.4, 0.5], 0), [0.3, 0.4, 0.5]);
  assert.ok(sat(vibranceRgb([0.5, 0.45, 0.4], -1)) < sat([0.5, 0.45, 0.4]));
  const hazy = dehazeRgb([0.7, 0.7, 0.75], 1);
  assert.ok(hazy[0] < 0.7 && Math.min(...hazy) < 0.7);
  const added = dehazeRgb([0.2, 0.2, 0.2], -1);
  assert.ok(added[0] > 0.2);
  assert.ok(dehazeRgb([1, 1, 1], 1).every((v) => v === 1));
  assert.ok(Object.values(dehazeRgb([0, 0, 0], 1)).every((v) => v === 0));
});

test('黑點、白點、去霧：進亮度曲線', () => {
  const at = (c, x) => { const p = c.master; for (let i = 1; i < p.length; i++) if (x <= p[i].x) return p[i - 1].y + ((p[i].y - p[i - 1].y) * (x - p[i - 1].x)) / (p[i].x - p[i - 1].x); return p.at(-1).y; };
  assert.equal(withTonal(undefined, 0, 0, {}), undefined);
  assert.equal(withTonal(undefined, 0, 0), undefined);
  const crush = withTonal(undefined, 0, 0, { blackPoint: 100 });
  assert.ok(at(crush, 0.1) < 0.02 && at(crush, 0.5) < 0.5);
  const lift = withTonal(undefined, 0, 0, { blackPoint: -100 });
  assert.ok(at(lift, 0) > 0.1);
  const white = withTonal(undefined, 0, 0, { whitePoint: 100 });
  assert.ok(at(white, 0.9) > 0.95 && at(white, 1) === 1);
  const gray = withTonal(undefined, 0, 0, { whitePoint: -100 });
  assert.ok(at(gray, 1) < 0.9);
  const hz = withTonal(undefined, 0, 0, { dehaze: 100 });
  assert.ok(at(hz, 0.25) < 0.25 && at(hz, 0.8) > 0.8);
  assert.ok(withTonal(undefined, 0, 0, { blackPoint: 50 }).master.length <= 10);
  const both = withTonal(undefined, 30, -20, { blackPoint: 20 });
  assert.ok(both.master.every((p) => p.y >= 0 && p.y <= 1));
  // 原本只有亮部陰影時行為不變：兩端固定
  const old = withTonal(undefined, 50, 50);
  assert.equal(old.master[0].y, 0); assert.equal(old.master.at(-1).y, 1);
});

test('調色表烘進自然飽和度與去霧', () => {
  const id = bakeCurves({});
  const v = bakeCurves({}, undefined, undefined, undefined, { vibrance: 1 });
  const px = [0.5, 0.45, 0.4];
  const a = sampleLut(id, px), b = sampleLut(v, px);
  assert.ok((b[0] - b[2]) > (a[0] - a[2]) + 0.03);
  assert.equal(gradeLut(undefined, undefined, 1, undefined, undefined, { vibrance: 0, dehaze: 0 }), null);
  const g = gradeLut(undefined, undefined, 1, undefined, undefined, { vibrance: 0.5 });
  assert.ok(g && g.amount === 1);
  assert.equal(gradeLut(undefined, undefined, 1, undefined, undefined, { vibrance: 0.5 }).lut, g.lut);
});

test('調整歷程：同一條合併、調回原值就移除、上限 12', () => {
  let h = [];
  h = pushHistory(h, 'exposure', 0, 10);
  h = pushHistory(h, 'exposure', 10, 25);
  assert.deepEqual(h, [{ key: 'exposure', from: 0, to: 25 }]);
  h = pushHistory(h, 'clarity', 0, 5);
  assert.deepEqual(h.map((e) => e.key), ['clarity', 'exposure']);
  h = pushHistory(h, 'exposure', 25, 0);
  assert.deepEqual(h.map((e) => e.key), ['clarity']);
  let many = [];
  for (const k of ADJUST_KEYS) many = pushHistory(many, k, 0, 1);
  assert.equal(many.length, 12);
});

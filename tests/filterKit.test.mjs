import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMatch, averageStats, exportLooks, frameStats, importLooks, lookFolders, matchPlan, moveLook, overwriteLook, planSegments, recommendMulti, renameLook, safeIntensity, segmentSamples, strengthIssues } from '../src/lib/filterKit.ts';
import { DEFAULT_CLIP_FILTER, FILTER_PRESETS, resolveFilter } from '../src/lib/filters.ts';
import { filterAt } from '../src/lib/filterEnv.ts';
import { pickLook } from '../src/lib/filterExtra.ts';
import { filterList } from '../src/lib/lookTools.ts';

const px = (...rgb) => Uint8ClampedArray.from(rgb.flatMap((c) => [...c, 255]));
const F = (p = {}) => ({ ...DEFAULT_CLIP_FILTER, ...p });

test('新濾鏡：共 40 種、編號不重複、參數有效、分類找得到', () => {
  assert.equal(FILTER_PRESETS.length, 40);
  assert.equal(new Set(FILTER_PRESETS.map((p) => p.id)).size, 40);
  for (const id of ['cinema', 'bleach', 'warmfilm', 'coolfilm', 'softskin', 'logfix', 'duoblue', 'duorose', 'duogreen', 'faded']) {
    const p = resolveFilter(F({ preset: id }));
    assert.ok(p, id);
    assert.ok(Object.values(p).every(Number.isFinite), id);
  }
  assert.ok(filterList(FILTER_PRESETS, '', 'cinema').some((p) => p.id === 'cinema'));
  assert.ok(filterList(FILTER_PRESETS, '', 'duotone').some((p) => p.id === 'duoblue'));
  assert.equal(resolveFilter(F({ preset: 'duoblue' })).sepia, 1);
});

test('質感強度：只動顆粒、暗角、霧面，顏色不變', () => {
  const full = resolveFilter(F({ preset: 'vintage' }));
  const none = resolveFilter(F({ preset: 'vintage', texture: 0 }));
  assert.equal(none.grain, 0); assert.equal(none.vignette, 0); assert.equal(none.fade, 0);
  assert.equal(none.contrast, full.contrast); assert.equal(none.saturate, full.saturate); assert.equal(none.sepia, full.sepia);
  const half = resolveFilter(F({ preset: 'vintage', texture: 50 }));
  assert.ok(Math.abs(half.grain - full.grain / 2) < 1e-9);
  assert.deepEqual(resolveFilter(F({ preset: 'vintage', texture: 100 })), full);
  assert.deepEqual(resolveFilter(F({ preset: 'vintage' })), full);
});

test('第二層濾鏡：倍率相乘、加項相加；沒選或選原圖就跟原本一樣', () => {
  const a = resolveFilter(F({ preset: 'punchy' }));
  const both = resolveFilter(F({ preset: 'punchy', preset2: 'warm', intensity2: 1 }));
  assert.ok(Math.abs(both.contrast - 1.25) < 1e-9 && Math.abs(both.saturate - 1.2 * 1.1) < 1e-9);
  assert.equal(both.temperature, 30);
  assert.equal(both.vignette, 0.15);
  assert.deepEqual(resolveFilter(F({ preset: 'punchy', preset2: 'none' })), a);
  assert.deepEqual(resolveFilter(F({ preset: 'punchy', preset2: undefined })), a);
  const half = resolveFilter(F({ preset: 'none', preset2: 'warm', intensity2: 0.5 }));
  assert.equal(half.temperature, 15);
  assert.equal(resolveFilter(F({ preset: 'mono', preset2: 'noir', intensity2: 1 })).grayscale, 1);
  assert.equal(filterAt(F({ preset: 'warm', preset2: 'cool', intensity2: 1, intensityEnv: [{ t: 0, v: 0.5 }, { t: 10, v: 0.5 }] }), 5).intensity2, 0.5);
  assert.equal(filterAt(F({ preset: 'warm' }), 5).intensity2, undefined);
});

test('只套濾鏡（pickLook preset）會帶上質感與第二層，不碰微調', () => {
  const src = F({ preset: 'film', texture: 30, preset2: 'warm', intensity2: 0.4, brightness: 20 });
  const dst = F({ preset: 'mono', brightness: -10, preset2: 'cool', texture: 70 });
  const out = pickLook(src, dst, new Set(['preset']));
  assert.deepEqual([out.preset, out.texture, out.preset2, out.intensity2, out.brightness], ['film', 30, 'warm', 0.4, -10]);
  const clean = pickLook(F({ preset: 'film' }), dst, new Set(['preset']));
  assert.equal(clean.preset2, undefined); assert.equal(clean.texture, undefined);
});

test('畫面統計：亮度、冷暖、飽和度、爆掉與死黑', () => {
  const s = frameStats(px([255, 255, 255], [0, 0, 0], [200, 100, 50], [128, 128, 128]));
  assert.equal(s.clipHi, 0.25); assert.equal(s.clipLo, 0.25);
  assert.ok(s.warmth > 0 && s.sat > 0 && s.sat < 1);
  assert.deepEqual(frameStats([]), { luma: 0, warmth: 0, sat: 0, clipHi: 0, clipLo: 0 });
  assert.equal(averageStats([{ luma: 10, warmth: 0, sat: 0, clipHi: 0, clipLo: 0 }, { luma: 30, warmth: 20, sat: 0.2, clipHi: 0, clipLo: 0 }]).luma, 20);
});

test('多點推薦：整段偏暖才推暖、偏暗且有看多點', () => {
  const warmSamples = [{ luma: 120, warmth: 40 }, { luma: 120, warmth: 35 }, { luma: 120, warmth: 50 }];
  const r = recommendMulti(warmSamples, FILTER_PRESETS);
  assert.ok(r.length && r.every((x) => FILTER_PRESETS.find((p) => p.id === x.id).params.temperature > 0), JSON.stringify(r));
  assert.ok(r[0].reason.includes('3 個時間點'));
  const mixed = recommendMulti([{ luma: 120, warmth: 40 }, { luma: 120, warmth: -40 }], FILTER_PRESETS);
  assert.ok(mixed.length === 0 || mixed[0].reason.length > 0);
  const dark = recommendMulti([{ luma: 50, warmth: 0 }, { luma: 60, warmth: 0 }], FILTER_PRESETS);
  assert.ok(dark.some((x) => x.id === 'night' || x.id === 'noir'));
  assert.deepEqual(recommendMulti([], FILTER_PRESETS), []);
});

test('分段：畫面突變就切、停頓處切、太短併掉、有數量上限', () => {
  const smp = (t, luma, warmth = 0) => ({ t, luma, warmth });
  const samples = [smp(0, 80), smp(2, 82), smp(4, 80), smp(6, 180), smp(8, 182), smp(10, 181)];
  const segs = segmentSamples(samples, 0, 12, { mode: 'scene' });
  assert.deepEqual(segs.map((s) => [s.start, s.end]), [[0, 5], [5, 12]]);
  assert.equal(segmentSamples([smp(0, 80), smp(1, 200), smp(2, 80)], 0, 4, { mode: 'scene' }).length, 1);
  const pause = segmentSamples(samples, 0, 12, { mode: 'pause', pauses: [3.5, 4, 8.5, 20, -1] });
  assert.deepEqual(pause.map((s) => s.start), [0, 3.5, 8.5]);
  const many = segmentSamples(Array.from({ length: 30 }, (_, i) => smp(i * 2, i % 2 ? 40 : 200)), 0, 60, { mode: 'scene', maxSegments: 4 });
  assert.equal(many.length, 4);
  assert.equal(many[0].start, 0); assert.equal(many.at(-1).end, 60);
  const plan = planSegments(segs, FILTER_PRESETS);
  assert.equal(plan.length, 2);
  assert.ok(plan.every((p) => p.end > p.start && p.preset));
});

test('風格統一：往中位數靠，差很小不動，單一片段不動', () => {
  const { plan, target } = matchPlan([{ id: 'a', luma: 80, warmth: 10 }, { id: 'b', luma: 100, warmth: 10 }, { id: 'c', luma: 120, warmth: 50 }]);
  assert.deepEqual(target, { luma: 100, warmth: 10 });
  const by = Object.fromEntries(plan.map((p) => [p.id, p]));
  assert.equal(by.a.brightness, 25); assert.equal(by.b.brightness, 0); assert.ok(by.c.brightness < 0);
  assert.ok(by.c.temperature < 0 && by.a.temperature === 0);
  assert.deepEqual(matchPlan([{ id: 'x', luma: 10, warmth: 0 }]).plan, []);
  assert.deepEqual(applyMatch(F({ brightness: 40, temperature: -45 }), { id: 'a', brightness: 25, temperature: -20 }), { brightness: 50, temperature: -50 });
  assert.deepEqual(applyMatch(undefined, { id: 'a', brightness: 5, temperature: 5 }), { brightness: 5, temperature: 5 });
});

test('過強檢查：只算濾鏡造成的變糟；安全強度會往下找', () => {
  const base = { luma: 100, warmth: 0, sat: 0.3, clipHi: 0, clipLo: 0 };
  assert.deepEqual(strengthIssues(base, { ...base, clipHi: 0.3 }), ['blown']);
  assert.deepEqual(strengthIssues(base, { ...base, clipLo: 0.4 }), ['crushed']);
  assert.deepEqual(strengthIssues(base, { ...base, sat: 0.8 }), ['oversat']);
  assert.deepEqual(strengthIssues({ ...base, clipLo: 0.5 }, { ...base, clipLo: 0.52 }), []);
  assert.deepEqual(strengthIssues(base, base), []);
  const evalAt = (k) => ({ ...base, clipHi: k * 0.4 });
  const k = safeIntensity(base, evalAt);
  assert.ok(k >= 0.2 && k <= 0.3, String(k));
  assert.deepEqual(strengthIssues(base, evalAt(k)), []);
  assert.equal(safeIntensity(base, () => base), 1);
  assert.equal(safeIntensity(base, () => ({ ...base, clipHi: 0.9 })), 0);
});

test('我的濾鏡：改名、覆蓋、資料夾、匯出匯入', () => {
  const look = (id, name, extra = {}) => ({ id, name, filter: F({ preset: 'food', intensityEnv: [{ t: 0, v: 1 }] }), ...extra });
  const base = [look('1', 'A'), look('2', 'B')];
  assert.equal(renameLook(base, '1', '  新名字 ')[0].name, '新名字');
  assert.equal(renameLook(base, '1', '   '), base);
  const ow = overwriteLook(base, '2', F({ preset: 'mono', intensityEnv: [{ t: 1, v: 1 }] }));
  assert.equal(ow[1].filter.preset, 'mono'); assert.equal(ow[1].filter.intensityEnv, undefined); assert.equal(ow[1].name, 'B');
  const mv = moveLook(base, '1', '旅行');
  assert.deepEqual([mv[0].folder, lookFolders(mv)], ['旅行', ['旅行']]);
  assert.equal(moveLook(mv, '1', '').find((l) => l.id === '1').folder, undefined);
  const text = exportLooks(mv);
  let n = 0;
  const imp = importLooks(text, [look('9', 'A')], () => 'n' + ++n);
  assert.equal(imp.added, 2);
  assert.deepEqual(imp.looks.map((l) => l.id).sort(), ['9', 'n1', 'n2']);
  assert.ok(imp.looks.some((l) => l.name === 'A（匯入）'));
  assert.equal(imp.looks.find((l) => l.name === 'A（匯入）').folder, '旅行');
  assert.deepEqual(importLooks('壞掉', base, () => 'x'), { looks: base, added: 0 });
  assert.equal(importLooks(JSON.stringify([look('z', 'ok'), { id: 'q' }]), [], () => 'k').added, 1);
  const full = Array.from({ length: 40 }, (_, i) => look('f' + i, 'F' + i));
  assert.equal(importLooks(text, full, () => 'k').added, 0);
});

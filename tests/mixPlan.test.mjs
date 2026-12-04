import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, alternatives, arrange, buildPlan, DEFAULT_MIX, dateLabels, dedupeSources, fitRanges, mixVariants, orderSources, settingsOfStyle, similarity, topWindows } from '../src/lib/mixPlan.ts';

const day = (d, h = 10) => new Date(2026, 2, d, h).getTime();
const motion = (scores) => ({ dt: 0.5, scores });
const src = (id, o = {}) => ({ id, name: id, duration: 20, taken: null, mode: 'motion', speech: null, motion: motion(Array.from({ length: 40 }, (_, i) => (i >= 10 && i < 20 ? 10 : 1))), quality: { dark: false, blur: false, shaky: false }, sig: null, importance: 0.5, ...o });

test('topWindows：抓動態最大的不重疊視窗', () => {
  const w = topWindows(motion([0, 0, 9, 9, 0, 0, 0, 0, 7, 7, 0, 0]), 1, 2, 6);
  assert.deepEqual(w[0], [1, 2]);
  assert.deepEqual(w[1], [4, 5]);
});

test('挑法：短素材整支、說話取說話段、多段取多個高峰', () => {
  assert.deepEqual(alternatives(src('a', { duration: 5 }), 6, 1), [[[0, 5]]]);
  const sp = src('b', { mode: 'speech', speech: { keeps: [[2, 5], [8, 12], [15, 19]], score: 0.6 } });
  const a = alternatives(sp, 6, 1);
  assert.deepEqual(a[0], [[2, 5], [8, 11]]);
  assert.ok(a.length >= 2);
  const m = alternatives(src('c', { motion: motion([...Array(10).fill(0), ...Array(5).fill(9), ...Array(10).fill(0), ...Array(5).fill(8), ...Array(10).fill(0)]) , duration: 20 }), 4, 2);
  assert.equal(m[0].length, 2);
  assert.ok(m[0][0][0] < m[0][1][0]);
});

test('fitRanges：多了裁、少了延伸', () => {
  assert.deepEqual(fitRanges([[0, 6]], 4, 20), [[0, 4]]);
  assert.deepEqual(fitRanges([[2, 4]], 5, 20), [[2, 7]]);
  assert.deepEqual(fitRanges([[17, 19]], 5, 20), [[15, 20]]);
  assert.deepEqual(fitRanges([[0, 3], [5, 8]], 4, 20), [[0, 3], [5, 6]]);
});

test('allocate：總和等於目標、遵守上下限', () => {
  const r = allocate([1, 1, 1, 1], 20);
  assert.equal(r.reduce((a, b) => a + b, 0), 20);
  const r2 = allocate([10, 0.1, 0.1], 12, 2, 8);
  assert.ok(r2.every((v) => v >= 2 - 1e-9 && v <= 8 + 1e-9), JSON.stringify(r2));
  assert.deepEqual(allocate([], 10), []);
});

test('排序：拍攝時間、檔名、選取順序', () => {
  const l = [src('c', { taken: day(3) }), src('a', { taken: day(1) }), src('b', { taken: null })];
  assert.deepEqual(orderSources(l, 'time').map((x) => x.id), ['a', 'c', 'b']);
  assert.deepEqual(orderSources(l, 'name').map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(orderSources(l, 'selected').map((x) => x.id), ['c', 'a', 'b']);
  const n = [src('IMG_10'), src('IMG_2')];
  assert.deepEqual(orderSources(n, 'name').map((x) => x.id), ['IMG_2', 'IMG_10']);
});

test('開場與收尾：最精彩放前、最安靜放後', () => {
  const l = [src('a', { importance: 0.4 }), src('b', { importance: 0.9 }), src('c', { importance: 0.1 }), src('d', { importance: 0.6 })];
  assert.deepEqual(arrange(l, { opening: true, ending: true }).map((x) => x.id), ['b', 'a', 'd', 'c']);
  assert.deepEqual(arrange(l, { opening: true, ending: false, seed: 1 }).map((x) => x.id)[0], 'd');
  assert.equal(arrange(l.slice(0, 2), { opening: true, ending: true }).length, 2);
});

test('相似度與去重', () => {
  const a = Array.from({ length: 64 }, (_, i) => (i % 8) * 20);
  const b = a.map((v) => v + 3);
  const c = Array.from({ length: 64 }, (_, i) => Math.floor(i / 8) * 20);
  assert.ok(similarity(a, b) > 0.99);
  assert.ok(similarity(a, c) < 0.5);
  const r = dedupeSources([src('x', { sig: a, importance: 0.5 }), src('y', { sig: b, importance: 0.8 }), src('z', { sig: c })]);
  assert.deepEqual(r.kept.map((s) => s.id), ['y', 'z'].sort((p, q) => ['x', 'y', 'z'].indexOf(p) - ['x', 'y', 'z'].indexOf(q)));
  assert.deepEqual(r.dropped, [{ id: 'x', of: 'y' }]);
});

test('日期卡：多天用 Day N，單天只標日期，沒日期不給', () => {
  const l = [src('a', { taken: day(12, 9) }), src('b', { taken: day(12, 15) }), src('c', { taken: day(13) })];
  const m = dateLabels(l);
  assert.equal(m.get('a'), 'Day 1　3/12');
  assert.equal(m.get('c'), 'Day 2　3/13');
  assert.ok(!m.has('b'));
  assert.equal(dateLabels([l[0], l[1]]).get('a'), '3/12');
  assert.equal(dateLabels([src('n')]).size, 0);
});

test('整份計畫：品質差與重複被丟掉、目標長度、手動順序、換挑法', () => {
  const sig = Array.from({ length: 64 }, (_, i) => (i % 8) * 20);
  const l = [src('a'), src('bad', { quality: { dark: true, blur: false, shaky: false } }), src('d1', { sig, importance: 0.9 }), src('d2', { sig: sig.map((v) => v + 2), importance: 0.2 }), src('e', { taken: null })];
  const p = buildPlan(l, DEFAULT_MIX);
  assert.deepEqual(p.dropped.map((d) => [d.id, d.reason]).sort(), [['bad', 'bad'], ['d2', 'dup']]);
  assert.equal(p.items.length, 3);
  const forced = buildPlan(l, DEFAULT_MIX, { forced: ['bad'] });
  assert.ok(forced.items.some((i) => i.id === 'bad'));
  const t = buildPlan(l, { ...DEFAULT_MIX, targetSec: 15 });
  assert.ok(Math.abs(t.total - 15) < 1.2, String(t.total));
  const man = buildPlan(l, DEFAULT_MIX, { order: ['e', 'd1', 'a'] });
  assert.deepEqual(man.items.map((i) => i.id), ['e', 'd1', 'a']);
  const ex = buildPlan(l, DEFAULT_MIX, { excluded: ['a'] });
  assert.ok(!ex.items.some((i) => i.id === 'a'));
  const v = mixVariants(l, DEFAULT_MIX);
  assert.equal(v.length, 3);
  assert.notDeepEqual(v[0].plan.items.map((i) => i.ranges), v[1].plan.items.map((i) => i.ranges));
});

test('對拍：每支長度是一個單位的整數倍；風格預設套用', () => {
  const l = [src('a', { duration: 30 }), src('b', { duration: 30 })];
  const p = buildPlan(l, { ...DEFAULT_MIX, perClip: 5, beatSec: 1.0 });
  assert.ok(p.items.every((i) => Math.abs(i.seconds / 1.0 - Math.round(i.seconds)) < 0.01));
  const travel = settingsOfStyle('travel');
  assert.deepEqual([travel.order, travel.pieces, travel.opening, travel.dateCards], ['time', 2, true, true]);
  const withDays = buildPlan([src('a', { taken: day(1) }), src('b', { taken: day(2) }), src('c', { taken: day(3) })], travel);
  assert.ok(withDays.items.filter((i) => i.label).length >= 2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, clampRange, DEFAULT_MIX, musicSegments, photoSource } from '../src/lib/mixPlan.ts';

const vid = (id, duration = 20, importance = 0.5) => ({ id, name: id, duration, taken: null, mode: 'motion', speech: null, motion: { dt: 0.5, scores: Array.from({ length: duration * 2 }, (_, i) => (i % 7)) }, quality: { dark: false, blur: false, shaky: false }, sig: null, importance });

test('配樂比混剪短：每一輪從第一拍重來，湊滿長度', () => {
  const s = musicSegments(25, 10, 0.5);
  assert.equal(s.length, 3);
  assert.deepEqual(s.map((x) => x.at), [0, 9.5, 19]);
  assert.ok(s.every((x) => x.in === 0.5));
  assert.ok(Math.abs(s.at(-1).out - s.at(-1).in - 6) < 1e-9);
  assert.equal(musicSegments(5, 10, 0).length, 1);
  assert.deepEqual(musicSegments(5, 0.5, 0), []);
});

test('手動指定的段落：限制在素材範圍內、至少 0.5 秒', () => {
  assert.deepEqual(clampRange([18, 30], 20), [8, 20]);
  assert.deepEqual(clampRange([3, 3.1], 20), [3, 3.5]);
  assert.deepEqual(clampRange([-2, 4], 20), [0, 6]);
});

test('buildPlan 用手動段落，並標記', () => {
  const src = [vid('a'), vid('b')];
  const p = buildPlan(src, DEFAULT_MIX, { manual: { a: [4, 7] } });
  const a = p.items.find((i) => i.id === 'a');
  assert.deepEqual(a.ranges, [[4, 7]]);
  assert.equal(a.manual, true);
  assert.equal(p.items.find((i) => i.id === 'b').manual, false);
});

test('照片固定秒數，目標總長度扣掉照片再分給影片', () => {
  const src = [vid('a', 30), vid('b', 30), photoSource({ id: 'p', name: 'p', taken: null }, 5), photoSource({ id: 'q', name: 'q', taken: null }, 5)];
  const p = buildPlan(src, { ...DEFAULT_MIX, photoSec: 2, targetSec: 30, dedupe: false }, {});
  const photos = p.items.filter((i) => i.photo);
  assert.equal(photos.length, 2);
  assert.ok(photos.every((i) => i.seconds === 2 && i.ranges[0][0] === 0));
  assert.ok(Math.abs(p.total - 30) < 1.5, `總長 ${p.total}`);
  const m = buildPlan(src, { ...DEFAULT_MIX, photoSec: 2 }, { manual: { p: [0, 4] } });
  assert.equal(m.items.find((i) => i.id === 'p').seconds, 4);
});

test('照片的對拍長度取整數倍', () => {
  const p = buildPlan([vid('a'), photoSource({ id: 'p', name: 'p', taken: null }, 5)], { ...DEFAULT_MIX, photoSec: 2.5, beatSec: 1 }, {});
  assert.equal(p.items.find((i) => i.photo).seconds, 3);
});

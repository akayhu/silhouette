import test from 'node:test';
import assert from 'node:assert/strict';
import { motionFor, photoCountWarning, planDurations, snapToBeats, styleMixedPhotos, transitionFor } from '../src/lib/photoTools.ts';

test('運鏡風格：全放大、交替、隨機（固定不亂跳）、不要、保留', () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => motionFor('zoomIn', i)), ['zoomIn', 'zoomIn', 'zoomIn', 'zoomIn']);
  assert.deepEqual([0, 1, 2, 3].map((i) => motionFor('alternate', i)), ['zoomIn', 'zoomOut', 'zoomIn', 'zoomOut']);
  const r1 = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => motionFor('random', i));
  assert.deepEqual(r1, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => motionFor('random', i)));
  assert.ok(r1.includes('zoomIn') && r1.includes('zoomOut'));
  assert.equal(motionFor('none', 0), 'none');
  assert.equal(motionFor('keep', 0, 'punch'), 'punch');
  assert.equal(motionFor('keep', 0, undefined), undefined);
});

test('轉場風格：第一張一律沒有；閃白、淡化、推移、不加、保留', () => {
  assert.equal(transitionFor('flash', 0, 0.25), undefined);
  assert.deepEqual(transitionFor('flash', 1, 0.25), { type: 'flash', duration: 0.25 });
  assert.equal(transitionFor('fade', 1, 0.1).type, 'fade');
  assert.equal(transitionFor('fade', 1, 0.1).duration, 0.15);
  assert.equal(transitionFor('slideLeft', 2, 0.25).type, 'slideLeft');
  assert.equal(transitionFor('none', 1, 0.25), undefined);
  const mine = { type: 'zoom', duration: 0.5 };
  assert.equal(transitionFor('keep', 1, 0.25, mine), mine);
});

test('對拍：停留秒數換成整數拍；沒有 bpm 資料時不動', () => {
  assert.ok(Math.abs(snapToBeats(1, 120) - 1) < 1e-9); // 一拍 0.5 秒 → 2 拍
  assert.ok(Math.abs(snapToBeats(1.1, 120) - 1) < 1e-9);
  assert.ok(Math.abs(snapToBeats(0.4, 120) - 0.5) < 1e-9); // 最少 1 拍
  assert.ok(Math.abs(snapToBeats(3, 120) - 2) < 1e-9); // 6 拍 → 在 1、2、4 裡取 4 拍
  assert.equal(snapToBeats(1.3, null), 1.3);
  assert.equal(snapToBeats(1.3, 10), 1.3);
});

test('停留秒數：上下限、每張自己指定、對拍、最後一張停久', () => {
  assert.deepEqual(planDurations(3, 1), [1, 1, 1]);
  assert.deepEqual(planDurations(2, 99), [3, 3]);
  assert.deepEqual(planDurations(2, 0.1), [0.4, 0.4]);
  assert.deepEqual(planDurations(3, 1, { overrides: [null, 2, undefined] }), [1, 2, 1]);
  const sync = planDurations(3, 0.8, { bpm: 100, beatSync: true });
  assert.ok(sync.every((s) => Math.abs(s / 0.6 - Math.round(s / 0.6)) < 1e-6));
  const hold = planDurations(3, 1, { endHold: 2 });
  assert.deepEqual(hold, [1, 1, 2]);
  const holdBeat = planDurations(2, 1, { bpm: 100, beatSync: true, endHold: 1.5 });
  assert.ok(Math.abs(holdBeat[1] / 0.6 - Math.round(holdBeat[1] / 0.6)) < 1e-6);
  // 每張自己指定的秒數不被對拍改掉
  assert.equal(planDurations(1, 1, { bpm: 120, beatSync: true, overrides: [1.3] })[0], 1.3);
});

test('張數提醒', () => {
  assert.equal(photoCountWarning(0, 0), null);
  assert.match(photoCountWarning(2, 2), /至少 3 張/);
  assert.match(photoCountWarning(70, 70), /分成兩段/);
  assert.match(photoCountWarning(50, 100), /超過/);
  assert.equal(photoCountWarning(10, 10), null);
});

test('混合專案：只動照片片段，影片與每段長度不動；第一段不加轉場', () => {
  const v = (id, media, extra = {}) => ({ id, mediaId: media, in: 0, out: 5, speed: 1, volume: 1, ...extra });
  const clips = [v('a', 'p1'), v('b', 'vid'), v('c', 'p2', { transition: { type: 'zoom', duration: 0.5 } }), v('d', 'p3', { filter: { preset: 'mine' } })];
  const isPhoto = (id) => id.startsWith('p');
  const cream = { preset: 'cream' };
  const r = styleMixedPhotos(clips, isPhoto, { motion: 'alternate', transition: 'flash', soft: true, cream, overlap: 0.25 });
  assert.equal(r.count, 3);
  assert.deepEqual(r.clips[1], clips[1]);
  assert.equal(r.clips[0].transition, undefined);
  assert.equal(r.clips[0].filter, cream);
  assert.equal(r.clips[2].transition.type, 'flash');
  assert.equal(r.clips[3].filter.preset, 'mine'); // 自己設的濾鏡不蓋掉
  assert.deepEqual(r.clips.map((c) => c.out - c.in), [5, 5, 5, 5]);
  assert.deepEqual(r.clips.filter((c) => isPhoto(c.mediaId)).map((c) => c.motion), ['zoomIn', 'zoomOut', 'zoomIn']);
  const keep = styleMixedPhotos(clips, isPhoto, { motion: 'keep', transition: 'keep', soft: false, cream, overlap: 0.25 });
  assert.equal(keep.clips[2].transition.type, 'zoom');
  assert.equal(keep.clips[0].motion, undefined);
});

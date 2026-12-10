import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PARTS, applyOnto, parseParts, prefKeeps } from '../src/lib/smartParts.ts';

const data = (extra = {}) => ({ clips: [{ id: 'c', in: 0, out: 5 }], captions: [], media: [{ id: 'v', name: 'a', url: 'blob:1' }], ...extra });

test('套用項目：預設全開，只有明確關掉的才關，壞資料當沒存過', () => {
  assert.deepEqual(parseParts(null), ALL_PARTS);
  assert.deepEqual(parseParts('壞'), ALL_PARTS);
  assert.deepEqual(parseParts('{"filter":false,"music":0}'), { ...ALL_PARTS, filter: false });
});

test('背景算完波形或代理檔不算改過專案，結果照常套用並保留新資料', () => {
  const base = data();
  const now = data({ media: [{ id: 'v', name: 'a', url: 'blob:2', proxy: 'blob:p', peaks: [1] }] });
  const out = applyOnto(base, now, data({ clips: [], media: [...base.media, { id: 'm', name: '配樂', url: '/music/x' }] }));
  assert.equal(out.clips.length, 0);
  assert.deepEqual(out.media[0], { id: 'v', name: 'a', url: 'blob:2', proxy: 'blob:p', peaks: [1] });
  assert.equal(out.media[1].id, 'm');
});

test('使用者改過片段或素材名稱就不套用', () => {
  assert.equal(applyOnto(data(), data({ clips: [{ id: 'c', in: 1, out: 5 }] }), data()), null);
  assert.equal(applyOnto(data(), data({ media: [{ id: 'v', name: '改名', url: 'blob:1' }] }), data()), null);
});

test('偏好：設定不剪空拍就把空拍留著', () => {
  const a = { from: 0, to: 12, silences: [[3, 6]], speech: [{ start: 0.5, end: 2.5, text: '一', score: 0 }, { start: 6.5, end: 9, text: '二', score: 0 }], fillers: [], retakes: [] };
  const prefs = { intensity: 'normal', style: 'default', keepReasons: [] };
  const total = (r) => r.reduce((n, [x, y]) => n + y - x, 0);
  assert.ok(total(prefKeeps(a, prefs)) < 12);
  assert.equal(total(prefKeeps(a, { ...prefs, keepReasons: ['silence'] })), 12);
});

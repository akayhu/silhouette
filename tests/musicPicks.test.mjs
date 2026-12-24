import test from 'node:test';
import assert from 'node:assert/strict';
import { addVolume, chorusStart, cleanAddOpts, cleanPreviewVolume, DEFAULT_ADD, loopInfo } from '../src/lib/musicPicks.ts';

test('長度：太短重複幾次、太長只用前面、差不多就剛好、沒影片不判斷', () => {
  assert.deepEqual(loopInfo(30, 100), { kind: 'loop', loops: 4, text: '比影片短，會重複 4 次' });
  assert.equal(loopInfo(200, 60.4).text, '比影片長，只會用到前 60 秒');
  assert.equal(loopInfo(63, 60).kind, 'fit');
  assert.equal(loopInfo(59.5, 60).kind, 'fit');
  assert.equal(loopInfo(100, 0).kind, 'none');
  assert.equal(loopInfo(0, 60).kind, 'none');
});

test('副歌：找得到就回開始秒數，波形太短或沒有就是 null', () => {
  // 40 秒、每 0.5 秒一格：前 8 秒小聲，之後大聲到 28 秒，再小聲
  const peaks = Array.from({ length: 80 }, (_, i) => (i < 16 ? 0.15 : i < 56 ? 0.95 : 0.2));
  const c = chorusStart(peaks, 40);
  assert.ok(c !== null && c >= 6 && c <= 12, String(c));
  assert.equal(chorusStart([0.5, 0.5], 40), null);
  assert.equal(chorusStart(undefined, 40), null);
  assert.equal(chorusStart(peaks, 0), null);
  assert.equal(chorusStart(Array(80).fill(0), 40), null);
});

test('試聽音量與加入選項：壞值換預設、數字夾在範圍內', () => {
  assert.equal(cleanPreviewVolume(5), 1);
  assert.equal(cleanPreviewVolume(-1), 0.1);
  assert.equal(cleanPreviewVolume('x'), 0.8);
  assert.deepEqual(cleanAddOpts(null), DEFAULT_ADD);
  assert.deepEqual(cleanAddOpts({ volMode: 'custom', volume: 9, fadeIn: -3, fadeOut: 99, evil: 1 }), { volMode: 'custom', volume: 1, fadeIn: 0, fadeOut: 8 });
  assert.equal(cleanAddOpts({ volMode: 'x' }).volMode, 'auto');
});

test('加入音量：自動時依響度、有講話再小聲；自訂就照設定', () => {
  const quiet = addVolume(DEFAULT_ADD, -16, false);
  assert.equal(quiet, 0.5);
  assert.equal(addVolume(DEFAULT_ADD, -16, true), 0.43);
  assert.ok(addVolume(DEFAULT_ADD, -8, false) < quiet);
  assert.equal(addVolume({ ...DEFAULT_ADD, volMode: 'custom', volume: 0.3 }, -8, true), 0.3);
  assert.equal(addVolume(DEFAULT_ADD, null, false), 0.5);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { hashOf, isDuplicate, toPrune, whenText } from '../src/lib/historyCore.ts';

test('指紋：同樣內容一樣、改一個字就不同', () => {
  const a = JSON.stringify({ clips: [1, 2, 3], name: 'x' });
  assert.equal(hashOf(a), hashOf(a));
  assert.notEqual(hashOf(a), hashOf(a.replace('x', 'y')));
  assert.equal(isDuplicate(undefined, hashOf(a)), false);
  assert.equal(isDuplicate({ hash: hashOf(a) }, hashOf(a)), true);
});

test('超過上限先刪最舊的自動存檔，再刪最舊的手動版本', () => {
  const mk = (n, label) => ({ id: `s${n}`, label });
  // 由新到舊
  const list = [mk(1, '匯出前'), mk(2, '自動存檔'), mk(3, '字幕校對完'), mk(4, '自動存檔'), mk(5, '自動存檔'), mk(6, '手動存檔')];
  assert.deepEqual(toPrune(list, 6), []);
  assert.deepEqual(toPrune(list, 4), ['s5', 's4']);
  // 自動的不夠刪時才動手動的（最舊的先）
  assert.deepEqual(toPrune(list, 2), ['s5', 's4', 's2', 's6']);
  assert.deepEqual(toPrune([mk(1, 'a'), mk(2, 'b'), mk(3, 'c')], 2), ['s3']);
});

test('時間顯示：剛剛、幾分鐘前、今天、昨天、日期', () => {
  const now = new Date(2026, 11, 2, 15, 30).getTime();
  assert.equal(whenText(now - 10_000, now), '剛剛');
  assert.equal(whenText(now - 5 * 60_000, now), '5 分鐘前');
  assert.equal(whenText(new Date(2026, 11, 2, 9, 5).getTime(), now), '今天 09:05');
  assert.equal(whenText(new Date(2026, 11, 1, 22, 0).getTime(), now), '昨天 22:00');
  assert.equal(whenText(new Date(2026, 10, 20, 8, 1).getTime(), now), '11/20 08:01');
});

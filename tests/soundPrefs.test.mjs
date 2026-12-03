import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY, MAX_RECENT, parsePrefs, pushRecent, toggleFav } from '../src/lib/soundPrefs.ts';

test('收藏：加入、取消，最新收藏排前面', () => {
  let p = toggleFav(EMPTY, 'a');
  p = toggleFav(p, 'b');
  assert.deepEqual(p.favs, ['b', 'a']);
  assert.deepEqual(toggleFav(p, 'b').favs, ['a']);
});

test('最近使用：重複的移到最前面，最多留固定筆數', () => {
  let p = EMPTY;
  for (let i = 0; i < 20; i++) p = pushRecent(p, `t${i}`);
  assert.equal(p.recent.length, MAX_RECENT);
  assert.equal(p.recent[0], 't19');
  p = pushRecent(p, 't15');
  assert.equal(p.recent[0], 't15');
  assert.equal(p.recent.filter((x) => x === 't15').length, 1);
});

test('讀回來：壞資料當作空的，非字串與重複會被清掉', () => {
  assert.deepEqual(parsePrefs(null), EMPTY);
  assert.deepEqual(parsePrefs('{x'), EMPTY);
  assert.deepEqual(parsePrefs(JSON.stringify({ favs: ['a', 'a', 3, ''], recent: 'x' })), { favs: ['a'], recent: [] });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { cutListText, cutPreview, DEFAULT_PHRASES, FILLER_WORD, findPhrases, findRepeatedLines, findStutters, matchText, similarity, speedMap, survivingKeys } from '../src/lib/transcriptTools.ts';

const tok = (key, text, start, end) => ({ key, text, start, end });
const en = [tok('a#0', 'Hello ', 0, 0.4), tok('a#1', 'world ', 0.4, 0.8), tok('a#2', 'um ', 0.8, 1), tok('a#3', 'I ', 1, 1.2), tok('a#4', 'like ', 1.2, 1.5), tok('a#5', 'unlike ', 1.5, 2), tok('a#6', 'the ', 2, 2.2), tok('a#7', 'The ', 2.2, 2.4), tok('a#8', 'cat', 2.4, 2.8)];

test('英文搜尋不分大小寫', () => {
  assert.equal(matchText(en, 'hello WORLD').keys.size, 2);
  assert.equal(matchText(en, '你').keys.size, 0);
});
test('英文口頭禪整詞比對，like 不會命中 unlike', () => {
  const k = findPhrases(en, ['like']);
  assert.deepEqual([...k], ['a#4']);
  assert.equal(findPhrases([tok('b#0', '那', 0, 1), tok('b#1', '個', 1, 2)], DEFAULT_PHRASES).size, 2);
});
test('英文結巴：忽略空白和大小寫', () => {
  assert.deepEqual([...findStutters(en)], ['a#6']);
});
test('語助詞：中英文', () => {
  for (const s of ['嗯', 'um ', 'Uhh,', 'hmm', 'er']) assert.ok(FILLER_WORD.test(s), s);
  for (const s of ['umbrella', '你好', 'the']) assert.ok(!FILLER_WORD.test(s), s);
});
test('改字幕後選取只留時間沒變的字', () => {
  const prev = new Map([['a#0', [0, 0.4]], ['a#1', [0.4, 0.8]]]);
  const now = [tok('a#0', 'Hello ', 0, 0.4), tok('a#1', 'world ', 0.5, 0.9)];
  assert.deepEqual([...survivingKeys(prev, now, new Set(['a#0', 'a#1', 'zz']))], ['a#0']);
});
test('剪完預覽：剩下的字與整句消失', () => {
  const lines = [{ id: '1', text: '你好嗎', tokens: [tok('1#0', '你', 0, 1), tok('1#1', '好', 1, 2), tok('1#2', '嗎', 2, 3)] }, { id: '2', text: '整句', tokens: [tok('2#*', '整句', 3, 4)] }, { id: '3', text: '沒選', tokens: [tok('3#0', '沒', 4, 5)] }];
  const r = cutPreview(lines, new Set(['1#1', '2#*']));
  assert.deepEqual(r, [{ id: '1', before: '你好嗎', after: '你嗎' }, { id: '2', before: '整句', after: '' }]);
});
test('重複整句：留最後一次，短句與不同句不算', () => {
  const L = (id, text) => ({ id, text, tokens: [tok(id + '#0', text, 0, 1)] });
  const k = findRepeatedLines([L('a', '今天我們來講剪輯技巧'), L('b', '好'), L('c', '今天我們來講剪輯的技巧'), L('d', '完全不同的一句話喔'), L('e', '好')]);
  assert.deepEqual([...k], ['a#0']);
  assert.ok(similarity('abc', 'abc') === 1 && similarity('abcd', 'wxyz') === 0);
});
test('剪掉清單與速度時間對應', () => {
  const t = [tok('x', '你好', 1, 2), tok('y', '再見', 5, 6)];
  const fmt = (n) => n.toFixed(1);
  assert.equal(cutListText([[0.5, 2.5], [4, 4.5]], t, fmt), '0.5–2.5（2.0 秒） 你好\n4.0–4.5（0.5 秒）');
  assert.equal(speedMap(1, [[2, 4]], 2), 1);
  assert.equal(speedMap(3, [[2, 4]], 2), 2.5);
  assert.equal(speedMap(10, [[2, 4]], 2), 9);
  assert.equal(speedMap(10, [[2, 4]], 0.5), 12);
});

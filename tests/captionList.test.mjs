import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeList, cpsOf, currentCaptionId, deleteCaption, duplicateCaption, filterCounts, neighborId, nudgeCaption, reviewProgress, setReviewed } from '../src/lib/captionList.ts';

const c = (id, start, end, text, o = {}) => ({ id, start, end, text, style: {}, ...o });
const list = () => [c('a', 0, 2, '你好嗎'), c('b', 2, 3, '這一句字真的太多了讀不完啊', { reviewed: true }), c('c', 5, 9, '慢慢說', { words: [{ text: '慢', start: 5, end: 5.5 }], edited: true }), c('d', 10, 11, '', {})];
const issues = { b: ['fast'], d: ['empty', 'short'] };

test('每秒字數：標點空白不算、時間為 0 回 0', () => {
  assert.equal(cpsOf(c('x', 0, 2, '你好，嗎！')), 1.5);
  assert.equal(cpsOf(c('x', 1, 1, '你')), 0);
});

test('篩選：有問題、某種問題、校對狀態、有逐字時間、手動改過', () => {
  const f = (filter) => arrangeList(list(), { filter, sort: 'time', issues }).map((x) => x.id).join('');
  assert.equal(f('all'), 'abcd');
  assert.equal(f('issue'), 'bd');
  assert.equal(f('kind:fast'), 'b');
  assert.equal(f('kind:nope'), '');
  assert.equal(f('unreviewed'), 'acd');
  assert.equal(f('reviewed'), 'b');
  assert.equal(f('words'), 'c');
  assert.equal(f('edited'), 'c');
});

test('排序：依長度、依每秒字數（大的在前，同值維持原順序）', () => {
  const s = (sort) => arrangeList(list(), { filter: 'all', sort, issues }).map((x) => x.id).join('');
  assert.equal(s('time'), 'abcd');
  assert.equal(s('length'), 'cabd'); // c 4 秒、a 2 秒、b 與 d 都 1 秒
  assert.equal(s('cps'), 'bacd'); // b 約 12 字/秒
});

test('各條件幾句與校對進度', () => {
  const n = filterCounts(list(), issues);
  assert.deepEqual([n.all, n.issue, n.unreviewed, n.reviewed, n.words, n.edited, n['kind:empty'], n['kind:fast']], [4, 2, 3, 1, 1, 1, 1, 1]);
  assert.deepEqual(reviewProgress(list()), { done: 1, total: 4 });
});

test('刪除、複製（接在後面、不帶逐字時間與校對標記）', () => {
  assert.equal(deleteCaption(list(), 'b').length, 3);
  const r = duplicateCaption(list(), 'c', () => 'n1');
  assert.equal(r.id, 'n1');
  const n = r.captions.find((x) => x.id === 'n1');
  assert.deepEqual([n.start, n.end, n.text, 'words' in n, 'edited' in n], [9, 13, '慢慢說', false, false]);
  assert.equal(duplicateCaption(list(), 'zzz', () => 'q').id, null);
});

test('整句挪動：逐字時間跟著動、不會挪到負的、標記為手動改過', () => {
  const r = nudgeCaption(list(), 'c', 0.1);
  const x = r.find((y) => y.id === 'c');
  assert.deepEqual([x.start, x.end, x.words[0].start, x.edited], [5.1, 9.1, 5.1, true]);
  const back = nudgeCaption(list(), 'a', -3);
  assert.equal(back, list() && back); // 已經在 0，不動
  assert.equal(nudgeCaption(list(), 'b', -5).find((y) => y.id === 'b').start, 0);
  assert.equal(nudgeCaption(list(), 'b', NaN).length, 4);
});

test('標記已校對、前後一句、播放頭所在那句', () => {
  const r = setReviewed(list(), new Set(['a', 'b']), false);
  assert.deepEqual(r.map((x) => !!x.reviewed), [false, false, false, false]);
  assert.equal('reviewed' in r[0], true); // 值是 undefined，存檔時會被丟掉
  assert.equal(setReviewed(list(), new Set(['a']), true)[0].reviewed, true);
  const o = list();
  assert.equal(neighborId(o, 'b', -1), 'a');
  assert.equal(neighborId(o, 'd', 1), null);
  assert.equal(neighborId(o, 'a', -1), null);
  assert.equal(currentCaptionId(o, 2.5), 'b');
  assert.equal(currentCaptionId(o, 4), 'b'); // 空檔回前一句
  assert.equal(currentCaptionId(o, 5), 'c');
  assert.equal(currentCaptionId(o, -1), null);
  assert.equal(currentCaptionId([c('f', 0, 5, 'x', { role: 'flower' })], 1), null);
});

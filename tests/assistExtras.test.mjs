import test from 'node:test';
import assert from 'node:assert/strict';
import { addChapterAt, applyFillerText, doneKinds, fallbackChapters, fillerCuts, findFillers, hookCandidates, pushLog, removeChapter, retitleChapter, shrinkPlan, stripFillers, MAX_LOG } from '../src/lib/assistTools.ts';

const cap = (id, start, end, text, extra = {}) => ({ id, start, end, text, style: {}, ...extra });
const emph = (t) => /[!！]|太|超/.test(t);
const laugh = (t) => /哈哈/.test(t);

test('備案章節：依片段或每 N 秒；第一章一定在 0；標題取該處第一句字幕', () => {
  const caps = [cap('a', 0, 2, '大家好今天來聊聊咖啡'), cap('b', 31, 33, '第二段開始講豆子')];
  const byClip = fallbackChapters(60, [{ start: 0 }, { start: 30 }], caps, 'clips');
  assert.deepEqual(byClip.map((c) => c.time), [0, 30]);
  assert.equal(byClip[1].title, '第二段開始講豆子');
  const byN = fallbackChapters(65, [], caps, 30);
  assert.deepEqual(byN.map((c) => c.time), [0, 30]); // 65 秒：最後只剩 5 秒不另開一章
  assert.deepEqual(fallbackChapters(100, [], caps, 30).map((c) => c.time), [0, 30, 60]);
  assert.equal(fallbackChapters(20, [], [], 'clips')[0].time, 0);
  assert.equal(fallbackChapters(20, [{ start: 5 }], [], 'clips')[0].time, 0); // 補上 0 秒
});

test('章節編輯：改標題、刪（0 秒那章不能刪）、在播放頭新增（太近不加）', () => {
  const l = [{ time: 0, title: 'a' }, { time: 30, title: 'b' }];
  assert.equal(retitleChapter(l, 1, 'X')[1].title, 'X');
  assert.equal(removeChapter(l, 0).length, 2);
  assert.equal(removeChapter(l, 1).length, 1);
  assert.equal(addChapterAt(l, 31).length, 2);
  assert.deepEqual(addChapterAt(l, 12).map((c) => c.time), [0, 12, 30]);
});

test('預告候選：前 3 名不重疊，可指定長度', () => {
  const caps = [cap('a', 20, 22, '這個太好用了！'), cap('b', 21, 23, '真的超好用！'), cap('c', 40, 42, '哈哈哈太好笑了！'), cap('d', 60, 62, '一般的句子啦')];
  const c = hookCandidates(caps, 100, emph, laugh, 3);
  assert.ok(c.length >= 2 && c.length <= 3);
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) assert.ok(c[i].end <= c[j].start || c[j].end <= c[i].start);
  assert.ok(c[0].score >= c[c.length - 1].score);
  assert.equal(hookCandidates(caps, 100, emph, laugh, 1, 4)[0].end - hookCandidates(caps, 100, emph, laugh, 1, 4)[0].start, 4);
  assert.deepEqual(hookCandidates([cap('x', 20, 22, '普通普通')], 100, emph, laugh), []);
});

test('口頭禪：整句、句首、一般句子不動', () => {
  assert.equal(stripFillers('嗯，那個，就是…'), '');
  assert.equal(stripFillers('嗯今天要講咖啡'), '今天要講咖啡');
  assert.equal(stripFillers('然後，我們開始吧'), '我們開始吧');
  assert.equal(stripFillers('這個很好用'), '這個很好用');
  assert.equal(stripFillers('就是這樣沒錯'), '就是這樣沒錯');
  assert.equal(stripFillers('大家好。'), '大家好。');
  const caps = [cap('a', 0, 1.5, '嗯，那個'), cap('b', 2, 4, '嗯今天要講咖啡', { words: [{ text: '嗯', start: 2, end: 2.2 }] }), cap('c', 5, 7, '正常的一句')];
  const hits = findFillers(caps);
  assert.equal(hits.length, 2);
  assert.deepEqual(fillerCuts(hits), [[0.05, 1.45]]);
  const out = applyFillerText(caps, hits);
  assert.equal(out[1].text, '今天要講咖啡');
  assert.equal(out[1].words, undefined);
  assert.equal(out[0].text, '嗯，那個'); // 整句的交給剪掉，不改字
  assert.equal(out[2], caps[2]);
});

test('縮到指定長度：先剪空檔，再刪最不抓人的字幕；不動第一句和重點句；上限 40%', () => {
  const caps = [cap('a', 0, 3, '開場第一句'), cap('b', 8, 10, '普通的一句'), cap('c', 11, 13, '太棒了超好看！'), cap('d', 14, 16, '另一句普通的'), cap('e', 17, 19, '結尾一句')];
  const p = shrinkPlan(caps, 20, 17, emph, laugh);
  assert.ok(p.reached && p.gaps === 1 && p.lines === 0, JSON.stringify(p));
  assert.ok(Math.abs(p.removed - 3) < 0.01);
  const p2 = shrinkPlan(caps, 20, 12, emph, laugh);
  assert.ok(p2.lines > 0);
  assert.ok(!p2.ranges.some(([a, b]) => a < 3 && b > 0 && a <= 0.01)); // 沒動第一句
  assert.ok(!p2.ranges.some(([a, b]) => a <= 11 && b >= 13 && a >= 11)); // 沒刪重點句
  const p3 = shrinkPlan(caps, 20, 2, emph, laugh);
  assert.equal(p3.reached, false);
  assert.ok(p3.removed <= 20 * 0.4 + 3, String(p3.removed));
  assert.equal(shrinkPlan(caps, 20, 30, emph, laugh).ranges.length, 0);
  assert.equal(shrinkPlan(caps.slice(0, 2), 20, 5, emph, laugh).ranges.length, 0);
});

test('處理紀錄：新的在前、最多 30 筆、統計做過哪些', () => {
  let l = [];
  for (let i = 0; i < 35; i++) l = pushLog(l, { id: String(i), kind: i % 2 ? 'hook' : 'chapters', label: 'x', at: i });
  assert.equal(l.length, MAX_LOG);
  assert.equal(l[0].id, '34');
  assert.deepEqual([...doneKinds(l)].sort(), ['chapters', 'hook']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateWords, exportTranscript, invertKeys, keysBetween, keysInRange, keysToEnd, keysFromStart, listPauses, matchMany, pauseRanges, remap, seamRanges, speakerCounts, speakerKeys, splitQuery, stepTime, suggestPauseMin } from '../src/lib/transcriptPlus.ts';

const mk = (text, start, step = 0.3, id = 'c') => [...text].map((ch, i) => ({ key: `${id}#${i}`, text: ch, start: start + i * step, end: start + i * step + step * 0.8 }));

test('建議停頓門檻：停頓太少不建議，夠多取第 70 百分位並限制範圍', () => {
  assert.equal(suggestPauseMin(mk('你好嗎', 0)), null);
  const toks = []; let t = 0;
  [0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.2, 1.5, 2.5, 4].forEach((g, i) => { toks.push({ key: `a#${i}`, text: 'x', start: t, end: t + 0.2 }); t += 0.2 + g; });
  toks.push({ key: 'a#99', text: 'x', start: t, end: t + 0.2 });
  assert.equal(suggestPauseMin(toks), 1.5);
  assert.equal(suggestPauseMin([...toks].map((x) => x)), 1.5);
});

test('停頓清單與範圍：逐個排除、縮短只剪超過保留的那截', () => {
  const toks = [{ key: 'a#0', text: '你', start: 0, end: 0.5 }, { key: 'a#1', text: '好', start: 1.5, end: 2 }, { key: 'a#2', text: '嗎', start: 2.1, end: 2.5 }, { key: 'a#3', text: '啊', start: 4, end: 4.5 }];
  const rows = listPauses(toks, 0.8);
  assert.deepEqual(rows.map((r) => [r.start, r.end, r.len]), [[0.5, 1.5, 1], [2.5, 4, 1.5]]);
  assert.equal(rows[0].before, '你'); assert.equal(rows[0].after, '好嗎啊');
  assert.deepEqual(pauseRanges(rows, new Set(), 'cut'), [[0.5, 1.5], [2.5, 4]]);
  assert.deepEqual(pauseRanges(rows, new Set([rows[0].id]), 'shorten'), [[2.8, 4]]);
  assert.deepEqual(pauseRanges(listPauses([{ key: 'a#0', text: 'a', start: 0, end: 1 }, { key: 'a#1', text: 'b', start: 1.35, end: 2 }], 0.3), new Set(), 'shorten'), []); // 停頓只比保留多 0.05 秒，不值得剪
});

test('估算逐字時間：平均分配、標點黏前字、合起來等於原文', () => {
  const w = estimateWords('你好，世界！', 0, 4);
  assert.deepEqual(w.map((x) => x.text), ['你', '好，', '世', '界！']);
  assert.equal(w.map((x) => x.text).join(''), '你好，世界！');
  assert.deepEqual([w[0].start, w[3].end], [0, 4]);
  assert.equal(w[1].start, w[0].end);
  assert.equal(estimateWords('好', 0, 3), null);
  assert.equal(estimateWords('你好', 0, 0.1), null);
  assert.deepEqual(estimateWords('「你好」', 0, 2).map((x) => x.text), ['「你', '好」']);
});

test('選取：反選、範圍、到結尾、從開頭、時間範圍', () => {
  const toks = mk('一二三四五', 0);
  assert.deepEqual([...invertKeys(toks, new Set(['c#1', 'c#3']))], ['c#0', 'c#2', 'c#4']);
  assert.equal(keysBetween(toks, 'c#3', 'c#1').size, 3);
  assert.equal(keysBetween(toks, 'c#3', 'zz').size, 0);
  assert.deepEqual([...keysToEnd(toks, 'c#3')], ['c#3', 'c#4']);
  assert.deepEqual([...keysFromStart(toks, 'c#1')], ['c#0', 'c#1']);
  assert.deepEqual([...keysInRange(toks, 0.4, 0.9)].sort(), ['c#1', 'c#2']);
});

test('剪接點試聽：前後各一秒、貼近的合併、不超出影片', () => {
  assert.deepEqual(seamRanges([[5, 6]], 20), [[4, 5], [6, 7]]);
  assert.deepEqual(seamRanges([[0.5, 1], [2, 3]], 20), [[0, 0.5], [1, 3], [3, 4]].slice(0, 0).concat([[0, 0.5], [1, 2], [3, 4]]));
  assert.deepEqual(seamRanges([[1, 2], [3, 4]], 20, 1), [[0, 1], [2, 3], [4, 5]]);
  assert.deepEqual(seamRanges([[19.5, 20]], 20), [[18.5, 19.5]]);
  assert.deepEqual(seamRanges([], 20), []);
});

test('多關鍵字搜尋：用頓號分隔、依出現順序、各自計數', () => {
  assert.deepEqual(splitQuery('那個、就是， 然後;那個'), ['那個', '就是', '然後']);
  const toks = mk('就是那個然後', 0);
  const r = matchMany(toks, '那個、就是');
  assert.deepEqual(r.starts, ['c#0', 'c#2']);
  assert.deepEqual([r.keys.size, r.counts['那個'], r.counts['就是']], [4, 1, 1]);
  assert.equal(matchMany(toks, '').starts.length, 0);
});

test('說話者：選取某位的全部句子、計數', () => {
  const lines = [{ id: 'a', speaker: 'A', tokens: mk('你好', 0, 0.3, 'a') }, { id: 'b', tokens: mk('嗯', 1, 0.3, 'b') }, { id: 'c', speaker: 'A', tokens: mk('再見', 2, 0.3, 'c') }];
  assert.equal(speakerKeys(lines, 'A').size, 4);
  assert.deepEqual(speakerCounts(lines), { A: 2 });
});

test('時間重算與匯出：原稿、剪掉後、說話者、三種格式', () => {
  assert.deepEqual([remap(1, [[2, 3]]), remap(2.5, [[2, 3]]), remap(5, [[2, 3]])], [1, 2, 4]);
  const a = mk('你好嗎', 0, 1, 'a'), b = mk('嗯嗯', 4, 1, 'b');
  const lines = [{ start: 0, end: 3, text: '你好嗎', speaker: 'A', tokens: a }, { start: 4, end: 6, text: '嗯嗯', tokens: b }];
  const picked = new Set(['a#1', 'b#0', 'b#1']);
  const before = exportTranscript(lines, picked, [], { format: 'txt', mode: 'before' });
  assert.equal(before.text, 'A：你好嗎\n嗯嗯\n');
  const after = exportTranscript(lines, picked, [[1, 2], [4, 6]], { format: 'txt', mode: 'after' });
  assert.deepEqual([after.text, after.count], ['A：你嗎\n', 1]);
  const srt = exportTranscript(lines, new Set(), [], { format: 'srt', mode: 'before' });
  assert.ok(srt.text.startsWith('1\n00:00:00,000 --> 00:00:03,000\nA：你好嗎\n\n2\n00:00:04,000 --> 00:00:06,000\n嗯嗯\n'));
  const md = exportTranscript(lines, new Set(), [], { format: 'md', mode: 'before' });
  assert.equal(md.text, '**[00:00]** **A** 你好嗎\n\n**[00:04]** 嗯嗯\n');
  assert.deepEqual(exportTranscript([], new Set(), [], { format: 'srt', mode: 'before' }), { text: '', count: 0 });
  const un = [{ start: 0, end: 2, text: '整句', tokens: [{ key: 'u#*', text: '整句', start: 0, end: 2 }] }];
  assert.equal(exportTranscript(un, new Set(['u#*']), [[0, 2]], { format: 'txt', mode: 'after' }).count, 0);
});

test('前後跳轉：找下一個、上一個、沒有回傳 null', () => {
  assert.equal(stepTime([5, 1, 3, 3], 1, 1), 3);
  assert.equal(stepTime([5, 1, 3], 3, -1), 1);
  assert.equal(stepTime([5, 1, 3], 5, 1), null);
  assert.equal(stepTime([5, 1, 3], 1, -1), null);
  assert.equal(stepTime([], 0, 1), null);
});

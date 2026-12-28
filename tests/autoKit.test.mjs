import test from 'node:test';
import assert from 'node:assert/strict';
import { autoList, autoOver, buildKeywordMap, DEFAULT_AUTO_OPTS, emotionHints, fixLayout, layoutIssues, makeRule, matchCaptions, parseOff, parseRules, planAuto, removeAuto, replaceAuto, smartPositions, withSynonyms } from '../src/lib/autoKit.ts';

const cap = (id, text, start, end, y = 0.8, extra = {}) => ({ id, text, start, end, style: { size: 60, y }, ...extra });
const st = (id, stickerId, start, end, x, y, scale = 1, extra = {}) => ({ id, stickerId, start, end, x, y, scale, rotation: 0, opacity: 1, animation: 'pop', ...extra });
const zone = { top: 0.12, bottom: 0.22, left: 0.05, right: 0.15 };

test('規則：自訂規則、壞資料、同義詞、關掉內建', () => {
  const r = makeRule('r1', ' 太香了，超讚 、太香了 ', 'my:abc');
  assert.deepEqual([r.words, r.stickerId, r.enabled], [['太香了', '超讚'], 'my:abc', true]);
  assert.equal(makeRule('r', '  ', 'x'), null);
  assert.equal(makeRule('r', 'a', ''), null);
  assert.deepEqual(parseRules(JSON.stringify([r, { id: 'z', stickerId: 'a', words: [1] }, 5])).map((x) => x.id), ['r1']);
  assert.deepEqual(parseRules('壞'), []);
  assert.deepEqual(parseOff('["a",3]'), ['a']);
  const syn = withSynonyms({ 'badge-yummy': ['好吃'], other: ['沒有同義'] });
  assert.ok(syn['badge-yummy'].includes('超香') && syn['badge-yummy'].includes('好吃'));
  assert.deepEqual(syn.other, ['沒有同義']);
  const map = buildKeywordMap({ a: ['免費'], b: ['好吃'] }, [{ ...r, stickerId: 'a', words: ['送你'] }, { id: 'x', stickerId: 'c', words: ['停用'], enabled: false }], ['b'], true);
  assert.deepEqual(Object.keys(map).sort(), ['a']);
  assert.ok(map.a.includes('送你') && map.a.includes('免錢'));
  assert.deepEqual(buildKeywordMap({ a: ['免費'] }, [], [], false).a, ['免費']);
});

test('比對：同義詞命中、逐字時間、gap、為什麼命中', () => {
  const caps = [cap('1', '這個真的超香', 2, 4), cap('2', '太香了', 3, 5), cap('3', '免費送', 20, 22, 0.8, { words: [{ text: '免', start: 20.5 }, { text: '費', start: 20.8 }, { text: '送', start: 21 }] }), cap('r', '好吃', 0, 1, 0.8, { role: 'title' })];
  const m = matchCaptions(caps, buildKeywordMap({ 'badge-yummy': ['好吃'], 'badge-free': ['免費'] }, [], [], true), 6);
  assert.deepEqual(m.map((x) => [x.stickerId, x.word, x.time]), [['badge-yummy', '超香', 2], ['badge-free', '免費', 20.5]]);
  assert.equal(m[0].text, '這個真的超香');
});

test('挑選與限制：每張最多、總數、已存在不重複', () => {
  const ms = [0, 10, 20, 30].map((t) => ({ stickerId: 'a', time: t })).concat([{ stickerId: 'b', time: 5 }]);
  const o = { ...DEFAULT_AUTO_OPTS, maxPer: 2, maxTotal: 3 };
  assert.deepEqual(planAuto(ms, o, []).map((m) => m.time), [0, 5, 10]);
  assert.deepEqual(planAuto(ms, { ...o, maxPer: 0, maxTotal: 0 }, [{ stickerId: 'a', start: 10 }]).length, 4);
  assert.deepEqual(autoOver({ ...DEFAULT_AUTO_OPTS, size: 'L', length: 99, anim: 'none' }, 2), { start: 2, end: 17, scale: 1.5, animation: 'none' });
});

test('智慧擺放：避開字幕、已有貼紙與安全區，擠滿也有位置', () => {
  const W = 1080, H = 1920;
  const [a] = smartPositions([{ time: 1, length: 3, scale: 1 }], [], [], zone, W, H);
  assert.deepEqual(a, { x: 0.7, y: 0.3 });
  const capHigh = [cap('c', '字幕', 0, 5, 0.3)];
  const [b] = smartPositions([{ time: 1, length: 3, scale: 1 }], [], capHigh, zone, W, H);
  assert.notDeepEqual(b, a);
  assert.ok(Math.abs(b.y - 0.3) > 0.1);
  const two = smartPositions([{ time: 1, length: 3, scale: 1 }, { time: 2, length: 3, scale: 1 }], [], [], zone, W, H);
  assert.notDeepEqual(two[0], two[1]);
  const later = smartPositions([{ time: 10, length: 3, scale: 1 }], [st('x', 'f', 0, 3, 0.7, 0.3)], [], zone, W, H);
  assert.deepEqual(later[0], a);
  const right = smartPositions([{ time: 1, length: 3, scale: 3 }], [], [], zone, W, H)[0];
  assert.ok(right.x + (1080 * 0.3 * 3) / 2 / W <= 1 - zone.right + 1e-3 || right.x <= 0.5);
  const full = smartPositions(Array.from({ length: 12 }, () => ({ time: 1, length: 3, scale: 1 })), [], [], zone, W, H);
  assert.equal(full.length, 12);
});

test('語氣建議：笑聲、愛、驚嘆、問句、刪節號，且不重複', () => {
  const caps = [cap('1', '哈哈太好笑', 1, 2), cap('2', '真的嗎？', 20, 22), cap('3', '好棒！', 40, 42), cap('4', '我愛你', 60, 62), cap('5', '嗯…', 80, 82), cap('6', '普通句子', 90, 92), cap('7', '哈哈哈', 3, 4), cap('t', '哈哈', 5, 6, 0.8, { role: 'title' })];
  const h = emotionHints(caps, []);
  assert.deepEqual(h.map((x) => x.stickerId), ['face-laugh', 'face-thinking', 'face-wow', 'face-love', 'face-speechless']);
  assert.equal(emotionHints(caps, [{ stickerId: 'face-laugh', start: 1.5 }]).some((x) => x.stickerId === 'face-laugh'), false);
});

test('版面檢查：太小、太短、疊住、太擠、平台與字幕，並能修正', () => {
  const W = 1080, H = 1920;
  const list = [st('a', 'f1', 0, 5, 0.5, 0.4, 0.1), st('b', 'f2', 0, 0.5, 0.2, 0.4), st('c', 'f3', 0, 5, 0.5, 0.5), st('d', 'f4', 0, 5, 0.5, 0.5), st('e', 'f5', 0, 5, 0.5, 0.5, 1, { shape: {} }), st('f', 'f6', 0, 5, 0.5, 0.95)];
  const issues = layoutIssues(list, [], zone, W, H);
  const kinds = (id) => issues.filter((i) => i.id === id).map((i) => i.kind).sort();
  assert.deepEqual(kinds('a'), ['small']);
  assert.deepEqual(kinds('b'), ['short']);
  assert.ok(kinds('d').includes('overlap'));
  assert.deepEqual(issues.filter((i) => i.kind === 'crowd').map((i) => i.id), ['d']);
  assert.deepEqual(kinds('e'), []);
  assert.ok(kinds('f').includes('platform'));
  const crowd = layoutIssues([1, 2, 3, 4].map((i) => st('s' + i, 'f', 0, 5, 0.1 * i, 0.3 + 0.05 * i, 0.3)), [], zone, W, H);
  assert.ok(crowd.some((i) => i.kind === 'crowd' && i.id === 's4'));
  const fx = fixLayout(list, issues);
  assert.ok(fx.fixed >= 3);
  assert.equal(fx.stickers.find((s) => s.id === 'a').scale, 0.4);
  assert.equal(fx.stickers.find((s) => s.id === 'b').end, 1.5);
  assert.equal(fixLayout(list, issues, ['small']).fixed, 1);
  assert.equal(fixLayout(list, []).stickers, list);
  const capIssue = layoutIssues([st('g', 'f', 0, 5, 0.5, 0.8)], [cap('c', '很長的字幕', 0, 5, 0.8)], zone, W, H);
  assert.ok(capIssue.some((i) => i.kind === 'caption'));
});

test('自動結果：清單、換張、刪除', () => {
  const list = [st('a', 'face-smile', 5, 8, 0, 0, 1, { auto: 'keyword', mediaId: 'm' }), st('b', 'face-wow', 1, 4, 0, 0, 1, { auto: 'emotion' }), st('c', 'face-wow', 2, 4, 0, 0)];
  assert.deepEqual(autoList(list).map((s) => s.id), ['b', 'a']);
  const r = replaceAuto(list, new Set(['a', 'c']), 'face-cry');
  assert.equal(r.changed, 1);
  assert.deepEqual([r.stickers[0].stickerId, r.stickers[0].mediaId, r.stickers[2].stickerId], ['face-cry', undefined, 'face-wow']);
  assert.equal(replaceAuto(list, new Set(['b']), 'face-wow').stickers, list);
  const d = removeAuto(list, new Set(['a', 'c']));
  assert.deepEqual([d.removed, d.stickers.map((s) => s.id)], [1, ['b', 'c']]);
  assert.equal(removeAuto(list, new Set(['c'])).stickers, list);
});

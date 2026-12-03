import test from 'node:test';
import assert from 'node:assert/strict';
import { applySpan, allHave, charStyles, lineOffsets, normalizeSpans, remapSpans, runsForLine, toSpans } from '../src/lib/captionSpans.ts';

test('套用顏色與加粗：相鄰同樣式合併，後蓋前，null 清掉', () => {
  let s = applySpan(undefined, 10, 2, 4, { color: '#ff0000' });
  s = applySpan(s, 10, 4, 6, { color: '#ff0000' });
  assert.deepEqual(s, [{ from: 2, to: 6, color: '#ff0000' }]);
  s = applySpan(s, 10, 3, 5, { bold: true });
  assert.deepEqual(s, [{ from: 2, to: 3, color: '#ff0000' }, { from: 3, to: 5, color: '#ff0000', bold: true }, { from: 5, to: 6, color: '#ff0000' }]);
  assert.ok(allHave(s, 10, 3, 5, 'bold'));
  assert.ok(!allHave(s, 10, 2, 5, 'bold'));
  s = applySpan(s, 10, 0, 10, { color: null, bold: null });
  assert.equal(s, undefined);
});

test('整理：壞顏色、超出範圍、空範圍都被清掉', () => {
  assert.equal(normalizeSpans('x', 5), undefined);
  assert.deepEqual(normalizeSpans([{ from: -3, to: 99, color: '#ABCDEF' }, { from: 1, to: 1, bold: true }, { from: 0, to: 2, color: 'red' }], 4), [{ from: 0, to: 4, color: '#abcdef' }]);
  assert.equal(charStyles([{ from: 0, to: 2, bold: true }], 3)[2], undefined);
});

test('改文字：沒被動到的前後樣式留著，中間改過的不帶樣式', () => {
  const spans = [{ from: 0, to: 2, color: '#ff0000' }, { from: 5, to: 7, bold: true }];
  // 「你好嗎今天天氣」把中間「嗎今」換成「呀」
  const next = remapSpans(spans, '你好嗎今天天氣', '你好呀天天氣');
  assert.deepEqual(next, [{ from: 0, to: 2, color: '#ff0000' }, { from: 4, to: 6, bold: true }]);
  assert.equal(remapSpans(undefined, 'a', 'b'), undefined);
  assert.equal(remapSpans([{ from: 0, to: 1, bold: true }], 'a', 'b'), undefined);
});

test('換行：每行的起點和行內段落', () => {
  const text = 'abcdef\ngh';
  const lines = ['abcd', 'ef', 'gh']; // 第一段被換行規則切成兩行
  assert.deepEqual(lineOffsets(text, lines), [0, 4, 7]);
  const spans = [{ from: 3, to: 8, color: '#00ff00' }];
  assert.deepEqual(runsForLine(spans, 0, 4), [{ from: 3, to: 4, color: '#00ff00' }]);
  assert.deepEqual(runsForLine(spans, 4, 2), [{ from: 0, to: 2, color: '#00ff00' }]);
  assert.deepEqual(runsForLine(spans, 7, 2), [{ from: 0, to: 1, color: '#00ff00' }]);
  assert.equal(toSpans([]), undefined);
});

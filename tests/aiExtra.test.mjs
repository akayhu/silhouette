import test from 'node:test';
import assert from 'node:assert/strict';
import { describeEstimate, estimateAsr, fitScale, groupForTranslation, isLongTranslation, pushLog, setTranslation, spreadTranslation, suspiciousCaptions, switchTranslation, translationLangs, withoutParts } from '../src/lib/aiExtra.ts';

test('辨識時間預估：精準模型比快速慢，文字說明下載狀態', () => {
  const a = estimateAsr(600, 'onnx-community/whisper-base'), b = estimateAsr(600, 'onnx-community/whisper-small');
  assert.ok(b.high > a.high && a.low < a.high);
  assert.match(describeEstimate(600, 'onnx-community/whisper-small', false), /下載約 250 MB/);
  assert.match(describeEstimate(600, 'onnx-community/whisper-small', true), /已下載/);
  assert.match(describeEstimate(30, 'onnx-community/whisper-base', null), /不到 1 分鐘/);
});

test('翻譯分組：短句併入前一句', () => {
  const g = groupForTranslation([{ id: 'a', text: '今天天氣很好' }, { id: 'b', text: '對啊' }, { id: 'c', text: '我們出去玩吧' }]);
  assert.deepEqual(g.map((x) => x.ids), [['a', 'b'], ['c']]);
  assert.equal(g[0].text, '今天天氣很好 對啊');
  const first = groupForTranslation([{ id: 'a', text: '好' }, { id: 'b', text: '我們開始吧' }]);
  assert.deepEqual(first.map((x) => x.ids), [['a', 'b']]);
  assert.deepEqual(groupForTranslation([{ id: 'a', text: '好' }]).map((x) => x.ids), [['a']]);
  const m = spreadTranslation(g[0], 'Nice day. Yes.');
  assert.equal(m.get('a'), 'Nice day. Yes.'); assert.equal(m.get('b'), '');
});

test('翻譯長度檢查與縮小', () => {
  const long = 'x'.repeat(100);
  assert.equal(isLongTranslation({ translation: long }), true);
  assert.equal(isLongTranslation({ translation: 'short one' }), false);
  assert.equal(fitScale('short'), 1);
  const s = fitScale(long);
  assert.ok(s >= 0.6 && s < 1);
  assert.equal(fitScale('x'.repeat(500)), 0.6);
  assert.equal(isLongTranslation({ translation: '這'.repeat(35) }), true);
});

test('多語言翻譯：換語言不蓋掉，可切回', () => {
  let c = { text: '你好', translation: 'Hello', translationOf: '你好', translationLang: 'en', translationScale: 0.8 };
  c = setTranslation(c, 'ja', 'こんにちは');
  assert.equal(c.translation, 'こんにちは'); assert.equal(c.translationLang, 'ja');
  assert.equal(c.translationStash.en.text, 'Hello');
  assert.equal(c.translationScale, undefined);
  assert.deepEqual([...translationLangs([c])].sort(), [['en', 1], ['ja', 1]]);
  const back = switchTranslation(c, 'en');
  assert.equal(back.translation, 'Hello'); assert.equal(back.translationStash.ja.text, 'こんにちは');
  assert.equal(switchTranslation(back, 'zh'), back);
  const again = setTranslation(back, 'en', 'Hi');
  assert.equal(again.translation, 'Hi'); assert.equal(again.translationStash.ja.text, 'こんにちは'); assert.equal(Object.keys(again.translationStash).length, 1);
  const plain = setTranslation({ text: 'a' }, 'en', 'A');
  assert.equal(plain.translationStash, undefined);
});

test('可疑句標記', () => {
  const list = [
    { id: 'ok', start: 0, end: 2, text: '這是一個正常的句子' },
    { id: 'fast', start: 2, end: 3, text: '這是一個非常非常非常長而且念得很快的句子啊' },
    { id: 'slow', start: 3, end: 9, text: '嗯啊' },
    { id: 'tiny', start: 9, end: 9.2, text: '哈哈哈哈' },
    { id: 'one', start: 10, end: 11, text: '好' },
    { id: 'empty', start: 12, end: 13, text: ' 。' },
  ];
  const r = Object.fromEntries(suspiciousCaptions(list).map((s) => [s.id, s.reason]));
  assert.deepEqual(Object.keys(r).sort(), ['empty', 'fast', 'one', 'slow', 'tiny']);
});

test('分類開關與工作紀錄', () => {
  const o = withoutParts({ motion: true, transitions: true, captions: true, stickers: true, x: 1 }, new Set(['stickers', 'motion']));
  assert.deepEqual([o.motion, o.stickers, o.transitions, o.x], [false, false, true, 1]);
  let log = [];
  for (let i = 0; i < 12; i++) log = pushLog(log, { id: String(i), label: 'a', detail: '', at: i, before: i });
  assert.equal(log.length, 8); assert.equal(log[0].id, '11');
});

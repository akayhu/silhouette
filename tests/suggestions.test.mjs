import test from 'node:test';
import assert from 'node:assert/strict';
import { meaningfulCaption, THRESHOLDS, audioSuggestions, captionSuggestions, cleanDismissed, gapSuggestions, lengthSuggestion, sortSuggestions, splitDismissed, splitPoint, validSens } from '../src/lib/suggestions.ts';

const cap = (id, start, end, text, extra = {}) => ({ id, start, end, text, style: {}, ...extra });
const N = THRESHOLDS.normal;

test('敏感度：嚴格比標準比寬鬆更容易提示', () => {
  const { strict, normal, loose } = THRESHOLDS;
  assert.ok(strict.weakRatio < normal.weakRatio && normal.weakRatio < loose.weakRatio);
  assert.ok(strict.similar > normal.similar && normal.similar > loose.similar);
  assert.ok(strict.gapSec < normal.gapSec && normal.gapSec < loose.gapSec);
  assert.ok(strict.maxCps < normal.maxCps && normal.maxCps < loose.maxCps);
  assert.equal(validSens('strict'), 'strict'); assert.equal(validSens('亂寫'), 'normal'); assert.equal(validSens(undefined), 'normal');
});

test('拆句點：選離中間最近的標點，沒標點就切正中間', () => {
  assert.equal(splitPoint('今天天氣很好，我們去公園玩吧'), 7);
  assert.equal(splitPoint('一二三四五六七八'), 4);
  assert.equal(splitPoint('好'), 0);
});

test('字幕太長：給出拆句時間點；太快：給出可以延長到哪裡', () => {
  const long = '這是一句非常非常非常長的字幕，長到畫面上一定會擠成好幾行';
  const s = captionSuggestions([cap('a', 0, 4, long)], N);
  assert.equal(s.length, 1);
  assert.equal(s[0].kind, 'caption-long');
  assert.equal(s[0].fix.type, 'split');
  assert.ok(s[0].fix.at > 0 && s[0].fix.at < 4);
  const fast = captionSuggestions([cap('a', 0, 0.5, '太快了吧真的'), cap('b', 5, 6, '下一句')], N);
  assert.equal(fast[0].kind, 'caption-fast');
  assert.equal(fast[0].fix.type, 'extend');
  assert.ok(fast[0].fix.end > 0.5 && fast[0].fix.end < 5);
  // 後面緊接著下一句、沒有空間：只提醒不給處理
  const tight = captionSuggestions([cap('a', 0, 0.5, '太快了吧真的'), cap('b', 0.55, 2, '下一句')], N);
  assert.equal(tight[0].fix, undefined);
  assert.deepEqual(captionSuggestions([cap('a', 0, 3, '正常的一句話'), cap('f', 0, 0.2, '花字很短也沒關係', { role: 'flower' })], N), []);
});

test('字幕空檔：至少 3 句字幕才判斷；前後各留 0.3 秒；門檻跟著敏感度', () => {
  const caps = [cap('a', 0, 2, 'a'), cap('b', 10, 12, 'b'), cap('c', 13, 14, 'c')];
  const g = gapSuggestions(caps, 20, N);
  assert.equal(g.length, 1);
  assert.deepEqual([g[0].fix.from, g[0].fix.to], [2.3, 9.7]);
  assert.equal(g[0].key, 'gap:2');
  assert.equal(gapSuggestions(caps, 20, THRESHOLDS.loose).length, 0); // 空 8 秒 < 寬鬆的 10 秒
  assert.equal(gapSuggestions([caps[0], caps[1]], 20, N).length, 0); // 字幕太少
});

const A = (id, volume, extra = {}) => ({ clip: { id, mediaId: 'm', start: 0, in: 0, out: 30, volume, ...extra }, category: 'music' });
test('配樂：閃避關掉且音量大＝高優先；閃避開著但音量很大＝中；沒人聲不提示', () => {
  assert.equal(audioSuggestions([A('m1', 0.5)], 30, true, true)[0].fix.type, 'duck-on');
  assert.equal(audioSuggestions([A('m1', 0.5)], 30, true, true)[0].severity, 'high');
  const v = audioSuggestions([A('m1', 0.8, { fadeOut: 2 })], 30, true, false);
  assert.equal(v[0].fix.type, 'music-volume'); assert.deepEqual(v[0].fix.audioIds, ['m1']);
  assert.deepEqual(audioSuggestions([A('m1', 0.8, { fadeOut: 2 })], 30, false, true), []);
  assert.deepEqual(audioSuggestions([{ ...A('m1', 0.9), category: 'sfx' }], 30, true, true), []);
});

test('結尾：配樂放到最後沒淡出才提示；已有淡出或沒放到最後就不提示', () => {
  const e = audioSuggestions([A('m1', 0.2)], 30, false, false);
  assert.equal(e.length, 1); assert.equal(e[0].fix.type, 'fade-out'); assert.ok(e[0].fix.seconds >= 0.5 && e[0].fix.seconds <= 2);
  assert.equal(audioSuggestions([A('m1', 0.2, { fadeOut: 1 })], 30, false, false).length, 0);
  assert.equal(audioSuggestions([A('m1', 0.2, { out: 10 })], 30, false, false).length, 0);
  assert.equal(audioSuggestions([A('m1', 0.2)], 2, false, false).length, 0);
});

test('太長提醒：只有直式超過 90 秒', () => {
  assert.equal(lengthSuggestion(120, '9:16').length, 1);
  assert.equal(lengthSuggestion(120, '16:9').length, 0);
  assert.equal(lengthSuggestion(60, '9:16').length, 0);
});

test('排序與忽略：重要的先，同重要性依時間；忽略的分開放；讀回來會過濾', () => {
  const S = (key, severity, at) => ({ key, kind: 'gap', severity, title: key, detail: '', at });
  const list = [S('a', 'low', 1), S('b', 'high', 9), S('c', 'mid', 5), S('d', 'mid', 2), S('e', 'mid')];
  assert.deepEqual(sortSuggestions(list).map((s) => s.key), ['b', 'd', 'c', 'e', 'a']);
  const { active, ignored } = splitDismissed(list, new Set(['b', 'zz']));
  assert.deepEqual(active.map((s) => s.key), ['a', 'c', 'd', 'e']);
  assert.deepEqual(ignored.map((s) => s.key), ['b']);
  assert.deepEqual(cleanDismissed(['a', 'a', 3, 'x'.repeat(100), null]), ['a']);
  assert.deepEqual(cleanDismissed('壞'), []);
});

test('字幕有沒有內容：只有語助詞不算', () => {
  assert.equal(meaningfulCaption('嗯，那個，就是…'), false);
  assert.equal(meaningfulCaption('大家好'), true);
  assert.equal(meaningfulCaption('啊'), false);
  assert.equal(meaningfulCaption('今天要教你三個技巧'), true);
});

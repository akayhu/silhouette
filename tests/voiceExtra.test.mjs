import test from 'node:test';
import assert from 'node:assert/strict';
import { activeRms, checkReadRules, COMMON_READINGS, fadeParts, mergeReadings, normalizeParts, overlapCount, placeStart, processParts } from '../src/lib/voiceExtra.ts';
import { applyReading, parseReadRules, parseScript } from '../src/lib/voiceScript.ts';

const tone = (n, amp, pad = 0) => Float32Array.from({ length: n + pad * 2 }, (_, i) => (i < pad || i >= n + pad ? 0 : Math.sin(i / 5) * amp));

test('響度統一：大小聲拉到接近，前後靜音不影響', () => {
  const [a, b, c] = normalizeParts([tone(4000, 0.05, 2000), tone(4000, 0.5), new Float32Array(100)]);
  const ra = activeRms(a), rb = activeRms(b);
  assert.ok(Math.abs(ra - rb) / rb < 0.05, `${ra} ${rb}`);
  assert.equal(c.length, 100);
  assert.equal(c.every((v) => v === 0), true);
  const peak = Math.max(...b.map(Math.abs));
  assert.ok(peak <= 0.98 + 1e-6);
  const same = tone(1000, 0.1414);
  assert.equal(normalizeParts([same], -20)[0], same);
});

test('響度統一：增益有上下限', () => {
  const quiet = normalizeParts([tone(2000, 0.001)])[0];
  assert.ok(Math.max(...quiet.map(Math.abs)) <= 0.001 * 4 + 1e-9);
  const loud = normalizeParts([tone(2000, 0.95)])[0];
  assert.ok(Math.max(...loud.map(Math.abs)) < 0.95);
});

test('接縫淡化：頭尾歸零、中間不動、短句保護', () => {
  const x = Float32Array.from({ length: 1000 }, () => 1);
  const [y] = fadeParts([x], 8000, 30);
  assert.equal(y[0], 0); assert.equal(y[y.length - 1], 0);
  assert.equal(y[500], 1);
  assert.equal(x[0], 1);
  const short = Float32Array.from({ length: 10 }, () => 1);
  assert.equal(fadeParts([short], 8000, 30)[0][5] <= 1, true);
  assert.equal(processParts([x], 8000, { normalize: false, fade: false })[0], x);
});

test('放置位置', () => {
  const spans = [{ start: 2, end: 5 }, { start: 6, end: 8 }];
  assert.equal(placeStart('playhead', 3, 1, spans), 3);
  assert.equal(placeStart('after', 0, 1, spans), 8);
  assert.equal(placeStart('after', 20, 1, spans), 20);
  assert.equal(placeStart('free', 0, 1.5, spans), 0);
  assert.equal(placeStart('free', 3, 0.5, spans), 5);
  assert.equal(placeStart('free', 3, 2, spans), 8);
  assert.equal(placeStart('free', 5, 1, spans), 5);
  assert.equal(placeStart('free', 3, 1, []), 3);
  assert.equal(overlapCount(spans, 3, 1), 1);
  assert.equal(overlapCount(spans, 5, 1), 0);
  assert.equal(overlapCount(spans, 1, 10), 2);
});

test('讀音字典檢查', () => {
  const r = checkReadRules('iPhone => 愛風\n亂寫一行\n => 空\nAI =>\niPhone => 蘋果\nA => B\nB => C');
  assert.deepEqual(r.rules.map((x) => x.from), ['iPhone', 'A', 'B']);
  const reasons = r.issues.map((i) => i.reason).join('|');
  assert.ok(/少了/.test(reasons) && /原文是空/.test(reasons) && /念法是空/.test(reasons) && /前面已經有/.test(reasons));
  assert.equal(r.issues.find((i) => /少了/.test(i.reason)).line, 2);
  assert.ok(r.issues.some((i) => /不會再被換一次/.test(i.reason)));
  assert.equal(checkReadRules('').issues.length, 0);
});

test('字典替換只掃一次，不連鎖', () => {
  const rules = parseReadRules('A => B\nB => C\niPhone => 愛風');
  assert.equal(applyReading('A B', rules, false), 'B C');
  assert.equal(applyReading('iPhone 15', parseReadRules('iPhone => 愛風'), false), '愛風 15');
  assert.equal(applyReading('a.b', parseReadRules('a.b => X'), false), 'X');
  assert.equal(applyReading('axb', parseReadRules('a.b => X'), false), 'axb');
  assert.equal(applyReading('Wi-Fi (x)', parseReadRules('(x) => 叉'), false), 'Wi-Fi 叉');
});

test('常用讀音：不重複加', () => {
  const m = mergeReadings('iPhone => 我自己的', COMMON_READINGS);
  assert.equal(m.added, COMMON_READINGS.length - 1);
  assert.ok(m.text.startsWith('iPhone => 我自己的'));
  assert.equal(mergeReadings(m.text, COMMON_READINGS).added, 0);
  assert.equal(mergeReadings('', ['a => b']).text, 'a => b');
});

test('音量標記：[量] 往後的句子都套用，字幕不顯示', () => {
  const items = parseScript('大家好。[量0.5]小聲說。再來一句。[量1]回來了。[量9]太大。');
  assert.deepEqual(items.map((i) => i.volume), [1, 0.5, 0.5, 1, 2]);
  assert.ok(items.every((i) => !/量/.test(i.display)));
  assert.equal(parseScript('[量0.01]好')[0].volume, 0.1);
  assert.equal(parseScript('一般的句子。')[0].volume, 1);
});

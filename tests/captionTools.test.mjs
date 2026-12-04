import test from 'node:test';
import assert from 'node:assert/strict';
import { convertText, convertCaptions, detectScript } from '../src/lib/captionConvert.ts';
import { addEmojis, removeEmojis, pickEmoji, stripEmoji } from '../src/lib/captionEmoji.ts';
import { SAFE_ZONES, checkSafeZone, moveToSafe } from '../src/lib/captionSafe.ts';
import { speakerOf, applySpeakers, turnsFromGaps } from '../src/lib/captionSpeakers.ts';
import { splitText, reflowLong, mergeShort, toParagraphs } from '../src/lib/captionReflow.ts';
import { nudgeWord, rescaleWords, wordProblems } from '../src/lib/captionWordTime.ts';
import { cnToNumber, digitsToArabic, fullWidthPunct, cjkSpacing, tidyText, tidyCaptions } from '../src/lib/captionTidy.ts';
import { BUILTIN_TEMPLATES, makeTemplate, applyTemplate, parseTemplates } from '../src/lib/captionTemplates.ts';
import { findSuspects, applySuspectFixes } from '../src/lib/captionSuspect.ts';

const cap = (id, start, end, text, style = {}) => ({ id, start, end, text, style: { size: 48, y: 0.8, color: '#fff', ...style } });

test('簡繁轉換：字形與兩岸用語', () => {
  assert.equal(convertText('这个视频的软件很好用', 's2t'), '這個影片的軟體很好用');
  assert.equal(convertText('這個影片', 't2s', false), '这个影片');
  assert.equal(convertText('abc 123', 's2t'), 'abc 123');
  assert.equal(detectScript('这个视频'), 'simplified');
  assert.equal(detectScript('這個影片'), 'traditional');
  const r = convertCaptions([cap('a', 0, 1, '开始'), cap('b', 1, 2, '好')], 's2t');
  assert.equal(r.changed, 1);
  assert.equal(r.captions[0].text, '開始');
});

test('表情符號：依關鍵字加、不重複、可移除', () => {
  assert.equal(pickEmoji('今天去喝咖啡'), '☕');
  assert.equal(pickEmoji('就是這樣的句子'), null);
  assert.equal(pickEmoji('已經有了☕'), null);
  const r = addEmojis([cap('a', 0, 1, '喝咖啡'), cap('b', 1, 2, '再來一杯咖啡'), cap('c', 2, 3, '好便宜')]);
  assert.equal(r.added, 2);
  assert.equal(r.captions[1].text, '再來一杯咖啡');
  assert.ok(r.captions[2].text.endsWith('💰'));
  const back = removeEmojis(r.captions);
  assert.equal(back.captions[0].text, '喝咖啡');
  assert.equal(stripEmoji('好❤️ 的'), '好 的');
});

test('安全區：太低的字幕被移上來，花字不管', () => {
  const caps = [cap('low', 0, 1, '很低的字幕', { y: 0.95 }), cap('ok', 1, 2, '正常', { y: 0.6 }), { ...cap('f', 0, 1, '花字', { y: 0.99 }), role: 'flower' }];
  const issues = checkSafeZone(caps, SAFE_ZONES.tiktok.zone, 1080, 1920);
  assert.deepEqual(issues.map((i) => i.id), ['low']);
  assert.ok(issues[0].fixY < 0.78);
  const { captions, moved } = moveToSafe(caps, issues);
  assert.equal(moved, 1);
  assert.equal(checkSafeZone(captions, SAFE_ZONES.tiktok.zone, 1080, 1920).length, 0);
});

test('說話者：對應、配色、前綴、停頓備案', () => {
  const caps = [cap('a', 0, 2, '你好'), cap('b', 3, 5, '嗨'), cap('c', 5.2, 6, '再見')];
  const who = speakerOf(caps, [{ start: 0, end: 2.5, speaker: 0 }, { start: 2.5, end: 6, speaker: 1 }]);
  assert.deepEqual([...who.values()], [0, 1, 1]);
  const r = applySpeakers(caps, who, { color: true, prefix: true });
  assert.equal(r.captions[1].text, 'B：嗨');
  assert.notEqual(r.captions[0].style.color, r.captions[1].style.color);
  assert.equal(applySpeakers(r.captions, who, { color: true, prefix: true }).changed, 0);
  assert.deepEqual(turnsFromGaps(caps, 0.9).map((t) => t.speaker), [0, 1, 1]);
});

test('斷句重排：長句拆開、短句合併、段落', () => {
  const parts = splitText('今天我們來介紹手沖咖啡的技巧，但是水溫太高會變苦，所以要注意', 12);
  assert.ok(parts.length >= 3 && parts.every((p) => [...p].length <= 14), JSON.stringify(parts));
  let n = 0;
  const r = reflowLong([cap('a', 0, 6, '今天我們來介紹手沖咖啡的技巧，但是水溫太高會變苦')], 12, () => 'n' + n++);
  assert.ok(r.split === 1 && r.captions.length >= 2);
  assert.equal(r.captions[0].start, 0);
  assert.equal(r.captions.at(-1).end, 6);
  assert.ok(r.captions.every((c, i, a) => !i || Math.abs(c.start - a[i - 1].end) < 1e-6));
  const m = mergeShort([cap('a', 0, 0.5, '好'), cap('b', 0.6, 2, '我們開始'), cap('c', 5, 7, '很長的另外一句話')]);
  assert.equal(m.merged, 1);
  assert.equal(m.captions[0].text, '好我們開始');
  assert.equal(toParagraphs([cap('a', 0, 1, '第一句'), cap('b', 1.2, 2, '第二句'), cap('c', 5, 6, '新段落')]), '第一句第二句\n\n新段落');
});

test('逐字微調：不越界、保持順序', () => {
  const w = [{ text: '你', start: 0, end: 0.4 }, { text: '好', start: 0.4, end: 0.8 }, { text: '嗎', start: 0.8, end: 1.2 }];
  const a = nudgeWord(w, 1, 0.1);
  assert.equal(a[1].start, 0.5);
  assert.equal(a[0].end, 0.5);
  assert.equal(nudgeWord(w, 1, 5)[1].start, 0.76);
  assert.equal(nudgeWord(w, 1, -5)[1].start, 0.04);
  assert.deepEqual(wordProblems(w), []);
  const s = rescaleWords(w, 10, 12);
  assert.equal(s[0].start, 10);
  assert.ok(Math.abs(s[2].end - 12) < 1e-9);
});

test('文字統一：中文數字、標點、中英間距', () => {
  assert.equal(cnToNumber('三百五十'), 350);
  assert.equal(cnToNumber('十二'), 12);
  assert.equal(cnToNumber('兩千零五'), null === 0 ? 0 : 2005);
  assert.equal(cnToNumber('一萬兩千'), 12000);
  assert.equal(digitsToArabic('只要三百五十元，買兩個'), '只要350元，買2個');
  assert.equal(digitsToArabic('一起去二手店'), '一起去二手店');
  assert.equal(fullWidthPunct('好,走吧!1,000 12:30'), '好，走吧！1,000 12:30');
  assert.equal(cjkSpacing('用iPhone15拍'), '用 iPhone15 拍');
  assert.equal(tidyText('用iPhone拍,三十個', { digits: true, punct: true, spacing: 'add' }), '用 iPhone 拍，30 個');
  assert.equal(tidyCaptions([cap('a', 0, 1, '好')], { digits: true }).changed, 0);
});

test('樣式範本：套用、存取、壞資料', () => {
  const t = makeTemplate('  我的樣式  ', { color: '#f00', x: 0.2, size: 50 }, 't1');
  assert.equal(t.style.x, undefined);
  const r = applyTemplate([cap('a', 0, 1, 'x'), { ...cap('f', 0, 1, 'y'), role: 'flower' }], null, BUILTIN_TEMPLATES[0]);
  assert.equal(r.changed, 1);
  assert.equal(r.captions[0].style.size, 44);
  assert.equal(r.captions[0].style.y, 0.88);
  assert.equal(parseTemplates('壞掉').length, 0);
  assert.equal(parseTemplates(JSON.stringify([t, { id: 1 }])).length, 1);
});

test('疑點檢查：重複、疊字、同音字、稀疏', () => {
  const caps = [cap('a', 0, 2, '今天天氣很好'), cap('b', 2, 4, '今天天氣很好'), cap('c', 4, 6, '他跑的很快'), cap('d', 6, 8, '以經結束了'), cap('e', 8, 14, '好'), cap('f', 14, 16, '我我我想說')];
  const s = findSuspects(caps);
  const kinds = (id) => s.filter((x) => x.id === id).map((x) => x.kind);
  assert.deepEqual(kinds('a'), []);
  assert.deepEqual(kinds('b'), ['dup']);
  assert.deepEqual(kinds('c'), ['homophone']);
  assert.deepEqual(kinds('d'), ['homophone']);
  assert.deepEqual(kinds('e'), ['sparse']);
  assert.deepEqual(kinds('f'), ['stutter']);
  const fixed = applySuspectFixes(caps, s);
  assert.equal(fixed.captions[2].text, '他跑得很快');
  assert.equal(fixed.captions[3].text, '已經結束了');
  assert.equal(fixed.captions[5].text, '我想說');
});

// ---- 文字剪輯輔助 ----
import { findPauses, shortenPauses, matchText, findPhrases, findStutters, complement, mergeRanges, speechStats, lineSpeed, seamFades } from '../src/lib/transcriptTools.ts';
const tk = (words) => { let t = 0; return words.map(([text, gap = 0, len = 0.3], i) => { t += gap; const o = { key: `c#${i}`, text, start: t, end: t + len }; t += len; return o; }); };

test('文字剪輯：停頓與縮短', () => {
  const toks = tk([['你'], ['好'], ['嗎', 1.0], ['我', 0.2], ['很', 0.7]]);
  assert.equal(findPauses(toks, 0.6).length, 2);
  assert.equal(findPauses(toks, 0.9).length, 1);
  const s = shortenPauses(toks, 0.8, 0.3);
  assert.equal(s.length, 1);
  assert.ok(Math.abs(s[0][1] - s[0][0] - 0.7) < 0.01);
  assert.equal(findPauses([{ key: 'x#*', text: '整句', start: 0, end: 1 }, { key: 'y#*', text: '另一句', start: 5, end: 6 }], 0.6).length, 0);
});

test('文字剪輯：搜尋跨字、口頭禪長詞優先', () => {
  const toks = tk([['那'], ['個'], ['咖'], ['啡'], ['就'], ['是'], ['然'], ['後'], ['呢']]);
  const m = matchText(toks, '咖啡');
  assert.deepEqual([...m.keys], ['c#2', 'c#3']);
  assert.deepEqual(m.starts, ['c#2']);
  const p = findPhrases(toks, ['然後', '然後呢', '那個']);
  assert.ok(p.has('c#8') && p.has('c#0') && p.has('c#1') && !p.has('c#2'));
  assert.equal(matchText(toks, '').keys.size, 0);
});

test('文字剪輯：結巴只留最後一組', () => {
  const toks = tk([['我'], ['我'], ['我'], ['想'], ['這'], ['個'], ['這'], ['個'], ['好'], ['，'], ['，']]);
  const s = findStutters(toks);
  assert.deepEqual([...s].sort(), ['c#0', 'c#1', 'c#4', 'c#5']);
  assert.equal(findStutters(tk([['好'], ['好吃']])).size, 0);
});

test('文字剪輯：反選與合併範圍', () => {
  assert.deepEqual(complement([[2, 4], [6, 7]], 10), [[0, 2], [4, 6], [7, 10]]);
  assert.deepEqual(complement([[0, 10]], 10), []);
  assert.deepEqual(complement([], 5), [[0, 5]]);
  assert.deepEqual(mergeRanges([[3, 4], [0, 1], [1.01, 2]]), [[0, 2], [3, 4]]);
});

test('文字剪輯：語速統計', () => {
  const toks = tk([['你'], ['好'], ['嗎', 0.5], ['嗯', 1.0]]);
  const s = speechStats(toks, (t) => t === '嗯');
  assert.equal(s.fillers, 1);
  assert.equal(s.longPauses, 1);
  assert.ok(s.pauseSeconds >= 1.4 && s.cpm > 0);
  assert.equal(lineSpeed(tk([['好']])), null);
  assert.equal(lineSpeed(tk([['一', 0, 0.1], ['二', 0, 0.1], ['三', 0, 0.1], ['四', 0, 0.1], ['五', 0, 0.1], ['六', 0, 0.1], ['七', 0, 0.1], ['八', 0, 0.1]])).level, 'fast');
});

test('文字剪輯：剪接處補音量淡化', () => {
  const clips = [{ mediaId: 'm', in: 0, out: 3 }, { mediaId: 'm', in: 5, out: 8 }, { mediaId: 'm', in: 8, out: 9 }, { mediaId: 'n', in: 0, out: 2 }];
  const r = seamFades(clips);
  assert.equal(r.seams, 1);
  assert.deepEqual(r.clips[0].volEnv, [{ t: 2.96, v: 1 }, { t: 3, v: 0 }]);
  assert.deepEqual(r.clips[1].volEnv, [{ t: 5, v: 0 }, { t: 5.04, v: 1 }]);
  assert.equal(r.clips[2].volEnv, undefined);
  const pre = [{ mediaId: 'm', in: 0, out: 3, volEnv: [{ t: 0, v: 0.5 }] }, { mediaId: 'm', in: 5, out: 8 }];
  assert.equal(seamFades(pre).clips[0].volEnv[0].v, 0.5);
});

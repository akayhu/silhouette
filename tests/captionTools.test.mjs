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

// ---- 語音 ----
import { parseScript, scriptTags, numToCn, readNumbers, parseReadRules, applyReading, fitToCaptions, cutAudioRange } from '../src/lib/voiceScript.ts';
import { trimSilence, highpass, compress, normalizeVoice, cleanVoice, findBreaths, findPops, softenSpans, removePops } from '../src/lib/voiceClean.ts';

test('語音：朗讀稿標記', () => {
  const items = parseScript('【男】大家好。[停1]【女】你好嗎？／[速1.5]快一點喔！');
  assert.deepEqual(items.map((i) => [i.display, i.tag, i.rate, i.pause]), [['大家好', '男', 1, 1], ['你好嗎？', '女', 1, 0.5], ['快一點喔！', '女', 1.5, null]]);
  assert.deepEqual(scriptTags(items), ['男', '女']);
  assert.equal(parseScript('3/15 開賣').length, 1);
  assert.equal(parseScript('日期 3/15 開賣')[0].pause, null);
});

test('語音：數字念法', () => {
  assert.deepEqual([350, 105, 200, 12, 20, 10, 1000, 10000, 12345, 100000, 2000, 10005].map(numToCn), ['三百五十', '一百零五', '兩百', '十二', '二十', '十', '一千', '一萬', '一萬兩千三百四十五', '十萬', '兩千', '一萬零五']);
  assert.equal(readNumbers('只要350元'), '只要三百五十元');
  assert.equal(readNumbers('3/15 開賣，打 5% 折'), '三月十五日 開賣，打 百分之五 折');
  assert.equal(readNumbers('12:30 集合，12:00 開始'), '十二點三十分 集合，十二點整 開始');
  assert.equal(readNumbers('2026年'), '二零二六年');
  assert.equal(readNumbers('電話 0912-345-678'), '電話 零九一二三四五六七八');
  assert.equal(readNumbers('3.5 公斤，1,000 元'), '三點五 公斤，一千 元');
});

test('語音：讀音字典', () => {
  const rules = parseReadRules('iPhone => 愛風\n行長 => 航長\n壞掉的一行');
  assert.equal(rules.length, 2);
  assert.equal(applyReading('iPhone 賣 350', rules, true), '愛風 賣 三百五十');
  assert.equal(applyReading('iPhone 350', rules, false), '愛風 350');
});

test('語音：配音對齊字幕與分句挖洞', () => {
  const clips = [{ id: 'a', start: 0, in: 0, out: 3 }, { id: 'b', start: 5, in: 3, out: 4 }, { id: 'c', start: 8, in: 0, out: 6 }];
  const caps = [{ start: 0, end: 2.8 }, { start: 5, end: 7 }, { start: 8, end: 10 }];
  const r = fitToCaptions(clips, caps);
  assert.equal(r.speeds.get('a'), 1.07);
  assert.equal(r.speeds.has('b'), false);
  assert.equal(r.speeds.get('c'), 1.15);
  assert.deepEqual(r.stillLong, ['c']);
  let n = 0;
  const cut = cutAudioRange([{ id: 'x', mediaId: 'v', start: 0, in: 0, out: 10 }, { id: 'y', mediaId: 'music', start: 0, in: 0, out: 10 }], new Set(['v']), 3, 5, () => 'n' + n++);
  assert.equal(cut.cut, 1);
  assert.deepEqual(cut.clips.map((c) => [c.id, c.start, c.in, c.out]), [['x', 0, 0, 3], ['n0', 5, 5, 10], ['y', 0, 0, 10]]);
});

const sr = 16000;
const tone = (sec, amp, f = 220) => Float32Array.from({ length: Math.floor(sec * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / sr));
const cat = (...p) => { const o = new Float32Array(p.reduce((a, x) => a + x.length, 0)); let k = 0; for (const x of p) { o.set(x, k); k += x.length; } return o; };
const quiet = (sec) => new Float32Array(Math.floor(sec * sr));
const noise = (sec, amp, seed = 1) => { let s = seed; return Float32Array.from({ length: Math.floor(sec * sr) }, () => { s = (s * 16807) % 2147483647; return amp * (s / 2147483647 - 0.5) * 2; }); };

test('語音：修剪空白、壓縮、標準化', () => {
  const x = cat(quiet(1), tone(1, 0.3), quiet(1.5), tone(1, 0.3), quiet(1));
  const t = trimSilence(x, sr, { maxGap: 0.6, gap: 0.25, head: 0.05, tail: 0.1 });
  const dur = t.samples.length / sr;
  assert.ok(Math.abs(dur - (0.05 + 1 + 0.25 + 1 + 0.1)) < 0.06, String(dur));
  assert.ok(t.removed > 2.5);
  const loud = cat(tone(1, 0.9), tone(1, 0.1));
  const c = compress(loud, sr);
  const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak(c.subarray(sr / 2, sr)) < 0.9 * 0.5);
  const n = normalizeVoice(tone(1, 0.05), sr, -18, -1);
  assert.ok(n.gainDb > 5 && peak(n.samples) <= 0.9);
  const low = highpass(tone(1, 0.5, 30), sr, 80);
  assert.ok(peak(low.subarray(sr / 2)) < 0.15);
  const cl = cleanVoice(x, sr);
  assert.ok(cl.stats.removed > 2 && cl.samples.length < x.length);
  const same = trimSilence(quiet(1), sr);
  assert.equal(same.removed, 0);
});

test('語音：換氣與爆音偵測', () => {
  const speech = tone(1, 0.4, 300);
  const breath = noise(0.35, 0.03);
  const x = cat(speech, breath, speech);
  const b = findBreaths(x, sr);
  assert.equal(b.length, 1);
  assert.ok(Math.abs(b[0].start - 1) < 0.1 && b[0].end - b[0].start > 0.2);
  assert.equal(findBreaths(cat(speech, quiet(0.5), speech), sr).length, 0);
  const pop = tone(0.05, 0.8, 60);
  const withPop = cat(tone(0.5, 0.2, 300), pop, tone(0.5, 0.2, 300));
  const p = findPops(withPop, sr);
  assert.equal(p.length, 1);
  assert.ok(Math.abs(p[0].start - 0.5) < 0.06);
  assert.equal(findPops(tone(1, 0.2, 300), sr).length, 0);
  const soft = softenSpans(x, sr, b, -14);
  const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  assert.ok(rms(soft.subarray(Math.floor(1.05 * sr), Math.floor(1.3 * sr))) < rms(x.subarray(Math.floor(1.05 * sr), Math.floor(1.3 * sr))) * 0.3);
  const fixed = removePops(withPop, sr, p);
  assert.ok(rms(fixed.subarray(Math.floor(0.5 * sr), Math.floor(0.55 * sr))) < rms(withPop.subarray(Math.floor(0.5 * sr), Math.floor(0.55 * sr))) * 0.5);
});

import { cutSpans } from '../src/lib/voiceClean.ts';
test('語音：剪掉指定範圍', () => {
  const x = tone(2, 0.4);
  const y = cutSpans(x, sr, [{ start: 0.5, end: 1 }]);
  assert.equal(y.length, x.length - sr / 2);
  assert.equal(cutSpans(x, sr, []).length, x.length);
});

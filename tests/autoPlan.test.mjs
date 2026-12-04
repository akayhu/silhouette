import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHook, fitToLength, makePlan, makeVariants, mergeRanges, planKeeps, removedParts, restoreRanges, DEFAULT_SETTINGS } from '../src/lib/autoPlan.ts';
import { rms, scoreSegments, isLaugh } from '../src/lib/autoScore.ts';
import { PLATFORMS, platformWarnings } from '../src/lib/platforms.ts';

const seg = (start, end, text, score = 0.5) => ({ start, end, text, score, tags: [] });
// 60 秒：說話段 [2,8] [9,14] [20,26] [40,46]，其餘安靜
const a = {
  from: 0,
  to: 60,
  silences: [[0, 1.5], [8.6, 8.9 + 0.1], [14.5, 19.5], [26.5, 39.5], [46.5, 60]],
  speech: [seg(2, 8, '大家好今天要介紹', 0.2), seg(9, 14, '這個真的超好用', 0.9), seg(20, 26, '另外還有一個功能', 0.5), seg(40, 46, '最後總結一下重點', 0.7)],
  fillers: [[8, 8.4]],
  retakes: [],
};

test('標準＋一般風格：跟原本的剪法一樣（扣掉空拍與語助詞，兩側各留 0.3 秒）', () => {
  const keeps = planKeeps(a, DEFAULT_SETTINGS);
  assert.ok(keeps.length >= 3);
  // 第一段是第一個有聲音的範圍（1.5 秒靜音之後）
  assert.ok(Math.abs(keeps[0][0] - 1.5) < 1e-9);
  // 全部都在非靜音範圍內
  for (const [x, y] of keeps) assert.ok(a.silences.every(([s, e]) => y <= s + 1e-9 || x >= e - 1e-9));
  // 語助詞 8–8.4 被扣掉
  assert.ok(keeps.every(([x, y]) => !(x < 8.4 && y > 8)));
});

test('強度：積極留得少、保守留得多；風格快節奏比沉穩剪得多', () => {
  const len = (s) => planKeeps(a, s).reduce((n, [x, y]) => n + y - x, 0);
  assert.ok(len({ ...DEFAULT_SETTINGS, intensity: 'tight' }) < len(DEFAULT_SETTINGS));
  assert.ok(len({ ...DEFAULT_SETTINGS, intensity: 'gentle' }) > len(DEFAULT_SETTINGS));
  assert.ok(len({ ...DEFAULT_SETTINGS, style: 'fast' }) < len({ ...DEFAULT_SETTINGS, style: 'calm' }));
  // 沉穩會把相隔很近的段落接起來，碎片比較少
  assert.ok(planKeeps(a, { ...DEFAULT_SETTINGS, style: 'calm' }).length <= planKeeps(a, DEFAULT_SETTINGS).length);
});

test('目標長度：剪到目標以內、先剪最不重要的、開場盡量保留', () => {
  const full = makePlan(a, DEFAULT_SETTINGS);
  const p = makePlan(a, { ...DEFAULT_SETTINGS, targetSec: 15 });
  assert.ok(p.kept <= 15.01 && p.reached);
  assert.ok(p.kept < full.kept);
  // 分數最高的那句（9–14）還在
  assert.ok(p.keeps.some(([x, y]) => x < 12 && y > 12));
  // 目標比現在還長：不動
  assert.deepEqual(makePlan(a, { ...DEFAULT_SETTINGS, targetSec: 500 }).keeps, full.keeps);
  // 目標小到剪不到：至少留一段，reached 為 false
  const tiny = fitToLength([[0, 10], [20, 30]], [seg(0, 10, 'a', 0.5), seg(20, 30, 'b', 0.6)], 1);
  assert.equal(tiny.keeps.length, 1);
  assert.equal(tiny.reached, false);
});

test('三種方案：沒目標是目前／更緊湊／更完整，有目標時換一組取捨會不同', () => {
  const v = makeVariants(a, DEFAULT_SETTINGS);
  assert.deepEqual(v.map((x) => x.label), ['目前設定', '更緊湊', '更完整']);
  assert.ok(v[1].plan.kept < v[0].plan.kept && v[2].plan.kept > v[0].plan.kept);
  const t = makeVariants(a, { ...DEFAULT_SETTINGS, targetSec: 20 });
  assert.deepEqual(t.map((x) => x.label), ['依重要度', '換一組取捨', '再換一組']);
  assert.ok(t.every((x) => x.plan.kept <= 20.01));
  // 固定種子：同樣的輸入，結果一樣
  assert.deepEqual(makeVariants(a, { ...DEFAULT_SETTINGS, targetSec: 20 })[1].plan.keeps, t[1].plan.keeps);
});

test('前後對照：剪掉的段落帶原因，可以還原', () => {
  const keeps = planKeeps(a, DEFAULT_SETTINGS);
  const parts = removedParts(a, keeps);
  assert.ok(parts.some((x) => x.reason === 'silence'));
  assert.ok(parts.some((x) => x.reason === 'filler'));
  const trimmed = makePlan(a, { ...DEFAULT_SETTINGS, targetSec: 15 });
  assert.ok(removedParts(a, trimmed.keeps).some((x) => x.reason === 'trim'));
  const back = restoreRanges(trimmed.keeps, [removedParts(a, trimmed.keeps).find((x) => x.reason === 'trim').range]);
  assert.ok(back.reduce((n, [x, y]) => n + y - x, 0) > trimmed.kept);
  assert.deepEqual(mergeRanges([[0, 2], [2, 4], [6, 8]]), [[0, 4], [6, 8]]);
  assert.deepEqual(mergeRanges([[0, 2], [2.4, 4]], 0.5), [[0, 4]]);
});

test('預告開頭：挑最抓人的一句（不是第一句）、長度 2.5～5 秒', () => {
  const keeps = planKeeps(a, DEFAULT_SETTINGS);
  const h = buildHook(a.speech, keeps);
  assert.equal(h.text, '這個真的超好用');
  assert.ok(h.range[1] - h.range[0] >= 2.5 && h.range[1] - h.range[0] <= 5);
  assert.equal(buildHook(a.speech.slice(0, 2), keeps), null);
  assert.equal(buildHook([], keeps), null);
});

test('評分：強調詞與笑聲加分，聲音大、語速快也加分', () => {
  const segs = [
    { start: 0, end: 4, text: '今天天氣不錯我們慢慢走', energy: 0.05 },
    { start: 5, end: 6, text: '哈哈哈哈哈好好笑', energy: 0.05 },
    { start: 7, end: 11, text: '大家平常都在做什麼事情呢', energy: 0.06 },
    { start: 12, end: 14, text: '真的超級好吃', energy: 0.3 },
  ];
  const s = scoreSegments(segs, (t) => /超|真的/.test(t));
  assert.ok(s[3].score > s[0].score && s[1].score > s[0].score);
  assert.ok(s[1].tags.includes('laugh') && s[3].tags.includes('emphasis') && s[3].tags.includes('loud'));
  assert.ok(s.every((x) => x.score >= 0 && x.score <= 1));
  assert.deepEqual(scoreSegments([], () => false), []);
  assert.ok(isLaugh('哈哈哈') && !isLaugh('你好'));
  const wave = new Float32Array(16000).fill(0.5);
  assert.ok(Math.abs(rms(wave, 16000, 0, 1) - 0.5) < 1e-6);
  assert.equal(rms(wave, 16000, 5, 6), 0);
});

test('平台預設：長度與比例提醒', () => {
  const tiktok = PLATFORMS.find((p) => p.id === 'tiktok');
  assert.equal(platformWarnings(tiktok, 45, '9:16').length, 0);
  assert.equal(platformWarnings(tiktok, 120, '9:16').length, 1);
  assert.equal(platformWarnings(tiktok, 120, '16:9').length, 2);
  assert.equal(platformWarnings(PLATFORMS.find((p) => p.id === 'youtube'), 900, '16:9').length, 0);
});

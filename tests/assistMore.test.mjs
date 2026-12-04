import test from 'node:test';
import assert from 'node:assert/strict';
import { findSensitive, maskText, muteRanges } from '../src/lib/sensitive.ts';
import { makeCopy, keywords } from '../src/lib/copywrite.ts';
import { paceReport } from '../src/lib/pace.ts';
import { estimateF0, assignSpeakers, mergeTurns, segmentF0 } from '../src/lib/speakerTurns.ts';
import { unifyAdjust, statOf } from '../src/lib/colorUnify.ts';
import { loadPrefs, savePrefs, recordRestore, suggestedKeeps, toggleKeep } from '../src/lib/autoPrefs.ts';
import { ctaFor } from '../src/lib/platforms.ts';

test('敏感詞：髒話、電話、Email，逐字時間精準', () => {
  const caps = [
    { id: 'a', start: 0, end: 4, text: '這個真的很靠北', words: [{ text: '這個真的很', start: 0, end: 2 }, { text: '靠北', start: 2, end: 3 }] },
    { id: 'b', start: 5, end: 9, text: '打給我 0912-345-678 或寄 a.b@mail.com' },
    { id: 'c', start: 10, end: 12, text: '幹', role: 'flower' },
  ];
  const hits = findSensitive(caps);
  assert.equal(hits.length, 3);
  assert.deepEqual([hits[0].kind, hits[0].start, hits[0].end, hits[0].precise], ['word', 2, 3, true]);
  assert.equal(hits[1].kind, 'phone');
  assert.equal(hits[2].kind, 'email');
  assert.equal(maskText('這個真的很靠北', [hits[0]]), '這個真的很＊＊');
  assert.deepEqual(muteRanges([{ start: 2, end: 3 }, { start: 3.02, end: 3.5 }]), [[1.95, 3.55]]);
  assert.equal(findSensitive(caps, { words: ['真的'], kinds: ['word'] }).length, 1);
});

test('文案：標題、描述、hashtag 與平台長度', () => {
  const caps = [];
  const lines = ['今天介紹手沖咖啡的技巧', '手沖咖啡最重要的是水溫', '水溫太高手沖咖啡會變苦', '千萬不要用滾水', '手沖咖啡的粉要新鮮', '新鮮的咖啡粉香氣最好'];
  lines.forEach((t, i) => caps.push({ start: i * 4, end: i * 4 + 3, text: t }));
  const kw = keywords(caps);
  assert.ok(kw.some((k) => k.word.includes('咖啡')));
  const c = makeCopy(caps, 'tiktok');
  assert.ok(c.titles.length >= 2 && c.titles.every((t) => t.length <= 30));
  assert.ok(c.hashtags.length >= 1 && c.hashtags.length <= 5 && c.hashtags.every((h) => h.startsWith('#')));
  assert.ok(c.description.length <= 150 + 2);
  assert.deepEqual(makeCopy([], null).titles, []);
});

test('節奏：偏慢、過密剪接', () => {
  const caps = [];
  for (let i = 0; i < 6; i++) caps.push({ start: i * 5, end: i * 5 + 4, text: '一二三四五六七八九十一二三四五' });
  caps.push({ start: 30, end: 50, text: '嗯' });
  const cuts = Array.from({ length: 12 }, (_, i) => 60 + i * 0.5);
  const r = paceReport(caps, cuts, 80, 10);
  assert.equal(r.buckets.length, 8);
  assert.ok(r.issues.some((x) => x.kind === 'slow'));
  assert.ok(r.issues.some((x) => x.kind === 'dense'));
  assert.ok(r.avgShot > 0);
  assert.deepEqual(paceReport([], [], 0).buckets, []);
});

test('說話者：音高估計與兩群分開', () => {
  const sr = 16000;
  const tone = (f, sec) => Float32Array.from({ length: sr * sec }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / sr));
  const f = estimateF0(tone(120, 0.04), sr);
  assert.ok(Math.abs(f - 120) < 8, String(f));
  assert.ok(Math.abs(segmentF0(tone(220, 2), sr, 0, 2) - 220) < 12);
  assert.equal(estimateF0(new Float32Array(1000), sr), null);
  const segs = [120, 125, 220, 215, 118, 230].map((f0, i) => ({ start: i * 3, end: i * 3 + 2, f0 }));
  const t = assignSpeakers(segs);
  assert.deepEqual(t.map((x) => x.speaker), [0, 0, 1, 1, 0, 1]);
  assert.equal(mergeTurns(t).length, 4);
  assert.equal(assignSpeakers([120, 125, 122, 119].map((f0, i) => ({ start: i, end: i + 1, f0 }))), null);
});

test('色彩統一：偏暗的加亮、偏冷的加暖、接近的不動', () => {
  const h = (luma, r, b) => {
    const mk = (v) => { const a = new Uint32Array(256); a[Math.max(0, Math.min(255, Math.round(v)))] = 100; return a; };
    return { l: mk(luma), r: mk(r), g: mk(luma), b: mk(b), count: 100 };
  };
  const s = [h(100, 100, 100), h(150, 150, 150), h(150, 150, 150), h(152, 150, 140)];
  const a = unifyAdjust(s.map(statOf));
  assert.ok(a[0].brightness > 0);
  assert.equal(a[1].brightness, 0);
  assert.equal(a[2].temperature, 0);
});

test('偏好：存取、還原次數與建議', () => {
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  let p = loadPrefs(store);
  assert.equal(p.intensity, 'normal');
  for (let i = 0; i < 3; i++) p = recordRestore(p, 'filler');
  assert.deepEqual(suggestedKeeps(p), ['filler']);
  p = toggleKeep({ ...p, style: 'fast' }, 'filler');
  assert.deepEqual(suggestedKeeps(p), []);
  savePrefs(p, store);
  const q = loadPrefs(store);
  assert.deepEqual([q.style, q.keepReasons], ['fast', ['filler']]);
  mem.set('silhouette.autoPrefs', '壞掉');
  assert.equal(loadPrefs(store).style, 'default');
  assert.equal(ctaFor('shorts'), '訂閱看更多');
  assert.equal(ctaFor(null), '追蹤看更多');
});

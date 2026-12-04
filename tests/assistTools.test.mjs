import test from 'node:test';
import assert from 'node:assert/strict';
import { detectChapters, chapterTitle } from '../src/lib/chapterDetect.ts';
import { findBoring } from '../src/lib/boring.ts';
import { convertAspect } from '../src/lib/aspectConvert.ts';
import { captionsInRange, pickTimelineHook, prependHook, sliceMain } from '../src/lib/hookPrepend.ts';

test('章節偵測：話題換了的地方切開，章節要夠長，字幕太少不切', () => {
  const topicA = ['今天來聊咖啡豆的產地', '咖啡豆產地很重要', '衣索比亞的咖啡豆很特別', '產地決定咖啡豆的風味'];
  const topicB = ['接下來看看沖煮的器具', '濾杯和濾紙要搭配', '沖煮器具的水溫要注意', '器具清洗也很重要'];
  const caps = [];
  let t = 0;
  for (const text of [...topicA, ...topicA, ...topicB, ...topicB, ...topicB]) {
    caps.push({ start: t, end: t + 4, text });
    t += 5;
  }
  const ch = detectChapters(caps, { minChapter: 20 });
  assert.ok(ch.length >= 2);
  assert.equal(ch[0].time, 0);
  // 話題在第 8 句（40 秒）換掉，切點在附近
  assert.ok(ch.some((c) => Math.abs(c.time - 40) <= 10));
  assert.ok(ch.every((c) => c.title.length > 0 && c.title.length <= 12));
  assert.deepEqual(detectChapters(caps.slice(0, 5)), []);
  assert.equal(chapterTitle(['', '短', '今天介紹一個很好用的小工具給大家，真的']).length <= 12, true);
});

test('無聊段落：連續偏靜且夠長才算；有人說話建議運鏡，沒人說話建議空鏡或加速', () => {
  const w = (i, motion, speaking) => ({ start: i * 2, end: i * 2 + 2, motion, speaking });
  const wins = [w(0, 10, true), w(1, 10, true), w(2, 1, true), w(3, 1, true), w(4, 1, true), w(5, 10, true), w(6, 10, false), w(7, 1, false), w(8, 1, false), w(9, 1, false), w(10, 1, false), w(11, 10, false), w(12, 10, false), w(13, 10, false), w(14, 10, false), w(15, 10, false), w(16, 10, false), w(17, 10, false)];
  const r = findBoring(wins);
  assert.equal(r.length, 2);
  assert.equal(r[0].fix, 'zoom');
  assert.deepEqual([r[0].start, r[0].end], [4, 10]);
  assert.equal(r[1].fix, 'speed');
  assert.ok(r[0].ratio < 0.2);
  assert.deepEqual(findBoring(wins.slice(0, 2)), []);
  assert.deepEqual(findBoring(wins.map((x) => ({ ...x, motion: 0 }))), []);
});

test('橫轉直：更寬的填滿並依重點位移，更窄的完整放進去並補背景', () => {
  const clip = (id, mediaId) => ({ id, mediaId, in: 0, out: 5, speed: 1, volume: 1 });
  const d = { aspect: '16:9', clips: [clip('a', 'wide'), clip('b', 'tall'), clip('c', 'same'), clip('d', 'unknown')], media: [], overlays: [], audio: [], captions: [], stickers: [], markers: [], duration: 20 };
  const size = { wide: { w: 1920, h: 1080 }, tall: { w: 720, h: 1600 }, same: { w: 1080, h: 1920 } };
  const r = convertAspect(d, '9:16', { a: 0.12 }, size);
  assert.equal(r.data.aspect, '9:16');
  assert.deepEqual([r.info.cropped, r.info.letterboxed], [1, 1]);
  assert.equal(r.data.clips[0].transform.fit, 'cover');
  assert.equal(r.data.clips[0].transform.x, 0.12);
  assert.equal(r.data.clips[2].transform, undefined);
  assert.equal(r.data.clips[3].transform, undefined);
  // 反過來：直式轉橫式補背景
  const back = convertAspect({ ...d, aspect: '9:16', clips: [clip('b', 'tall')] }, '16:9', {}, size);
  assert.equal(back.data.clips[0].transform.fit, 'contain');
  assert.ok(back.data.backdrop);
  assert.equal(convertAspect({ ...d, backdrop: { style: 'solid', color: '#000' } }, '16:9', {}, size).data.backdrop.style, 'solid');
});

test('預告開頭：挑抓人的字幕、切出片段、其餘整體往後推', () => {
  const caps = [
    { id: 'c1', start: 1, end: 4, text: '大家好今天來聊聊', style: {} },
    { id: 'c2', start: 30, end: 34, text: '這個真的超厲害！', style: {} },
    { id: 'c3', start: 40, end: 44, text: '然後我們接著看下一個', style: {} },
  ];
  const hook = pickTimelineHook(caps, 60, (t) => /超|真的/.test(t), (t) => /哈哈/.test(t));
  assert.equal(hook.text, '這個真的超厲害！');
  assert.ok(hook.end - hook.start >= 2.5 && hook.end - hook.start <= 5);
  assert.equal(pickTimelineHook([caps[0]], 60, () => false, () => false), null);

  const placed = [
    { id: 'k1', mediaId: 'm', in: 0, out: 25, speed: 1, volume: 1, start: 0, end: 25 },
    { id: 'k2', mediaId: 'm', in: 25, out: 60, speed: 1, volume: 1, start: 25, end: 60 },
  ];
  let n = 0;
  const slice = sliceMain(placed, 30, 34, () => 'n' + n++);
  assert.deepEqual(slice.map((c) => [c.mediaId, c.in, c.out]), [['m', 30, 34]]);
  const cc = captionsInRange(caps, 30, 34, () => 'h1');
  assert.deepEqual(cc.map((c) => [c.start, c.end]), [[0, 4]]);

  const d = { clips: [placed[0], placed[1]], captions: caps, stickers: [{ id: 's', start: 10, end: 12 }], overlays: [{ id: 'o', start: 5 }], audio: [{ id: 'a', start: 0 }], markers: [{ id: 'm', time: 7 }] };
  const out = prependHook(d, slice, 4, cc);
  assert.equal(out.clips.length, 3);
  assert.equal(out.clips[0].in, 30);
  assert.deepEqual(out.captions.map((c) => c.start), [0, 5, 34, 44]);
  assert.equal(out.stickers[0].start, 14);
  assert.equal(out.overlays[0].start, 9);
  assert.equal(out.audio[0].start, 4);
  assert.equal(out.markers[0].time, 11);
});

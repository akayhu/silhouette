import test from 'node:test';
import assert from 'node:assert/strict';
import { retimeText, paragraphs, lineBounds, moveSpan, jumpZoom, cutEntries, restoreCut, addToCutLog, beepSamples, dingSamples } from '../src/lib/transcriptEdit.ts';

const layout = (clips) => {
  let t = 0;
  return clips.map((c) => {
    const start = t;
    t += (c.out - c.in) / c.speed;
    return { ...c, start, end: t };
  });
};
let n = 0;
const id = () => `n${++n}`;
const split = (d, t) => {
  const hit = layout(d.clips).find((c) => t > c.start + 0.05 && t < c.end - 0.05);
  if (!hit) return d;
  const cut = hit.in + (t - hit.start) * hit.speed;
  return { ...d, clips: d.clips.flatMap((c) => (c.id === hit.id ? [{ ...c, out: cut }, { ...c, id: id(), in: cut }] : [c])) };
};
const ops = { layout, split };

const words = (...list) => list.map(([text, start, end]) => ({ text, start, end }));
const cap = (cid, start, end, w) => ({ id: cid, start, end, text: w.map((x) => x.text).join(''), words: w, style: {} });

test('改字：同字數保留每個字的時間，插入與刪除只影響改到的地方', () => {
  const c = cap('a', 0, 4, words(['今', 0, 1], ['天', 1, 2], ['天', 2, 3], ['器', 3, 4]));
  const same = retimeText(c, '今天天氣');
  assert.deepEqual(same.words.map((w) => [w.text, w.start]), [['今', 0], ['天', 1], ['天', 2], ['氣', 3]]);
  const add = retimeText(c, '今天的天器');
  assert.equal(add.words.map((w) => w.text).join(''), '今天的天器');
  assert.equal(add.words.at(-1).start, 3);
  const del = retimeText(c, '今天器');
  assert.equal(del.words.map((w) => w.text).join(''), '今天器');
  assert.equal(del.words.length, 3);
  assert.equal(retimeText({ ...c, words: undefined }, '新').words, undefined);
});

test('分段與每句範圍', () => {
  const lines = [{ start: 0.5, end: 2 }, { start: 2.2, end: 4 }, { start: 6, end: 7 }];
  assert.deepEqual(paragraphs(lines), [[0, 1], [2]]);
  assert.deepEqual(paragraphs(lines, 5, 3), [[0], [1], [2]]);
  const b = lineBounds(lines, 8);
  assert.deepEqual(b.map((r) => r.map((x) => +x.toFixed(2))), [[0.3, 2.1], [2.1, 5], [5, 7.2]]);
});

const project = () => ({
  media: [{ id: 'v' }, { id: 'bgm' }],
  clips: [{ id: 'c', mediaId: 'v', in: 0, out: 9, speed: 1, volume: 1 }],
  captions: [
    cap('a', 0, 3, words(['一', 0, 1], ['二', 1, 2], ['三', 2, 3])),
    cap('b', 3, 6, words(['四', 3, 4], ['五', 4, 5], ['六', 5, 6])),
    cap('c', 6, 9, words(['七', 6, 7], ['八', 7, 8], ['九', 8, 9])),
  ],
  audio: [{ id: 'm', mediaId: 'bgm', start: 0, in: 0, out: 9 }],
  stickers: [],
  overlays: [],
});

test('搬移整句：畫面和字幕一起換順序，背景音樂不動', () => {
  const out = moveSpan(project(), [6, 9], 0, ops, (m) => m === 'bgm');
  assert.deepEqual(layout(out.clips).map((c) => c.in), [6, 0]);
  assert.deepEqual(out.captions.map((c) => c.id), ['c', 'a', 'b']);
  assert.equal(out.captions[0].words[0].start, 0);
  assert.equal(out.captions[1].start, 3);
  assert.equal(out.audio[0].start, 0);
  const back = moveSpan(project(), [0, 3], 9, ops);
  assert.deepEqual(back.captions.map((c) => [c.id, c.start]), [['b', 0], ['c', 3], ['a', 6]]);
  assert.equal(moveSpan(project(), [0, 3], 1.5, ops).clips.length, 1);
});

test('跳接遮掩：交替放大，可以拿掉，不動自己調過的', () => {
  const clips = [
    { mediaId: 'v', in: 0, out: 2 },
    { mediaId: 'v', in: 3, out: 4 },
    { mediaId: 'v', in: 4, out: 5 },
    { mediaId: 'v', in: 6, out: 7 },
    { mediaId: 'w', in: 0, out: 1 },
  ];
  const on = jumpZoom(clips, true);
  assert.deepEqual(on.clips.map((c) => c.transform?.scale ?? 1), [1, 1.08, 1.08, 1, 1]);
  assert.equal(on.count, 2);
  assert.deepEqual(jumpZoom(on.clips, false).clips.map((c) => c.transform?.scale ?? 1), [1, 1, 1, 1, 1]);
  const mine = jumpZoom([clips[0], { ...clips[1], transform: { scale: 1.5 } }], true);
  assert.equal(mine.clips[1].transform.scale, 1.5);
});

// 跟 rippleRemove 等價的簡化版：只處理這組測試資料
const cutOut = (d, ranges) => {
  const remap = (t) => t - ranges.reduce((s, [a, b]) => s + Math.max(0, Math.min(t, b) - a), 0);
  let x = d;
  for (const [a, b] of ranges) x = split(split(x, a), b);
  const clips = layout(x.clips).filter((c) => !ranges.some(([a, b]) => c.start >= a - 0.01 && c.end <= b + 0.01)).map(({ start, end, ...c }) => c);
  const captions = x.captions.flatMap((c) => {
    const w = c.words.filter((k) => !ranges.some(([a, b]) => (k.start + k.end) / 2 >= a && (k.start + k.end) / 2 < b)).map((k) => ({ ...k, start: remap(k.start), end: remap(k.end) }));
    return w.length ? [{ ...c, words: w, text: w.map((k) => k.text).join(''), start: remap(c.start), end: remap(c.end) }] : [];
  });
  return { ...x, clips, captions };
};
const texts = (d) => d.captions.map((c) => c.text).join('|');

test('剪掉紀錄：一次剪兩段，任意順序單獨救回', () => {
  const d = project();
  const ranges = [[1, 2], [3, 6]];
  const log = cutEntries(d, ranges, ops, id);
  assert.deepEqual(log.map((e) => e.text), ['二', '四五六']);
  const cut = { ...cutOut(d, ranges), cutLog: log };
  assert.equal(texts(cut), '一三|七八九');
  const one = restoreCut(cut, log[1], ops, id);
  assert.equal(texts(one), '一三|四五六|七八九');
  assert.equal(one.cutLog.length, 1);
  const two = restoreCut(one, log[0], ops, id);
  assert.equal(texts(two), '一二三|四五六|七八九');
  assert.equal(layout(two.clips).at(-1).end, 9);
  assert.deepEqual(two.captions[2].words.map((w) => w.start), [6, 7, 8]);
  // 素材內容照原本順序接回去
  const src = layout(two.clips).map((c) => [c.in, c.out]);
  assert.ok(src.every((r, i) => !i || Math.abs(r[0] - src[i - 1][1]) < 1e-6));
});

test('剪掉紀錄：剪開頭、素材刪掉、筆數上限', () => {
  const d = project();
  const log = cutEntries(d, [[0, 3]], ops, id);
  assert.equal(log[0].before, null);
  const back = restoreCut(cutOut(d, [[0, 3]]), log[0], ops, id);
  assert.equal(texts(back), '一二三|四五六|七八九');
  assert.equal(restoreCut({ ...d, media: [] }, log[0], ops, id), null);
  assert.equal(addToCutLog(Array(30).fill({}), log).length, 30);
});

test('提示音：頭尾是零、不破音', () => {
  for (const s of [beepSamples(0.4), dingSamples()]) {
    assert.ok(Math.abs(s[0]) < 1e-3);
    assert.ok(s.every((v) => Math.abs(v) <= 0.5));
  }
  assert.equal(beepSamples(0.5, 1000).length, 500);
});

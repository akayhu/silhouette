import test from 'node:test';
import assert from 'node:assert/strict';
import { timeMapper, follow, mixTypes, parseFavorites, beatDuration, easeValue, edgeLevel, sameShot, colorDistance, setJunctionSound, TRANSITION_CATEGORIES } from '../src/lib/transitionTools.ts';

const before = [{ id: 'a', start: 0, end: 4, overlap: 0 }, { id: 'b', start: 4, end: 8, overlap: 0 }, { id: 'c', start: 8, end: 12, overlap: 0 }];
const after = [{ id: 'a', start: 0, end: 4, overlap: 0 }, { id: 'b', start: 3, end: 7, overlap: 1 }, { id: 'c', start: 6, end: 10, overlap: 1 }];
const open = { caption: () => false, audio: () => false, sticker: false, overlay: false };

test('加轉場後時間跟著畫面往前，片尾之後也一起移', () => {
  const map = timeMapper(before, after);
  assert.equal(map(2), 2);
  assert.equal(map(5), 4);
  assert.equal(map(9), 7);
  assert.equal(map(4, true), 4);
  assert.equal(map(4), 3);
  assert.equal(map(12, true), 10);
  assert.equal(map(13), 11);
  // 拿掉轉場移回原位
  const back = timeMapper(after, before);
  assert.equal(back(4), 5);
  assert.equal(back(7), 9);
});

test('字幕連逐字時間一起移，鎖定的軌道不動', () => {
  const d = {
    captions: [{ id: 'x', start: 5, end: 6, words: [{ text: '好', start: 5, end: 6 }] }],
    stickers: [{ id: 's', start: 9, end: 10 }],
    overlays: [{ id: 'o', start: 9 }],
    audio: [{ id: 'm', start: 5 }],
    markers: [{ id: 'k', time: 9 }],
  };
  const x = follow(d, before, after, open);
  assert.deepEqual([x.captions[0].start, x.captions[0].end, x.captions[0].words[0].start], [4, 5, 4]);
  assert.deepEqual([x.stickers[0].start, x.overlays[0].start, x.audio[0].start, x.markers[0].time], [7, 7, 4, 7]);
  const kept = follow(d, before, after, { caption: () => true, audio: () => true, sticker: true, overlay: true });
  assert.deepEqual([kept.captions[0].start, kept.stickers[0].start, kept.overlays[0].start, kept.audio[0].start], [5, 9, 9, 5]);
});

test('分類不重複、混搭不連續相同', () => {
  const all = TRANSITION_CATEGORIES.flatMap((c) => c.types);
  assert.equal(new Set(all).size, 28);
  assert.equal(all.length, 28);
  assert.deepEqual(mixTypes(['fade', 'wipe'], 3, 'cycle'), ['fade', 'wipe', 'fade']);
  const r = mixTypes(['fade', 'wipe', 'zoom'], 30, 'random');
  assert.ok(r.every((t, i) => !i || t !== r[i - 1]));
  assert.deepEqual(mixTypes([], 3, 'random'), []);
  assert.deepEqual(parseFavorites('["fade","nope","fade"]', all), ['fade']);
  assert.deepEqual(parseFavorites('壞掉', all), []);
});

test('節拍長度與速度曲線', () => {
  assert.equal(beatDuration(120, 1), 0.5);
  assert.equal(beatDuration(120, 0.5), 0.25);
  assert.equal(beatDuration(40, 4), 2);
  for (const k of [undefined, 'smooth', 'linear', 'in', 'out', 'bounce']) {
    assert.equal(easeValue(k, 0), 0);
    assert.ok(Math.abs(easeValue(k, 1) - 1) < 1e-9);
    for (let x = 0; x <= 1; x += 0.01) assert.ok(easeValue(k, x) <= 1 && easeValue(k, x) >= 0);
  }
  assert.ok(easeValue('in', 0.5) < 0.2 && easeValue('out', 0.5) > 0.8);
});

test('片頭片尾淡化', () => {
  const f = { in: 1, out: 1 };
  assert.equal(edgeLevel(f, 0, 10), 0);
  assert.equal(edgeLevel(f, 0.5, 10), 0.5);
  assert.equal(edgeLevel(f, 5, 10), 1);
  assert.equal(edgeLevel(f, 10 - 1 / 30, 10), 0);
  assert.equal(edgeLevel(undefined, 0, 10), 1);
});

test('換場景判斷與接點音效', () => {
  assert.ok(sameShot({ mediaId: 'v', out: 3 }, { mediaId: 'v', in: 3.4 }));
  assert.ok(!sameShot({ mediaId: 'v', out: 3 }, { mediaId: 'v', in: 9 }));
  assert.equal(colorDistance([0, 10], [10, 30]), 15);
  let n = 0;
  const id = () => 'n' + ++n;
  const pop = { id: 'sfx-pop', title: '啵', url: '/pop.wav', duration: 0.3 };
  const d = { media: [], audio: [{ id: 'auto', mediaId: 'z', start: 3.9, role: 'auto' }] };
  const x = setJunctionSound(d, 'b', 4, pop, id);
  assert.equal(x.audio.length, 1);
  assert.deepEqual([x.audio[0].junction, x.audio[0].start], ['b', 3.85]);
  const y = setJunctionSound(x, 'b', 4, pop, id);
  assert.equal(y.audio.length, 1);
  assert.equal(y.media.length, 1);
  assert.equal(setJunctionSound(y, 'b', 4, null, id).audio.length, 0);
});

test('接點上的音效跟著接點走', () => {
  const d = { captions: [], stickers: [], overlays: [], markers: [], audio: [{ id: 'j', start: 3.85, junction: 'b' }, { id: 'r', start: 7.85, role: 'auto' }] };
  assert.deepEqual(follow(d, before, after, open).audio.map((a) => a.start), [2.85, 5.85]);
});

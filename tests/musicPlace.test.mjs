import test from 'node:test';
import assert from 'node:assert/strict';
import { bpmBandOf, filterBpm, isAudioFile, musicClips, musicVolume, overlappingIds, placementRange, sortTracks, swapMusic } from '../src/lib/musicPlace.ts';

let n = 0;
const id = () => `n${++n}`;

test('放置範圍：播放頭、影片開頭、選取片段；範圍太短放整首', () => {
  const c = { time: 5, total: 30, selected: [8, 14], trackLen: 120 };
  assert.deepEqual(placementRange('playhead', c), [5, 30]);
  assert.deepEqual(placementRange('start', c), [0, 30]);
  assert.deepEqual(placementRange('selection', c), [8, 14]);
  assert.deepEqual(placementRange('selection', { ...c, selected: null }), [5, 30]);
  assert.deepEqual(placementRange('playhead', { ...c, time: 29.5 }), [29.5, 149.5]);
});

test('配樂比影片短：從頭重複，只有頭淡入、尾淡出', () => {
  const c = musicClips({ id, mediaId: 'm', mediaDuration: 10, from: 2, to: 27, inOffset: 3, volume: 0.4 });
  assert.equal(c.length, 3);
  assert.deepEqual(c.map((x) => x.start), [2, 9, 19]);
  assert.equal(c[0].in, 3);
  assert.ok(c.slice(1).every((x) => x.in === 0));
  assert.ok(c[0].fadeIn > 0 && c.slice(1).every((x) => x.fadeIn === 0));
  assert.ok(c.at(-1).fadeOut > 0 && c.slice(0, -1).every((x) => x.fadeOut === 0));
  const total = c.reduce((s, x) => s + x.out - x.in, 0);
  assert.ok(Math.abs(total - 25) < 1e-9);
  assert.equal(musicClips({ id, mediaId: 'm', mediaDuration: 10, from: 2, to: 6, inOffset: 0, volume: 1 }).length, 1);
  assert.deepEqual(musicClips({ id, mediaId: 'm', mediaDuration: 10, from: 5, to: 5, inOffset: 0, volume: 1 }), []);
});

test('重疊的配樂', () => {
  const a = (i, start, len, mediaId = 'm') => ({ id: i, mediaId, start, in: 0, out: len, volume: 1 });
  const audio = [a('x', 0, 10), a('y', 10, 10), a('z', 4, 3, 'voice')];
  const isMusic = (c) => c.mediaId === 'm';
  assert.deepEqual(overlappingIds(audio, isMusic, 8, 12), ['x', 'y']);
  assert.deepEqual(overlappingIds(audio, isMusic, 10, 20), ['y']);
  assert.deepEqual(overlappingIds(audio, isMusic, 20, 30), []);
});

test('換一首：整組換掉，保留起點、音量與淡入淡出', () => {
  const audio = [
    { id: 'a1', mediaId: 'old', start: 1, in: 0, out: 10, volume: 0.35, fadeIn: 1.2, fadeOut: 0 },
    { id: 'a2', mediaId: 'old', start: 11, in: 0, out: 9, volume: 0.35, fadeIn: 0, fadeOut: 2.5 },
    { id: 'v', mediaId: 'voice', start: 3, in: 0, out: 2, volume: 1 },
  ];
  const r = swapMusic(audio, 'a2', { id, mediaId: 'new', mediaDuration: 30, inOffset: 0 });
  assert.equal(r.filter((x) => x.mediaId === 'old').length, 0);
  assert.ok(r.some((x) => x.id === 'v'));
  const made = r.filter((x) => x.mediaId === 'new');
  assert.equal(made.length, 1);
  assert.equal(made[0].start, 1);
  assert.ok(Math.abs(made[0].out - made[0].in - 19) < 1e-9);
  assert.equal(made[0].volume, 0.35);
  assert.equal(made[0].fadeIn, 1.2);
  assert.equal(made[0].fadeOut, 2.5);
  assert.equal(swapMusic(audio, 'nope', { id, mediaId: 'new', mediaDuration: 30, inOffset: 0 }), null);
});

test('依響度決定音量', () => {
  assert.equal(musicVolume(-16), 0.5);
  assert.ok(musicVolume(-8) < 0.25);
  assert.ok(musicVolume(-30) > 0.9);
  assert.equal(musicVolume(null), 0.5);
  assert.equal(musicVolume(-2), 0.15);
});

test('上傳檔案判斷：影片檔和沒標類型的音檔也收', () => {
  assert.ok(isAudioFile({ name: 'a.mp3', type: 'audio/mpeg' }));
  assert.ok(isAudioFile({ name: 'clip.mov', type: 'video/quicktime' }));
  assert.ok(isAudioFile({ name: 'song.FLAC', type: '' }));
  assert.ok(!isAudioFile({ name: 'doc.pdf', type: 'application/pdf' }));
  assert.ok(!isAudioFile({ name: 'pic.png', type: 'image/png' }));
  assert.ok(!isAudioFile({ name: 'x.txt', type: '' }));
});

test('BPM 篩選與排序', () => {
  const l = [{ title: 'b', duration: 100, bpm: 130 }, { title: 'a', duration: 60, bpm: 80 }, { title: 'c', duration: 61, bpm: null }, { title: 'd', duration: 200, bpm: 100 }];
  assert.equal(bpmBandOf(80), 'slow');
  assert.equal(bpmBandOf(120), 'mid');
  assert.equal(bpmBandOf(121), 'fast');
  assert.deepEqual(filterBpm(l, 'fast').map((t) => t.title), ['b']);
  assert.equal(filterBpm(l, 'all').length, 4);
  assert.deepEqual(sortTracks(l, 'bpmAsc', 0).map((t) => t.title), ['a', 'd', 'b', 'c']);
  assert.deepEqual(sortTracks(l, 'bpmDesc', 0).map((t) => t.title), ['b', 'd', 'a', 'c']);
  assert.deepEqual(sortTracks(l, 'length', 62).map((t) => t.title), ['c', 'a', 'b', 'd']);
  assert.deepEqual(sortTracks(l, 'length', 0).map((t) => t.title), ['a', 'c', 'b', 'd']);
  assert.deepEqual(sortTracks(l, 'name', 0).map((t) => t.title), ['a', 'b', 'c', 'd']);
});

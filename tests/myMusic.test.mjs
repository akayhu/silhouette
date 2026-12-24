import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeMine, cleanUseRange, effectiveRange, loudnessLabel, noteMine, normalizeMine, removeMine, renameMine, setUseRange, usageCount } from '../src/lib/myMusic.ts';
import { musicClips } from '../src/lib/musicPlace.ts';

const m = (id, name, o = {}) => ({ id, name, kind: 'audio', url: id, duration: 100, origin: 'upload', ...o });
const list = [m('a', '旅行配樂', { bpm: 128, duration: 200 }), m('b', '咖啡廳 lofi', { bpm: 80, note: '片頭用' }), m('c', '錄音檔', { duration: 30 }), m('d', '慢歌', { bpm: 100 })];

test('搜尋名稱與備註、節奏篩選、排序（沒有 BPM 的排最後）', () => {
  const ids = (o) => arrangeMine(list, { query: '', band: 'all', sort: 'recent', ...o }).map((x) => x.id);
  assert.deepEqual(ids({}), ['d', 'c', 'b', 'a']); // 最近上傳的在前
  assert.deepEqual(ids({ query: '片頭' }), ['b']);
  assert.deepEqual(ids({ query: 'LOFI' }), ['b']);
  assert.deepEqual(ids({ band: 'fast' }), ['a']);
  assert.deepEqual(ids({ band: 'mid' }), ['d']);
  assert.deepEqual(ids({ sort: 'bpmAsc' }), ['b', 'd', 'a', 'c']);
  assert.deepEqual(ids({ sort: 'bpmDesc' }), ['a', 'd', 'b', 'c']);
  assert.deepEqual(ids({ sort: 'length' }), ['c', 'b', 'd', 'a']);
  assert.deepEqual(ids({ query: 'zzz' }), []);
});

test('改名與備註：壓成一行、限長、空白名字維持原樣', () => {
  const d = { media: list, audio: [] };
  assert.equal(renameMine(d, 'c', '  片尾\n  音樂 ').media.find((x) => x.id === 'c').name, '片尾 音樂');
  assert.equal(renameMine(d, 'c', '   '), d);
  assert.equal([...renameMine(d, 'c', '長'.repeat(99)).media.find((x) => x.id === 'c').name].length, 40);
  assert.equal(noteMine(d, 'a', ' 副歌好聽 ').media[0].note, '副歌好聽');
  assert.equal(noteMine(d, 'b', '').media[1].note, undefined);
});

test('只用一段：範圍夾在歌長內、至少 1 秒、整首視為沒設定', () => {
  assert.deepEqual(cleanUseRange([20, 50], 100), [20, 50]);
  assert.deepEqual(cleanUseRange([-5, 500], 100), undefined);
  assert.deepEqual(cleanUseRange([99.9, 100], 100), [99, 100]);
  assert.deepEqual(cleanUseRange([30, 30.2], 100), [30, 31]);
  assert.equal(cleanUseRange('x', 100), undefined);
  assert.equal(cleanUseRange([NaN, 5], 100), undefined);
  const d = { media: [m('a', 'x')], audio: [] };
  assert.deepEqual(setUseRange(d, 'a', [10, 40]).media[0].useRange, [10, 40]);
  assert.equal('useRange' in setUseRange(setUseRange(d, 'a', [10, 40]), 'a', null).media[0], false);
  assert.deepEqual(effectiveRange(m('a', 'x', { useRange: [10, 40] })), [10, 40]);
  assert.deepEqual(effectiveRange(m('a', 'x')), [0, 100]);
});

test('只用一段鋪滿影片：每一輪都從那一段的起點重複，不會跑回歌的開頭', () => {
  let n = 0;
  const clips = musicClips({ id: () => 'k' + n++, mediaId: 'a', mediaDuration: 50, inOffset: 20, loopFrom: 20, from: 0, to: 80, volume: 0.5 });
  assert.deepEqual(clips.map((c) => [c.in, c.out]), [[20, 50], [20, 50], [20, 40]]);
  assert.deepEqual(clips.map((c) => c.start), [0, 30, 60]);
  // 沒給 loopFrom 的舊行為不變
  const old = musicClips({ id: () => 'z', mediaId: 'a', mediaDuration: 30, inOffset: 10, from: 0, to: 50, volume: 0.5 });
  assert.deepEqual(old.map((c) => [c.in, c.out]), [[10, 30], [0, 30]]);
});

test('響度標示', () => {
  assert.equal(loudnessLabel(-8).kind, 'loud');
  assert.equal(loudnessLabel(-24).kind, 'quiet');
  assert.equal(loudnessLabel(-16).text, '-16 LUFS，適中');
  assert.equal(loudnessLabel(undefined).text, '');
});

test('使用處數：重複鋪出的相連段落算一處；刪除連同片段', () => {
  const c = (id, start, len, mediaId = 'a', o = {}) => ({ id, mediaId, start, in: 0, out: len, volume: 1, ...o });
  const audio = [c('1', 0, 30), c('2', 30, 30), c('3', 100, 10), c('4', 0, 5, 'b'), c('5', 200, 5, 'a', { dub: { captionId: 'x', key: 'k', at: 0 } })];
  assert.equal(usageCount(audio, 'a'), 2);
  assert.equal(usageCount(audio, 'zzz'), 0);
  const r = removeMine({ media: list, audio }, 'a');
  assert.equal(r.media.some((x) => x.id === 'a'), false);
  assert.deepEqual(r.audio.map((x) => x.id), ['4']);
});

test('整批統一音量：依響度算，已經對的與沒量過的不動', () => {
  const media = [m('a', 'x', { lufs: -16 }), m('b', 'y', { lufs: -8 }), m('c', 'z')];
  const audio = [{ id: '1', mediaId: 'a', start: 0, in: 0, out: 1, volume: 0.9 }, { id: '2', mediaId: 'b', start: 0, in: 0, out: 1, volume: 0.9 }, { id: '3', mediaId: 'c', start: 0, in: 0, out: 1, volume: 0.9 }, { id: '4', mediaId: 'a', start: 5, in: 0, out: 1, volume: 0.5 }];
  const r = normalizeMine({ media, audio }, new Set(['a', 'b', 'c']));
  assert.equal(r.changed, 2);
  assert.equal(r.data.audio[0].volume, 0.5);
  assert.ok(r.data.audio[1].volume < 0.5);
  assert.equal(r.data.audio[2].volume, 0.9);
  const same = normalizeMine({ media, audio }, new Set());
  assert.equal(same.changed, 0);
  assert.equal(same.data.audio, audio);
});

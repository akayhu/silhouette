import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { classifyStored, FRESH_MS, planRelink, sampleRanges, unreadableHint } from '../src/lib/mediaFiles.ts';

const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timeline = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`));
const clipGroup = url((await compile('clipGroup.ts')).replace("from './format.ts'", `from '${format}'`));
const clipboard = url((await compile('clipboard.ts')).replace("from './format'", `from '${format}'`).replace("from './timeline'", `from '${timeline}'`).replace("from './clipGroup.ts'", `from '${clipGroup}'`));
const { layoutMain } = await import(timeline);
const { placeMain } = await import(url((await compile('mediaPlace.ts')).replace("from './timeline'", `from '${timeline}'`).replace("from './clipboard'", `from '${clipboard}'`)));

const clip = (id, len = 4) => ({ id, mediaId: 'v', in: 0, out: len, speed: 1, volume: 1 });
const data = () => ({ aspect: '9:16', media: [{ id: 'v', kind: 'video' }], clips: [clip('c1'), clip('c2')], audio: [], captions: [{ id: 't', start: 5, end: 6, text: '後' }], stickers: [], overlays: [], markers: [], duration: 8 });
const spans = (d) => layoutMain(d.clips).map((c) => [c.mediaId, c.start, c.end]);

test('插在播放頭：切開中間那段，兩個片段照順序插入，後面的字幕往後', () => {
  const r = placeMain(data(), [{ ...clip('n1', 1), mediaId: 'a' }, { ...clip('n2', 2), mediaId: 'b' }], 2, 'playhead');
  assert.deepEqual(spans(r), [['v', 0, 2], ['a', 2, 3], ['b', 3, 5], ['v', 5, 7], ['v', 7, 11]]);
  assert.equal(r.captions[0].start, 8);
});

test('插在播放頭：超過結尾接在最後；拖放不切開片段', () => {
  assert.equal(placeMain(data(), [clip('n', 1)], 20, 'playhead').clips[2].id, 'n');
  const dropped = placeMain(data(), [clip('n', 1)], 3, 'drop');
  assert.deepEqual(dropped.clips.map((c) => c.id), ['c1', 'n', 'c2']);
  assert.equal(dropped.clips.length, 3);
});

test('重新提供素材：完全一樣的直接配，只對到一項的要確認', () => {
  const missing = [
    { id: 'a', local: { fileName: 'a.mp4', size: 10 } },
    { id: 'b', local: { fileName: 'b.mp4', size: 20 } },
    { id: 'c', local: { fileName: 'c.mp4', size: 30 } },
    { id: 'd', local: { fileName: 'd.mp4', size: 40 } },
  ];
  const files = [{ name: 'c.mp4', size: 99 }, { name: 'renamed.mp4', size: 20 }, { name: 'a.mp4', size: 10 }];
  assert.deepEqual(planRelink(missing, files), {
    sure: [{ id: 'a', file: 2 }],
    unsure: [{ id: 'b', file: 1, why: 'renamed' }, { id: 'c', file: 0, why: 'changed' }],
  });
});

test('取樣範圍：小檔整個比，大檔比頭中尾', () => {
  assert.deepEqual(sampleRanges(100), [[0, 100]]);
  assert.deepEqual(sampleRanges(1000, 10), [[0, 10], [495, 505], [990, 1000]]);
});

test('可清掉的檔案：專案在用的保留，只剩版本紀錄的另外列，剛存的不列', () => {
  const now = 10 * FRESH_MS;
  const f = (key, size, savedAt = 0) => ({ key, name: key + '.mp4', size, savedAt });
  const files = [f('used', 5), f('proxy:used', 1), f('gone', 7), { key: 'proxy:gone', name: 'proxy:gone', size: 2, savedAt: 0 }, f('old', 3), f('fresh', 4, now - 1000)];
  const r = classifyStored(files, '{"id":"used"}', '{"mediaId":"old"}', now);
  assert.deepEqual(r.unused, [{ id: 'gone', name: 'gone.mp4', bytes: 9 }]);
  assert.deepEqual(r.history, [{ id: 'old', name: 'old.mp4', bytes: 3 }]);
});

test('讀不了的檔案給對應的說明', () => {
  assert.match(unreadableHint('IMG.HEIC'), /最相容/);
  assert.match(unreadableHint('a.mkv'), /HandBrake/);
  assert.match(unreadableHint('a.mov'), /HEVC/);
  assert.match(unreadableHint('a.xyz'), /支援的格式/);
});

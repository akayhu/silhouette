import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timeline = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`));
const { layoutMain, splitMainAt, rippleRemove } = await import(timeline);
const clipGroup = url((await compile('clipGroup.ts')).replace("from './format.ts'", `from '${format}'`));
const { copyItems, pasteItems, duplicateItems, insertFreeze } = await import(url((await compile('clipboard.ts')).replace("from './format'", `from '${format}'`).replace("from './timeline'", `from '${timeline}'`).replace("from './clipGroup.ts'", `from '${clipGroup}'`)));

const clip = (id, len = 4, extra = {}) => ({ id, mediaId: 'v', in: 0, out: len, speed: 1, volume: 1, ...extra });
const base = (extra = {}) => ({
  aspect: '9:16',
  media: [{ id: 'v', kind: 'video' }, { id: 'a', kind: 'audio', origin: 'upload', url: '' }],
  clips: [clip('c1'), clip('c2')],
  audio: [{ id: 'a1', mediaId: 'a', start: 5, in: 0, out: 2, volume: 1 }],
  captions: [{ id: 't1', start: 1, end: 2, text: '前' }, { id: 't2', start: 5, end: 6, text: '後', words: [{ start: 5, end: 6, text: '後' }] }],
  stickers: [],
  overlays: [],
  markers: [],
  duration: 8,
  ...extra,
});
const spans = (d) => layoutMain(d.clips).map((c) => [c.start, c.end]);

test('重複影片片段：接在原本後面，之後的字幕和聲音一起往後', () => {
  const r = duplicateItems(base(), [{ type: 'clip', id: 'c1' }]);
  assert.deepEqual(spans(r.data), [[0, 4], [4, 8], [8, 12]]);
  assert.equal(r.data.clips[1].id, r.pasted[0].id);
  assert.notEqual(r.data.clips[1].id, 'c1');
  assert.equal(r.data.captions.find((c) => c.id === 't1').start, 1);
  const late = r.data.captions.find((c) => c.id === 't2');
  assert.deepEqual([late.start, late.words[0].start], [9, 9]);
  assert.equal(r.data.audio[0].start, 9);
});

test('貼上多個項目：相對位置不變，最早那個對齊播放頭', () => {
  const d = base();
  const copied = copyItems(d, [{ type: 'caption', id: 't1' }, { type: 'audio', id: 'a1' }]);
  const r = pasteItems(d, copied, 10);
  const cap = r.data.captions.at(-1);
  assert.deepEqual([cap.start, cap.end], [10, 11]);
  assert.equal(r.data.audio[1].start, 14);
  assert.equal(r.pasted.length, 2);
  assert.equal(d.captions.length, 2, '原資料不被改動');
});

test('鎖定的軌道不貼上也不移動', () => {
  const locked = base({ locks: { main: true } });
  assert.equal(duplicateItems(locked, [{ type: 'clip', id: 'c1' }]).pasted.length, 0);
  const r = duplicateItems(base({ locks: { caption: true } }), [{ type: 'clip', id: 'c1' }]);
  assert.equal(r.data.captions.find((c) => c.id === 't2').start, 5);
  assert.equal(copyItems(base(), []), null);
});

test('定格：在中間切開插入靜音圖片，後面的內容順延', () => {
  const d = base({ clips: [clip('c1', 4, { transform: { x: 0, y: 0, scale: 2, rotation: 0, fit: 'cover' } }), clip('c2')] });
  const r = insertFreeze(d, 1.5, 'img', 2);
  assert.deepEqual(spans(r.data), [[0, 1.5], [1.5, 3.5], [3.5, 6], [6, 10]]);
  const f = r.data.clips[1];
  assert.deepEqual([f.id, f.mediaId, f.volume, f.transform.scale], [r.id, 'img', 0, 2]);
  assert.equal(r.data.captions.find((c) => c.id === 't2').start, 7);
});

test('定格在片段交界或結尾不切出碎片；沒有影片回傳 null', () => {
  assert.equal(insertFreeze(base(), 4, 'img', 2).data.clips.length, 3);
  assert.equal(insertFreeze(base(), 8, 'img', 2).data.clips.at(-1).mediaId, 'img');
  assert.equal(insertFreeze(base({ clips: [] }), 0, 'img', 2), null);
});

test('分割和剪掉片段後，去掉背景音樂的設定要保留', () => {
  const vocals = { mediaId: 's', from: 0, to: 4 };
  const d = base({ clips: [clip('c1', 4, { vocals })] });
  assert.deepEqual(splitMainAt(d, 2).clips.map((c) => c.vocals), [vocals, vocals]);
  assert.deepEqual(rippleRemove(d, [[1, 2]]).clips.map((c) => c.vocals), [vocals, vocals]);
});

test('重複複合片段：複本是新的一組，不會和原本那組併在一起', () => {
  const d = base({ clips: [clip('c1', 4, { group: 'g' }), clip('c2', 4, { group: 'g' }), clip('c3')], groupNames: { g: '開場' } });
  const { data, pasted } = duplicateItems(d, [{ type: 'clip', id: 'c1' }, { type: 'clip', id: 'c2' }]);
  const groups = new Set(data.clips.filter((c) => c.group).map((c) => c.group));
  assert.equal(groups.size, 2);
  assert.equal(pasted.length, 2);
  const copyGroup = data.clips.find((c) => c.id === pasted[0].id).group;
  assert.notEqual(copyGroup, 'g');
  assert.equal(data.groupNames[copyGroup], '開場');
  assert.equal(data.groupNames.g, '開場');
});

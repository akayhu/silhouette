import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timeline = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`));
const { relinkAfterReorder } = await import(url((await compile('relink.ts')).replace("from './timeline.ts'", `from '${timeline}'`)));
const { moveMainClip } = await import(timeline);

const clip = (id, len = 4) => ({ id, mediaId: 'v', in: 0, out: len, speed: 1, volume: 1 });
const base = (extra = {}) => ({
  aspect: '9:16',
  media: [{ id: 'v', kind: 'video' }],
  clips: [clip('a'), clip('b'), clip('c')],
  audio: [{ id: 'm', mediaId: 'v', start: 0, in: 0, out: 12, volume: 1 }],
  captions: [{ id: 't1', start: 1, end: 2, text: 'A', words: [{ start: 1, end: 2, text: 'A' }] }, { id: 't2', start: 5, end: 7, text: 'B' }, { id: 't3', start: 9, end: 11, text: 'C' }],
  stickers: [{ id: 's1', start: 4.5, end: 6, stickerId: 'x', x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' }],
  overlays: [{ id: 'o1', mediaId: 'v', start: 8.5, in: 0, out: 2, speed: 1, volume: 0, lane: 0, opacity: 1 }],
  markers: [],
  duration: 12,
  ...extra,
});
const at = (d, list, id) => d[list].find((x) => x.id === id);

test('把第一段移到最後：字幕、貼紙、疊加跟著各自的片段走，音樂不動', () => {
  const d = base();
  const moved = relinkAfterReorder(d, moveMainClip(d, 0, 2)); // a 到最後：b c a
  assert.deepEqual(moved.clips.map((c) => c.id), ['b', 'c', 'a']);
  // a 原本 0–4 現在 8–12：t1 往後 8 秒（連逐字時間）
  assert.equal(at(moved, 'captions', 't1').start, 9);
  assert.equal(at(moved, 'captions', 't1').end, 10);
  assert.equal(at(moved, 'captions', 't1').words[0].start, 9);
  // b 原本 4–8 現在 0–4：t2、s1 往前 4 秒
  assert.equal(at(moved, 'captions', 't2').start, 1);
  assert.equal(at(moved, 'stickers', 's1').start, 0.5);
  assert.equal(at(moved, 'stickers', 's1').end, 2);
  // c 原本 8–12 現在 4–8：t3、o1 往前 4 秒
  assert.equal(at(moved, 'captions', 't3').start, 5);
  assert.equal(at(moved, 'overlays', 'o1').start, 4.5);
  assert.equal(moved.audio[0].start, 0);
  // 字幕依時間排序
  assert.deepEqual(moved.captions.map((c) => c.id), ['t2', 't3', 't1']);
});

test('順序沒變就原樣回傳；不在任何片段範圍內的項目不動', () => {
  const d = base();
  assert.equal(relinkAfterReorder(d, d), d);
  const lone = base({ captions: [{ id: 'far', start: 20, end: 21, text: 'x' }] });
  const moved = relinkAfterReorder(lone, moveMainClip(lone, 0, 2));
  assert.equal(at(moved, 'captions', 'far').start, 20);
});

test('鎖定的軌道不動', () => {
  const d = base({ locks: { sticker: true } });
  const moved = relinkAfterReorder(d, moveMainClip(d, 0, 2));
  assert.equal(at(moved, 'stickers', 's1').start, 4.5);
  assert.equal(at(moved, 'captions', 't1').start, 9);
});

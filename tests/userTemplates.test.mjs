import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timeline = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`));
const { anchorOf, placeAt, captureTemplate, applyTemplate, templateImpact } = await import(url((await compile('userTemplates.ts')).replace("from './format'", `from '${format}'`).replace("from './timeline'", `from '${timeline}'`)));

test('位置記成靠開頭、靠結尾或整支，套到不同長度也合理', () => {
  assert.deepEqual(anchorOf(1, 3, 30), { at: 'start', offset: 1, length: 2 });
  assert.deepEqual(anchorOf(26, 29, 30), { at: 'end', offset: 1, length: 3 });
  assert.deepEqual(anchorOf(0, 29, 30), { at: 'full' });
  assert.deepEqual(placeAt({ at: 'end', offset: 1, length: 3 }, 100), { start: 96, end: 99 });
  assert.deepEqual(placeAt({ at: 'full' }, 12), { start: 0, end: 12 });
  assert.deepEqual(placeAt({ at: 'start', offset: 5, length: 20 }, 8), { start: 0, end: 8 });
});

const track = { id: 'lib', name: '晴天', kind: 'audio', origin: 'library', url: '/music/sunny.m4a', duration: 60 };
const project = (len, extra = {}) => ({
  media: [{ id: 'v', kind: 'video' }], clips: [{ id: 'c', mediaId: 'v', in: 0, out: len, speed: 1, volume: 1 }],
  audio: [], captions: [], stickers: [], overlays: [], ...extra,
});
const source = project(20, {
  media: [{ id: 'v', kind: 'video' }, track],
  audio: [{ id: 'a', mediaId: 'lib', start: 0, in: 0, out: 20, volume: 0.4, fadeOut: 2 }],
  captions: [{ id: 's', start: 1, end: 2, text: '口白', style: { color: 'red' } }, { id: 'k', start: 17, end: 20, text: '追蹤我', role: 'card', style: { color: 'blue' } }],
  stickers: [{ id: 'x', stickerId: 'shape:block', start: 0, end: 3, x: 0.5 }],
});

test('套用到另一支影片：樣式換上、圖卡貼片尾、配樂跟著長度，重套不會越疊越多', () => {
  const t = captureTemplate(source, '  美食  ');
  assert.equal(t.name, '美食');
  assert.equal(t.music.media.name, '晴天');
  const target = project(40, { captions: [{ id: 'mine', start: 5, end: 6, text: '新的口白', style: { color: 'white' } }] });
  const once = applyTemplate(target, t);
  assert.equal(once.captions.find((c) => c.id === 'mine').style.color, 'red');
  const card = once.captions.find((c) => c.role === 'card');
  assert.deepEqual([card.start, card.end, card.text], [37, 40, '追蹤我']);
  assert.deepEqual([once.audio.length, once.audio[0].out, once.audio[0].volume, once.stickers.length], [1, 40, 0.4, 1]);
  const twice = applyTemplate(once, t);
  assert.deepEqual([twice.captions.length, twice.audio.length, twice.stickers.length, twice.media.length], [2, 1, 1, 2]);
});

test('鎖定的軌道和空專案不動；上傳的音樂不存進模板', () => {
  const t = captureTemplate(source, 'x');
  const locked = applyTemplate(project(10, { locks: { sticker: true, 'audio-music': true } }), t);
  assert.deepEqual([locked.stickers.length, locked.audio.length], [0, 0]);
  const empty = { media: [], clips: [], audio: [], captions: [], stickers: [], overlays: [] };
  assert.equal(applyTemplate(empty, t), empty);
  assert.equal(captureTemplate(project(5, { media: [{ ...track, origin: 'upload' }], audio: [{ id: 'a', mediaId: 'lib', start: 0, in: 0, out: 5, volume: 1 }] }), 'y').music, undefined);
});

const NONE = { caption: false, cards: false, stickers: false, music: false, filter: false, backdrop: false };
const ALL = { caption: true, cards: true, stickers: true, music: true, filter: true, backdrop: true };

test('存模板可以只存勾選的項目；套用也可以只套勾選的', () => {
  const onlyCaption = captureTemplate(source, '只有字幕', { ...NONE, caption: true });
  assert.equal(onlyCaption.captionStyle.color, 'red');
  assert.deepEqual([onlyCaption.cards.length, onlyCaption.stickers.length, onlyCaption.music], [0, 0, undefined]);
  assert.ok(onlyCaption.createdAt > 0);
  const full = captureTemplate(source, '全部');
  const target = project(40, { captions: [{ id: 'mine', start: 5, end: 6, text: '口白', style: { color: 'white' } }] });
  const none = applyTemplate(target, full, NONE);
  assert.deepEqual([none.captions, none.stickers, none.audio, none.clips], [target.captions, target.stickers, target.audio, target.clips]);
  const stickersOnly = applyTemplate(target, full, { ...NONE, stickers: true });
  assert.equal(stickersOnly.stickers.length, 1);
  assert.equal(stickersOnly.captions.find((c) => c.id === 'mine').style.color, 'white');
  assert.equal(stickersOnly.audio.length, 0);
  assert.equal(applyTemplate(target, full, { ...NONE, music: true }).audio.length, 1);
});

test('套用前算出會改到什麼；鎖定的軌道不算，並列出來', () => {
  const full = captureTemplate(source, '全部');
  const target = project(40, { captions: [{ id: 'a', start: 1, end: 2, text: '一', style: {} }, { id: 'b', start: 3, end: 4, text: '二', style: {} }, { id: 'c', start: 5, end: 6, text: '花', role: 'flower', style: {} }] });
  const i = templateImpact(target, full, ALL);
  assert.deepEqual([i.captions, i.cards, i.stickers, i.music, i.clips, i.locked], [2, 1, 1, true, 0, []]); // 來源沒有設濾鏡，所以不會動到片段
  const lockedTarget = { ...target, locks: { sticker: true } };
  const j = templateImpact(lockedTarget, full, ALL);
  assert.equal(j.stickers, 0);
  assert.deepEqual(j.locked, ['貼紙']);
  assert.equal(templateImpact(target, full, NONE).captions, 0);
});

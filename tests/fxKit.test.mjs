import test from 'node:test';
import assert from 'node:assert/strict';
import { beyondEnd, comboItems, DEFAULT_FX_OPTS, FX_COMBOS, fxItem, fxList, fxRanges, fxWarnings, makeMyFx, parseMyFx, removeFx, riskyFx, setFxStrength, softenFx, swapFx, trimFx } from '../src/lib/fxKit.ts';

const fx = (id, kind, start, end, strength = 60, extra = {}) => ({ id, stickerId: `fx:${kind}`, effect: { kind, strength, ...extra }, start, end, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' });

test('加入特效：強度、時長、淡入淡出；閃光類不淡入淡出', () => {
  const a = fxItem('glitch', DEFAULT_FX_OPTS, 3, 'a');
  assert.deepEqual([a.stickerId, a.start, a.end, a.effect.strength, a.effect.fadeIn, a.effect.fadeOut], ['fx:glitch', 3, 5, 60, 0.2, 0.2]);
  const b = fxItem('flash', { strength: 500, length: 1, fade: 1 }, -2, 'b');
  assert.deepEqual([b.start, b.end, b.effect.strength, b.effect.fadeIn], [0, 1, 100, undefined]);
  assert.equal(fxItem('vhs', { strength: 50, length: 0.4, fade: 2 }, 0, 'c').effect.fadeIn, 0.2);
  assert.equal(fxItem('spotlight', DEFAULT_FX_OPTS, 0, 'd', { x: 0.2 }).effect.x, 0.2);
});

test('特效組合：內建與我的組合', () => {
  assert.ok(FX_COMBOS.length >= 5 && FX_COMBOS.every((c) => c.parts.length >= 2));
  let n = 0;
  const items = comboItems(FX_COMBOS[0], DEFAULT_FX_OPTS, 1, () => 'i' + n++);
  assert.deepEqual(items.map((i) => i.effect.kind), ['glitch', 'chroma', 'shake']);
  assert.deepEqual(items.map((i) => i.effect.strength), [70, 60, 40]);
  assert.equal(makeMyFx('x', ['glitch'], 50, 'm'), null);
  const m = makeMyFx('  我的很長很長很長很長很長 ', ['glitch', 'glitch', 'vhs', 'bad'], 500, 'm');
  assert.deepEqual([m.name, m.parts.length, m.parts[0].strength], ['我的很長很長很長很長很長', 2, 100]);
  assert.deepEqual(parseMyFx(JSON.stringify([m, { id: 'z', name: 'z', parts: [{ kind: 'bad' }] }, 5])).map((c) => c.id), ['m']);
  assert.deepEqual(parseMyFx('壞'), []);
});

test('套用範圍：播放頭、整支、選取、字幕開頭、剪接點', () => {
  const info = { time: 8, total: 10, selection: { start: 2, end: 4 }, captionStarts: [1, 1, 9.9], cuts: [0, 5, 10] };
  assert.deepEqual(fxRanges('here', info, 4), [{ start: 8, end: 10 }]);
  assert.deepEqual(fxRanges('whole', info, 2), [{ start: 0, end: 10 }]);
  assert.deepEqual(fxRanges('selection', info, 2), [{ start: 2, end: 4 }]);
  assert.deepEqual(fxRanges('selection', { ...info, selection: null }, 2), []);
  assert.deepEqual(fxRanges('captions', info, 1), [{ start: 1, end: 2 }, { start: 9.9, end: 10 }]);
  assert.deepEqual(fxRanges('cuts', info, 1), [{ start: 0, end: 0.5 }, { start: 4.5, end: 5.5 }, { start: 9.5, end: 10 }]);
  assert.deepEqual(fxRanges('whole', { ...info, total: 0 }, 2), []);
});

test('閃光安全：頻繁閃光偵測、擠太多提醒、一鍵降低', () => {
  const list = [fx('a', 'strobe', 0, 3, 80), fx('b', 'strobe', 5, 6, 30), fx('c', 'flash', 0, 3, 90), fx('d', 'rgbflash', 8, 8.3, 90), fx('e', 'look', 0, 3, 90)];
  assert.deepEqual(riskyFx(list).map((s) => s.id), ['a']);
  const name = (k) => k;
  assert.match(fxWarnings(list, name)[0], /1 個頻繁閃光的特效（strobe）/);
  const crowd = [0, 0.1, 0.2, 0.3].map((t, i) => fx('c' + i, 'shake', t, 3));
  assert.match(fxWarnings(crowd, name)[0], /同時疊了 4 個特效/);
  assert.deepEqual(fxWarnings([fx('a', 'shake', 0, 2)], name), []);
  const s = softenFx(list);
  assert.equal(s.changed, 1);
  assert.equal(s.stickers[0].effect.strength, 35);
  assert.equal(softenFx(s.stickers).stickers, s.stickers);
});

test('清單、批次調強度、換特效、刪除、裁掉超出的', () => {
  const list = [fx('b', 'vhs', 5, 7), fx('a', 'flash', 1, 2, 60), { id: 'z', stickerId: 'face', start: 0, end: 1 }, fx('l', 'look', 0, 4)];
  assert.deepEqual(fxList(list).map((s) => s.id), ['a', 'b']);
  const st = setFxStrength(list, new Set(['a', 'b', 'z']), 30);
  assert.equal(st.changed, 2);
  assert.equal(setFxStrength(st.stickers, new Set(['a']), 30).stickers, st.stickers);
  const sw = swapFx(list, new Set(['a', 'b']), 'glitch');
  assert.equal(sw.changed, 2);
  const a = sw.stickers.find((s) => s.id === 'a');
  assert.deepEqual([a.stickerId, a.effect.kind, a.effect.fadeIn], ['fx:glitch', 'glitch', 0.2]);
  const back = swapFx(sw.stickers, new Set(['a']), 'strobe');
  assert.equal(back.stickers.find((s) => s.id === 'a').effect.fadeIn, undefined);
  assert.deepEqual(removeFx(list, new Set(['a', 'z'])).stickers.map((s) => s.id), ['b', 'z', 'l']);
  assert.equal(removeFx(list, new Set(['z'])).stickers, list);
  assert.equal(beyondEnd(fx('x', 'vhs', 8, 12), 10), true);
  const tr = trimFx([fx('x', 'vhs', 8, 12), fx('y', 'vhs', 11, 12), fx('ok', 'vhs', 1, 2)], 10);
  assert.deepEqual([tr.trimmed, tr.removed, tr.stickers.map((s) => s.id), tr.stickers[0].end], [1, 1, ['x', 'ok'], 10]);
});

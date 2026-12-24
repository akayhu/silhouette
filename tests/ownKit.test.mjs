import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, cleanProcess, comboLayout, comboOwnIds, DEFAULT_OWN_OPTS, duplicateCombo, filterOwn, folderList, formatBytes, isGif, moveCombo, ownItemOver, ownUsage, packBundle, processedSize, remapCombos, renameCombo, sortOwn, swapOwn, totalBytes, trimBox, unpackBundle } from '../src/lib/ownKit.ts';

const own = (id, name, extra = {}) => ({ id, name, at: 1, width: 10, height: 10, bytes: 2048, ...extra });
const item = (stickerId, extra = {}) => ({ id: 'x' + stickerId, stickerId, start: 0, end: 3, x: 0.5, y: 0.4, scale: 1, rotation: 0, opacity: 1, animation: 'pop', ...extra });

test('搜尋、資料夾、排序、容量', () => {
  const list = [own('a', 'Logo', { folder: '品牌', at: 1, used: 2, usedAt: 50 }), own('b', '箭頭', { at: 3 }), own('c', '角色', { folder: '品牌', at: 2, used: 5, usedAt: 10 })];
  assert.deepEqual(filterOwn(list, '', 'all').map((o) => o.id), ['a', 'b', 'c']);
  assert.deepEqual(filterOwn(list, '', 'none').map((o) => o.id), ['b']);
  assert.deepEqual(filterOwn(list, '', '品牌').map((o) => o.id), ['a', 'c']);
  assert.deepEqual(filterOwn(list, 'LOGO', 'all').map((o) => o.id), ['a']);
  assert.deepEqual(filterOwn(list, '品牌', 'all').map((o) => o.id), ['a', 'c']);
  assert.deepEqual(sortOwn(list, 'new').map((o) => o.id), ['b', 'c', 'a']);
  assert.deepEqual(sortOwn(list, 'recent').map((o) => o.id), ['a', 'c', 'b']);
  assert.deepEqual(sortOwn(list, 'used').map((o) => o.id), ['c', 'a', 'b']);
  assert.deepEqual(folderList(list), [{ name: '品牌', count: 2 }]);
  assert.equal(totalBytes(list), 6144);
  assert.deepEqual([formatBytes(500), formatBytes(3 * 1024 * 1024)], ['1 KB', '3.0 MB']);
  assert.equal(cleanName('  a   b  '), 'a b');
  assert.equal(cleanName('   '), '我的貼紙');
  assert.equal(cleanName('一二三四五六七八九十一二三四五六七八九十一二'), '一二三四五六七八九十一二三四五六七八九十');
});

test('上傳處理：裁透明邊、加白邊後的尺寸、選項限制、GIF 判斷', () => {
  const w = 6, h = 4, d = new Uint8ClampedArray(w * h * 4);
  for (const [x, y] of [[2, 1], [3, 2]]) d[(y * w + x) * 4 + 3] = 255;
  d[3] = 5;
  assert.deepEqual(trimBox(d, w, h), { x: 2, y: 1, w: 2, h: 2 });
  assert.equal(trimBox(new Uint8ClampedArray(16), 2, 2), null);
  assert.deepEqual(processedSize({ w: 100, h: 50 }, { trim: false, border: 0, round: 0, maxSide: 640 }), { w: 100, h: 50, k: 1, pad: 0 });
  assert.deepEqual(processedSize({ w: 1000, h: 500 }, { trim: false, border: 0, round: 0, maxSide: 320 }), { w: 320, h: 160, k: 0.32, pad: 0 });
  const b = processedSize({ w: 100, h: 100 }, { trim: false, border: 10, round: 0, maxSide: 640 });
  assert.deepEqual([b.w, b.h, b.pad], [120, 120, 10]);
  assert.deepEqual(cleanProcess({ border: 99, round: -5, maxSide: 7, trim: true }), { trim: true, border: 24, round: 0, maxSide: 640 });
  assert.equal(isGif({ name: 'a.GIF' }), true);
  assert.equal(isGif({ name: 'a.png', type: 'image/gif' }), true);
  assert.equal(isGif({ name: 'a.png', type: 'image/png' }), false);
});

test('加入前設定', () => {
  assert.deepEqual(ownItemOver(DEFAULT_OWN_OPTS, 2), { start: 2, end: 5, x: 0.5, y: 0.38, scale: 1, animation: 'pop' });
  assert.deepEqual(ownItemOver({ size: 'L', pos: 'bottom', length: 99, anim: 'none' }, 0), { start: 0, end: 30, x: 0.5, y: 0.75, scale: 1.6, animation: 'none' });
});

test('組合：改名、複製、排序、縮圖版面', () => {
  const list = [{ id: 'a', name: 'A', items: [item('my:s1')] }, { id: 'b', name: 'B', items: [item('face-smile'), item('fx:x', { effect: { kind: 'shake', strength: 50 } }), item('shape:circle', { shape: {} })] }];
  assert.equal(renameCombo(list, 'a', '  新名  ')[0].name, '新名');
  assert.equal(renameCombo(list, 'a', ' ')[0].name, '我的組合');
  const dup = duplicateCombo(list, 'a', 'z');
  assert.deepEqual(dup.map((c) => c.id), ['a', 'z', 'b']);
  assert.equal(dup[1].name, 'A 副本');
  dup[1].items[0].x = 0.1;
  assert.equal(dup[0].items[0].x, 0.5);
  assert.equal(duplicateCombo(list, 'none', 'z'), list);
  assert.deepEqual(moveCombo(list, 'a', 1).map((c) => c.id), ['b', 'a']);
  assert.equal(moveCombo(list, 'a', -1), list);
  assert.deepEqual(comboLayout(list[1]).map((l) => l.kind), ['sticker', 'other', 'shape']);
  assert.deepEqual(comboLayout(list[0])[0].kind, 'mine');
  assert.deepEqual(comboOwnIds({ id: 'q', name: 'q', items: [item('my:s1'), item('my:s1'), item('my:s2')] }), ['s1', 's2']);
});

test('備份：打包、解包、壞資料、重新編號', () => {
  const png = 'iVBORw0KGgo=';
  const text = packBundle([{ id: 's1', name: '貼紙', folder: '品牌', width: 10, height: 10, data: png }], [{ id: 'c1', name: '組合', items: [item('my:s1', { mediaId: 'old' }), item('my:gone'), item('face-smile')] }], new Date('2026-01-01'));
  const u = unpackBundle(text);
  assert.deepEqual([u.stickers.length, u.combos.length, u.skipped, u.stickers[0].folder], [1, 1, 0, '品牌']);
  const mapped = remapCombos(u.combos, { s1: 'n1' }, () => 'newc');
  assert.equal(mapped[0].id, 'newc');
  assert.deepEqual(mapped[0].items.map((s) => s.stickerId), ['my:n1', 'face-smile']);
  assert.equal(mapped[0].items[0].mediaId, 'import');
  assert.deepEqual(remapCombos([{ id: 'c', name: 'c', items: [item('my:gone')] }], {}, () => 'x'), []);
  assert.equal(unpackBundle('壞'), null);
  assert.equal(unpackBundle(JSON.stringify({ format: 'other', version: 1, stickers: [] })), null);
  const bad = JSON.stringify({ format: 'silhouette-my-stickers', version: 1, stickers: [{ id: 'a', name: 'a', width: 10, height: 10, data: 'AAAA' }, { id: 'b', name: 'b', width: 99999, height: 10, data: png }, { id: 'c', name: 'c', width: 10, height: 10, data: '<script>' }, { id: 'd', name: 'd', width: 10, height: 10, data: png }, { id: 'e', name: 'e', width: 10, height: 10, data: png }], combos: [] });
  const r = unpackBundle(bad, 1);
  assert.deepEqual([r.stickers.map((s) => s.id), r.skipped], [['d'], 4]);
});

test('專案用量與換貼紙', () => {
  const st = [item('my:a'), item('my:a'), item('my:gone'), item('face-smile')];
  const u = ownUsage(st, ['a', 'b']);
  assert.deepEqual([u.counts, u.missing, u.total], [{ a: 2 }, { gone: 1 }, 3]);
  const sw = swapOwn(st, 'a', 'b', 'media-b');
  assert.equal(sw.changed, 2);
  assert.deepEqual([sw.stickers[0].stickerId, sw.stickers[0].mediaId], ['my:b', 'media-b']);
  assert.equal(swapOwn(st, 'a', 'a', 'm').stickers, st);
  assert.equal(swapOwn(st, 'zzz', 'b', 'm').stickers, st);
});

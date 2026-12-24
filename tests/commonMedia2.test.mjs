import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COMMON, addCommon, addCommonInfo, arranged, displayName, exportCommon, importCommon, missingIds, moveCommon, patchCommon, searchCommon } from '../src/lib/commonMedia.ts';

const M = (id, name, extra = {}) => ({ id, name, kind: 'image', url: 'blob:x', duration: 3, local: { fileName: `${name}.png`, size: 100 + id.length, type: 'image/png' }, ...extra });
const ids = (l) => l.map((e) => e.id);

test('同一個檔案從不同專案加進來只算一筆，並保留別名與釘選', () => {
  let l = addCommon([], M('a', 'logo'));
  l = patchCommon(l, 'a', { alias: '品牌 Logo', pinned: true });
  const r = addCommonInfo(l, { ...M('b', 'logo'), local: l[0].local, picPreset: { pos: 'tr', scale: 0.2, opacity: 1, span: 'whole', secs: 3 } });
  assert.equal(r.refreshed, true);
  assert.equal(r.list.length, 1);
  assert.equal(r.list[0].id, 'a');
  assert.equal(r.list[0].alias, '品牌 Logo');
  assert.equal(r.list[0].pinned, true);
  assert.equal(r.list[0].picPreset.pos, 'tr'); // 疊加預設跟著更新
  assert.equal(addCommonInfo([], { ...M('c', 'x'), local: undefined }).list.length, 0);
});

test('超過上限：擠掉最舊且沒釘選的，並告知', () => {
  let l = [];
  for (let i = 0; i < MAX_COMMON; i++) l = addCommon(l, M(`m${i}`, `n${i}`, { local: { fileName: `f${i}`, size: i + 1, type: '' } }));
  l = patchCommon(l, 'm0', { pinned: true }); // 最舊的但釘選
  const r = addCommonInfo(l, M('new', 'new', { local: { fileName: 'new', size: 9999, type: '' } }));
  assert.equal(r.list.length, MAX_COMMON);
  assert.equal(r.dropped.id, 'm1'); // m0 釘選所以被保護
  assert.ok(r.list.some((e) => e.id === 'm0'));
});

test('搜尋與分頁：名稱、別名、備註、原檔名；釘選排最前', () => {
  let l = [M('a', '片頭', { kind: 'video' }), M('b', '背景音', { kind: 'audio' }), M('c', 'Logo')];
  l = patchCommon(l, 'b', { alias: '輕快', note: '5 秒結尾' });
  l = patchCommon(l, 'c', { pinned: true });
  assert.deepEqual(ids(searchCommon(l, 'all', '')), ['c', 'a', 'b']);
  assert.deepEqual(ids(searchCommon(l, 'audio', '')), ['b']);
  assert.deepEqual(ids(searchCommon(l, 'all', '輕快')), ['b']);
  assert.deepEqual(ids(searchCommon(l, 'all', '結尾')), ['b']);
  assert.deepEqual(ids(searchCommon(l, 'all', 'logo.png')), ['c']);
  assert.equal(displayName(l[1]), '輕快');
});

test('別名與備註：去空白、限長、清空就移除', () => {
  let l = [M('a', 'x')];
  l = patchCommon(l, 'a', { alias: '  很  長 '.padEnd(80, '字'), note: 'n'.repeat(300) });
  assert.ok(l[0].alias.length <= 40 && l[0].note.length === 100);
  l = patchCommon(l, 'a', { alias: '   ', note: '' });
  assert.equal('alias' in l[0], false); assert.equal('note' in l[0], false);
});

test('排序：只在同一組內往前後移', () => {
  let l = [M('a', 'a'), M('b', 'b'), M('c', 'c'), M('d', 'd')];
  l = patchCommon(l, 'c', { pinned: true });
  assert.deepEqual(ids(arranged(l)), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids(moveCommon(l, 'b', -1)), ['c', 'b', 'a', 'd']);
  assert.equal(moveCommon(l, 'a', -1), l); // 不能跨過釘選的那一組
  assert.equal(moveCommon(l, 'd', 1), l); // 已經在最後
  assert.equal(moveCommon(l, 'zzz', 1), l);
});

test('缺檔：這台裝置沒有這個 id 的檔案', () => {
  const l = [M('a', 'a'), M('b', 'b')];
  assert.deepEqual([...missingIds(l, new Set(['a']))], ['b']);
});

test('匯出再匯入：會合併、略過已有的、超過上限丟掉，格式不對拒絕', () => {
  const a = [M('a', 'a', { alias: '甲', pinned: true }), M('b', 'b')];
  const text = exportCommon(a);
  const r = importCommon([M('x', 'x')], text);
  assert.deepEqual([r.added, r.skipped, r.overflow], [2, 0, 0]);
  assert.equal(r.list.find((e) => e.id === 'a').alias, '甲');
  const again = importCommon(r.list, text);
  assert.deepEqual([again.added, again.skipped], [0, 2]);
  assert.equal(importCommon([], '不是 JSON'), null);
  assert.equal(importCommon([], JSON.stringify({ kind: 'other', items: [] })), null);
  assert.equal(importCommon([], JSON.stringify({ kind: 'pianke-common-media', items: 'x' })), null);
  // 壞掉的項目被略過，不會讓整個匯入失敗
  const mixed = importCommon([], JSON.stringify({ kind: 'pianke-common-media', items: [{ id: '../x', name: 'bad' }, ...JSON.parse(text).items] }));
  assert.equal(mixed.added, 2);
  // 超過上限
  const many = JSON.stringify({ kind: 'pianke-common-media', items: Array.from({ length: MAX_COMMON + 5 }, (_, i) => M(`i${i}`, `n${i}`, { local: { fileName: `f${i}`, size: i + 1, type: '' } })) });
  const big = importCommon([], many);
  assert.equal(big.list.length, MAX_COMMON);
  assert.equal(big.overflow, 5);
});

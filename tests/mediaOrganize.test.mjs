import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicate, folderNames, groupByFolder, normalizeFolder, referencedIds, renamed, sizeText, sortMedia, unusedMedia, useCounts, usageOf, withFolder } from '../src/lib/mediaOrganize.ts';

const m = (id, name, extra = {}) => ({ id, name, kind: 'video', url: 'x', duration: 5, ...extra });
const data = {
  clips: [{ id: 'c1', mediaId: 'a' }, { id: 'c2', mediaId: 'a' }, { id: 'c3', mediaId: 'b', vocals: { mediaId: 'v' } }],
  overlays: [{ id: 'o1', mediaId: 'a', start: 1 }],
  audio: [{ id: 'u1', mediaId: 'm', start: 0 }],
  backdrop: { mediaId: 'bg' },
};

test('用量：每個素材用幾處、用在哪裡（依時間排序）', () => {
  const n = useCounts(data);
  assert.equal(n.get('a'), 3);
  assert.equal(n.get('m'), 1);
  const placed = [{ id: 'c1', start: 0 }, { id: 'c2', start: 4 }, { id: 'c3', start: 8 }];
  const list = usageOf(data, 'a', placed);
  assert.deepEqual(list.map((u) => [u.type, u.start]), [['clip', 0], ['overlay', 1], ['clip', 4]]);
  assert.deepEqual([...referencedIds(data)].sort(), ['a', 'b', 'bg', 'm', 'v']);
});

test('排序：收藏固定在最前面，再依名稱、長度、使用次數、加入時間', () => {
  const list = [m('a', 'b 片', { duration: 3, added: 1 }), m('b', 'a 片', { duration: 9, added: 3, fav: true }), m('c', 'c 片', { duration: 6, added: 2 })];
  const uses = new Map([['c', 5], ['a', 1]]);
  assert.deepEqual(sortMedia(list, 'manual', uses).map((x) => x.id), ['b', 'a', 'c']);
  assert.deepEqual(sortMedia(list, 'name', uses).map((x) => x.id), ['b', 'a', 'c']);
  assert.deepEqual(sortMedia(list, 'duration', uses).map((x) => x.id), ['b', 'c', 'a']);
  assert.deepEqual(sortMedia(list, 'uses', uses).map((x) => x.id), ['b', 'c', 'a']);
  assert.deepEqual(sortMedia(list, 'new', uses).map((x) => x.id), ['b', 'c', 'a']);
  // 不會改到原本的陣列
  assert.equal(list[0].id, 'a');
});

test('資料夾：整理名稱、分組、放進與移出', () => {
  assert.equal(normalizeFolder('  旅行  日本 '), '旅行 日本');
  assert.equal(normalizeFolder('   '), null);
  assert.equal(normalizeFolder(5), null);
  assert.equal(normalizeFolder('x'.repeat(40)).length, 16);
  const list = [m('a', 'a', { folder: '旅行' }), m('b', 'b'), m('c', 'c', { folder: '工作' }), m('d', 'd', { folder: '旅行' })];
  assert.deepEqual(folderNames(list), ['工作', '旅行']);
  const g = groupByFolder(list);
  assert.deepEqual(g.map((x) => [x.folder, x.items.length]), [[null, 1], ['工作', 1], ['旅行', 2]]);
  assert.equal(withFolder(list[1], '新').folder, '新');
  assert.equal('folder' in withFolder(list[0], null), false);
});

test('改名：空白不能改成沒名字，前後空白去掉', () => {
  const a = m('a', '舊名');
  assert.equal(renamed(a, '  新名  ').name, '新名');
  assert.equal(renamed(a, '   '), a);
  assert.equal(renamed(a, '舊名'), a);
});

test('重複偵測：檔名、大小、長度都一樣才算', () => {
  const list = [m('a', 'x', { local: { fileName: 'clip.mp4', size: 1000, type: 'video/mp4' }, duration: 10 })];
  assert.equal(findDuplicate(list, { name: 'clip.mp4', size: 1000, duration: 10.02 })?.id, 'a');
  assert.equal(findDuplicate(list, { name: 'clip.mp4', size: 1001, duration: 10 }), undefined);
  assert.equal(findDuplicate(list, { name: 'other.mp4', size: 1000 }), undefined);
  assert.equal(findDuplicate(list, { name: 'clip.mp4', size: 1000, duration: 30 }), undefined);
});

test('清理：沒用到的才列入，收藏、內建音樂、被用到的倒放備份都留著', () => {
  const media = [
    m('a', 'used', { local: { fileName: 'a', size: 2048, type: '' } }),
    m('z1', 'unused', { local: { fileName: 'z', size: 3 * 1024 * 1024, type: '' } }),
    m('z2', 'fav', { fav: true, local: { fileName: 'f', size: 100, type: '' } }),
    m('z3', 'music', { origin: 'library' }),
    m('orig', 'orig', { local: { fileName: 'o', size: 500, type: '' } }),
    m('rev', 'rev', { reverseOf: 'orig' }),
    m('z4', 'stem', { origin: 'stem' }),
  ];
  const d = { clips: [{ id: 'c', mediaId: 'a' }, { id: 'c2', mediaId: 'rev' }], audio: [] };
  const r = unusedMedia(media, d);
  assert.deepEqual(r.items.map((x) => x.id), ['z1']);
  assert.equal(r.bytes, 3 * 1024 * 1024);
});

test('大小顯示', () => {
  assert.equal(sizeText(500), '1 KB');
  assert.equal(sizeText(5 * 1024 * 1024), '5.0 MB');
  assert.equal(sizeText(300 * 1024 * 1024), '300 MB');
  assert.equal(sizeText(2.5 * 1024 ** 3), '2.5 GB');
});

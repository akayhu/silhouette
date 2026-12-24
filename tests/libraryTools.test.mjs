import test from 'node:test';
import assert from 'node:assert/strict';
import { applyComparePick, cleanRange, findDuplicateGroups, inCollection, keepMap, mediaListCsv, mergeDuplicates, rangeFor } from '../src/lib/libraryTools.ts';
import { filterMedia, NO_FILTER, isFiltering } from '../src/lib/mediaFilter.ts';

const M = (id, name, extra = {}) => ({ id, name, kind: 'video', url: '', duration: 10, ...extra });
const L = (fileName, size) => ({ local: { fileName, size, type: 'video/mp4' } });

test('找重複：原檔名稱、大小、長度都一樣才算', () => {
  const list = [M('a', '甲', { ...L('x.mp4', 100), added: 2 }), M('b', '乙', { ...L('x.mp4', 100), added: 1 }), M('c', '丙', L('x.mp4', 101)), M('d', '丁', L('y.mp4', 100))];
  const g = findDuplicateGroups(list, new Map());
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].items.map((m) => m.id), ['a', 'b']);
  assert.equal(g[0].keep, 'b'); // 一樣多就留最早的
  assert.equal(findDuplicateGroups(list, new Map([['a', 2]]))[0].keep, 'a'); // 用得多的優先
});

test('找重複：沒有原檔資訊就比名稱、長度、尺寸；內建與聲音分離不算', () => {
  const list = [M('a', '畫面', { width: 10, height: 10 }), M('b', '畫面', { width: 10, height: 10 }), M('c', '畫面', { width: 20, height: 10 }), M('s', '畫面', { width: 10, height: 10, origin: 'stem' }), M('t', '畫面', { width: 10, height: 10, builtin: 'x' })];
  const g = findDuplicateGroups(list, new Map());
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].items.map((m) => m.id), ['a', 'b']);
});

test('合併：引用全改接到保留的那份，多的移除，場景一起拿掉', () => {
  const d = {
    media: [M('a', 'a'), M('b', 'b'), M('z', 'z')],
    clips: [{ mediaId: 'a' }, { mediaId: 'z' }],
    audio: [{ mediaId: 'a' }],
    overlays: [{ mediaId: 'a' }],
    stickers: [{ mediaId: 'a' }, {}],
    scenes: [{ of: 'a' }, { of: 'b' }],
    backdrop: { mediaId: 'a', style: 'image' },
    cover: { mediaId: 'a' },
  };
  const keeps = keepMap([{ key: 'k', items: [M('a', 'a'), M('b', 'b')], keep: 'b' }]);
  assert.deepEqual([...keeps], [['a', 'b']]);
  const r = mergeDuplicates(d, keeps);
  assert.deepEqual(r.media.map((m) => m.id), ['b', 'z']);
  assert.deepEqual(r.clips.map((c) => c.mediaId), ['b', 'z']);
  assert.equal(r.audio[0].mediaId, 'b'); assert.equal(r.overlays[0].mediaId, 'b');
  assert.equal(r.stickers[0].mediaId, 'b'); assert.equal(r.stickers.length, 2);
  assert.deepEqual(r.scenes, [{ of: 'b' }]);
  assert.deepEqual([r.backdrop.mediaId, r.backdrop.style, r.cover.mediaId], ['b', 'image', 'b']);
});

test('keepMap：使用者選的優先，選的不在群組裡就退回建議', () => {
  const g = [{ key: 'k', items: [M('a', 'a'), M('b', 'b'), M('c', 'c')], keep: 'a' }];
  assert.deepEqual([...keepMap(g, { k: 'c' })].sort(), [['a', 'c'], ['b', 'c']]);
  assert.deepEqual([...keepMap(g, { k: 'nope' })].sort(), [['b', 'a'], ['c', 'a']]);
});

test('集合：最近加入、常用、收藏、缺檔，並接上篩選', () => {
  const now = 10 * 86_400_000;
  const ctx = { uses: new Map([['a', 3], ['b', 2]]), now, missing: (m) => m.id === 'd' };
  const list = [M('a', 'a', { added: now - 86_400_000 }), M('b', 'b', { added: now - 9 * 86_400_000, fav: true }), M('c', 'c'), M('d', 'd')];
  const ids = (c) => filterMedia(list, { ...NO_FILTER, collection: c }, new Set(), ctx).map((m) => m.id);
  assert.deepEqual(ids('all'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids('recent'), ['a']);
  assert.deepEqual(ids('many'), ['a']);
  assert.deepEqual(ids('fav'), ['b']);
  assert.deepEqual(ids('missing'), ['d']);
  assert.equal(isFiltering({ ...NO_FILTER, collection: 'fav' }), true);
  assert.equal(inCollection(list[0], 'recent', ctx), true);
});

test('預設入出點：夾在長度內、整段就不記、圖片不用、指定的優先', () => {
  assert.deepEqual(cleanRange({ in: 2, out: 5 }, 10), { in: 2, out: 5 });
  assert.deepEqual(cleanRange({ in: -3, out: 99 }, 10), undefined);
  assert.deepEqual(cleanRange({ in: 9.99, out: 9.99 }, 10), { in: 9.9, out: 10 });
  assert.equal(cleanRange(undefined, 10), undefined);
  assert.equal(cleanRange({ in: NaN, out: 3 }, 10), undefined);
  const m = { kind: 'video', duration: 10, defaultRange: { in: 2, out: 5 } };
  assert.deepEqual(rangeFor(m), { in: 2, out: 5 });
  assert.deepEqual(rangeFor(m, { in: 1, out: 2 }), { in: 1, out: 2 });
  assert.equal(rangeFor({ ...m, kind: 'image' }), undefined);
});

test('比較後：選的加星並去掉備用，另一個去星並標備用', () => {
  const list = [M('a', 'a', { tags: ['備用'] }), M('b', 'b', { fav: true }), M('c', 'c')];
  const r = applyComparePick(list, 'a', 'b');
  assert.deepEqual([r[0].fav, r[0].tags], [true, []]);
  assert.deepEqual([r[1].fav, r[1].tags], [undefined, ['備用']]);
  assert.equal(r[2], list[2]);
  assert.deepEqual(applyComparePick(r, 'a', 'b')[1].tags, ['備用']); // 不會重複
});

test('匯出清單：中文有 BOM、逗號與引號會跳脫、開頭是 = 的不會變公式', () => {
  const list = [M('a', '訪談, "A" 機位', { tags: ['主訪', '室內'], fav: true, folder: '0601', width: 1920, height: 1080, ...L('a.mp4', 5000) }), M('b', '=HYPERLINK("x")', { kind: 'image', duration: 3 })];
  const csv = mediaListCsv(list, new Map([['a', 2]]), (m) => m.id === 'b');
  assert.ok(csv.startsWith('\ufeff名稱,類型'));
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 3);
  assert.ok(rows[1].startsWith('"訪談, ""A"" 機位",影片,10,1920,1080,0601,主訪 室內,是,2,5000,,'));
  assert.ok(rows[2].startsWith(`"'=HYPERLINK(""x"")",圖片,,`));
  assert.ok(rows[2].includes(',缺檔,'));
});

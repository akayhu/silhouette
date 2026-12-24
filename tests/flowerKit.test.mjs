import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOWER_CATEGORIES, FLOWER_META, applyFlowerStyle, categoryOf, convertToFlower, convertToPlain, fitSize, flowerList, parseFavs, placeFlower, removeFlowers, searchFlowers, toggleFav, withPos } from '../src/lib/flowerKit.ts';

const st = { font: 'A', size: 120, color: '#fff', stroke: '#000', background: null, bold: true, y: 0.2, animation: 'pop' };
const c = (id, start, end, text, o = {}) => ({ id, start, end, text, style: { ...st, size: 80, y: 0.8 }, ...o });
const list = [{ id: 'cute', name: '可愛萌寵' }, { id: 'neonparty', name: '霓虹派對' }, { id: 'talk', name: '知識口播' }, { id: 'unknown', name: '未分類' }];

test('每個分類至少有一款、沒列到的歸清新自然', () => {
  for (const cat of FLOWER_CATEGORIES) assert.ok(Object.values(FLOWER_META).some((m) => m.cat === cat.id), cat.id);
  assert.equal(categoryOf('unknown'), 'fresh');
  assert.equal(categoryOf('neonparty'), 'neon');
});

test('搜尋：名稱、分類名、標籤都找得到；分類篩選；收藏排最前', () => {
  const ids = (o) => searchFlowers(list, { query: '', cat: 'all', favs: [], ...o }).map((x) => x.id);
  assert.deepEqual(ids({}), ['cute', 'neonparty', 'talk', 'unknown']);
  assert.deepEqual(ids({ query: '霓虹' }), ['neonparty']);
  assert.deepEqual(ids({ query: '寵物' }), ['cute']); // 標籤
  assert.deepEqual(ids({ query: '商務' }), ['talk']); // 分類名
  assert.deepEqual(ids({ cat: 'biz' }), ['talk']);
  assert.deepEqual(ids({ cat: 'fav', favs: ['talk', 'cute'] }), ['cute', 'talk']);
  assert.deepEqual(ids({ favs: ['talk'] }), ['talk', 'cute', 'neonparty', 'unknown']);
  assert.deepEqual(ids({ query: 'ＸＸ' }), []);
});

test('收藏：切換與壞資料容錯', () => {
  assert.deepEqual(toggleFav(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleFav(['a', 'b'], 'a'), ['b']);
  assert.deepEqual(parseFavs('壞掉'), []);
  assert.deepEqual(parseFavs('["a",5,"b"]'), ['a', 'b']);
});

test('縮字：短字維持、長字縮到放得下、多行看最長那行、有下限', () => {
  assert.equal(fitSize(100, '好棒', '9:16'), 100);
  assert.equal(fitSize(120, '這是一句很長很長的花字內容喔', '9:16'), Math.floor((1080 * 0.86) / 14));
  assert.equal(fitSize(120, '這是一句很長很長的花字內容喔', '16:9'), 117);
  assert.equal(fitSize(120, '短\n這一行比較長一點點', '9:16'), Math.floor((1080 * 0.86) / 9));
  assert.equal(fitSize(120, 'x'.repeat(200), '9:16'), 24);
});

test('套花字樣式：依各自文字縮字、一般字幕可轉成花字、圖卡不動', () => {
  const caps = [c('a', 0, 1, '短'), c('b', 1, 2, '這是一句很長很長的花字內容喔喔喔喔喔'), c('f', 2, 3, '舊花字', { role: 'flower' }), c('k', 3, 4, '圖卡', { role: 'card' })];
  const r = applyFlowerStyle(caps, new Set(['a', 'b', 'f', 'k']), st, '9:16', true);
  assert.deepEqual([r.changed, r.converted], [3, 2]);
  assert.deepEqual(r.captions.map((x) => x.role), ['flower', 'flower', 'flower', 'card']);
  assert.equal(r.captions[0].style.size, 120);
  assert.ok(r.captions[1].style.size < 120);
  assert.equal(r.captions[3], caps[3]);
  const keep = applyFlowerStyle(caps, new Set(['a']), st, '9:16', false);
  assert.equal(keep.captions[0].role, undefined);
  assert.equal(applyFlowerStyle(caps, new Set(), st, '9:16', true).captions, caps);
});

test('轉成花字與轉回一般字幕', () => {
  const caps = [c('a', 0, 1, '一般'), c('f', 1, 2, '花字', { role: 'flower' })];
  const r = convertToFlower(caps, new Set(['a', 'f']), '9:16');
  assert.equal(r.changed, 1);
  assert.equal(r.captions[0].role, 'flower');
  assert.equal(r.captions[0].style.y, 0.8); // 保留自己的樣式
  const back = convertToPlain(r.captions, new Set(['a', 'f']));
  assert.equal(back.changed, 2);
  assert.equal('role' in back.captions[0], false);
  assert.equal(convertToPlain(caps, new Set(['a'])).captions, caps);
});

test('花字清單與刪除：只動花字、依時間排序', () => {
  const caps = [c('a', 5, 6, 'x'), c('f2', 3, 4, 'y', { role: 'flower' }), c('f1', 1, 2, 'z', { role: 'flower' })];
  assert.deepEqual(flowerList(caps).map((x) => x.id), ['f1', 'f2']);
  const r = removeFlowers(caps, new Set(['f1', 'a']));
  assert.deepEqual([r.removed, r.captions.map((x) => x.id)], [1, ['a', 'f2']]);
  assert.equal(removeFlowers(caps, new Set(['a'])).captions, caps);
});

test('新增花字：只避開花字、連續撞到繼續往後、位置預設', () => {
  const caps = [{ start: 0, end: 5, role: undefined }, { start: 1, end: 3, role: 'flower' }, { start: 3, end: 4, role: 'flower' }];
  assert.deepEqual(placeFlower(caps, 0.5, 2), { start: 4, end: 6, moved: true });
  assert.deepEqual(placeFlower(caps, 4.5, 1), { start: 4.5, end: 5.5, moved: false });
  assert.deepEqual(placeFlower([], -1, 2), { start: 0, end: 2, moved: false });
  assert.equal(withPos(st, 'style'), st);
  assert.deepEqual([withPos(st, 'top').y, withPos(st, 'middle').y, withPos(st, 'bottom').y], [0.2, 0.5, 0.82]);
});

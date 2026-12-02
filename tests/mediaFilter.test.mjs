import test from 'node:test';
import assert from 'node:assert/strict';
import { allTags, filterMedia, isFiltering, MAX_TAGS, NO_FILTER, normalizeTag, withTag, withoutTag } from '../src/lib/mediaFilter.ts';

const m = (id, name, kind, tags) => ({ id, name, kind, url: 'u', duration: 1, ...(tags ? { tags } : {}) });
const list = [m('1', '海邊日落', 'video', ['旅行', '海']), m('2', 'LOGO', 'image', ['品牌']), m('3', '配樂 A', 'audio'), m('4', 'sunset 備用', 'video', ['海'])];

test('標籤整理：去 #、頭尾空白、限制長度，空的丟掉', () => {
  assert.equal(normalizeTag('  #旅行 '), '旅行');
  assert.equal(normalizeTag('##  '), null);
  assert.equal(normalizeTag('a   b'), 'a b');
  assert.equal(normalizeTag('一二三四五六七八九十一二三四五'), '一二三四五六七八九十一二');
});

test('搜尋：名稱和標籤都找，不分大小寫；沒有條件就全部', () => {
  const none = new Set();
  assert.equal(filterMedia(list, NO_FILTER, none).length, 4);
  assert.deepEqual(filterMedia(list, { ...NO_FILTER, query: 'SUNSET' }, none).map((x) => x.id), ['4']);
  assert.deepEqual(filterMedia(list, { ...NO_FILTER, query: '品牌' }, none).map((x) => x.id), ['2']);
  assert.deepEqual(filterMedia(list, { ...NO_FILTER, query: '  ' }, none).length, 4);
});

test('類型、標籤、沒用到的可以疊加篩選', () => {
  const used = new Set(['1']);
  assert.deepEqual(filterMedia(list, { ...NO_FILTER, kind: 'video' }, used).map((x) => x.id), ['1', '4']);
  assert.deepEqual(filterMedia(list, { ...NO_FILTER, kind: 'video', unusedOnly: true }, used).map((x) => x.id), ['4']);
  assert.deepEqual(filterMedia(list, { ...NO_FILTER, tag: '海' }, used).map((x) => x.id), ['1', '4']);
  assert.deepEqual(filterMedia(list, { ...NO_FILTER, tag: '海', unusedOnly: true, query: 'sun' }, used).map((x) => x.id), ['4']);
  assert.equal(isFiltering(NO_FILTER), false);
  assert.equal(isFiltering({ ...NO_FILTER, unusedOnly: true }), true);
});

test('標籤統計：次數多的在前', () => {
  assert.deepEqual(allTags(list), [{ tag: '海', count: 2 }, { tag: '品牌', count: 1 }, { tag: '旅行', count: 1 }]);
});

test('加、移除標籤：重複、太多、空的不加；移除最後一個會清掉欄位', () => {
  const a = m('9', 'x', 'video');
  const t1 = withTag(a, ' #海 ');
  assert.deepEqual(t1.tags, ['海']);
  assert.equal(withTag(t1, '海'), t1);
  assert.equal(withTag(t1, '   '), t1);
  let many = a;
  for (let i = 0; i < MAX_TAGS + 3; i++) many = withTag(many, `t${i}`);
  assert.equal(many.tags.length, MAX_TAGS);
  const cleared = withoutTag(t1, '海');
  assert.equal('tags' in cleared, false);
  assert.deepEqual(withoutTag(withTag(t1, '旅行'), '海').tags, ['旅行']);
});

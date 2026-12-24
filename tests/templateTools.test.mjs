import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TEMPLATE_CATEGORIES, categoryOf, cleanIds, filterTemplates, isTuned, mergeRanges, pushRecent, styleCaptionsInRange, toggleFav, tuneTemplate } from '../src/lib/templateTools.ts';

const T = (id, extra = {}) => ({ id, name: id, desc: '', intensity: 'normal', stickers: true, flowerMax: 4, flowerGap: 5, musicVolume: 0.3, music: 'm1', sfx: { transition: 't', flower: 'f', sticker: 's', intro: 'i' }, caption: { size: 40 }, flower: { size: 90 }, filter: null, ...extra });

test('分類：每個模板都有分類、沒有重複歸類、沒有指向不存在的模板', async () => {
  const src = await readFile(new URL('../src/lib/templates.ts', import.meta.url), 'utf8');
  const ids = [...src.matchAll(/^    id: '([\w-]+)',/gm)].map((m) => m[1]);
  assert.ok(ids.length > 40);
  const all = TEMPLATE_CATEGORIES.flatMap((c) => c.ids);
  assert.equal(new Set(all).size, all.length);
  for (const id of ids) assert.notEqual(categoryOf(id), null, `${id} 沒有分類`);
  for (const id of all) assert.ok(ids.includes(id), `分類裡的 ${id} 不存在`);
});

test('搜尋與篩選：名稱、說明、分類名稱；收藏與最近', () => {
  const list = [T('food', { name: '美食探店', desc: '吃貨專用' }), T('talk', { name: '知識口播' }), T('zzz', { name: '自訂' })];
  const f = (o) => filterTemplates(list, { query: '', category: 'all', ...o }, ['talk'], ['zzz', 'food']).map((t) => t.id);
  assert.deepEqual(f({}), ['food', 'talk', 'zzz']);
  assert.deepEqual(f({ query: '吃貨' }), ['food']);
  assert.deepEqual(f({ query: '口播知識' }), ['talk']); // 分類名稱也搜得到
  assert.deepEqual(f({ category: 'food' }), ['food']);
  assert.deepEqual(f({ category: 'fav' }), ['talk']);
  assert.deepEqual(f({ category: 'recent' }), ['zzz', 'food']); // 依最近順序
  assert.deepEqual(f({ category: 'other' }), ['zzz']);
});

test('收藏與最近：切換、去重、上限、讀回來會過濾', () => {
  assert.deepEqual(toggleFav(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleFav(['a', 'b'], 'a'), ['b']);
  assert.deepEqual(pushRecent(['a', 'b', 'c'], ['b']), ['b', 'a', 'c']);
  assert.equal(pushRecent(['1', '2', '3', '4', '5', '6'], ['7']).length, 6);
  assert.deepEqual(cleanIds(['a', 'a', 'x', 3, null], new Set(['a'])), ['a']);
  assert.deepEqual(cleanIds('壞掉', new Set(['a'])), []);
});

test('強度：輕＝少花字、不加貼紙、不要花字與貼紙音效；重＝多花字；不改原模板', () => {
  const t = T('x');
  const light = tuneTemplate(t, { level: 'light' });
  assert.deepEqual([light.intensity, light.flowerMax, light.stickers], ['light', 2, false]);
  assert.deepEqual(Object.keys(light.sfx).sort(), ['intro', 'transition']);
  const heavy = tuneTemplate(t, { level: 'heavy' });
  assert.deepEqual([heavy.intensity, heavy.flowerMax, heavy.stickers], ['strong', 7, true]);
  assert.equal(t.flowerMax, 4); assert.equal(t.intensity, 'normal'); assert.ok(t.sfx.flower);
  assert.equal(tuneTemplate(T('x', { intensity: 'light' }), { level: 'light' }).intensity, 'light'); // 已經最輕
  assert.equal(tuneTemplate(T('x', { intensity: 'strong' }), { level: 'heavy' }).intensity, 'strong');
  assert.equal(tuneTemplate(T('x', { flowerMax: 0 }), { level: 'light' }).flowerMax, 0);
  assert.equal(tuneTemplate(t, { level: 'normal' }), t); // 沒調整就是同一個物件
});

test('自己指定的優先：花字數、音量、換配樂都夾在合法範圍', () => {
  const t = tuneTemplate(T('x'), { level: 'heavy', flowerMax: 2, musicVolume: 3, music: 'm9' });
  assert.deepEqual([t.flowerMax, t.musicVolume, t.music], [2, 1, 'm9']);
  assert.equal(tuneTemplate(T('x'), { level: 'normal', flowerMax: 99 }).flowerMax, 20);
  assert.equal(tuneTemplate(T('x'), { level: 'normal', flowerMax: 0 }).flowerMax, 0);
  assert.equal(isTuned({ level: 'normal' }), false);
  assert.equal(isTuned({ level: 'normal', music: 'a' }), true);
});

test('合併時間範圍', () => {
  assert.deepEqual(mergeRanges([{ start: 5, end: 8 }, { start: 0, end: 3 }, { start: 3, end: 4 }, { start: 9, end: 9 }]), [{ start: 0, end: 4 }, { start: 5, end: 8 }]);
  assert.deepEqual(mergeRanges([]), []);
});

test('只套用到範圍：範圍外的字幕與花字完全不動，範圍內換樣式、花字換新的', () => {
  const style = (n) => ({ size: n, animation: 'pop' });
  const cap = (id, s, e, extra = {}) => ({ id, start: s, end: e, text: id, style: style(10), ...extra });
  const caps = [cap('a', 0, 2), cap('b', 10, 12), cap('fOut', 0, 1, { role: 'flower' }), cap('fIn', 10, 11, { role: 'flower' }), cap('card', 11, 12, { role: 'card' })];
  const tpl = T('x');
  const r = styleCaptionsInRange(caps, tpl, [{ start: 9, end: 13 }], true, (lines) => lines.map((l) => cap(`new-${l.id}`, l.start, l.end, { role: 'flower' })));
  const by = Object.fromEntries(r.captions.map((c) => [c.id, c]));
  assert.equal(by.a.style.size, 10); // 範圍外不動
  assert.equal(by.b.style.size, 40); assert.equal(by.b.style.animation, 'pop'); // 範圍內換樣式、保留動畫
  assert.ok(by.fOut); assert.ok(!by.fIn); assert.ok(by['new-b']); // 舊花字只換範圍內的
  assert.ok(by.card);
  assert.deepEqual([r.styled, r.flowers], [1, 1]);
  assert.deepEqual(r.captions.map((c) => c.start), [...r.captions.map((c) => c.start)].sort((a, b) => a - b));
  // 沒勾字幕樣式、只要花字：樣式不換
  const r2 = styleCaptionsInRange(caps, tpl, [{ start: 9, end: 13 }], false, null);
  assert.equal(r2.styled, 0);
  assert.equal(r2.captions.find((c) => c.id === 'b').style.size, 10);
  assert.ok(r2.captions.some((c) => c.id === 'fIn')); // 沒有要換花字時，舊花字保留
});

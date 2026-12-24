import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PARTS, applyParts, applyStyleTo, nameOfStyle, outlierIds, placeCaption, sampleText, styleGroups, styleHas, styleSig, usageCount } from '../src/lib/captionStyleKit.ts';

const base = { font: 'A', size: 80, color: '#fff', stroke: '#000', background: null, bold: true, y: 0.8, animation: 'pop' };
const c = (id, start, end, style = {}, o = {}) => ({ id, start, end, text: id, style: { ...base, ...style }, ...o });

test('只套部分屬性：只換顏色就不動位置與動畫', () => {
  const src = { color: '#f00', stroke: '#0f0', y: 0.2, animation: 'fade', size: 40 };
  const r = applyParts(base, src, ['color']);
  assert.deepEqual([r.color, r.stroke, r.y, r.animation, r.size], ['#f00', '#0f0', 0.8, 'pop', 80]);
  const all = applyParts(base, src, ALL_PARTS);
  assert.deepEqual([all.color, all.y, all.animation, all.size], ['#f00', 0.2, 'fade', 40]);
  assert.equal(applyParts(base, src, []).color, '#fff');
});

test('局部樣式只蓋有寫的；完整樣式（replace）會拿掉沒寫的選填屬性', () => {
  const withX = { ...base, x: 0.3, shadow: { color: '#000', opacity: 1, blur: 1, distance: 1, angle: 1 } };
  assert.equal(applyParts(withX, { color: '#f00' }, ALL_PARTS).x, 0.3);
  const r = applyParts(withX, base, ALL_PARTS, true);
  assert.equal('x' in r, false);
  assert.equal('shadow' in r, false);
});

test('套到現有字幕：範圍、不動花字、沒變化不算、回傳幾句', () => {
  const caps = [c('a', 0, 1), c('b', 1, 2, { color: '#f00' }), c('f', 2, 3, {}, { role: 'flower' })];
  const r = applyStyleTo(caps, undefined, { color: '#f00' }, ['color']);
  assert.equal(r.changed, 1); // a 變、b 本來就是、花字不動
  assert.equal(r.captions[2], caps[2]);
  assert.equal(applyStyleTo(caps, new Set(['b']), { color: '#f00' }, ['color']).captions, caps);
  assert.equal(applyStyleTo(caps, new Set(['a']), { color: '#f00' }, ['color']).changed, 1);
});

test('樣式簽章：和屬性順序、小數誤差無關', () => {
  assert.equal(styleSig({ ...base, y: 0.8 }), styleSig({ y: 0.8000001, animation: 'pop', bold: true, background: null, stroke: '#000', color: '#fff', size: 80, font: 'A' }));
  assert.notEqual(styleSig(base), styleSig({ ...base, size: 81 }));
});

test('一致性：分組、多數在前、和多數不同的句子、使用句數、認出是哪一款', () => {
  const caps = [c('a', 0, 1), c('b', 1, 2), c('c', 2, 3, { color: '#f00' }), c('d', 3, 4), c('e', 4, 5, { y: 0.5 }), c('f', 5, 6, {}, { role: 'card' })];
  const g = styleGroups(caps);
  assert.deepEqual(g.map((x) => x.count), [3, 1, 1]);
  assert.deepEqual(g[0].ids, ['a', 'b', 'd']);
  assert.deepEqual(outlierIds(g).sort(), ['c', 'e']);
  assert.equal(usageCount(caps, { color: '#f00' }), 1);
  assert.equal(usageCount(caps, { bold: true }), 5);
  assert.equal(styleHas(base, { color: '#fff', y: 0.80004 }), true);
  assert.equal(nameOfStyle(base, [{ name: '紅', style: { color: '#f00' } }, { name: '白', style: { color: '#fff', stroke: '#000' } }, { name: '空', style: {} }]), '白');
  assert.equal(nameOfStyle(base, [{ name: '空', style: {} }]), null);
});

test('新增字幕：從播放頭放、遇到已有字幕就接在後面、連續幾句都跳過', () => {
  const caps = [{ start: 0, end: 2 }, { start: 2, end: 4 }, { start: 5, end: 6 }, { start: 0, end: 99, role: 'flower' }];
  assert.deepEqual(placeCaption(caps, 4.2, 0.5), { start: 4.2, end: 4.7, moved: false });
  assert.deepEqual(placeCaption(caps, 1, 2), { start: 6, end: 8, moved: true }); // 先接到 4，4–6 又撞到 5–6，再往後
  assert.deepEqual(placeCaption(caps, 0.5, 1), { start: 4, end: 5, moved: true });
  assert.deepEqual(placeCaption([], -3, 2), { start: 0, end: 2, moved: false });
});

test('範例文字：用選取那句或第一句、最多 10 字、沒有字幕用預設', () => {
  assert.equal(sampleText([{ text: '一二三四五六七八九十十一' }]), '一二三四五六七八九十');
  assert.equal(sampleText([{ text: '  ', }, { text: '第二句' }]), '第二句');
  assert.equal(sampleText([]), '字幕範例');
  assert.equal(sampleText([{ text: 'x' }], '選到的\n這句'), '選到的 這句');
});

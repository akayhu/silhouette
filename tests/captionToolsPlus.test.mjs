import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChosen, cleanFillers, countLong, diffCaptions, exportTemplates, fillerCounts, importTemplates, resolveScope, scopeCount, wrapCaptions, wrapLine, wrapText } from '../src/lib/captionToolsPlus.ts';

const c = (id, start, end, text, o = {}) => ({ id, start, end, text, style: {}, ...o });
const plain = [c('a', 0, 2, 'x'), c('b', 2, 4, 'y'), c('c', 4, 6, 'z'), c('d', 6, 8, 'w')];

test('範圍：自動（有勾選用勾選、沒勾用全部）、播放頭之後、時間區間、說話者', () => {
  const base = { picked: new Set(), playhead: 3, from: 1, to: 5, speakers: new Map([['a', 0], ['b', 1], ['c', 0], ['d', 1]]) };
  assert.equal(resolveScope(plain, { ...base, scope: 'auto' }), undefined);
  assert.deepEqual([...resolveScope(plain, { ...base, scope: 'auto', picked: new Set(['b']) })], ['b']);
  assert.equal(resolveScope(plain, { ...base, scope: 'all', picked: new Set(['b']) }), undefined);
  assert.deepEqual([...resolveScope(plain, { ...base, scope: 'after' })], ['b', 'c', 'd']);
  assert.deepEqual([...resolveScope(plain, { ...base, scope: 'range' })], ['a', 'b', 'c']);
  assert.deepEqual([...resolveScope(plain, { ...base, scope: 'range', from: 5, to: 1 })], ['a', 'b', 'c']);
  assert.deepEqual([...resolveScope(plain, { ...base, scope: 'speaker:1' })], ['b', 'd']);
  assert.equal(scopeCount(plain, undefined), 4);
  assert.equal(scopeCount(plain, new Set(['a'])), 1);
});

test('改前改後：改字、時間、樣式、刪除、新增；只套用打勾的修改', () => {
  const before = [c('a', 0, 1, '你好'), c('b', 1, 2, '再見'), c('c', 2, 3, '嗯'), c('d', 3, 4, '不變')];
  const after = [c('a', 0, 1, '妳好'), c('b', 1, 2, '再見', { style: { size: 9 } }), c('d', 3, 4, '不變'), c('e', 4, 5, '新')];
  const d = diffCaptions(before, after);
  assert.deepEqual(d.map((x) => [x.id, x.kind, x.note]), [['a', 'edit', '改字'], ['b', 'edit', '樣式或位置調整'], ['c', 'delete', '刪除或被拆開'], ['e', 'add', '新增']]);
  const only = applyChosen(before, after, new Set(['b']));
  assert.deepEqual(only.map((x) => x.id + x.text), ['a你好', 'b再見', 'd不變', 'e新']);
  assert.deepEqual(only[1].style, { size: 9 });
  assert.equal(applyChosen(before, after, new Set()).find((x) => x.id === 'a').text, '你好');
});

test('贅字：連後面的標點一起清、整句只剩贅字就刪、風險詞要自己選', () => {
  const list = [c('a', 0, 1, '嗯，今天來聊聊'), c('b', 1, 2, '嗯。'), c('c', 2, 3, '好啊，我們開始'), c('d', 3, 4, '那個，我想說'), c('e', 4, 5, '我說，然後，結束', { role: 'flower' })];
  const r = cleanFillers(list, undefined, ['嗯', '啊']);
  assert.deepEqual(r.captions.map((x) => x.text), ['今天來聊聊', '好我們開始', '那個，我想說', '我說，然後，結束']);
  assert.deepEqual([r.changed, r.deleted], [2, 1]);
  assert.equal(r.captions[0].edited, true);
  const r2 = cleanFillers(list, new Set(['d']), ['那個']);
  assert.equal(r2.captions.find((x) => x.id === 'd').text, '我想說');
  assert.equal(r2.captions.find((x) => x.id === 'a').text, '嗯，今天來聊聊');
  assert.equal(cleanFillers(list, undefined, []).changed, 0);
  assert.equal(cleanFillers(list, undefined, ['(', '.*']).changed, 0); // 特殊字元不會被當成規則
  assert.deepEqual(fillerCounts(list, ['嗯', '那個', '沒有']), { 嗯: 2, 那個: 1, 沒有: 0 });
});

test('換行：標點處優先斷、不拆英文單字、標點不放行首、短的不動', () => {
  assert.deepEqual(wrapLine('短句', 10), ['短句']);
  assert.deepEqual(wrapLine('今天天氣很好，我們一起去公園散步吧', 10), ['今天天氣很好，', '我們一起去公園散步吧']);
  const w = wrapLine('我最喜歡的是 MacBookPro 這台電腦真的很好用', 9);
  assert.ok(w.every((l) => !l.includes('MacBook') || l.includes('MacBookPro')), w.join('|'));
  assert.ok(w.every((l) => !/^[，。、！？]/.test(l)));
  const long = wrapLine('一二三四五六七八九十一二三四五六七八九十一二三四五', 10);
  assert.ok(long.length >= 3 && long.every((l) => [...l].length <= 11), long.join('|'));
  assert.equal(wrapText('一二三四五六七八九十甲\n短', 5).split('\n').length >= 3, true);
});

test('換行：只動超長的句子、統計句數、範圍外不動', () => {
  const list = [c('a', 0, 1, '今天天氣很好，我們一起去公園散步吧'), c('b', 1, 2, '短'), c('d', 2, 3, '今天天氣很好，我們一起去公園散步吧')];
  assert.equal(countLong(list, undefined, 10), 2);
  assert.equal(countLong(list, new Set(['a']), 10), 1);
  const r = wrapCaptions(list, new Set(['a']), 10);
  assert.equal(r.changed, 1);
  assert.ok(r.captions[0].text.includes('\n'));
  assert.equal(r.captions[2], list[2]);
  assert.equal(wrapCaptions(r.captions, undefined, 10).changed, 1); // 已經換好的 a 不會再動
});

test('範本匯出入：內建不匯出、同名略過、壞檔丟錯、位置不帶入', () => {
  const mine = [{ id: 'm1', name: '我的', style: { color: '#fff', x: 0.3 } }, { id: 'b1', name: '內建', style: {}, builtin: true }];
  const file = exportTemplates(mine);
  assert.equal(JSON.parse(file).templates.length, 1);
  let n = 0;
  const r = importTemplates(file, [{ id: 'z', name: '別的', style: {} }], () => 'n' + ++n);
  assert.deepEqual(r.added.map((t) => [t.id, t.name]), [['n1', '我的']]);
  assert.equal('x' in r.added[0].style, false);
  assert.equal(importTemplates(file, [{ id: 'z', name: '我的', style: {} }], () => 'q').skipped, 1);
  assert.throws(() => importTemplates('hello', [], () => 'q'), /不是範本檔/);
  assert.throws(() => importTemplates('{"a":1}', [], () => 'q'), /範本檔/);
  const bad = JSON.stringify({ kind: 'silhouette-caption-templates', templates: [{ name: '', style: {} }, { name: 'ok', style: [] }, { name: 'ok2', style: {} }] });
  const rb = importTemplates(bad, [], () => 'i');
  assert.deepEqual([rb.added.length, rb.skipped], [1, 2]);
});

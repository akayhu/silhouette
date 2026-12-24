import test from 'node:test';
import assert from 'node:assert/strict';
import { CARD_FIELDS, CARD_THEMES, cardList, cardRange, composeText, defaultValues, duplicateCard, makeCard, makeMyCard, nextStep, outOfRange, parseMyCards, recolorCards, removeCards, stepSeries, themeStyle, updateSingle, withCardPos } from '../src/lib/cardKit.ts';

const st = { font: 'A', size: 50, color: '#fff', stroke: '#000', background: 'rgba(1,2,3,1)', bold: true, y: 0.2, animation: 'slide' };
const card = (id, kind, start, end, text = 'x', style = st) => ({ id, start, end, text, style, role: 'card', cardKind: kind });

test('每款都有欄位、預設值組得出文字', () => {
  for (const k of Object.keys(CARD_FIELDS)) assert.ok(composeText(k, defaultValues(k)).length > 0, k);
});

test('文字組合：名牌、帳號、金句、步驟、價格', () => {
  assert.equal(composeText('lower', { name: '小明', role: '導演' }), '小明｜導演');
  assert.equal(composeText('lower', { name: '小明', role: ' ' }), '小明');
  assert.equal(composeText('handle', { handle: '@@abc' }), '@abc');
  assert.equal(composeText('handle', { handle: '' }), '@你的帳號');
  assert.equal(composeText('quote', { quote: '堅持', author: '老師' }), '「堅持」\n— 老師');
  assert.equal(composeText('quote', { quote: '堅持', author: '' }), '「堅持」');
  assert.equal(composeText('step', { n: '3', title: '切菜' }), '第 3 步｜切菜');
  assert.equal(composeText('step', { n: 'abc', title: '' }), '第 1 步｜準備材料');
  assert.equal(composeText('quote', {}), '「把這句話記下來」');
  assert.equal(composeText('lower', {}), '姓名');
  assert.equal(composeText('price', { label: '限時', now: '299', was: '599' }), '限時 NT$299\n原價 NT$599');
  assert.equal(composeText('price', { label: '', now: '299', was: '' }), '特價 NT$299');
});

test('下一個步驟編號：專案裡最大的加一', () => {
  assert.equal(nextStep([]), 1);
  assert.equal(nextStep([{ cardKind: 'step', text: '第 2 步｜a' }, { cardKind: 'step', text: '第 5 步' }, { cardKind: 'section', text: '第 9 步' }]), 6);
});

test('配色：有底色的卡換底與字、浮水印只換字、不認得的配色不動', () => {
  const t = CARD_THEMES.find((x) => x.id === 'yellow');
  assert.deepEqual([themeStyle(st, 'yellow').background, themeStyle(st, 'yellow').color], [t.bg, t.fg]);
  const mark = { ...st, background: null };
  const m = themeStyle(mark, 'black');
  assert.deepEqual([m.background, m.color], [null, '#ffffff']);
  assert.equal(themeStyle(st, null), st);
  assert.deepEqual([withCardPos(st, 'top').y, withCardPos(st, 'middle').y, withCardPos(st, 'bottom').y], [0.15, 0.5, 0.78]);
  assert.equal(withCardPos(st, 'preset'), st);
});

test('放置：整支型從頭、結尾卡貼尾端、定時型避開同款並不超出影片', () => {
  assert.deepEqual(cardRange('banner', [], 5, 3, 20), { start: 0, end: 20, moved: false });
  assert.deepEqual(cardRange('handle', [], 5, 3, 1), { start: 0, end: 3, moved: false });
  assert.deepEqual(cardRange('end', [], 5, 2.5, 20), { start: 17.5, end: 20, moved: false });
  const others = [card('a', 'section', 2, 5), card('b', 'section', 5, 8), card('c', 'lower', 8, 9)];
  assert.deepEqual(cardRange('section', others, 3, 3, 30), { start: 8, end: 11, moved: true });
  assert.deepEqual(cardRange('lower', others, 3, 3.5, 30), { start: 3, end: 6.5, moved: false }); // 只避開同款
  assert.deepEqual(cardRange('section', [], 29, 3, 30), { start: 27, end: 30, moved: true }); // 超出尾端往前縮
  assert.deepEqual(cardRange('quote', [], -1, 4, 0), { start: 0, end: 4, moved: false });
});

test('步驟一排：從播放頭依序、或平均分配', () => {
  assert.deepEqual(stepSeries(3, { mode: 'playhead', at: 2, total: 60, length: 3, first: 1 }), [{ n: 1, start: 2, end: 5 }, { n: 2, start: 5, end: 8 }, { n: 3, start: 8, end: 11 }]);
  const s = stepSeries(4, { mode: 'spread', at: 0, total: 40, length: 3, first: 5 });
  assert.deepEqual(s.map((x) => [x.n, x.start, x.end]), [[5, 0, 3], [6, 10, 13], [7, 20, 23], [8, 30, 33]]);
  assert.equal(stepSeries(99, { mode: 'playhead', at: 0, total: 0, length: 3, first: 1 }).length, 10);
  assert.equal(stepSeries(3, { mode: 'spread', at: 0, total: 3, length: 3, first: 1 })[0].end, 0.9); // 每段太短就縮短不重疊
});

test('單張型就地更新：保留位置樣式、換配色才換色、沒有就不動', () => {
  const caps = [card('b', 'banner', 0, 10, '舊', { ...st, y: 0.33 }), card('s', 'section', 1, 2)];
  const r = updateSingle(caps, 'banner', '新標題', null);
  assert.equal(r.updated, true);
  assert.deepEqual([r.captions[0].text, r.captions[0].style.y, r.captions[0].style.background], ['新標題', 0.33, 'rgba(1,2,3,1)']);
  assert.equal(updateSingle(caps, 'banner', '新', 'red').captions[0].style.background, CARD_THEMES.find((t) => t.id === 'red').bg);
  assert.equal(updateSingle(caps, 'end', 'x', null).updated, false);
});

test('清單、超出影片、刪除、複製、批次換色', () => {
  const caps = [card('b', 'banner', 0, 10), card('s2', 'section', 8, 12), card('s1', 'section', 1, 3), { id: 'n', start: 0, end: 1, text: 'x', style: st }];
  assert.deepEqual(cardList(caps).map((c) => c.id), ['b', 's1', 's2']);
  assert.equal(outOfRange(caps[1], 10), true);
  assert.equal(outOfRange(caps[2], 10), false);
  assert.equal(outOfRange(card('z', 'section', 10, 12), 10), true);
  assert.equal(outOfRange(caps[1], 0), false); // 不知道影片長度就不亂報
  const r = removeCards(caps, new Set(['s1', 'n']));
  assert.deepEqual([r.removed, r.captions.map((c) => c.id)], [1, ['b', 's2', 'n']]);
  const d = duplicateCard(caps, 's1', () => 'new');
  assert.deepEqual(d.captions.find((c) => c.id === 'new'), { ...card('new', 'section', 3, 5) });
  assert.equal(duplicateCard(caps, 'b', () => 'x').id, null);
  const rc = recolorCards(caps, new Set(['s1', 'n']), 'green');
  assert.equal(rc.changed, 1);
  assert.equal(recolorCards(rc.captions, new Set(['s1']), 'green').captions, rc.captions);
});

test('我的圖卡：只存圖卡、名稱長度、壞資料容錯', () => {
  const my = makeMyCard(card('s', 'section', 2, 5.5, '重點'), '  我的段落標籤很長很長很長很長 ', 'm1');
  assert.deepEqual([my.name, my.kind, my.length, my.text], ['我的段落標籤很長很長很長', 'section', 3.5, '重點']);
  assert.equal(makeMyCard({ id: 'n', start: 0, end: 1, text: 'x', style: st }, 'a', 'm'), null);
  assert.deepEqual(parseMyCards(JSON.stringify([my, { id: 'x', name: 'y', kind: 'bad', text: '', style: st }, 5])).map((m) => m.id), ['m1']);
  assert.deepEqual(parseMyCards('壞掉'), []);
  assert.equal(makeCard('quote', 't', st, { start: 1, end: 2 }, 'q').cardKind, 'quote');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { agoLabel, anchorWarnings, defaultName, duplicateTemplate, exportTemplates, markUsed, mergeImport, nameTaken, parseImport, renameTemplate, searchTemplates, sortTemplates, togglePinned, uniqueName, updateTemplate } from '../src/lib/templateLibrary.ts';

const T = (id, name, extra = {}) => ({ id, name, cards: [], stickers: [], ...extra });

test('命名：預設含日期、重複加編號、長度上限', () => {
  assert.match(defaultName(new Date(2026, 11, 24).getTime()), /我的模板 12\/24/);
  const l = [T('a', '美食系列'), T('b', '美食系列 (2)')];
  assert.equal(nameTaken(l, ' 美食系列 '), true);
  assert.equal(uniqueName(l, '美食系列'), '美食系列 (3)');
  assert.equal(uniqueName(l, '新的'), '新的');
  assert.equal(uniqueName(l, '美食系列', 'a'), '美食系列'); // 自己的名字不算重複
  assert.ok(uniqueName([T('a', 'x'.repeat(30))], 'x'.repeat(30)).length <= 30);
  assert.equal(uniqueName([], '  '), '我的模板');
});

test('改名、更新（保留名稱與紀錄）、複製（不超過上限、名稱不重複）', () => {
  const l = [T('a', 'A', { pinned: true, createdAt: 1, usedAt: 5, uses: 3 })];
  assert.equal(renameTemplate(l, 'a', '  B  ')[0].name, 'B');
  assert.equal(renameTemplate(l, 'a', '   ')[0].name, 'A');
  const u = updateTemplate(l, 'a', T('zzz', '新名字', { cards: [1] }));
  assert.deepEqual([u[0].id, u[0].name, u[0].pinned, u[0].uses, u[0].cards.length], ['a', 'A', true, 3, 1]);
  const d = duplicateTemplate(l, 'a', 'n1', 100, 20);
  assert.equal(d.length, 2);
  assert.equal(d[0].name, 'A 副本');
  assert.equal(d[0].pinned, false);
  assert.equal(d[0].uses, 0);
  assert.equal(duplicateTemplate(d, 'a', 'n2', 100, 2).length, 2); // 滿了不複製
  assert.equal(duplicateTemplate(d, 'a', 'n3', 100, 20)[0].name, 'A 副本 (2)');
});

test('使用紀錄、釘選、排序、搜尋', () => {
  let l = [T('a', 'Apple', { createdAt: 1 }), T('b', 'Banana', { createdAt: 2 }), T('c', 'Cherry', { createdAt: 3 }), T('d', '舊的')];
  l = markUsed(l, 'a', 10);
  l = markUsed(l, 'a', 20);
  assert.deepEqual([l[0].usedAt, l[0].uses], [20, 2]);
  assert.deepEqual(sortTemplates(l, 'recent').map((t) => t.id), ['a', 'c', 'b', 'd']);
  assert.deepEqual(sortTemplates(l, 'created').map((t) => t.id), ['c', 'b', 'a', 'd']);
  l = togglePinned(l, 'd');
  assert.equal(sortTemplates(l, 'name')[0].id, 'd');
  assert.deepEqual(searchTemplates(l, 'AN').map((t) => t.id), ['b']);
  assert.equal(searchTemplates(l, '  ').length, 4);
});

test('相對時間', () => {
  const now = 10 * 24 * 3600 * 1000;
  assert.equal(agoLabel(now - 1000, now), '剛剛');
  assert.equal(agoLabel(now - 5 * 60000, now), '5 分鐘前');
  assert.equal(agoLabel(now - 3 * 3600000, now), '3 小時前');
  assert.equal(agoLabel(now - 3 * 86400000, now), '3 天前');
  assert.equal(agoLabel(undefined, now), '');
});

const card = { caption: { text: 'x', style: {} }, anchor: { at: 'start', offset: 0, length: 2 } };
const good = T('t1', '好的', { cards: [card], stickers: [{ item: { kind: 'x' }, anchor: { at: 'full' } }], music: { media: { name: 'm', url: '/music/a.mp3', duration: 10, peaks: [1, 2, 'x'], bpm: 100 }, volume: 0.5, fadeIn: 0, fadeOut: 1 } });
test('匯出入：往返一致、壞檔回報原因、多餘欄位丟掉、危險網址拒收', () => {
  const back = parseImport(exportTemplates([good]));
  assert.equal(back.templates.length, 1);
  assert.deepEqual(back.templates[0].music.media.peaks, [1, 2]);
  assert.equal(parseImport('不是 json').error, '不是有效的 JSON 檔');
  assert.match(parseImport('{"a":1}').error, /不是「我的模板」/);
  assert.match(parseImport('x'.repeat(3 * 1024 * 1024)).error, /太大/);
  const dirty = JSON.stringify({ app: 'silhouette-templates', templates: [{ ...good, evil: '<script>', name: 'y'.repeat(99) }, { name: '壞的' }, { ...good, music: { ...good.music, media: { ...good.music.media, url: 'javascript:alert(1)' } } }] });
  const p = parseImport(dirty);
  assert.equal(p.templates.length, 1);
  assert.equal(p.dropped, 2);
  assert.equal(p.templates[0].name.length, 30);
  assert.equal('evil' in p.templates[0], false);
  assert.equal(parseImport(JSON.stringify([good])).templates.length, 1); // 純陣列也收
});

test('合併匯入：同名略過或取代、換新 id、超過上限記錄', () => {
  let n = 0;
  const id = () => 'new' + ++n;
  const cur = [T('a', 'A', { uses: 4, createdAt: 1 })];
  const inc = [T('zz', 'A', { cards: [card] }), T('zz', 'B'), T('zz', 'C')];
  const skip = mergeImport(cur, inc, 'skip', 20, id, 50);
  assert.deepEqual([skip.added, skip.skipped, skip.replaced], [2, 1, 0]);
  assert.equal(new Set(skip.list.map((t) => t.id)).size, skip.list.length);
  const rep = mergeImport(cur, inc, 'replace', 20, id, 50);
  assert.equal(rep.replaced, 1);
  assert.equal(rep.list.find((t) => t.name === 'A').uses, 4);
  assert.equal(rep.list.find((t) => t.name === 'A').cards.length, 1);
  const full = mergeImport(cur, inc, 'skip', 2, id, 50);
  assert.deepEqual([full.added, full.overflow], [1, 1]);
});

test('位置提醒：影片太短放不下、停留超過一半', () => {
  const t = { cards: [{ ...card, anchor: { at: 'start', offset: 100, length: 3 } }], stickers: [{ item: {}, anchor: { at: 'end', offset: 0, length: 20 } }, { item: {}, anchor: { at: 'full' } }] };
  assert.equal(anchorWarnings(t, 600).length, 0);
  const w = anchorWarnings(t, 10);
  assert.equal(w.length, 2);
  assert.match(w[0], /放不進/);
  assert.match(w[1], /超過影片的一半/);
  assert.deepEqual(anchorWarnings(t, 0), []);
});

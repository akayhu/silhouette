import test from 'node:test';
import assert from 'node:assert/strict';
import { searchStickers, keywordPlacements, beatEffects, effectStrength, makeCombo, applyCombo, parseCombos, checkStickers, popSamples, fitBox } from '../src/lib/stickerTools.ts';

let n = 0;
const id = () => `s${++n}`;
const sticker = (over) => ({ id: id(), stickerId: 'heart', start: 0, end: 3, x: 0.5, y: 0.4, scale: 1, rotation: 0, opacity: 1, animation: 'pop', ...over });

test('搜尋：名稱或關鍵字', () => {
  const list = [{ id: 'badge-yummy', name: '好吃' }, { id: 'heart', name: '愛心' }];
  assert.deepEqual(searchStickers(list, '美味', { 'badge-yummy': ['美味'] }).map((s) => s.id), ['badge-yummy']);
  assert.deepEqual(searchStickers(list, '愛').map((s) => s.id), ['heart']);
  assert.equal(searchStickers(list, ' ').length, 2);
});

test('關鍵字對時：用說到那個字的時間，短時間內不重複', () => {
  const caps = [
    { text: '這家好吃', start: 0, words: [{ text: '這', start: 0 }, { text: '家', start: 0.4 }, { text: '好', start: 1.2 }, { text: '吃', start: 1.5 }] },
    { text: '真的好吃', start: 3 },
    { text: '好吃', start: 20 },
    { text: '好吃', start: 30, role: 'flower' },
  ];
  assert.deepEqual(keywordPlacements(caps, { yum: ['好吃'] }).map((p) => p.time), [1.2, 20]);
});

test('節拍特效：每幾拍一個，長度不超過下一個', () => {
  const items = beatEffects([0, 0.5, 1, 1.5, 2, 9.99], 2, 'flash', 3, id);
  assert.deepEqual(items.map((s) => [s.start, +s.end.toFixed(2)]), [[0, 0.3], [1, 1.3], [2, 2.3]]);
  assert.equal(items[0].effect.auto, 'beat');
  assert.ok(beatEffects([0, 0.1], 1, 'flash', 3, id)[0].end <= 0.1);
});

test('特效淡入淡出', () => {
  const fx = { kind: 'blur', strength: 80, fadeIn: 1, fadeOut: 0.5 };
  assert.equal(effectStrength(fx, 0, 4), 0);
  assert.equal(effectStrength(fx, 0.5, 4), 40);
  assert.equal(effectStrength(fx, 2, 4), 80);
  assert.equal(effectStrength(fx, 3.75, 4), 40);
  assert.equal(effectStrength({ kind: 'blur', strength: 60 }, 0, 4), 60);
});

test('組合：存成相對時間，套用到播放頭；壞資料丟掉', () => {
  const c = makeCombo('c1', ' 訂閱 ', [sticker({ start: 5, end: 8 }), sticker({ start: 6, end: 7, track: {} })]);
  assert.equal(c.name, '訂閱');
  assert.deepEqual(c.items.map((s) => [s.start, s.end]), [[0, 3], [1, 2]]);
  assert.equal(c.items[1].track, undefined);
  const put = applyCombo(c, 10, id);
  assert.deepEqual(put.map((s) => s.start), [10, 11]);
  assert.notEqual(put[0].id, c.items[0].id);
  assert.equal(parseCombos(JSON.stringify([c, { id: 'x', name: 'y', items: [{}] }])).length, 1);
  assert.deepEqual(parseCombos('oops'), []);
});

test('遮擋檢查：蓋到字幕或平台按鈕就建議新位置，移過去後不再回報', () => {
  const zone = { top: 0.1, bottom: 0.2, left: 0.05, right: 0.15 };
  const caps = [{ id: 'c', text: '字幕', start: 0, end: 3, style: { size: 80, y: 0.7 } }];
  const list = [sticker({ id: 'over', y: 0.69 }), sticker({ id: 'edge', x: 0.95, y: 0.3 }), sticker({ id: 'fine', x: 0.4, y: 0.35 }), sticker({ id: 'later', y: 0.69, start: 10, end: 12 })];
  const issues = checkStickers(list, caps, zone, 1080, 1920);
  assert.deepEqual(issues.map((i) => [i.id, i.reason]), [['over', 'caption'], ['edge', 'platform']]);
  const fixed = list.map((s) => ({ ...s, ...(issues.find((i) => i.id === s.id) ? { x: issues.find((i) => i.id === s.id).x, y: issues.find((i) => i.id === s.id).y } : {}) }));
  assert.deepEqual(checkStickers(fixed, caps, zone, 1080, 1920), []);
});

test('啵聲與等比例縮放', () => {
  const p = popSamples();
  assert.ok(Math.abs(p[0]) < 1e-3 && Math.abs(p.at(-1)) < 1e-3 && p.every((v) => Math.abs(v) <= 0.4));
  assert.deepEqual(fitBox(200, 100, 50), [50, 25]);
  assert.deepEqual(fitBox(100, 200, 50), [25, 50]);
});

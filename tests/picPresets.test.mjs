import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPreset, effectivePreset, filterPics, GROUP_DEFAULTS, isPanelImage, placeImage, presetSpan, sortPics, validGroup, withPreset } from '../src/lib/picPresets.ts';
import { removeMedia } from '../src/lib/mediaOrganize.ts';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

test('位置：正方形 Logo 在直式畫面的右上角，外框離邊 4%', () => {
  const p = placeImage('tr', 0.2, 100, 100, '9:16');
  // 直式 9:16、正方形圖：寬度 = 畫布寬 × 0.2 → 占寬 0.2、占高 0.2×9/16
  near(p.x, 0.5 - 0.04 - 0.1);
  near(p.y, -(0.5 - 0.04 - (0.2 * 9) / 16 / 2));
  assert.equal(p.scale, 0.2);
});

test('位置：四角對稱、正中央是 0、上下方只動 y', () => {
  const a = placeImage('tl', 0.3, 200, 100, '16:9');
  const b = placeImage('br', 0.3, 200, 100, '16:9');
  near(a.x, -b.x); near(a.y, -b.y);
  const c = placeImage('center', 0.5, 100, 100, '1:1');
  assert.deepEqual([c.x, c.y], [0, 0]);
  const t = placeImage('top', 0.3, 100, 100, '1:1');
  assert.equal(t.x, 0); assert.ok(t.y < 0);
  const big = placeImage('tr', 1, 100, 100, '1:1');
  assert.deepEqual([big.x, big.y], [0, -0]); // 滿版時沒有位移空間
});

test('預設：自己設的優先，其次分組慣例，都沒有就是 null', () => {
  assert.equal(effectivePreset({}), null);
  assert.deepEqual(effectivePreset({ picGroup: 'logo' }), GROUP_DEFAULTS.logo);
  assert.equal(effectivePreset({ picGroup: 'logo', picPreset: { pos: 'bl', scale: 0.3, opacity: 1, span: 'secs', secs: 5 } }).pos, 'bl');
  assert.equal(effectivePreset({ picGroup: 'nope' }), null);
  assert.deepEqual(clampPreset({ pos: 'x', scale: 9, opacity: -1, span: 'whole', secs: NaN }), { pos: 'center', scale: 1, opacity: 0.1, span: 'whole', secs: 3 });
});

test('長度：整支影片從 0 開始，沒內容時退回固定秒數', () => {
  const whole = { pos: 'tr', scale: 0.2, opacity: 1, span: 'whole', secs: 3 };
  assert.deepEqual(presetSpan(whole, 12, 40), { start: 0, len: 40 });
  assert.deepEqual(presetSpan(whole, 12, 0), { start: 12, len: 3 });
  assert.deepEqual(presetSpan({ ...whole, span: 'secs', secs: 5 }, 12, 40), { start: 12, len: 5 });
});

const M = (id, name, extra = {}) => ({ id, name, kind: 'image', url: '', duration: 3, ...extra });
test('面板的圖片不含貼紙專用圖與分離聲音', () => {
  assert.equal(isPanelImage(M('a', 'a')), true);
  assert.equal(isPanelImage(M('a', 'a', { sticker: true })), false);
  assert.equal(isPanelImage({ ...M('a', 'a'), kind: 'video' }), false);
  assert.equal(isPanelImage(M('a', 'a', { origin: 'stem' })), false);
});

test('搜尋、分組、用過與否', () => {
  const list = [M('1', '品牌 Logo', { picGroup: 'logo' }), M('2', '促銷圖卡', { picGroup: 'card', tags: ['雙11'] }), M('3', '風景')];
  const counts = new Map([['1', 2]]);
  const f = (o) => filterPics(list, { query: '', group: 'all', use: 'all', ...o }, counts).map((m) => m.id);
  assert.deepEqual(f({}), ['1', '2', '3']);
  assert.deepEqual(f({ query: 'LOGO' }), ['1']);
  assert.deepEqual(f({ query: '雙11' }), ['2']);
  assert.deepEqual(f({ group: 'card' }), ['2']);
  assert.deepEqual(f({ group: 'none' }), ['3']);
  assert.deepEqual(f({ use: 'used' }), ['1']);
  assert.deepEqual(f({ use: 'unused' }), ['2', '3']);
});

test('排序：收藏優先、最新、最常用、名稱', () => {
  const list = [M('a', '乙', { added: 1 }), M('b', '甲', { added: 3, fav: true }), M('c', '丙', { added: 2 })];
  const counts = new Map([['c', 5], ['a', 1]]);
  const ids = (k) => sortPics(list, k, counts).map((m) => m.id);
  assert.deepEqual(ids('fav'), ['b', 'c', 'a']);
  assert.deepEqual(ids('recent'), ['b', 'c', 'a']);
  assert.deepEqual(ids('used'), ['c', 'a', 'b']);
  assert.deepEqual(ids('name').length, 3);
  assert.equal(list[0].id, 'a'); // 不動原陣列
});

test('設預設只改這張圖；清掉就回到原本', () => {
  const m = M('1', 'x', { fav: true });
  const p = { pos: 'tr', scale: 0.2, opacity: 1, span: 'whole', secs: 3 };
  const a = withPreset(m, p, 'logo');
  assert.deepEqual([a.picPreset.pos, a.picGroup, a.fav], ['tr', 'logo', true]);
  const b = withPreset(a, null, undefined);
  assert.equal(b.picPreset, undefined); assert.equal(b.picGroup, undefined);
  assert.equal(validGroup('card'), 'card'); assert.equal(validGroup('x'), undefined);
});

test('移除素材：一併清掉用到它的片段，以及拿它當背景、封面的設定', () => {
  const d = { media: [M('a', 'a'), M('b', 'b')], clips: [{ mediaId: 'b' }], audio: [], overlays: [{ mediaId: 'a' }, { mediaId: 'b' }], stickers: [{ mediaId: 'a' }, {}], scenes: [{ of: 'a' }], backdrop: { mediaId: 'a' }, cover: { mediaId: 'b' } };
  const r = removeMedia(d, new Set(['a']));
  assert.deepEqual(r.media.map((m) => m.id), ['b']);
  assert.equal(r.overlays.length, 1);
  assert.equal(r.stickers.length, 1);
  assert.equal(r.scenes.length, 0);
  assert.equal(r.backdrop, undefined);
  assert.deepEqual(r.cover, { mediaId: 'b' });
});
